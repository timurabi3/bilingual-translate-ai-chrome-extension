import { LANGUAGE_CATALOG } from "./languageCatalog.generated.js";

const LEGACY_ALIASES = new Map([
  ["zh", "zh-CN"],
  ["zh-Hans", "zh-CN"],
  ["zh-Hant", "zh-TW"],
  ["iw", "he"],
]);

export const LANGS = [
  { code: "auto", name: "Auto-detect" },
  ...LANGUAGE_CATALOG.map(({ code, name }) => ({ code, name })),
];

export function canonicalizeLanguageTag(tag) {
  if (!tag) return null;
  try {
    return new Intl.Locale(String(tag).trim().replaceAll("_", "-")).toString();
  } catch {
    return null;
  }
}

export function normalizeLang(tag) {
  const canonical = canonicalizeLanguageTag(tag);
  return canonical ? (LEGACY_ALIASES.get(canonical) || canonical) : null;
}

export function resolveSourceLang(sourceLang) {
  if (sourceLang && sourceLang !== "auto") return normalizeLang(sourceLang) || sourceLang;
  return normalizeLang(document.documentElement.lang) || "auto";
}
