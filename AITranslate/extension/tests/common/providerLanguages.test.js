import { describe, expect, it } from "vitest";
import { resolveProviderLanguagePair } from "../../src/common/providerLanguages.js";

describe("provider language mapping", () => {
  it("passes Google catalog codes to Google adapters", () => {
    expect(resolveProviderLanguagePair({ adapter: "keyless" }, "auto", "zh-TW"))
      .toEqual({ sourceLang: "auto", targetLang: "zh-TW" });
  });

  it("uses concrete BCP-47 values for prompt-based providers", () => {
    expect(resolveProviderLanguagePair({ adapter: "gemini" }, "tr", "de"))
      .toEqual({ sourceLang: "tr", targetLang: "de" });
  });

  it("uses Chrome Translator primary subtags while preserving auto", () => {
    expect(resolveProviderLanguagePair({ adapter: "on-device" }, "zh-CN", "pt-BR"))
      .toEqual({ sourceLang: "zh", targetLang: "pt" });
    expect(resolveProviderLanguagePair({ adapter: "on-device" }, "auto", "de"))
      .toEqual({ sourceLang: "auto", targetLang: "de" });
  });

  it("rejects a DeepL pair outside its explicit table", () => {
    expect(() => resolveProviderLanguagePair(
      { adapter: "classic-mt", variant: "deepl" }, "yua", "de",
    )).toThrow(/not supported by DeepL/i);
  });
});
