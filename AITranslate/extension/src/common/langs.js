export const LANGS = [
  { code: "auto", name: "Auto-detect" },
  { code: "de", name: "Deutsch" },
  { code: "en", name: "English" },
  { code: "zh", name: "中文" },
  { code: "es", name: "Español" },
  { code: "fr", name: "Français" },
  { code: "ja", name: "日本語" },
  { code: "ru", name: "Русский" },
  { code: "ar", name: "العربية" },
];

// Normalizes an HTML/BCP-47 lang tag ("zh-CN", "en_US") to its bare primary
// subtag ("zh", "en"). Returns null for anything empty, malformed, or not a
// plausible ISO 639 subtag — callers keep "auto" in that case. Worst case if
// this is ever wrong is a harmless "unsupported" from Translator.availability(),
// so this is deliberately a loose sanity check, not a full BCP-47 parser.
export function normalizeLang(tag) {
  if (!tag) return null;
  const primary = String(tag).trim().toLowerCase().split(/[-_]/)[0];
  return /^[a-z]{2,3}$/.test(primary) ? primary : null;
}

// Resolves "auto" (or a falsy/missing source, e.g. the empty TRIGGER_TRANSLATE
// payload the Alt+A shortcut sends) to the page's own declared language when
// available. Falls back to "auto" when the page declares nothing usable —
// callers downstream (the on-device adapter, or Task 9's popup prompt) handle
// that case explicitly. Never silently changes a concrete language the caller
// already resolved.
export function resolveSourceLang(sourceLang) {
  if (sourceLang && sourceLang !== "auto") return sourceLang;
  return normalizeLang(document.documentElement.lang) || "auto";
}
