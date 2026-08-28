// Local OCR. Every executable and model file is bundled with the extension and
// addressed through runtimeUrl(), so recognition never reaches the network and
// no image ever leaves the machine -- the same privacy promise as the on-device
// translator. Only languages whose trained data ships in the build are offered.
const OCR_CODES = new Map([
  ["zh", ["chi_sim", "chi_sim_vert"]],
  ["zh-CN", ["chi_sim", "chi_sim_vert"]],
  ["zh-Hans", ["chi_sim", "chi_sim_vert"]],
  ["zh-TW", ["chi_tra", "chi_tra_vert"]],
  ["zh-HK", ["chi_tra", "chi_tra_vert"]],
  ["zh-Hant", ["chi_tra", "chi_tra_vert"]],
  ["en", ["eng"]],
]);

export function createTesseractEngine({ createWorker, runtimeUrl }) {
  // Keyed by trained-data code, holding the in-flight promise rather than the
  // resolved worker: spinning one up costs seconds and megabytes, so concurrent
  // callers must share the first attempt instead of racing to build their own.
  const workers = new Map();

  async function workerFor(language) {
    const codes = OCR_CODES.get(language) || OCR_CODES.get(language?.split("-")[0]);
    if (!codes) throw new Error(`OCR language ${language} is not locally installed`);
    const workerKey = codes.join("+");
    if (!workers.has(workerKey)) {
      workers.set(
        workerKey,
        createWorker(codes, 1, {
          workerPath: runtimeUrl("ocr/worker.min.js"),
          corePath: runtimeUrl("ocr/core"),
          langPath: runtimeUrl("ocr/lang"),
          gzip: true,
          // Tesseract otherwise spawns its worker from a blob: URL that
          // importScripts() our extension file. Manifest V3 refuses that load,
          // so point Worker() straight at the bundled script instead.
          workerBlobURL: false,
        })
      );
    }
    return workers.get(workerKey);
  }

  return {
    async recognize(image, { language, minConfidence = 0.75, pageSegMode } = {}) {
      const worker = await workerFor(language);
      const result = await worker.recognize(
        image,
        pageSegMode ? { tessedit_pageseg_mode: String(pageSegMode) } : {},
        { text: true, blocks: true }
      );
      return (result.data.blocks || [])
        .map((block) => ({
          text: String(block.text || "").trim(),
          // Tesseract reports 0-100; the rest of the extension speaks 0-1.
          confidence: Number(block.confidence || 0) / 100,
          rect: {
            x: block.bbox.x0,
            y: block.bbox.y0,
            width: block.bbox.x1 - block.bbox.x0,
            height: block.bbox.y1 - block.bbox.y0,
          },
        }))
        // Low-confidence blocks are usually texture read as glyphs. Translating
        // them would put confident-looking nonsense on top of the image.
        .filter((block) => block.text && block.confidence >= minConfidence);
    },
    async terminate() {
      const active = await Promise.all([...workers.values()]);
      await Promise.all(active.map((worker) => worker.terminate()));
      workers.clear();
    },
  };
}
