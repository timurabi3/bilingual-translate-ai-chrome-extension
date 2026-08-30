// Hosts the Chrome built-in Translator API and the local OCR engine. The
// extension service worker cannot call either (worker contexts are excluded
// from Translator, and Tesseract needs DOM canvas plus its own workers), so
// both are delegated here and answered over runtime messaging.
import { createWorker } from "tesseract.js";
import * as ort from "onnxruntime-web/wasm";
import { MSG } from "../common/messages.js";
import { recognizeCaptchaFallback } from "../ocr/captchaFallback.js";
import { createPaddleEngine } from "../ocr/paddleEngine.js";
import { createTesseractEngine } from "../ocr/tesseractEngine.js";

const translators = new Map(); // `${src}|${tgt}` -> Translator

function supported() {
  return "Translator" in self;
}

// Translator.create()/translate() don't accept an AbortSignal (unlike every
// fetch-based adapter in this codebase, which all use AbortSignal.timeout),
// so a Promise.race timeout is the only way to bound them. Without this, an
// uncached language pair hangs the request forever — and since content.js's
// translatePage() only clears its `translating` flag in a finally block
// after this promise settles, an unbounded hang here silently wedges the
// whole page against ever translating again.
const CREATE_TIMEOUT_MS = 8000;
const TRANSLATE_TIMEOUT_MS = 30000; // matches FETCH_TIMEOUT_MS in the other adapters

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`on-device: ${label} timed out after ${ms / 1000}s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function getTranslator(sourceLanguage, targetLanguage) {
  const key = `${sourceLanguage}|${targetLanguage}`;
  const cached = translators.get(key);
  if (cached) return cached;

  const state = await Translator.availability({ sourceLanguage, targetLanguage });
  if (state !== "available") {
    throw new Error(
      `on-device: ${sourceLanguage} → ${targetLanguage} needs its language pack downloaded first. Open the popup to download it.`
    );
  }
  const t = await withTimeout(
    Translator.create({ sourceLanguage, targetLanguage }),
    CREATE_TIMEOUT_MS,
    "translator setup"
  );
  translators.set(key, t);
  return t;
}

async function handleAvailability(payload) {
  if (!supported()) return { ok: true, state: "unsupported" };
  try {
    const state = await Translator.availability({
      sourceLanguage: payload.sourceLang,
      targetLanguage: payload.targetLang,
    });
    return { ok: true, state };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

async function handleTranslate(payload) {
  if (!supported()) {
    return { ok: false, error: "on-device: Translator API unavailable in this browser" };
  }
  try {
    const { blocks, sourceLang, targetLang } = payload;
    const t = await getTranslator(sourceLang, targetLang);
    const translations = [];
    for (const b of blocks) {
      translations.push(await withTimeout(t.translate(b), TRANSLATE_TIMEOUT_MS, "translate"));
    }
    return { ok: true, translations };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

// OCR execution and selected pixels stay local. Tesseract and both WASM
// runtimes and verified PaddleOCR weights are bundled. The heavier model is
// loaded only when a severely distorted Chinese prompt defeats Tesseract.
const ocrEngine = createTesseractEngine({
  createWorker,
  runtimeUrl: (path) => browser.runtime.getURL(path),
});
const paddleEngine = createPaddleEngine({
  ort,
  runtimeUrl: (path) => browser.runtime.getURL(path),
});

// The visible-tab fallback hands us a full screenshot, so the requested region
// has to be cut out here. Coordinates arrive in CSS pixels while the capture is
// in device pixels, hence the ratio.
async function prepareImage(dataUrl, rect, devicePixelRatio = 1) {
  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob);
  if (!rect) {
    const prepared = { image: dataUrl, width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return prepared;
  }
  const width = Math.round(rect.width * devicePixelRatio);
  const height = Math.round(rect.height * devicePixelRatio);
  // Guard against a decompression-bomb sized region wedging the document.
  if (width * height > 16_000_000) {
    bitmap.close();
    throw new Error("ocr image: selected region is too large");
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas
    .getContext("2d")
    .drawImage(
      bitmap,
      Math.round(rect.x * devicePixelRatio),
      Math.round(rect.y * devicePixelRatio),
      width,
      height,
      0,
      0,
      width,
      height
    );
  bitmap.close();
  return { image: canvas.toDataURL("image/png"), width, height };
}

function otsuThreshold(values) {
  const histogram = new Uint32Array(256);
  for (const value of values) histogram[value] += 1;
  let sum = 0;
  for (let index = 0; index < 256; index += 1) sum += index * histogram[index];
  let backgroundWeight = 0;
  let backgroundSum = 0;
  let bestVariance = -1;
  let threshold = 127;
  for (let index = 0; index < 256; index += 1) {
    backgroundWeight += histogram[index];
    if (!backgroundWeight) continue;
    const foregroundWeight = values.length - backgroundWeight;
    if (!foregroundWeight) break;
    backgroundSum += index * histogram[index];
    const backgroundMean = backgroundSum / backgroundWeight;
    const foregroundMean = (sum - backgroundSum) / foregroundWeight;
    const variance = backgroundWeight * foregroundWeight * (backgroundMean - foregroundMean) ** 2;
    if (variance > bestVariance) {
      bestVariance = variance;
      threshold = index;
    }
  }
  return threshold;
}

// Noisy CAPTCHA prompts deliberately hide glyph strokes among single-pixel
// texture. Normalize to a predictable width, blur away that texture, then use
// an adaptive histogram threshold and upscale for the bundled OCR model.
async function prepareCaptchaPrompt(dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob);
  const normalizedWidth = Math.min(bitmap.width, 800);
  const normalizedHeight = Math.max(1, Math.round(bitmap.height * (normalizedWidth / bitmap.width)));
  const base = document.createElement("canvas");
  base.width = normalizedWidth;
  base.height = normalizedHeight;
  const context = base.getContext("2d", { willReadFrequently: true });
  context.filter = `blur(${Math.max(2, normalizedWidth / 160)}px)`;
  context.drawImage(bitmap, 0, 0, normalizedWidth, normalizedHeight);
  bitmap.close();

  const imageData = context.getImageData(0, 0, normalizedWidth, normalizedHeight);
  const green = new Uint8Array(normalizedWidth * normalizedHeight);
  for (let pixel = 0, channel = 0; pixel < green.length; pixel += 1, channel += 4) {
    green[pixel] = imageData.data[channel + 1];
  }
  const threshold = otsuThreshold(green);
  for (let pixel = 0, channel = 0; pixel < green.length; pixel += 1, channel += 4) {
    const value = green[pixel] <= threshold ? 0 : 255;
    imageData.data[channel] = value;
    imageData.data[channel + 1] = value;
    imageData.data[channel + 2] = value;
    imageData.data[channel + 3] = 255;
  }
  context.filter = "none";
  context.putImageData(imageData, 0, 0);

  const scale = normalizedWidth < 1000 ? 3 : 2;
  const output = document.createElement("canvas");
  output.width = normalizedWidth * scale;
  output.height = normalizedHeight * scale;
  const outputContext = output.getContext("2d");
  outputContext.imageSmoothingEnabled = true;
  outputContext.imageSmoothingQuality = "high";
  outputContext.drawImage(base, 0, 0, output.width, output.height);
  return { image: output.toDataURL("image/png"), width: output.width, height: output.height };
}

// PaddleOCR performs better on the original strokes than on a hard binary
// threshold. Suppress the single-pixel texture, keep grayscale stroke weight,
// then provide a wide high-resolution line to its detector/recognizer.
async function preparePaddleCaptchaPrompt(dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob);
  const normalizedWidth = Math.min(bitmap.width, 800);
  const normalizedHeight = Math.max(1, Math.round(bitmap.height * (normalizedWidth / bitmap.width)));
  const base = document.createElement("canvas");
  base.width = normalizedWidth;
  base.height = normalizedHeight;
  const context = base.getContext("2d", { willReadFrequently: true });
  context.filter = `blur(${Math.max(1, normalizedWidth / 320)}px)`;
  context.drawImage(bitmap, 0, 0, normalizedWidth, normalizedHeight);
  bitmap.close();

  const imageData = context.getImageData(0, 0, normalizedWidth, normalizedHeight);
  for (let channel = 0; channel < imageData.data.length; channel += 4) {
    const gray = Math.round(
      imageData.data[channel] * 0.299
      + imageData.data[channel + 1] * 0.587
      + imageData.data[channel + 2] * 0.114
    );
    imageData.data[channel] = gray;
    imageData.data[channel + 1] = gray;
    imageData.data[channel + 2] = gray;
    imageData.data[channel + 3] = 255;
  }
  context.filter = "none";
  context.putImageData(imageData, 0, 0);

  const output = document.createElement("canvas");
  output.height = 48;
  output.width = Math.max(1, Math.ceil((normalizedWidth / normalizedHeight) * output.height));
  const outputContext = output.getContext("2d");
  outputContext.imageSmoothingEnabled = true;
  outputContext.imageSmoothingQuality = "high";
  outputContext.drawImage(base, 0, 0, output.width, output.height);
  return {
    pixels: outputContext.getImageData(0, 0, output.width, output.height).data,
    width: output.width,
    height: output.height,
  };
}

function ocrScore(blocks) {
  return blocks.reduce((score, block) => {
    const cjk = (block.text.match(/[\u3400-\u9fff]/g) || []).length;
    // This mode is entered for a Chinese challenge prompt. A low-confidence
    // Han line is more useful than a confidently hallucinated punctuation or
    // digit fragment, while confidence still decides between Han candidates.
    return score + cjk * 10 + block.confidence * Math.max(1, cjk);
  }, 0);
}

async function handleOcr(payload) {
  try {
    let prepared = await prepareImage(payload.image, payload.crop, payload.devicePixelRatio);
    let blocks;
    if (payload.mode === "manualRegion" && (!payload.language || payload.language === "auto")) {
      // A free region with Auto-detect has no safe Tesseract trained-data key.
      // The bundled PP-OCRv6 Chinese recognizer also includes Latin letters and
      // digits, so it is the local script-agnostic first pass for this case.
      const paddlePrepared = await preparePaddleCaptchaPrompt(prepared.image);
      const paddleResult = await paddleEngine.recognize(paddlePrepared);
      blocks = paddleResult.blocks;
      prepared = paddlePrepared;
    } else if (payload.mode === "captchaPrompt" || payload.mode === "manualRegion") {
      const original = prepared;
      const enhanced = await prepareCaptchaPrompt(original.image);
      const attempts = await Promise.all([
        ocrEngine.recognize(enhanced.image, {
          language: payload.language,
          // CAPTCHA texture often drives Tesseract's aggregate block score to
          // zero even when the single-line text is usable. Keep it visible as
          // 0% so the person can judge it instead of silently dropping it.
          minConfidence: 0,
          pageSegMode: 7,
        }),
        ocrEngine.recognize(enhanced.image, {
          language: payload.language,
          minConfidence: 0,
          pageSegMode: 13,
        }),
        ocrEngine.recognize(original.image, {
          language: payload.language,
          minConfidence: 0,
          pageSegMode: 7,
        }),
        ocrEngine.recognize(original.image, {
          language: payload.language,
          minConfidence: 0,
          pageSegMode: 13,
        }),
      ]);
      const candidates = attempts.map((candidateBlocks, index) => ({
        blocks: candidateBlocks,
        prepared: index < 2 ? enhanced : original,
      }));
      const best = candidates.sort((left, right) => ocrScore(right.blocks) - ocrScore(left.blocks))[0];
      blocks = best.blocks;
      prepared = best.prepared;
      let paddlePrepared = null;
      const fallback = await recognizeCaptchaFallback({
        blocks,
        paddleRecognize: async () => {
          paddlePrepared = await preparePaddleCaptchaPrompt(original.image);
          return paddleEngine.recognize(paddlePrepared);
        },
      });
      if (fallback.usedPaddle) {
        blocks = fallback.blocks;
        // Paddle's boxes belong to its grayscale/upscaled canvas rather than
        // the Tesseract candidate image.
        prepared = paddlePrepared;
      }
    } else {
      blocks = await ocrEngine.recognize(prepared.image, { language: payload.language });
    }
    // Never echo the image data URL back; only normalized boxes and text.
    return { ok: true, blocks, imageWidth: prepared.width, imageHeight: prepared.height };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

// The registered listener must be synchronous. `runtime.onMessage` treats a
// returned Promise as "I will respond to this" — an async function always
// returns a Promise, even on the branch that means to decline a message. The
// service worker's own listener also receives every message sent from this
// document (`runtime.sendMessage` delivers to every listener in the
// extension), so declining a message this document doesn't own has to be a
// plain, synchronous `undefined`. Otherwise this document's real answer can
// race the worker answering its own message with `undefined`. Only delegate
// to an async helper (and thus return a Promise) for the message types this
// document actually owns. See worker.js for the mirror-image rule.
browser.runtime.onMessage.addListener((msg) => {
  if (msg?.type === MSG.OD_AVAILABILITY) return handleAvailability(msg.payload);
  if (msg?.type === MSG.OD_TRANSLATE) return handleTranslate(msg.payload);
  if (msg?.type === MSG.OD_OCR_RECOGNIZE) return handleOcr(msg.payload);
  return undefined; // not ours
});
