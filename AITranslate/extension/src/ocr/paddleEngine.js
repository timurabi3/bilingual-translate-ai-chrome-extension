// CSP-safe single-line PaddleOCR recognizer. CAPTCHA prompts are already
// precisely cropped by the user/DOM detector, so the OpenCV-based text
// detection stage is unnecessary. Running only the official Apache-2.0
// PP-OCRv6 recognition model is smaller and compatible with Manifest V3.
const MODEL_SHA256 = "6f327246b50388f3c176ae304bd95767ea6dc0c9ae92153ef8cbe210b3c14884";
const DICTIONARY_SHA256 = "b5f2bfe2bdd9448429e3e82b51c789775d9b42f2403d082b00662eb77e401c5d";

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

async function fetchAssets(runtimeUrl) {
  const [modelResponse, dictionaryResponse] = await Promise.all([
    fetch(runtimeUrl("ocr/paddle/PP-OCRv6_rec_small.onnx")),
    fetch(runtimeUrl("ocr/paddle/ppocrv6_dict.txt")),
  ]);
  if (!modelResponse.ok) throw new Error(`PaddleOCR model load failed: HTTP ${modelResponse.status}`);
  if (!dictionaryResponse.ok) throw new Error(`PaddleOCR dictionary load failed: HTTP ${dictionaryResponse.status}`);
  const [model, dictionaryText] = await Promise.all([
    modelResponse.arrayBuffer(),
    dictionaryResponse.text(),
  ]);
  if (await sha256Hex(model) !== MODEL_SHA256) throw new Error("PaddleOCR model checksum mismatch");
  const dictionaryBytes = new TextEncoder().encode(dictionaryText);
  if (await sha256Hex(dictionaryBytes) !== DICTIONARY_SHA256) {
    throw new Error("PaddleOCR dictionary checksum mismatch");
  }
  const dictionary = dictionaryText.replace(/\r/g, "").split("\n");
  if (!dictionary.at(-1)) dictionary.pop();
  if (dictionary.length < 18_000) throw new Error("PaddleOCR dictionary is incomplete");
  // Paddle's CTC label set adds a visible space after the file dictionary;
  // class 0 is the blank/repeat separator.
  dictionary.push(" ");
  return { model, dictionary };
}

function normalizePixels({ pixels, width, height }) {
  if (!pixels || pixels.length !== width * height * 4) throw new Error("PaddleOCR received invalid pixels");
  const plane = width * height;
  const data = new Float32Array(plane * 3);
  for (let pixel = 0, channel = 0; pixel < plane; pixel += 1, channel += 4) {
    data[pixel] = pixels[channel] / 127.5 - 1;
    data[plane + pixel] = pixels[channel + 1] / 127.5 - 1;
    data[plane * 2 + pixel] = pixels[channel + 2] / 127.5 - 1;
  }
  return data;
}

function decodeCtc(output, dictionary) {
  const [, steps, classes] = output?.dims || [];
  if (!steps || !classes || output.data?.length !== steps * classes) {
    throw new Error("PaddleOCR returned an invalid tensor");
  }
  let previous = -1;
  let text = "";
  const scores = [];
  for (let step = 0; step < steps; step += 1) {
    let bestIndex = 0;
    let bestScore = -Infinity;
    for (let index = 0; index < classes; index += 1) {
      const score = Number(output.data[step * classes + index]);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    }
    if (bestIndex !== 0 && bestIndex !== previous) {
      text += dictionary[bestIndex - 1] || "";
      scores.push(bestScore);
    }
    previous = bestIndex;
  }
  return {
    text: text.trim(),
    confidence: scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : 0,
  };
}

export function createPaddleEngine({ ort, runtimeUrl, loadAssets }) {
  let readyPromise = null;

  function ready() {
    if (!readyPromise) {
      ort.env.wasm.wasmPaths = runtimeUrl("ocr/paddle/");
      ort.env.wasm.numThreads = 1;
      const assetLoader = loadAssets || (() => fetchAssets(runtimeUrl));
      readyPromise = assetLoader().then(async ({ model, dictionary }) => ({
        dictionary,
        session: await ort.InferenceSession.create(model, { executionProviders: ["wasm"] }),
      }));
    }
    return readyPromise;
  }

  return {
    async recognize(image) {
      const { session, dictionary } = await ready();
      const tensor = new ort.Tensor(
        "float32",
        normalizePixels(image),
        [1, 3, image.height, image.width]
      );
      const outputs = await session.run({ [session.inputNames[0]]: tensor });
      const decoded = decodeCtc(outputs[session.outputNames[0]], dictionary);
      if (!decoded.text) throw new Error("PaddleOCR found no readable text");
      return {
        width: image.width,
        height: image.height,
        blocks: [{
          ...decoded,
          rect: { x: 0, y: 0, width: image.width, height: image.height },
        }],
      };
    },
  };
}
