// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { LANGUAGE_CATALOG, LANGUAGE_CATALOG_SOURCE } from "../../src/common/languageCatalog.generated.js";
import { LANGS, canonicalizeLanguageTag, resolveSourceLang } from "../../src/common/langs.js";

describe("language catalog", () => {
  it("contains the current Google NMT-scale snapshot", () => {
    expect(LANGUAGE_CATALOG.length).toBeGreaterThanOrEqual(190);
    for (const code of ["de", "tr", "zh-CN", "zh-TW", "yua", "zu"]) {
      expect(LANGUAGE_CATALOG.some((entry) => entry.code === code)).toBe(true);
    }
    expect(LANGUAGE_CATALOG_SOURCE).toMatchObject({
      url: "https://docs.cloud.google.com/translate/docs/languages",
      section: "nmt",
    });
  });

  it("keeps auto source-only", () => {
    expect(LANGS[0]).toEqual({ code: "auto", name: "Auto-detect" });
    expect(LANGUAGE_CATALOG.some((entry) => entry.code === "auto")).toBe(false);
  });

  it("preserves scripts and regions", () => {
    expect(canonicalizeLanguageTag("zh_hant")).toBe("zh-Hant");
    expect(canonicalizeLanguageTag("pt-br")).toBe("pt-BR");
    expect(canonicalizeLanguageTag("sr-latn")).toBe("sr-Latn");
  });

  it("maps the legacy zh value to Simplified Chinese", () => {
    document.documentElement.lang = "zh";
    expect(resolveSourceLang("auto")).toBe("zh-CN");
  });
});
