import { describe, expect, it, vi } from "vitest";
import { createOcrService } from "../../src/background/ocrService.js";

it("fetches an image, recognizes blocks, and translates them in order", async () => {
  const sendOffscreen = vi.fn(async () => ({
    ok: true,
    blocks: [{ text: "立即领取", confidence: 0.9, rect: { x: 1, y: 2, width: 30, height: 10 } }],
  }));
  const translateUnits = vi.fn(async ({ units }) =>
    units.map((unit) => ({ id: unit.id, ok: true, text: "Jetzt abholen", providerId: "keyless" }))
  );
  const fetchImage = vi.fn(async () => "data:image/png;base64,AA==");
  const service = createOcrService({ sendOffscreen, translateUnits, fetchImage, captureVisible: vi.fn() });
  await expect(
    service.recognize({
      source: { kind: "img", url: "https://img.example/x.png" },
      sourceLang: "zh-CN",
      targetLang: "de",
    })
  ).resolves.toMatchObject({ ok: true, blocks: [{ translatedText: "Jetzt abholen" }] });
});

it("uses a viewport capture for canvas/region sources", async () => {
  const captureVisible = vi.fn(async () => "data:image/png;base64,AA==");
  const service = createOcrService({
    sendOffscreen: vi.fn(async () => ({ ok: true, blocks: [] })),
    translateUnits: vi.fn(async () => []),
    fetchImage: vi.fn(),
    captureVisible,
  });
  await service.recognize({ source: { kind: "region", rect: { x: 0, y: 0, width: 100, height: 50 } } });
  expect(captureVisible).toHaveBeenCalledTimes(1);
});

it("maps a subframe region into the top viewport before capturing it", async () => {
  const captureVisible = vi.fn(async () => "data:image/png;base64,AA==");
  const sendOffscreen = vi.fn(async () => ({ ok: true, blocks: [] }));
  const resolveFrameRect = vi.fn(async () => ({ x: 110, y: 220, width: 640, height: 86 }));
  const service = createOcrService({
    sendOffscreen,
    translateUnits: vi.fn(async () => []),
    fetchImage: vi.fn(),
    captureVisible,
    resolveFrameRect,
  });

  await service.recognize({
    source: { kind: "region", rect: { x: 10, y: 20, width: 640, height: 86 } },
    sender: { frameId: 7, tab: { id: 41, windowId: 4 } },
    sourceLang: "zh-CN",
    targetLang: "de",
    mode: "captchaPrompt",
  });

  expect(resolveFrameRect).toHaveBeenCalledWith({
    tabId: 41,
    frameId: 7,
    rect: { x: 10, y: 20, width: 640, height: 86 },
  });
  expect(captureVisible).toHaveBeenCalledWith(4);
  expect(sendOffscreen.mock.calls[0][0].payload.crop).toEqual({ x: 110, y: 220, width: 640, height: 86 });
});

it("forwards CAPTCHA prompt mode only to the local OCR stage", async () => {
  const sendOffscreen = vi.fn(async () => ({ ok: true, blocks: [] }));
  const service = createOcrService({
    sendOffscreen,
    translateUnits: vi.fn(async () => []),
    fetchImage: vi.fn(),
    captureVisible: vi.fn(async () => "data:image/png;base64,AA=="),
  });

  await service.recognize({
    source: { kind: "region", rect: { x: 10, y: 20, width: 640, height: 86 } },
    sourceLang: "zh-CN",
    targetLang: "de",
    mode: "captchaPrompt",
  });

  expect(sendOffscreen.mock.calls[0][0].payload).toMatchObject({ mode: "captchaPrompt", language: "zh-CN" });
});

it("uses the bundled Chinese model for an auto-detected CAPTCHA frame", async () => {
  const sendOffscreen = vi.fn(async () => ({ ok: true, blocks: [] }));
  const translateUnits = vi.fn(async () => []);
  const service = createOcrService({
    sendOffscreen,
    translateUnits,
    fetchImage: vi.fn(async () => "data:image/png;base64,AA=="),
    captureVisible: vi.fn(),
  });

  await service.recognize({
    source: { kind: "img", url: "https://captcha.example/prompt.png" },
    sourceLang: "auto",
    targetLang: "de",
    mode: "captchaPrompt",
    ocrLanguageHint: "zh-CN",
  });

  expect(sendOffscreen.mock.calls[0][0].payload.language).toBe("zh-CN");
  expect(translateUnits).toHaveBeenCalledWith(expect.objectContaining({ sourceLang: "auto" }));
});

it("keeps Auto-detect for the manual-region OCR fallback", async () => {
  const sendOffscreen = vi.fn(async () => ({ ok: true, blocks: [] }));
  const service = createOcrService({
    sendOffscreen,
    translateUnits: vi.fn(async () => []),
    fetchImage: vi.fn(),
    captureVisible: vi.fn(async () => "data:image/png;base64,AA=="),
  });

  await service.recognize({
    source: { kind: "region", rect: { left: 0, top: 0, width: 100, height: 40 } },
    sourceLang: "auto",
    targetLang: "de",
    mode: "manualRegion",
  });

  expect(sendOffscreen.mock.calls[0][0].payload.language).toBe("auto");
});

it("uses the Chinese model for an auto-detected prompt in a Taobao tab", async () => {
  const sendOffscreen = vi.fn(async () => ({ ok: true, blocks: [] }));
  const service = createOcrService({
    sendOffscreen,
    translateUnits: vi.fn(async () => []),
    fetchImage: vi.fn(async () => "data:image/png;base64,AA=="),
    captureVisible: vi.fn(),
  });

  await service.recognize({
    source: { kind: "img", url: "https://captcha.example/prompt.png" },
    sourceLang: "auto",
    targetLang: "de",
    mode: "captchaPrompt",
    sender: { tab: { url: "https://reg.taobao.com/register" } },
  });

  expect(sendOffscreen.mock.calls[0][0].payload.language).toBe("zh-CN");
});

it("falls back to a viewport crop when a displayed image rejects direct fetching", async () => {
  const captureVisible = vi.fn(async () => "data:image/png;base64,AA==");
  const sendOffscreen = vi.fn(async () => ({ ok: true, blocks: [], imageWidth: 200, imageHeight: 80 }));
  const service = createOcrService({
    sendOffscreen,
    translateUnits: vi.fn(async () => []),
    fetchImage: vi.fn(async () => {
      throw new Error("HTTP 403");
    }),
    captureVisible,
  });
  await service.recognize({
    source: {
      kind: "img",
      url: "https://img.example/x.png",
      rect: { x: 10, y: 20, width: 200, height: 80 },
      devicePixelRatio: 2,
    },
    sender: { tab: { windowId: 4 } },
    sourceLang: "zh-CN",
    targetLang: "de",
  });
  expect(captureVisible).toHaveBeenCalledWith(4);
  expect(sendOffscreen.mock.calls[0][0].payload.crop).toEqual({ x: 10, y: 20, width: 200, height: 80 });
});

it("refuses to crop a subframe image at a false top-frame position", async () => {
  const captureVisible = vi.fn(async () => "data:image/png;base64,AA==");
  const service = createOcrService({
    sendOffscreen: vi.fn(async () => ({ ok: true, blocks: [] })),
    translateUnits: vi.fn(async () => []),
    fetchImage: vi.fn(async () => {
      throw new Error("HTTP 403");
    }),
    captureVisible,
  });
  const result = await service.recognize({
    source: { kind: "img", url: "https://img.example/x.png", rect: { x: 0, y: 0, width: 10, height: 10 } },
    sender: { frameId: 3, tab: { windowId: 4 } },
  });
  expect(result).toMatchObject({ ok: false });
  expect(result.error).toContain("frame-image-capture");
  expect(captureVisible).not.toHaveBeenCalled();
});

it("reports an offscreen failure instead of claiming success", async () => {
  const service = createOcrService({
    sendOffscreen: vi.fn(async () => ({ ok: false, error: "ocr image: selected region is too large" })),
    translateUnits: vi.fn(async () => []),
    fetchImage: vi.fn(async () => "data:image/png;base64,AA=="),
    captureVisible: vi.fn(),
  });
  await expect(
    service.recognize({ source: { kind: "img", url: "https://img.example/x.png" } })
  ).resolves.toEqual({ ok: false, error: "ocr image: selected region is too large" });
});

it("keeps a per-block translation failure visible", async () => {
  const service = createOcrService({
    sendOffscreen: vi.fn(async () => ({
      ok: true,
      blocks: [
        { text: "立即领取", confidence: 0.9, rect: { x: 0, y: 0, width: 1, height: 1 } },
        { text: "淘宝", confidence: 0.8, rect: { x: 0, y: 0, width: 1, height: 1 } },
      ],
    })),
    translateUnits: vi.fn(async ({ units }) => [
      { id: units[0].id, ok: true, text: "Jetzt abholen" },
      { id: units[1].id, ok: false, error: "provider timeout" },
    ]),
    fetchImage: vi.fn(async () => "data:image/png;base64,AA=="),
    captureVisible: vi.fn(),
  });
  const result = await service.recognize({ source: { kind: "img", url: "https://img.example/x.png" } });
  expect(result.blocks[0]).toMatchObject({ translatedText: "Jetzt abholen", error: null });
  expect(result.blocks[1]).toMatchObject({ translatedText: null, error: "provider timeout" });
});
