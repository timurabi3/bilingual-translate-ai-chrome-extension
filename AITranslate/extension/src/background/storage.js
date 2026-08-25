import { PRESETS } from "../presets.js";

export const SETTINGS_SCHEMA_VERSION = 2;

export const DEFAULT_SETTINGS = {
  settingsSchemaVersion: SETTINGS_SCHEMA_VERSION,
  // Seed both free providers: on-device is the default (no network, no key),
  // keyless Google is available as a fallback for unsupported language pairs.
  providers: [
    { ...PRESETS[0], enabled: true },
    { ...PRESETS[1], enabled: true },
  ],
  defaultProviderId: "on-device",
  fallbackProviderIds: [],
  sourceLang: "auto",
  targetLang: "de",
  displayMode: "translation", // "bilingual" | "original" | "translation"
  autoTranslateDomains: [],
};

const KEY = "settings";

export function migrateSettings(raw = {}) {
  const sourceVersion = Number(raw.settingsSchemaVersion || 0);
  const providers = Array.isArray(raw.providers)
    ? raw.providers.map((provider) => ({ ...provider }))
    : DEFAULT_SETTINGS.providers.map((provider) => ({ ...provider }));
  const settings = { ...DEFAULT_SETTINGS, ...raw, providers };
  let changed = sourceVersion !== SETTINGS_SCHEMA_VERSION;

  if (!settings.providers.some((provider) => provider.adapter === "on-device")) {
    settings.providers.unshift({ ...PRESETS[0], enabled: true });
    changed = true;
  }

  if (sourceVersion < 2) {
    settings.displayMode = "translation";
  }

  settings.settingsSchemaVersion = SETTINGS_SCHEMA_VERSION;
  if (!Array.isArray(settings.fallbackProviderIds)) settings.fallbackProviderIds = [];
  return { settings, changed };
}

export async function loadSettings() {
  const got = await browser.storage.local.get(KEY);
  const { settings, changed } = migrateSettings(got[KEY] || {});
  if (changed) await browser.storage.local.set({ [KEY]: settings });
  return settings;
}

export async function saveSettings(partial) {
  const current = await loadSettings();
  const next = { ...current, ...partial };
  await browser.storage.local.set({ [KEY]: next });
  return next;
}
