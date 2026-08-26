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
  // Text that lives in attributes rather than in the document body: image alt
  // text, tooltips, and search-box placeholders are read by people and screen
  // readers alike, and stay Chinese unless translated explicitly.
  translateAttributes: ["alt", "title", "aria-label", "placeholder"],
  // Labels inside <text>/<tspan>. SVG paths remain graphics, never DOM text.
  translateSvgText: true,
};

const KEY = "settings";

function normalizeFallbackProviderIds(settings) {
  const candidates = Array.isArray(settings.fallbackProviderIds)
    ? settings.fallbackProviderIds
    : [];
  const enabledProviderIds = new Set(
    settings.providers.filter((provider) => provider?.enabled).map((provider) => provider.id),
  );
  const seen = new Set();

  return candidates.filter((id) => {
    if (typeof id !== "string"
      || id === settings.defaultProviderId
      || !enabledProviderIds.has(id)
      || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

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
  const normalizedFallbackIds = normalizeFallbackProviderIds(settings);
  if (JSON.stringify(settings.fallbackProviderIds) !== JSON.stringify(normalizedFallbackIds)) {
    settings.fallbackProviderIds = normalizedFallbackIds;
    changed = true;
  }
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
  const { settings: next } = migrateSettings({ ...current, ...partial });
  await browser.storage.local.set({ [KEY]: next });
  return next;
}
