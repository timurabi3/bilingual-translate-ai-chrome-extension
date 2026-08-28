import { expect, it, vi } from "vitest";
import { sendWhenOffscreenReady } from "../../src/background/offscreenClient.js";

it("retries while a newly-created offscreen document is still loading", async () => {
  const sendMessage = vi.fn()
    .mockRejectedValueOnce(new Error("Could not establish connection. Receiving end does not exist."))
    .mockRejectedValueOnce(new Error("Could not establish connection. Receiving end does not exist."))
    .mockResolvedValue({ ok: true, blocks: [] });
  const sleep = vi.fn(async () => {});

  await expect(sendWhenOffscreenReady(sendMessage, { type: "OD_OCR_RECOGNIZE" }, {
    attempts: 3,
    delayMs: 25,
    sleep,
  })).resolves.toEqual({ ok: true, blocks: [] });
  expect(sendMessage).toHaveBeenCalledTimes(3);
  expect(sleep).toHaveBeenCalledTimes(2);
});

it("does not hide a real offscreen execution failure", async () => {
  const sendMessage = vi.fn(async () => { throw new Error("WASM compilation failed"); });

  await expect(sendWhenOffscreenReady(sendMessage, { type: "OD_OCR_RECOGNIZE" }, {
    sleep: vi.fn(),
  })).rejects.toThrow("WASM compilation failed");
  expect(sendMessage).toHaveBeenCalledTimes(1);
});
