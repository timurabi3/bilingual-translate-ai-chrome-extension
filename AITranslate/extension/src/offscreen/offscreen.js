// Hosts the Chrome built-in Translator API and the local OCR engine. The
// extension service worker cannot call either (worker contexts are excluded
// from Translator, and Tesseract needs DOM canvas plus its own workers), so
// both are delegated here and answered over runtime messaging.
import { createWorker } from "tesseract.js";
import { MSG } from "../common/messages.js";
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

// OCR runs entirely from bundled assets: no image and no model ever leaves the
// machine, and the extension CSP forbids remote script or wasm outright.
const ocrEngine = createTesseractEngine({
  createWorker,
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

async function handleOcr(payload) {
  try {
    const prepared = await prepareImage(payload.image, payload.crop, payload.devicePixelRatio);
    const blocks = await ocrEngine.recognize(prepared.image, { language: payload.language });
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
