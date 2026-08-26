import { describe, it, expect, vi } from "vitest";
import { createDispatcher } from "../../src/background/dispatch.js";

const settings = {
  providers: [{ id: "p1", name: "Test", adapter: "openai-compat", apiUrl: "u", apiKey: "k", model: "m", enabled: true }],
  defaultProviderId: "p1",
  sourceLang: "auto",
  targetLang: "de",
};

describe("dispatcher", () => {
  it("calls the adapter and returns translations", async () => {
    const fakeAdapter = { translate: vi.fn(async (blocks) => blocks.map((b) => b.toUpperCase())) };
    const getAdapter = () => fakeAdapter;
    const d = createDispatcher({ getAdapter, getSettings: async () => settings });

    const out = await d.translateBlocks({ blocks: ["a", "b"], sourceLang: "auto", targetLang: "de" });
    expect(out).toEqual(["A", "B"]);
    expect(fakeAdapter.translate).toHaveBeenCalledOnce();
  });

  it("serves repeated strings from cache without a second adapter call", async () => {
    const fakeAdapter = { translate: vi.fn(async (blocks) => blocks.map((b) => b + "!")) };
    const d = createDispatcher({ getAdapter: () => fakeAdapter, getSettings: async () => settings });

    await d.translateBlocks({ blocks: ["x"], sourceLang: "auto", targetLang: "de" });
    const out = await d.translateBlocks({ blocks: ["x"], sourceLang: "auto", targetLang: "de" });
    expect(out).toEqual(["x!"]);
    // "x" already cached -> adapter only called once total, with the unique block.
    expect(fakeAdapter.translate).toHaveBeenCalledOnce();
  });

  it("throws a clear error when the chosen LLM provider has no key", async () => {
    const noKey = {
      providers: [{ id: "p1", name: "T", adapter: "openai-compat", apiUrl: "u", apiKey: "", model: "m", enabled: true }],
      defaultProviderId: "p1",
    };
    const d = createDispatcher({ getAdapter: () => ({ translate: vi.fn() }), getSettings: async () => noKey });
    await expect(d.translateBlocks({ blocks: ["x"], sourceLang: "auto", targetLang: "de" }))
      .rejects.toThrow(/key/i);
  });

  it("allows an explicitly keyless local OpenAI-compatible provider", async () => {
    const localSettings = {
      ...settings,
      providers: [{
        id: "local", name: "Local", adapter: "openai-compat", apiKey: "",
        apiUrl: "http://localhost:11434/v1/chat/completions", model: "llama3.1",
        requiresKey: false, enabled: true,
      }],
      defaultProviderId: "local",
    };
    const adapter = { translate: vi.fn(async (blocks) => blocks.map(() => "ok")) };
    const dispatcher = createDispatcher({ getAdapter: () => adapter, getSettings: async () => localSettings });
    await expect(dispatcher.translateBlocks({ blocks: ["x"], sourceLang: "en", targetLang: "de" }))
      .resolves.toEqual(["ok"]);
  });

  it("defaults target/source language from settings when omitted", async () => {
    const fakeAdapter = { translate: vi.fn(async (blocks) => blocks.map((b) => b + "_x")) };
    const d = createDispatcher({ getAdapter: () => fakeAdapter, getSettings: async () => settings });

    const out = await d.translateBlocks({ blocks: ["sel"] }); // no langs supplied
    expect(out).toEqual(["sel_x"]);
    const [, srcArg, tgtArg] = fakeAdapter.translate.mock.calls[0];
    expect(srcArg).toBe("auto");
    expect(tgtArg).toBe("de");
  });

  it("uses provider-mapped languages for on-device adapter calls", async () => {
    const onDeviceSettings = {
      ...settings,
      providers: [{ id: "local", name: "Local", adapter: "on-device", enabled: true }],
      defaultProviderId: "local",
    };
    const fakeAdapter = { translate: vi.fn(async (blocks) => blocks) };
    const d = createDispatcher({ getAdapter: () => fakeAdapter, getSettings: async () => onDeviceSettings });

    await d.translateBlocks({ blocks: ["Merhaba"], sourceLang: "zh-CN", targetLang: "pt-BR" });

    expect(fakeAdapter.translate).toHaveBeenCalledWith(["Merhaba"], "zh", "pt", onDeviceSettings.providers[0]);
  });

  it("rejects unsupported DeepL languages before calling the adapter", async () => {
    const deeplSettings = {
      ...settings,
      providers: [{ id: "deepl", name: "DeepL", adapter: "classic-mt", variant: "deepl", apiKey: "k", enabled: true }],
      defaultProviderId: "deepl",
    };
    const fakeAdapter = { translate: vi.fn() };
    const d = createDispatcher({ getAdapter: () => fakeAdapter, getSettings: async () => deeplSettings });

    await expect(d.translateBlocks({ blocks: ["Ba'ax ka wa'alik"], sourceLang: "yua", targetLang: "de" }))
      .rejects.toThrow(/not supported by DeepL/i);
    expect(fakeAdapter.translate).not.toHaveBeenCalled();
  });

  it("includes the mapped source language in the cache identity", async () => {
    const onDeviceSettings = {
      ...settings,
      providers: [{ id: "local", name: "Local", adapter: "on-device", enabled: true }],
      defaultProviderId: "local",
    };
    const fakeAdapter = {
      translate: vi.fn(async ([text], source) => [`${source}:${text}`]),
    };
    const d = createDispatcher({ getAdapter: () => fakeAdapter, getSettings: async () => onDeviceSettings });

    await d.translateBlocks({ blocks: ["gift"], sourceLang: "en-US", targetLang: "de-DE" });
    const out = await d.translateBlocks({ blocks: ["gift"], sourceLang: "fr-FR", targetLang: "de-DE" });

    expect(out).toEqual(["fr:gift"]);
    expect(fakeAdapter.translate).toHaveBeenCalledTimes(2);
  });

  it("caps the cache so long pages don't grow memory forever", async () => {
    const blocks = Array.from({ length: 1001 }, (_, i) => "b" + i);
    const fakeAdapter = { translate: vi.fn(async (b) => b.map((x) => x + "!")) };
    const d = createDispatcher({ getAdapter: () => fakeAdapter, getSettings: async () => settings });

    await d.translateBlocks({ blocks, sourceLang: "auto", targetLang: "de" });
    expect(fakeAdapter.translate).toHaveBeenCalledTimes(1);

    // The first-inserted block got evicted when the cache hit its cap.
    await d.translateBlocks({ blocks: ["b0"], sourceLang: "auto", targetLang: "de" });
    expect(fakeAdapter.translate).toHaveBeenCalledTimes(2);
  });
});
