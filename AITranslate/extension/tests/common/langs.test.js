// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { normalizeLang, resolveSourceLang } from "../../src/common/langs.js";

describe("normalizeLang", () => {
  it("canonicalizes while preserving script and region subtags", () => {
    expect(normalizeLang("zh-CN")).toBe("zh-CN");
    expect(normalizeLang("en_US")).toBe("en-US");
    expect(normalizeLang("DE")).toBe("de");
  });

  it("returns null for empty, missing, or implausible tags", () => {
    expect(normalizeLang("")).toBeNull();
    expect(normalizeLang(null)).toBeNull();
    expect(normalizeLang(undefined)).toBeNull();
    expect(normalizeLang("x-default")).toBeNull();
  });
});

describe("resolveSourceLang", () => {
  beforeEach(() => {
    document.documentElement.lang = "";
  });

  it("passes concrete source languages through unchanged", () => {
    expect(resolveSourceLang("de")).toBe("de");
  });

  it("resolves 'auto' to the page's declared language", () => {
    document.documentElement.lang = "zh-CN";
    expect(resolveSourceLang("auto")).toBe("zh-CN");
  });

  it("treats a falsy source the same as 'auto'", () => {
    document.documentElement.lang = "ja";
    expect(resolveSourceLang(undefined)).toBe("ja");
    expect(resolveSourceLang("")).toBe("ja");
  });

  it("falls back to 'auto' when the page declares nothing usable", () => {
    document.documentElement.lang = "";
    expect(resolveSourceLang("auto")).toBe("auto");
    expect(resolveSourceLang(undefined)).toBe("auto");
  });
});
