import { describe, it, expect, vi, beforeEach } from "vitest";
import { loadSettings, saveSettings, DEFAULT_SETTINGS } from "../../src/background/storage.js";

function fakeBrowser() {
  let store = {};
  return {
    storage: {
      local: {
        get: vi.fn(async (keys) => {
          if (keys == null) return { ...store };
          const out = {};
          for (const k of [].concat(keys)) if (k in store) out[k] = store[k];
          return out;
        }),
        set: vi.fn(async (obj) => { store = { ...store, ...obj }; }),
      },
    },
  };
}

beforeEach(() => { vi.stubGlobal("browser", fakeBrowser()); });

describe("storage", () => {
  it("returns defaults when storage is empty", async () => {
    const s = await loadSettings();
    expect(s.targetLang).toBe(DEFAULT_SETTINGS.targetLang);
    expect(s.displayMode).toBe(DEFAULT_SETTINGS.displayMode);
    expect(s.providers.some((p) => p.adapter === "keyless")).toBe(true);
    expect(s.defaultProviderId).toBeTruthy();
  });

  it("round-trips saved settings", async () => {
    await saveSettings({ targetLang: "fr" });
    const s = await loadSettings();
    expect(s.targetLang).toBe("fr");
    // unspecified fields keep defaults
    expect(s.displayMode).toBe(DEFAULT_SETTINGS.displayMode);
  });

  it("defaults to the on-device provider", () => {
    expect(DEFAULT_SETTINGS.defaultProviderId).toBe("on-device");
    expect(DEFAULT_SETTINGS.providers[0].adapter).toBe("on-device");
  });

  it("adds on-device to pre-1.0 installs without changing their default", async () => {
    const stored = {
      providers: [{ id: "keyless", name: "Free (Google Translate)", adapter: "keyless", enabled: true }],
      defaultProviderId: "keyless",
    };
    await browser.storage.local.set({ settings: stored });
    const out = await loadSettings();
    expect(out.defaultProviderId).toBe("keyless");
    expect(out.providers.some((p) => p.adapter === "on-device")).toBe(true);
  });

  it("migrates a pre-1.1 bilingual install to translation once", async () => {
    await browser.storage.local.set({
      settings: {
        settingsSchemaVersion: 1,
        providers: [{ id: "keyless", name: "Free", adapter: "keyless", enabled: true }],
        defaultProviderId: "keyless",
        displayMode: "bilingual",
      },
    });

    const migrated = await loadSettings();
    expect(migrated.settingsSchemaVersion).toBe(2);
    expect(migrated.displayMode).toBe("translation");
    expect((await browser.storage.local.get("settings")).settings.displayMode).toBe("translation");
  });

  it("preserves a post-migration user choice", async () => {
    await browser.storage.local.set({
      settings: {
        settingsSchemaVersion: 2,
        providers: [{ id: "keyless", name: "Free", adapter: "keyless", enabled: true }],
        defaultProviderId: "keyless",
        displayMode: "bilingual",
      },
    });

    expect((await loadSettings()).displayMode).toBe("bilingual");
  });

  it("removes invalid fallback ids from persisted settings", async () => {
    await browser.storage.local.set({
      settings: {
        settingsSchemaVersion: 2,
        providers: [
          { id: "primary", name: "Primary", adapter: "keyless", enabled: true },
          { id: "fallback", name: "Fallback", adapter: "keyless", enabled: true },
          { id: "disabled", name: "Disabled", adapter: "keyless", enabled: false },
          { id: "on-device", name: "On-device", adapter: "on-device", enabled: false },
        ],
        defaultProviderId: "primary",
        fallbackProviderIds: ["unknown", "primary", "disabled", "fallback", "fallback"],
      },
    });

    await expect(loadSettings()).resolves.toMatchObject({ fallbackProviderIds: ["fallback"] });
    expect((await browser.storage.local.get("settings")).settings.fallbackProviderIds).toEqual(["fallback"]);
  });

  it("normalizes imported settings before saving them", async () => {
    const imported = {
      providers: [
        { id: "primary", name: "Primary", adapter: "keyless", enabled: true },
        { id: "fallback", name: "Fallback", adapter: "keyless", enabled: true },
        { id: "disabled", name: "Disabled", adapter: "keyless", enabled: false },
        { id: "on-device", name: "On-device", adapter: "on-device", enabled: false },
      ],
      defaultProviderId: "primary",
      fallbackProviderIds: ["unknown", "primary", "disabled", "fallback", "fallback"],
    };

    await expect(saveSettings(imported)).resolves.toMatchObject({ fallbackProviderIds: ["fallback"] });
    expect((await browser.storage.local.get("settings")).settings.fallbackProviderIds).toEqual(["fallback"]);
  });
});
