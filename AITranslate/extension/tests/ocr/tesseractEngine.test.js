import { describe, expect, it, vi } from "vitest";
import { createTesseractEngine } from "../../src/ocr/tesseractEngine.js";

it("reuses one worker for repeated Chinese recognition", async () => {
  const worker = {
    recognize: vi.fn(async () => ({
      data: {
        blocks: [{ text: "立即领取", confidence: 93, bbox: { x0: 1, y0: 2, x1: 20, y1: 12 } }],
      },
    })),
    terminate: vi.fn(),
  };
  const factory = vi.fn(async () => worker);
  const engine = createTesseractEngine({ createWorker: factory, runtimeUrl: (path) => `ext://${path}` });
  await engine.recognize("data:image/png;base64,AA==", { language: "zh-CN" });
  await engine.recognize("data:image/png;base64,AA==", { language: "zh-CN" });
  expect(factory).toHaveBeenCalledTimes(1);
  expect(factory).toHaveBeenCalledWith(
    ["chi_sim", "chi_sim_vert"],
    1,
    expect.objectContaining({ workerBlobURL: false })
  );
  expect(worker.recognize).toHaveBeenCalledTimes(2);
  expect(worker.recognize).toHaveBeenCalledWith("data:image/png;base64,AA==", {}, { text: true, blocks: true });
});

it("normalizes confidence and bounding boxes", async () => {
  const factory = vi.fn(async () => ({
    recognize: async () => ({
      data: { blocks: [{ text: "淘宝", confidence: 88, bbox: { x0: 5, y0: 7, x1: 45, y1: 27 } }] },
    }),
    terminate: vi.fn(),
  }));
  const engine = createTesseractEngine({ createWorker: factory, runtimeUrl: (path) => path });
  await expect(engine.recognize("image", { language: "zh-CN", minConfidence: 0.75 })).resolves.toEqual([
    { text: "淘宝", confidence: 0.88, rect: { x: 5, y: 7, width: 40, height: 20 } },
  ]);
});

it("uses single-line segmentation only for a CAPTCHA prompt request", async () => {
  const recognize = vi.fn(async () => ({
    data: { blocks: [{ text: "请选择3个自动售货机", confidence: 42, bbox: { x0: 0, y0: 0, x1: 100, y1: 20 } }] },
  }));
  const factory = vi.fn(async () => ({ recognize, terminate: vi.fn() }));
  const engine = createTesseractEngine({ createWorker: factory, runtimeUrl: (path) => path });

  await engine.recognize("image", { language: "zh-CN", minConfidence: 0.1, pageSegMode: 7 });

  expect(recognize).toHaveBeenCalledWith(
    "image",
    { tessedit_pageseg_mode: "7" },
    { text: true, blocks: true }
  );
});

it("keeps low-confidence v7 blocks opt-in", async () => {
  const factory = vi.fn(async () => ({
    recognize: async () => ({
      data: {
        // Real Chrome/MV3 output for the downscaled high-contrast canvas:
        // Tesseract v7 returns its 0-100 page and block scores, plus nested
        // paragraph/line/word data when the `blocks` output is enabled.
        text: "本\n",
        confidence: 26,
        blocks: [
          {
            text: "本\n",
            confidence: 26,
            bbox: { x0: 301, y0: 81, x1: 320, y1: 102 },
            paragraphs: [{ lines: [{ words: [{ text: "本", confidence: 26 }] }] }],
          },
        ],
      },
    }),
    terminate: vi.fn(),
  }));
  const engine = createTesseractEngine({ createWorker: factory, runtimeUrl: (path) => path });

  await expect(engine.recognize("image", { language: "zh-CN" })).resolves.toEqual([]);
  await expect(engine.recognize("image", { language: "zh-CN", minConfidence: 0.75 })).resolves.toEqual([]);
  await expect(engine.recognize("image", { language: "zh-CN", minConfidence: 0.2 })).resolves.toEqual([
    { text: "本", confidence: 0.26, rect: { x: 301, y: 81, width: 19, height: 21 } },
  ]);
});

it("can expose a zero-confidence CAPTCHA line without enabling it for normal images", async () => {
  const factory = vi.fn(async () => ({
    recognize: async () => ({
      data: { blocks: [{ text: "请选择3个自动售货机", confidence: 0, bbox: { x0: 0, y0: 0, x1: 120, y1: 20 } }] },
    }),
    terminate: vi.fn(),
  }));
  const engine = createTesseractEngine({ createWorker: factory, runtimeUrl: (path) => path });

  await expect(engine.recognize("image", { language: "zh-CN" })).resolves.toEqual([]);
  await expect(engine.recognize("image", { language: "zh-CN", minConfidence: 0, pageSegMode: 7 })).resolves.toEqual([
    { text: "请选择3个自动售货机", confidence: 0, rect: { x: 0, y: 0, width: 120, height: 20 } },
  ]);
});

it("drops blocks below the confidence floor", async () => {
  const factory = vi.fn(async () => ({
    recognize: async () => ({
      data: {
        blocks: [
          { text: "确定", confidence: 91, bbox: { x0: 0, y0: 0, x1: 10, y1: 10 } },
          { text: "rn0ise", confidence: 12, bbox: { x0: 0, y0: 0, x1: 10, y1: 10 } },
        ],
      },
    }),
    terminate: vi.fn(),
  }));
  const engine = createTesseractEngine({ createWorker: factory, runtimeUrl: (path) => path });
  const blocks = await engine.recognize("image", { language: "zh-CN" });
  expect(blocks.map((block) => block.text)).toEqual(["确定"]);
});

it("keeps a separate worker per language and refuses uninstalled ones", async () => {
  const factory = vi.fn(async () => ({
    recognize: async () => ({ data: { blocks: [] } }),
    terminate: vi.fn(),
  }));
  const engine = createTesseractEngine({ createWorker: factory, runtimeUrl: (path) => path });
  await engine.recognize("image", { language: "zh-CN" });
  await engine.recognize("image", { language: "en" });
  expect(factory).toHaveBeenCalledTimes(2);
  expect(factory.mock.calls.map(([codes]) => codes)).toEqual([
    ["chi_sim", "chi_sim_vert"],
    ["eng"],
  ]);
  await expect(engine.recognize("image", { language: "ja" })).rejects.toThrow(/not locally installed/);
});
