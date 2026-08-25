const DEEPL_CODES = new Set([
  "ar", "bg", "cs", "da", "de", "el", "en", "en-GB", "en-US", "es", "et",
  "fi", "fr", "he", "hu", "id", "it", "ja", "ko", "lt", "lv", "nb", "nl",
  "pl", "pt", "pt-BR", "pt-PT", "ro", "ru", "sk", "sl", "sv", "tr", "uk",
  "vi", "zh", "zh-CN", "zh-TW",
]);

function deepLCode(code) {
  if (!DEEPL_CODES.has(code)) throw new Error(`Language ${code} is not supported by DeepL`);
  if (code === "zh-CN" || code === "zh-TW") return "ZH";
  return code.toUpperCase();
}

export function resolveProviderLanguagePair(provider, sourceLang, targetLang) {
  if (provider.adapter === "on-device") {
    const primary = (code) => code === "auto" ? "auto" : code.split("-")[0].toLowerCase();
    return { sourceLang: primary(sourceLang), targetLang: primary(targetLang) };
  }
  if (provider.adapter === "classic-mt" && provider.variant === "deepl") {
    return {
      sourceLang: sourceLang === "auto" ? "auto" : deepLCode(sourceLang),
      targetLang: deepLCode(targetLang),
    };
  }
  return { sourceLang, targetLang };
}
