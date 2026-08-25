import { PRESETS } from "../presets.js";

export const DEFAULT_SETTINGS = {
  // Seed both free providers: on-device is the default (no network, no key),
  // keyless Google is available as a fallback for unsupported language pairs.
  providers: [
    { ...PRESETS[0], enabled: true },
    { ...PRESETS[1], enabled: true },
  ],
  defaultProviderId: "on-device",
  sourceLang: "auto",
  targetLang: "de",
  displayMode: "translation", // "bilingual" | "original" | "translation"
  autoTranslateDomains: [],
};

const KEY = "settings";

export async function loadSettings() {
  const got = await browser.storage.local.get(KEY);
  const settings = { ...DEFAULT_SETTINGS, ...(got[KEY] || {}) };
  // Migration: make the on-device provider available to pre-1.0 installs
  // without changing which provider they currently use.
  if (!settings.providers.some((p) => p.adapter === "on-device")) {
    settings.providers = [{ ...PRESETS[0], enabled: true }, ...settings.providers];
  }
  return settings;
}

export async function saveSettings(partial) {
  const current = await loadSettings();
  const next = { ...current, ...partial };
  await browser.storage.local.set({ [KEY]: next });
  return next;
}
