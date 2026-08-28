import { expect, it, vi } from "vitest";
import { createPaddleEngine } from "../../src/ocr/paddleEngine.js";

function outputFor(indices, scores, classes = 4) {
  const data = new Float32Array(indices.length * classes);
  indices.forEach((index, step) => { data[step * classes + index] = scores[step]; });
  return { dims: [1, indices.length, classes], data };
}

it("runs the local Paddle line model once and CTC-decodes its result", async () => {
  const run = vi.fn(async () => ({ output: outputFor([1, 1, 0, 2], [0.9, 0.8, 0.7, 0.8]) }));
  const session = { inputNames: ["x"], outputNames: ["output"], run };
  class Tensor {
    constructor(type, data, dims) { Object.assign(this, { type, data, dims }); }
  }
  const ort = {
    env: { wasm: {} },
    Tensor,
    InferenceSession: { create: vi.fn(async () => session) },
  };
  const loadAssets = vi.fn(async () => ({ model: new ArrayBuffer(8), dictionary: ["正", "好"] }));
  const engine = createPaddleEngine({
    ort,
    loadAssets,
    runtimeUrl: (path) => `chrome-extension://test/${path}`,
  });
  const image = {
    width: 2,
    height: 1,
    pixels: new Uint8ClampedArray([255, 127, 0, 255, 0, 127, 255, 255]),
  };

  const result = await engine.recognize(image);
  expect(result.width).toBe(2);
  expect(result.height).toBe(1);
  expect(result.blocks[0]).toMatchObject({
    text: "正好",
    rect: { x: 0, y: 0, width: 2, height: 1 },
  });
  expect(result.blocks[0].confidence).toBeCloseTo(0.85, 5);
  await engine.recognize(image);

  expect(loadAssets).toHaveBeenCalledTimes(1);
  expect(ort.InferenceSession.create).toHaveBeenCalledTimes(1);
  expect(ort.env.wasm).toMatchObject({
    wasmPaths: "chrome-extension://test/ocr/paddle/",
    numThreads: 1,
  });
  expect(run.mock.calls[0][0].x).toMatchObject({
    type: "float32",
    dims: [1, 3, 1, 2],
  });
});

it("rejects blank CTC output instead of replacing a usable fallback", async () => {
  const ort = {
    env: { wasm: {} },
    Tensor: class {},
    InferenceSession: {
      create: vi.fn(async () => ({
        inputNames: ["x"],
        outputNames: ["output"],
        run: vi.fn(async () => ({ output: outputFor([0, 0], [1, 1]) })),
      })),
    },
  };
  const engine = createPaddleEngine({
    ort,
    runtimeUrl: (path) => path,
    loadAssets: async () => ({ model: new ArrayBuffer(8), dictionary: ["字", " "] }),
  });

  await expect(engine.recognize({
    width: 1,
    height: 1,
    pixels: new Uint8ClampedArray([0, 0, 0, 255]),
  })).rejects.toThrow(/no readable text/i);
});
