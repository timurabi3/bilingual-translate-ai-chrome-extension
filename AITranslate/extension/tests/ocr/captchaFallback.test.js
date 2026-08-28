import { expect, it, vi } from "vitest";
import { recognizeCaptchaFallback } from "../../src/ocr/captchaFallback.js";

it("keeps a confident Tesseract line without loading the heavier fallback", async () => {
  const paddleRecognize = vi.fn();
  const blocks = [{ text: "请选择3个自动售货机", confidence: 0.82 }];

  await expect(recognizeCaptchaFallback({ blocks, paddleRecognize })).resolves.toEqual({
    blocks,
    usedPaddle: false,
  });
  expect(paddleRecognize).not.toHaveBeenCalled();
});

it("uses PaddleOCR for a low-confidence noisy Chinese line", async () => {
  const fallbackBlocks = [{ text: "下 好 1 个 他 公约", confidence: 0.39 }];
  const paddleBlocks = [{ text: "正好1个红色的灭火器", confidence: 0.985 }];
  const paddleRecognize = vi.fn(async () => ({ blocks: paddleBlocks }));

  await expect(recognizeCaptchaFallback({
    blocks: fallbackBlocks,
    paddleRecognize,
  })).resolves.toEqual({ blocks: paddleBlocks, usedPaddle: true });
});

it("retains the Tesseract result if PaddleOCR cannot initialize", async () => {
  const blocks = [{ text: "低置信度文本", confidence: 0.2 }];

  await expect(recognizeCaptchaFallback({
    blocks,
    paddleRecognize: vi.fn(async () => { throw new Error("model unavailable"); }),
  })).resolves.toEqual({ blocks, usedPaddle: false });
});
