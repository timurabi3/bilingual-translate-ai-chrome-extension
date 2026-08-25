# Complete Taobao Translation and Provider Expansion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Bilingual Translate 1.1 with translation-only replacement as the upgrade default, an instantly interactive popup, a provider-aware 194-language catalog, the missing providers from project 44, complete dynamic Taobao DOM coverage, and clean click-to-translate OCR for text inside images and canvas.

**Architecture:** Preserve the existing Manifest V3 content-script → service-worker → adapter pipeline, but replace coarse element completion with exact reversible translation units and a viewport-prioritized scheduler that observes every reachable document/frame/open shadow root. Keep normal text replacement automatic; run OCR only after a user click or an explicit “scan visible graphics” action, then show results in an anchored popover with optional per-image overlays and a compact bounded history/failure panel. Reuse the existing offscreen document for Chrome-only Tesseract.js OCR and keep all executable assets inside the extension package.

**Tech Stack:** Manifest V3, vanilla JavaScript ES modules, esbuild, Vitest + jsdom, Chrome offscreen documents, Tesseract.js 7 + locally bundled Chinese/English trained data, Playwright Core, Chrome for Testing.

---

## Scope and execution order

This is an umbrella plan because the user explicitly requested one master plan. Its phases are independently testable and must be executed in order:

1. Preserve the existing Claude/Codex improvements.
2. Migrate existing installs to Translation mode once.
3. Remove popup cold-open blocking.
4. Add the generated provider-aware language catalog.
5. Expand provider metadata and wire formats.
6. Add resilient per-unit dispatch and explicit fallback configuration.
7. Replace element-level completion with reversible translation units.
8. Cover dynamic DOM, frames, open shadow roots, attributes, and SVG text.
9. Add local OCR and the clean clickable image UI.
10. Prove coverage in deterministic E2E and live Taobao acceptance.
11. Build, package, deploy, reload, and verify v1.1.0.

Do not start a later phase while an earlier phase has failing tests. Do not stage `.baton/` or `HANDOFF.md`. Never print API-key values.
Start every task from the verified worktree root. Each `cd AITranslate/...` block is root-relative; each staging/commit command resolves the repository top level explicitly so it is safe after a test block changes directories.

## Verified starting point

- Worktree: `/Users/timur_Abi/All Codex Ai Projects/41_AITranslate/addon-logo-naming-publish-f3d3b5`
- Branch: `claude/addon-logo-naming-publish-f3d3b5`
- Extension root: `AITranslate/extension`
- Unit baseline: 16 test files, 101 tests passing.
- Built Chrome output: `AITranslate/extension/dist/chrome`
- Registered unpacked-extension path: `/Users/timur_Abi/All Codex Ai Projects/41_AITranslate/chrome-addon-restore-c6ccdb/AITranslate/chrome-dist`
- Existing uncommitted production changes already make `translation` the source-code default and improve inline replacement. They are inputs to Task 1, not disposable experiments.
- The current popup performs two `GET_SETTINGS` requests and can await `Translator.availability()` before initialization finishes.
- The current language catalog contains only eight concrete languages.
- Project 44 contributes Gemini, Kimi, MiniMax, GLM, and custom OpenAI-compatible presets in addition to providers already present here.
- The Taobao audit found 1,802 Han text nodes at T0, 127 visible/segmenter-eligible nodes, 1,675 hidden nodes, 30 attribute-only samples, 132 attribute mutations in ten seconds, and 176 new visible CJK nodes after scrolling. “Eligible” was not proof of backend success or injection.

## Locked product behavior

- Existing pre-1.1 installs switch to Translation once; choices made after migration remain respected.
- Text inside links, buttons, menus, and other controls is replaced without replacing the interactive element.
- Dynamic and lazy content continues translating after the initial pass.
- Image/canvas OCR is user-triggered and visually quiet: a hover/focus control, anchored popover, optional per-image overlay, and optional visible-graphics scan.
- The compact panel exposes progress, retryable failures, unsupported buckets, and recent OCR results without storing image bytes or secrets.
- Fallback providers are never silent. They run only when the user explicitly enables and orders them.
- “100%” means every eligible visible semantic DOM unit has a successful injection, while closed shadow roots, inaccessible browser surfaces, and low-confidence OCR are counted explicitly. For graphics, every eligible visible image/canvas must expose the click control; OCR success is asserted when invoked.

## File responsibility map

| File | Responsibility |
|---|---|
| `src/background/storage.js` | Settings schema, one-time migrations, defaults |
| `src/popup/popupInit.js` | Parallel popup bootstrap and deferred capability work |
| `src/common/languageCatalog.generated.js` | Generated Google-scale language snapshot |
| `src/common/langs.js` | Catalog facade, aliases, BCP-47 normalization |
| `src/common/providerLanguages.js` | Provider-specific language-code resolution |
| `src/presets.js` | Provider metadata copied/adapted from project 44 |
| `src/adapters/openaiCompat.js` | OpenAI-compatible request extras and temperature policy |
| `src/adapters/gemini.js` | Gemini-native batch translation |
| `src/background/resilientTranslate.js` | Retry, batch isolation, explicit fallback chain |
| `src/background/dispatch.js` | Cache and adapter orchestration |
| `src/segment/translationUnits.js` | Exact text/attribute/SVG unit discovery |
| `src/content/unitStore.js` | Exact reversible Original/Bilingual/Translation rendering |
| `src/content/scheduler.js` | Priority queue, dedupe, batching, retries |
| `src/content/rootRegistry.js` | Document/open-shadow-root discovery and observers |
| `src/content/shadowHook.js` | Chrome MAIN-world notification for future open roots |
| `src/content/coverageStore.js` | Bounded page-local status/failure/OCR history |
| `src/ocr/tesseractEngine.js` | Tesseract worker lifecycle and local recognition |
| `src/background/ocrService.js` | Image acquisition, OCR routing, translation routing |
| `src/content/graphicsController.js` | Eligible graphic discovery and click controls |
| `src/content/ocrOverlay.js` | Anchored popover and optional coordinate overlays |
| `src/content/coveragePanel.js` | Compact progress/history/failure panel |
| `e2e/chrome-e2e.mjs` | Deterministic extension E2E |
| `e2e/coverage-audit.mjs` | Runtime success/injection coverage audit |

---

### Task 1: Checkpoint the existing replacement-mode and Taobao-audit work

**Files:**
- Modify only through the existing dirty changes: `AITranslate/extension/src/background/storage.js`, `src/content/content.js`, `src/content/inject.js`, `src/popup/popup.html`, `src/popup/popup.js`, `src/segment/skipRules.js`, their existing tests, `AITranslate/e2e/chrome-e2e.mjs`, screenshots, and `AITranslate/e2e/coverage-audit.mjs`
- Never stage: `.baton/`, `HANDOFF.md`

- [ ] **Step 1: Inspect the exact dirty set and reject unrelated files**

Run from the worktree root:

```bash
git status --short
git diff --check
git diff --stat
```

Expected: only the known extension/E2E files listed above plus `.baton/` and `HANDOFF.md`; `git diff --check` exits 0.

- [ ] **Step 2: Re-run the verified baseline**

```bash
cd AITranslate/extension
npm test -- --reporter=dot
npm run build:chrome
npm run build:safari
cd ../e2e
node --check chrome-e2e.mjs
node --check coverage-audit.mjs
```

Expected: 16 test files and 101 tests pass; both builds print `Built to dist/...`; both dirty E2E scripts pass syntax validation before their checkpoint is committed.

- [ ] **Step 3: Stage only the intended checkpoint**

```bash
git -C "$(git rev-parse --show-toplevel)" add \
  AITranslate/extension/src/background/storage.js \
  AITranslate/extension/src/content/content.js \
  AITranslate/extension/src/content/inject.js \
  AITranslate/extension/src/popup/popup.html \
  AITranslate/extension/src/popup/popup.js \
  AITranslate/extension/src/segment/skipRules.js \
  AITranslate/extension/tests/background/storage.test.js \
  AITranslate/extension/tests/content/inject.test.js \
  AITranslate/extension/tests/segment/skipRules.test.js \
  AITranslate/e2e/chrome-e2e.mjs \
  AITranslate/e2e/coverage-audit.mjs \
  AITranslate/e2e/screenshots/chrome-e2e.png \
  AITranslate/e2e/screenshots/settings.png
git diff --cached --check
```

Expected: the cached diff excludes `.baton/` and `HANDOFF.md` and passes whitespace checks.

- [ ] **Step 4: Commit the preserved work**

```bash
git -C "$(git rev-parse --show-toplevel)" commit -m "fix(content): make translation mode replace original text"
```

Expected: one checkpoint commit; `.baton/` and `HANDOFF.md` remain untracked.

---

### Task 2: Migrate existing installs to Translation mode exactly once

**Files:**
- Modify: `AITranslate/extension/src/background/storage.js`
- Modify: `AITranslate/extension/tests/background/storage.test.js`

- [ ] **Step 1: Add failing migration tests**

Add to `tests/background/storage.test.js`:

```js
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
```

- [ ] **Step 2: Run the focused test and confirm failure**

```bash
cd AITranslate/extension
npx vitest run tests/background/storage.test.js
```

Expected: FAIL because no settings schema or persisted one-time migration exists.

- [ ] **Step 3: Implement a pure migration and persist only changed settings**

Replace the merge/migration portion of `src/background/storage.js` with:

```js
export const SETTINGS_SCHEMA_VERSION = 2;

export const DEFAULT_SETTINGS = {
  settingsSchemaVersion: SETTINGS_SCHEMA_VERSION,
  providers: [
    { ...PRESETS[0], enabled: true },
    { ...PRESETS[1], enabled: true },
  ],
  defaultProviderId: "on-device",
  fallbackProviderIds: [],
  sourceLang: "auto",
  targetLang: "de",
  displayMode: "translation",
  autoTranslateDomains: [],
};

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
```

Keep `saveSettings()` merging through `loadSettings()` so post-migration choices retain `settingsSchemaVersion: 2`.

- [ ] **Step 4: Run storage and full tests**

```bash
npx vitest run tests/background/storage.test.js
npm test -- --reporter=dot
```

Expected: focused and full suites pass.

- [ ] **Step 5: Commit**

```bash
git -C "$(git rev-parse --show-toplevel)" add AITranslate/extension/src/background/storage.js AITranslate/extension/tests/background/storage.test.js
git -C "$(git rev-parse --show-toplevel)" commit -m "feat(settings): migrate existing installs to translation mode"
```

---

### Task 3: Make the popup interactive before capability probing

**Files:**
- Create: `AITranslate/extension/src/popup/popupInit.js`
- Create: `AITranslate/extension/tests/popup/popupInit.test.js`
- Modify: `AITranslate/extension/src/popup/popup.js`
- Modify: `AITranslate/e2e/chrome-e2e.mjs`

- [ ] **Step 1: Write failing bootstrap tests**

Create `tests/popup/popupInit.test.js`:

```js
import { describe, expect, it, vi } from "vitest";
import { loadPopupContext, deferTask } from "../../src/popup/popupInit.js";

describe("popup bootstrap", () => {
  it("starts settings and active-tab reads concurrently", async () => {
    const events = [];
    let releaseSettings;
    const settings = vi.fn(() => {
      events.push("settings:start");
      return new Promise((resolve) => { releaseSettings = () => resolve({ targetLang: "de" }); });
    });
    const tab = vi.fn(async () => {
      events.push("tab:start");
      return { id: 7, url: "https://www.taobao.com/" };
    });

    const pending = loadPopupContext({ getSettings: settings, activeTab: tab });
    await Promise.resolve();
    expect(events).toEqual(["settings:start", "tab:start"]);
    releaseSettings();
    await expect(pending).resolves.toEqual({
      settings: { targetLang: "de" },
      tab: { id: 7, url: "https://www.taobao.com/" },
    });
  });

  it("runs deferred work without rejecting popup initialization", async () => {
    const onError = vi.fn();
    deferTask(async () => { throw new Error("capability probe failed"); }, onError);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onError).toHaveBeenCalledWith(expect.any(Error));
  });
});
```

- [ ] **Step 2: Confirm the tests fail**

```bash
npx vitest run tests/popup/popupInit.test.js
```

Expected: FAIL because `popupInit.js` does not exist.

- [ ] **Step 3: Implement the bootstrap helper**

Create `src/popup/popupInit.js`:

```js
export async function loadPopupContext({ getSettings, activeTab }) {
  const settingsPromise = getSettings();
  const tabPromise = activeTab();
  const [settings, tab] = await Promise.all([settingsPromise, tabPromise]);
  return { settings, tab };
}

export function deferTask(task, onError = () => {}) {
  queueMicrotask(() => {
    Promise.resolve()
      .then(task)
      .catch(onError);
  });
}
```

- [ ] **Step 4: Refactor popup initialization around one settings read**

In `src/popup/popup.js`, import the helper and change the pack-state function so it consumes the already-loaded settings:

```js
import { deferTask, loadPopupContext } from "./popupInit.js";

async function refreshPackState(sourceLang, targetLang, currentSettings) {
  const box = document.getElementById("pack");
  const msg = document.getElementById("pack-msg");
  const btn = document.getElementById("pack-btn");
  const bar = document.getElementById("pack-progress");
  const provider = currentSettings.providers.find(
    (item) => item.id === currentSettings.defaultProviderId,
  );
}
```

Only the settings acquisition changes in this function: delete `const settings = await getSettings()` and replace both uses of `settings` in its provider lookup with `currentSettings`. Leave its existing on-device, auto-source, availability, unsupported, downloadable, progress, and download-button branches byte-for-byte unchanged.

Move `const contextPromise = loadPopupContext({ getSettings, activeTab });` to the first line inside `init()`, before `localise()`, manifest rendering, element lookup, and both `fillLangs()` calls. Replace `const s = await getSettings()` at its current location with the resolution below, then reuse the returned `tab` where the later sequential `activeTab()` call used to be:

```js
const { settings: s, tab } = await contextPromise;
let currentSettings = s;
```

Retain the existing source/target/provider assignments and listener registration in place. Delete the later `const tab = await activeTab()` because `tab` already comes from `loadPopupContext()`.

Change the nested `persist(extra)` to retain the saved snapshot:

```js
async function persist(extra) {
  const response = await browser.runtime.sendMessage({
    type: MSG.SAVE_SETTINGS,
    payload: {
      sourceLang: sourceSel.value,
      targetLang: targetSel.value,
      defaultProviderId: provSel.value,
      ...extra,
    },
  });
  currentSettings = response.settings;
  return currentSettings;
}
```

Change the auto-site handler to read `(currentSettings.autoTranslateDomains || [])` instead of the stale startup variable `s`.

Define the deferred probe before assigning select handlers, then replace the current select handlers and blocking final probe with:

```js
const queuePackRefresh = () => deferTask(
  () => refreshPackState(sourceSel.value, targetSel.value, currentSettings),
  () => { document.getElementById("pack").hidden = true; },
);

queuePackRefresh();
sourceSel.onchange = async () => { await persist(); queuePackRefresh(); };
targetSel.onchange = async () => { await persist(); queuePackRefresh(); };
provSel.onchange = async () => { await persist(); queuePackRefresh(); };
```

Remove the earlier `sourceSel.onchange`, `targetSel.onchange`, and `provSel.onchange` assignments so each change persists once and each capability probe sees the newly saved provider/language snapshot.

- [ ] **Step 5: Assert the popup performs one settings read in E2E**

Add a popup page instrumentation assertion to `AITranslate/e2e/chrome-e2e.mjs` that counts `GET_SETTINGS` messages during one popup load and records the time at which `#translate` gains its click listener. Expected: one `GET_SETTINGS`; controls ready before `Translator.availability()` settles.

- [ ] **Step 6: Run tests and build**

```bash
npm test -- --reporter=dot
npm run build:chrome
```

Expected: all tests pass and the Chrome build succeeds.

- [ ] **Step 7: Commit**

```bash
git -C "$(git rev-parse --show-toplevel)" add AITranslate/extension/src/popup/popupInit.js AITranslate/extension/src/popup/popup.js AITranslate/extension/tests/popup/popupInit.test.js AITranslate/e2e/chrome-e2e.mjs
git -C "$(git rev-parse --show-toplevel)" commit -m "perf(popup): defer capability probing until controls are ready"
```

---

### Task 4: Generate and consume the 194-language provider-aware catalog

**Files:**
- Create: `AITranslate/extension/scripts/update-language-catalog.mjs`
- Create: `AITranslate/extension/src/common/languageCatalog.generated.js`
- Create: `AITranslate/extension/src/common/providerLanguages.js`
- Create: `AITranslate/extension/tests/common/languageCatalog.test.js`
- Create: `AITranslate/extension/tests/common/providerLanguages.test.js`
- Modify: `AITranslate/extension/src/common/langs.js`
- Modify: `AITranslate/extension/src/popup/popup.js`
- Modify: `AITranslate/extension/src/onboarding/welcome.js`
- Modify: `AITranslate/extension/package.json`

- [ ] **Step 1: Add failing catalog contract tests**

Create `tests/common/languageCatalog.test.js`:

```js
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
```

- [ ] **Step 2: Confirm missing-module failure**

```bash
npx vitest run tests/common/languageCatalog.test.js
```

Expected: FAIL because the generated catalog module does not exist.

- [ ] **Step 3: Create the reproducible official-doc generator**

Create `scripts/update-language-catalog.mjs`:

```js
import fs from "node:fs/promises";
import { JSDOM } from "jsdom";

const SOURCE_URL = "https://docs.cloud.google.com/translate/docs/languages";
const outputUrl = new URL("../src/common/languageCatalog.generated.js", import.meta.url);
const response = await fetch(SOURCE_URL);
if (!response.ok) throw new Error(`language catalog: HTTP ${response.status}`);

const html = await response.text();
const document = new JSDOM(html).window.document;
const heading = document.querySelector("#nmt");
if (!heading) throw new Error("language catalog: #nmt section not found");

let table = heading.nextElementSibling;
while (table && table.tagName !== "TABLE") table = table.nextElementSibling;
if (!table) throw new Error("language catalog: NMT table not found");

const entries = [...table.querySelectorAll("tbody tr")].map((row) => {
  const cells = [...row.querySelectorAll("td")];
  return { name: cells[0]?.textContent.trim(), code: cells[1]?.textContent.trim() };
}).filter((entry) => entry.name && entry.code);

if (entries.length < 190) {
  throw new Error(`language catalog: expected at least 190 entries, received ${entries.length}`);
}

const seen = new Set();
for (const entry of entries) {
  if (seen.has(entry.code)) throw new Error(`language catalog: duplicate ${entry.code}`);
  seen.add(entry.code);
}

const sourceUpdated = document.body.textContent
  .match(/Last updated\s+([0-9-]+)/)?.[1] || "unknown";
const output = `// Generated by scripts/update-language-catalog.mjs; do not hand-edit.\n` +
  `export const LANGUAGE_CATALOG_SOURCE = ${JSON.stringify({
    url: SOURCE_URL,
    section: "nmt",
    lastUpdated: sourceUpdated,
  }, null, 2)};\n\n` +
  `export const LANGUAGE_CATALOG = ${JSON.stringify(entries, null, 2)};\n`;

await fs.writeFile(outputUrl, output);
console.log(`wrote ${entries.length} languages to ${outputUrl.pathname}`);
```

Add this script to `package.json`:

```json
"update:languages": "node scripts/update-language-catalog.mjs"
```

- [ ] **Step 4: Generate and inspect the committed snapshot**

```bash
npm run update:languages
node --input-type=module -e 'import("./src/common/languageCatalog.generated.js").then(m => console.log(m.LANGUAGE_CATALOG.length))'
```

Expected on the 2026-08-11 source snapshot: `194`.

- [ ] **Step 5: Implement catalog facade and legacy aliases**

Replace the fixed `LANGS` array in `src/common/langs.js` with:

```js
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
```

- [ ] **Step 6: Add provider-code resolution tests**

Create `tests/common/providerLanguages.test.js`:

```js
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
```

- [ ] **Step 7: Implement explicit provider mapping**

Create `src/common/providerLanguages.js`:

```js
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
```

Chrome/on-device pair support remains a runtime `Translator.availability()` decision after this explicit primary-subtag mapping; the broad catalog must not pretend every pair is downloadable.

- [ ] **Step 8: Populate source/target selectors from the catalog**

Keep `fillLangs()` as the single popup renderer, source includes `auto`, target excludes it. Update onboarding to import the same `LANGS` facade. Preserve unknown imported values by appending a temporary `(custom)` option rather than deleting the stored value.

In both popup and onboarding pack-state functions, resolve the selected pair before every `Translator.availability()` and `Translator.create()` call:

```js
const pair = resolveProviderLanguagePair({ adapter: "on-device" }, sourceLang, targetLang);
const state = await Translator.availability({
  sourceLanguage: pair.sourceLang,
  targetLanguage: pair.targetLang,
});
```

Use the same `pair` in `Translator.create()`. Continue showing the user-facing catalog labels/codes rather than the lowered Chrome primary subtags.

- [ ] **Step 9: Run focused/full tests and both builds**

```bash
npx vitest run tests/common/langs.test.js tests/common/languageCatalog.test.js tests/common/providerLanguages.test.js
npm test -- --reporter=dot
npm run build:chrome
npm run build:safari
```

Expected: all tests pass; both selectors contain at least 194 concrete languages; both builds succeed.

- [ ] **Step 10: Commit**

```bash
git -C "$(git rev-parse --show-toplevel)" add AITranslate/extension/package.json AITranslate/extension/scripts/update-language-catalog.mjs AITranslate/extension/src/common/languageCatalog.generated.js AITranslate/extension/src/common/langs.js AITranslate/extension/src/common/providerLanguages.js AITranslate/extension/src/popup/popup.js AITranslate/extension/src/onboarding/welcome.js AITranslate/extension/tests/common/langs.test.js AITranslate/extension/tests/common/languageCatalog.test.js AITranslate/extension/tests/common/providerLanguages.test.js
git -C "$(git rev-parse --show-toplevel)" commit -m "feat(languages): add provider-aware Google-scale catalog"
```

---

### Task 5: Add OpenAI-compatible project 44 metadata and safe key requirements

**Files:**
- Modify: `AITranslate/extension/src/adapters/types.js`
- Modify: `AITranslate/extension/src/presets.js`
- Modify: `AITranslate/extension/src/settings/settings.js`
- Modify: `AITranslate/extension/src/popup/popup.js`
- Modify: `AITranslate/extension/src/background/dispatch.js`
- Modify: `AITranslate/extension/tests/adapters/types.test.js`
- Modify: `AITranslate/extension/tests/adapters/registry.test.js`
- Modify: `AITranslate/extension/tests/background/dispatch.test.js`

- [ ] **Step 1: Add failing preset/contract assertions**

Extend `tests/adapters/registry.test.js`:

```js
it("includes every missing OpenAI-compatible family from project 44", () => {
  const byId = Object.fromEntries(PRESETS.map((preset) => [preset.id, preset]));
  expect(Object.keys(byId)).toEqual(expect.arrayContaining([
    "openrouter", "openai", "anthropic", "kimi", "minimax", "glm",
    "deepseek", "custom-openai",
  ]));
  expect(byId.kimi.omitTemperature).toBe(true);
  expect(byId.minimax.requestExtras).toEqual({ thinking: { type: "disabled" } });
  expect(byId.glm.requestExtras).toEqual({ thinking: { type: "disabled" } });
  expect(byId["custom-openai"].requiresKey).toBe(false);
});
```

Extend `tests/background/dispatch.test.js`:

```js
it("allows an explicitly keyless local OpenAI-compatible provider", async () => {
  const localSettings = {
    ...settings,
    providers: [{
      id: "local", name: "Local", adapter: "openai-compat", apiKey: "",
      apiUrl: "http://localhost:11434/v1/chat/completions", model: "llama3.1",
      requiresKey: false, enabled: true,
    }],
    defaultProviderId: "local",
  };
  const adapter = { translate: vi.fn(async (blocks) => blocks.map(() => "ok")) };
  const dispatcher = createDispatcher({ getAdapter: () => adapter, getSettings: async () => localSettings });
  await expect(dispatcher.translateBlocks({ blocks: ["x"], sourceLang: "en", targetLang: "de" }))
    .resolves.toEqual(["ok"]);
});
```

- [ ] **Step 2: Confirm the new expectations fail**

```bash
npx vitest run tests/adapters/registry.test.js tests/background/dispatch.test.js
```

Expected: missing provider IDs/metadata and legacy adapter-based key enforcement fail.

- [ ] **Step 3: Extend the documented provider config contract**

Update the JSDoc in `src/adapters/types.js`:

```js
/**
 * @typedef {Object} ProviderConfig
 * @property {string} apiUrl
 * @property {string} apiKey
 * @property {string} model
 * @property {string} [variant]
 * @property {boolean} [requiresKey]
 * @property {boolean} [omitTemperature]
 * @property {Record<string, unknown>} [requestExtras]
 */
```

- [ ] **Step 4: Add the missing provider presets**

Append these exact OpenAI-compatible objects to `src/presets.js` while retaining existing presets. Gemini is added atomically with its adapter in Task 6, so every commit keeps the existing “all presets resolve” test green:

```js
{ id: "kimi", name: "Kimi (Moonshot)", adapter: "openai-compat",
  apiUrl: "https://api.moonshot.ai/v1/chat/completions", apiKey: "",
  model: "kimi-k3", omitTemperature: true, requiresKey: true },
{ id: "minimax", name: "MiniMax", adapter: "openai-compat",
  apiUrl: "https://api.minimax.io/v1/chat/completions", apiKey: "",
  model: "MiniMax-M3", requestExtras: { thinking: { type: "disabled" } },
  requiresKey: true },
{ id: "glm", name: "Zhipu GLM (Z.ai)", adapter: "openai-compat",
  apiUrl: "https://api.z.ai/api/paas/v4/chat/completions", apiKey: "",
  model: "glm-5.1", requestExtras: { thinking: { type: "disabled" } },
  requiresKey: true },
{ id: "custom-openai", name: "Custom (OpenAI-compatible)", adapter: "openai-compat",
  apiUrl: "http://localhost:11434/v1/chat/completions", apiKey: "",
  model: "llama3.1", requiresKey: false },
```

Add `requiresKey: false` to on-device, keyless, and Ollama. Add `requiresKey: true` to hosted providers. Keep API URL/model fields editable.

- [ ] **Step 5: Resolve key requirements from provider metadata**

Replace adapter-only enforcement in `src/background/dispatch.js` with:

```js
const LEGACY_KEY_REQUIRED = new Set(["openai-compat", "anthropic", "classic-mt", "gemini"]);

function providerRequiresKey(provider) {
  if (typeof provider.requiresKey === "boolean") return provider.requiresKey;
  return LEGACY_KEY_REQUIRED.has(provider.adapter);
}

function resolveProvider(settings, providerId, { skipKeyCheck = false } = {}) {
  const id = providerId || settings.defaultProviderId;
  const provider = settings.providers.find((item) => item.id === id) || settings.providers[0];
  if (!provider) throw new Error("No translation provider configured.");
  if (!skipKeyCheck && providerRequiresKey(provider) && !provider.apiKey) {
    throw new Error(`API key missing for provider "${provider.name}". Set it in Settings.`);
  }
  return provider;
}
```

- [ ] **Step 6: Expose the new OpenAI-compatible model families in Settings**

Add Kimi, MiniMax, and GLM model IDs to the existing `openai-compat` suggestion list. Keep `requestExtras` and `omitTemperature` preset-controlled; do not expose arbitrary JSON fields.

- [ ] **Step 7: Show unconfigured presets without making them selectable failures**

When building the popup provider select, add a disabled optgroup after enabled configured providers:

```js
const configuredPresetIds = new Set(s.providers.map((provider) => provider.presetId || provider.id));
const configureGroup = document.createElement("optgroup");
configureGroup.label = "Configure in Settings";
for (const preset of PRESETS.filter((item) => !configuredPresetIds.has(item.id))) {
  const option = document.createElement("option");
  option.disabled = true;
  option.textContent = `${preset.name} — add in Settings`;
  configureGroup.appendChild(option);
}
if (configureGroup.children.length) provSel.appendChild(configureGroup);
```

Import `PRESETS` in the popup. Configured enabled providers remain the only selectable services.

- [ ] **Step 8: Run tests and commit**

```bash
npm test -- --reporter=dot
git -C "$(git rev-parse --show-toplevel)" add AITranslate/extension/src/adapters/types.js AITranslate/extension/src/presets.js AITranslate/extension/src/settings/settings.js AITranslate/extension/src/popup/popup.js AITranslate/extension/src/background/dispatch.js AITranslate/extension/tests/adapters/types.test.js AITranslate/extension/tests/adapters/registry.test.js AITranslate/extension/tests/background/dispatch.test.js
git -C "$(git rev-parse --show-toplevel)" commit -m "feat(provider): add project 44 provider presets"
```

Expected: all tests pass and settings offers Kimi, MiniMax, GLM, and custom OpenAI-compatible configuration; Task 6 adds Gemini with its native adapter.

---

### Task 6: Support model-specific OpenAI-compatible requests and Gemini-native translation

**Files:**
- Modify: `AITranslate/extension/src/adapters/openaiCompat.js`
- Create: `AITranslate/extension/src/adapters/gemini.js`
- Modify: `AITranslate/extension/src/adapters/registry.js`
- Modify: `AITranslate/extension/src/presets.js`
- Modify: `AITranslate/extension/src/settings/settings.js`
- Modify: `AITranslate/extension/tests/adapters/openaiCompat.test.js`
- Create: `AITranslate/extension/tests/adapters/gemini.test.js`
- Modify: `AITranslate/extension/tests/adapters/registry.test.js`

- [ ] **Step 1: Add failing OpenAI-compatible request-body tests**

Add to `tests/adapters/openaiCompat.test.js`:

```js
it("omits temperature and merges provider request extras last", async () => {
  const fetchMock = vi.fn().mockResolvedValue(chatResponse("1. Hallo"));
  vi.stubGlobal("fetch", fetchMock);
  await openaiCompatAdapter.translate(["Hello"], "en", "de", {
    ...CONFIG,
    omitTemperature: true,
    requestExtras: { thinking: { type: "disabled" } },
  });
  const body = JSON.parse(fetchMock.mock.calls[0][1].body);
  expect(body.temperature).toBeUndefined();
  expect(body.thinking).toEqual({ type: "disabled" });
});

it("keeps temperature zero for existing presets", async () => {
  const fetchMock = vi.fn().mockResolvedValue(chatResponse("1. Hallo"));
  vi.stubGlobal("fetch", fetchMock);
  await openaiCompatAdapter.translate(["Hello"], "en", "de", CONFIG);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).temperature).toBe(0);
});

it("removes numbering from one-item fallback replies", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(chatResponse("wrong count"))
    .mockResolvedValueOnce(chatResponse("1. Hallo"))
    .mockResolvedValueOnce(chatResponse("1. Welt"));
  vi.stubGlobal("fetch", fetchMock);
  await expect(openaiCompatAdapter.translate(["Hello", "World"], "en", "de", CONFIG))
    .resolves.toEqual(["Hallo", "Welt"]);
});
```

- [ ] **Step 2: Confirm the request-body test fails**

```bash
npx vitest run tests/adapters/openaiCompat.test.js
```

Expected: `temperature` is still present for `omitTemperature` and `thinking` is absent.

- [ ] **Step 3: Build the request body from config**

In `src/adapters/openaiCompat.js`:

```js
const body = {
  model: config.model,
  messages: [
    { role: "system", content: content.system },
    { role: "user", content: content.user },
  ],
  ...(config.omitTemperature ? {} : { temperature: 0 }),
  ...(config.requestExtras || {}),
};
```

Pass `JSON.stringify(body)` to `fetch`. Retain the 30-second timeout, HTTP labels, numbered batch parsing, and one-block fallback.

In the existing one-block fallback, send `buildNumberedPrompt([block])`, parse the reply with `parseNumberedResponse(reply, 1)`, and use `parsed?.[0] ?? reply.trim()`. This prevents a provider that follows the system prompt literally from leaking a `1.` prefix into the page.

- [ ] **Step 4: Write the failing Gemini adapter tests**

Create `tests/adapters/gemini.test.js`:

```js
import { afterEach, describe, expect, it, vi } from "vitest";
import { geminiAdapter } from "../../src/adapters/gemini.js";

afterEach(() => vi.restoreAllMocks());

const config = {
  apiUrl: "https://generativelanguage.googleapis.com/v1beta",
  apiKey: "test-key",
  model: "gemini-3.5-flash",
};

function response(text) {
  return {
    ok: true,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
  };
}

it("uses Gemini's native URL, header, and message shape", async () => {
  const fetchMock = vi.fn().mockResolvedValue(response("1. Hallo\n2. Welt"));
  vi.stubGlobal("fetch", fetchMock);
  await expect(geminiAdapter.translate(["Hello", "World"], "en", "de", config))
    .resolves.toEqual(["Hallo", "Welt"]);
  expect(fetchMock.mock.calls[0][0]).toBe(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent",
  );
  expect(fetchMock.mock.calls[0][1].headers["x-goog-api-key"]).toBe("test-key");
  const body = JSON.parse(fetchMock.mock.calls[0][1].body);
  expect(body.systemInstruction.parts[0].text).toMatch(/translation engine/i);
  expect(body.contents[0]).toMatchObject({ role: "user" });
});

it("falls back per block when Gemini returns the wrong count", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(response("1. Hallo"))
    .mockResolvedValueOnce(response("Hallo"))
    .mockResolvedValueOnce(response("Welt"));
  vi.stubGlobal("fetch", fetchMock);
  await expect(geminiAdapter.translate(["Hello", "World"], "en", "de", config))
    .resolves.toEqual(["Hallo", "Welt"]);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it("labels HTTP failures", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 429 }));
  await expect(geminiAdapter.translate(["x"], "en", "de", config)).rejects.toThrow(/gemini: HTTP 429/);
});
```

- [ ] **Step 5: Implement the Gemini adapter**

Create `src/adapters/gemini.js`:

```js
import { buildNumberedPrompt, parseNumberedResponse } from "./types.js";

const FETCH_TIMEOUT_MS = 30000;

function systemPrompt(sourceLang, targetLang) {
  const from = sourceLang && sourceLang !== "auto" ? `from ${sourceLang} ` : "";
  return `You are a translation engine. Translate the numbered list ${from}into ${targetLang}. ` +
    "Return ONLY the same numbered list with translations, same count, same order.";
}

async function call(system, user, config) {
  const base = config.apiUrl.replace(/\/$/, "");
  const url = `${base}/models/${encodeURIComponent(config.model)}:generateContent`;
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": config.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature: 0 },
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw new Error(`gemini: timed out after ${FETCH_TIMEOUT_MS / 1000}s`);
    }
    throw error;
  }
  if (!response.ok) throw new Error(`gemini: HTTP ${response.status}`);
  const data = await response.json();
  return (data.candidates?.[0]?.content?.parts || []).map((part) => part.text || "").join("");
}

export const geminiAdapter = {
  id: "gemini",
  async translate(blocks, sourceLang, targetLang, config) {
    const system = systemPrompt(sourceLang, targetLang);
    const reply = await call(system, buildNumberedPrompt(blocks), config);
    const parsed = parseNumberedResponse(reply, blocks.length);
    if (parsed) return parsed;
    const output = [];
    for (const block of blocks) {
      const single = await call(system, buildNumberedPrompt([block]), config);
      output.push(parseNumberedResponse(single, 1)?.[0] ?? single.trim());
    }
    return output;
  },
};
```

- [ ] **Step 6: Register Gemini, add its preset/settings metadata, and run the matrix**

Add `geminiAdapter` to `src/adapters/registry.js`. Add this preset to `src/presets.js`:

```js
{ id: "gemini", name: "Google Gemini", adapter: "gemini",
  apiUrl: "https://generativelanguage.googleapis.com/v1beta", apiKey: "",
  model: "gemini-3.5-flash", requiresKey: true },
```

Add the `gemini` adapter label/template/model suggestion from Task 5’s settings conventions, and extend the registry test to assert `PRESETS.find((item) => item.id === "gemini").adapter === "gemini"`. Then run:

```bash
npx vitest run tests/adapters/openaiCompat.test.js tests/adapters/gemini.test.js tests/adapters/registry.test.js
npm test -- --reporter=dot
npm run build:chrome
npm run build:safari
```

Expected: all adapter tests, full tests, and both builds pass.

- [ ] **Step 7: Commit**

```bash
git -C "$(git rev-parse --show-toplevel)" add AITranslate/extension/src/adapters/openaiCompat.js AITranslate/extension/src/adapters/gemini.js AITranslate/extension/src/adapters/registry.js AITranslate/extension/src/presets.js AITranslate/extension/src/settings/settings.js AITranslate/extension/tests/adapters/openaiCompat.test.js AITranslate/extension/tests/adapters/gemini.test.js AITranslate/extension/tests/adapters/registry.test.js
git -C "$(git rev-parse --show-toplevel)" commit -m "feat(provider): add Gemini and model-specific request options"
```

---

### Task 7: Add resilient per-unit dispatch, correct caching, and explicit fallbacks

**Files:**
- Create: `AITranslate/extension/src/background/resilientTranslate.js`
- Create: `AITranslate/extension/tests/background/resilientTranslate.test.js`
- Modify: `AITranslate/extension/src/background/dispatch.js`
- Modify: `AITranslate/extension/src/adapters/keyless.js`
- Modify: `AITranslate/extension/tests/adapters/keyless.test.js`
- Modify: `AITranslate/extension/src/background/worker.js`
- Modify: `AITranslate/extension/src/common/messages.js`
- Modify: `AITranslate/extension/src/settings/settings.js`
- Modify: `AITranslate/extension/tests/background/dispatch.test.js`

- [ ] **Step 1: Define failing isolation/retry tests**

Create `tests/background/resilientTranslate.test.js`:

```js
import { describe, expect, it, vi } from "vitest";
import { translateWithIsolation } from "../../src/background/resilientTranslate.js";

describe("translateWithIsolation", () => {
  it("isolates one bad item without losing successful neighbors", async () => {
    const call = vi.fn(async (texts) => {
      if (texts.includes("bad")) throw new Error("HTTP 400");
      return texts.map((text) => `${text}:de`);
    });
    await expect(translateWithIsolation(["one", "bad", "two"], call, { delays: [] }))
      .resolves.toEqual([
        { ok: true, text: "one:de" },
        { ok: false, error: "HTTP 400" },
        { ok: true, text: "two:de" },
      ]);
  });

  it("retries a transient batch before splitting", async () => {
    const call = vi.fn()
      .mockRejectedValueOnce(new Error("HTTP 429"))
      .mockResolvedValueOnce(["ok"]);
    await expect(translateWithIsolation(["x"], call, { delays: [0] }))
      .resolves.toEqual([{ ok: true, text: "ok" }]);
    expect(call).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 2: Confirm missing-module failure**

```bash
npx vitest run tests/background/resilientTranslate.test.js
```

Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement retry and recursive batch isolation**

Create `src/background/resilientTranslate.js`:

```js
const transient = (error) => /HTTP (408|425|429|5\d\d)|timed out|network|fetch failed/i
  .test(String(error?.message || error));

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function callWithRetry(texts, call, delays) {
  let lastError;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    try {
      return await call(texts);
    } catch (error) {
      lastError = error;
      if (!transient(error) || attempt === delays.length) throw error;
      await wait(delays[attempt]);
    }
  }
  throw lastError;
}

export async function translateWithIsolation(texts, call, { delays = [250, 750] } = {}) {
  if (texts.length === 0) return [];
  try {
    const translated = await callWithRetry(texts, call, delays);
    if (!Array.isArray(translated) || translated.length !== texts.length) {
      throw new Error(`translation count mismatch: expected ${texts.length}`);
    }
    return translated.map((text) => ({ ok: true, text }));
  } catch (error) {
    if (texts.length === 1) return [{ ok: false, error: String(error?.message || error) }];
    const middle = Math.ceil(texts.length / 2);
    const [left, right] = await Promise.all([
      translateWithIsolation(texts.slice(0, middle), call, { delays: [] }),
      translateWithIsolation(texts.slice(middle), call, { delays: [] }),
    ]);
    return [...left, ...right];
  }
}
```

- [ ] **Step 4: Add structured translation and provider-chain tests**

Extend `tests/background/dispatch.test.js` with:

```js
it("includes source language in the cache key", async () => {
  const adapter = { translate: vi.fn(async ([text], source) => [`${source}:${text}`]) };
  const dispatcher = createDispatcher({ getAdapter: () => adapter, getSettings: async () => settings });
  await dispatcher.translateBlocks({ blocks: ["gift"], sourceLang: "en", targetLang: "de" });
  await dispatcher.translateBlocks({ blocks: ["gift"], sourceLang: "fr", targetLang: "de" });
  expect(adapter.translate).toHaveBeenCalledTimes(2);
});

it("uses only explicitly configured fallbacks", async () => {
  const fallbackSettings = {
    ...settings,
    providers: [
      { id: "primary", name: "Primary", adapter: "primary", enabled: true, requiresKey: false },
      { id: "fallback", name: "Fallback", adapter: "fallback", enabled: true, requiresKey: false },
    ],
    defaultProviderId: "primary",
    fallbackProviderIds: ["fallback"],
  };
  const adapters = {
    primary: { translate: vi.fn(async () => { throw new Error("HTTP 503"); }) },
    fallback: { translate: vi.fn(async (blocks) => blocks.map(() => "gerettet")) },
  };
  const dispatcher = createDispatcher({ getAdapter: (id) => adapters[id], getSettings: async () => fallbackSettings });
  await expect(dispatcher.translateUnits({
    units: [{ id: "u1", text: "saved" }], sourceLang: "en", targetLang: "de",
  })).resolves.toEqual([{ id: "u1", ok: true, text: "gerettet", providerId: "fallback" }]);
});

it("skips a provider with an unsupported language pair and continues its explicit chain", async () => {
  const fallbackSettings = {
    ...settings,
    providers: [
      { id: "deepl", name: "DeepL", adapter: "classic-mt", variant: "deepl", enabled: true,
        requiresKey: false },
      { id: "fallback", name: "Fallback", adapter: "openai-compat", enabled: true,
        requiresKey: false },
    ],
    defaultProviderId: "deepl",
    fallbackProviderIds: ["fallback"],
  };
  const fallback = { translate: vi.fn(async (blocks) => blocks.map(() => "salvado")) };
  const dispatcher = createDispatcher({
    getAdapter: (id) => id === "openai-compat" ? fallback : { translate: vi.fn() },
    getSettings: async () => fallbackSettings,
  });
  await expect(dispatcher.translateUnits({
    units: [{ id: "u1", text: "saved" }], sourceLang: "yua", targetLang: "de",
  })).resolves.toEqual([{ id: "u1", ok: true, text: "salvado", providerId: "fallback" }]);
});

it("uses an explicit fallback when the default provider is missing its key", async () => {
  const fallbackSettings = {
    ...settings,
    providers: [
      { id: "hosted", name: "Hosted", adapter: "openai-compat", enabled: true,
        requiresKey: true, apiKey: "" },
      { id: "local", name: "Local", adapter: "openai-compat", enabled: true,
        requiresKey: false },
    ],
    defaultProviderId: "hosted",
    fallbackProviderIds: ["local"],
  };
  const adapter = { translate: vi.fn(async () => ["lokal"]) };
  const dispatcher = createDispatcher({ getAdapter: () => adapter, getSettings: async () => fallbackSettings });
  await expect(dispatcher.translateUnits({
    units: [{ id: "u1", text: "local" }], sourceLang: "en", targetLang: "de",
  })).resolves.toEqual([{ id: "u1", ok: true, text: "lokal", providerId: "local" }]);
  expect(adapter.translate).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 5: Extend the dispatcher without breaking legacy callers**

Inside `createDispatcher()`:

```js
const ckey = (provider, source, target, text) => `${provider.id}|${source}|${target}|${text}`;

async function translateUnits({ units, sourceLang, targetLang, providerId }) {
  const settings = await getSettings();
  const source = sourceLang || settings.sourceLang || "auto";
  const target = targetLang || settings.targetLang;
  const primary = resolveProvider(settings, providerId, { skipKeyCheck: true });
  const fallbackIds = providerId ? [] : (settings.fallbackProviderIds || []);
  const chain = [primary, ...fallbackIds
    .map((id) => settings.providers.find((provider) => provider.id === id))
    .filter((provider) => provider?.enabled && provider.id !== primary.id)];
  const results = units.map((unit) => ({ id: unit.id, ok: false, error: "not attempted" }));

  for (const provider of chain) {
    let pair;
    try {
      pair = resolveProviderLanguagePair(provider, source, target);
    } catch (error) {
      results.forEach((result, index) => {
        if (!result.ok) results[index] = {
          id: units[index].id, ok: false,
          error: String(error?.message || error), providerId: provider.id,
        };
      });
      continue;
    }
    for (let index = 0; index < results.length; index += 1) {
      if (results[index].ok) continue;
      const cached = cache.get(ckey(provider, pair.sourceLang, pair.targetLang, units[index].text));
      if (cached !== undefined) {
        results[index] = { id: units[index].id, ok: true, text: cached, providerId: provider.id };
      }
    }
    const pending = results.map((result, index) => result.ok ? null : index)
      .filter((index) => index !== null);
    if (pending.length === 0) break;
    if (providerRequiresKey(provider) && !provider.apiKey) {
      results.forEach((result, index) => {
        if (!result.ok) results[index] = {
          id: units[index].id, ok: false,
          error: `API key missing for provider "${provider.name}"`, providerId: provider.id,
        };
      });
      continue;
    }
    const adapter = getAdapter(provider.adapter);
    const texts = pending.map((index) => units[index].text);
    const isolated = await translateWithIsolation(
      texts,
      (batch) => adapter.translate(batch, pair.sourceLang, pair.targetLang, provider),
    );
    isolated.forEach((item, offset) => {
      const index = pending[offset];
      if (item.ok) {
        cacheSet(cache, ckey(provider, pair.sourceLang, pair.targetLang, units[index].text), item.text);
        results[index] = { id: units[index].id, ok: true, text: item.text, providerId: provider.id };
      } else {
        results[index] = { id: units[index].id, ok: false, error: item.error, providerId: provider.id };
      }
    });
  }
  return results;
}
```

Import `resolveProviderLanguagePair` from `common/providerLanguages.js` and `translateWithIsolation` from `resilientTranslate.js`. In legacy `translateBlocks()`, resolve `const pair = resolveProviderLanguagePair(provider, src, tgt)`, use `pair.sourceLang`/`pair.targetLang` in both cache keys and `adapter.translate()`, and keep its `Promise<string[]>` response shape. Export `translateUnits` beside it.

- [ ] **Step 6: Remove keyless provider serialization without creating a request flood**

Add this helper to `src/adapters/keyless.js` and use it instead of the current `for ... await` loop:

```js
async function mapConcurrent(items, limit, mapper) {
  const output = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      output[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return output;
}

export const keylessAdapter = {
  id: "keyless",
  translate(blocks, sourceLang, targetLang) {
    return mapConcurrent(blocks, 4, (block) => translateOne(block, sourceLang, targetLang));
  },
};
```

Add a test with five deferred fetch promises. Assert exactly four fetches start before the first settles, the fifth starts after one settles, and returned translations keep input order.

- [ ] **Step 7: Add message routing and explicit fallback controls**

Add to `src/common/messages.js`:

```js
TRANSLATE_UNITS: "TRANSLATE_UNITS",
```

Handle it in `worker.js` by returning `{ok: true, results}`. In Settings, add a “Use as fallback” checkbox per non-default enabled provider. The checkbox adds/removes the provider ID from `settings.fallbackProviderIds`; display its order and supply up/down buttons that reorder only that array.

- [ ] **Step 8: Run and commit**

```bash
npx vitest run tests/background/resilientTranslate.test.js tests/background/dispatch.test.js tests/adapters/keyless.test.js
npm test -- --reporter=dot
git -C "$(git rev-parse --show-toplevel)" add AITranslate/extension/src/background/resilientTranslate.js AITranslate/extension/src/background/dispatch.js AITranslate/extension/src/background/worker.js AITranslate/extension/src/adapters/keyless.js AITranslate/extension/src/common/messages.js AITranslate/extension/src/settings/settings.js AITranslate/extension/tests/background/resilientTranslate.test.js AITranslate/extension/tests/background/dispatch.test.js AITranslate/extension/tests/adapters/keyless.test.js
git -C "$(git rev-parse --show-toplevel)" commit -m "feat(dispatch): isolate failures and support explicit fallbacks"
```

Expected: one failing unit no longer prevents successful neighbors from being returned.

---

### Task 8: Introduce exact reversible translation units

**Files:**
- Create: `AITranslate/extension/src/segment/translationUnits.js`
- Create: `AITranslate/extension/src/content/unitStore.js`
- Create: `AITranslate/extension/tests/segment/translationUnits.test.js`
- Create: `AITranslate/extension/tests/content/unitStore.test.js`
- Modify: `AITranslate/extension/src/segment/segmenter.js`
- Modify: `AITranslate/extension/src/segment/skipRules.js`
- Modify: `AITranslate/extension/src/content/content.css`
- Modify: `AITranslate/extension/tests/segment/segmenter.test.js`
- Modify: `AITranslate/extension/tests/segment/skipRules.test.js`

- [ ] **Step 1: Write failing exact-unit tests**

Create `tests/segment/translationUnits.test.js`:

```js
// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { collectTranslationUnits } from "../../src/segment/translationUnits.js";

describe("collectTranslationUnits", () => {
  it("returns exact text nodes inside clickable controls", () => {
    document.body.innerHTML = `<a id="buy" href="/buy">立即 <b>购买</b></a>`;
    const units = collectTranslationUnits(document.body);
    expect(units.map((unit) => unit.text)).toEqual(["立即", "购买"]);
    expect(units.every((unit) => unit.anchor.closest("a")?.id === "buy")).toBe(true);
  });

  it("does not duplicate nested text", () => {
    document.body.innerHTML = `<div><span>电脑</span><span>配件</span></div>`;
    expect(collectTranslationUnits(document.body).map((unit) => unit.text))
      .toEqual(["电脑", "配件"]);
  });

  it("records hidden units without marking them eligible yet", () => {
    document.body.innerHTML = `<div style="display:none">足迹</div>`;
    const [unit] = collectTranslationUnits(document.body, { includeHidden: true });
    expect(unit).toMatchObject({ text: "足迹", visible: false, kind: "dom-text" });
  });
});
```

- [ ] **Step 2: Write failing reversible-render tests**

Create `tests/content/unitStore.test.js`:

```js
// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createUnitStore } from "../../src/content/unitStore.js";

it("replaces text inside a link without replacing the link", () => {
  document.body.innerHTML = `<a id="buy" href="/buy">立即购买</a>`;
  const link = document.querySelector("#buy");
  const node = link.firstChild;
  const store = createUnitStore(document);
  store.register({ id: "u1", kind: "dom-text", node, anchor: link, text: "立即购买" });
  store.setTranslation("u1", "Jetzt kaufen");
  store.setMode("translation");
  expect(document.querySelector("#buy")).toBe(link);
  expect(link.textContent).toBe("Jetzt kaufen");
  expect(link.getAttribute("href")).toBe("/buy");
});

it("restores exact whitespace and supports bilingual mode without another translation", () => {
  document.body.innerHTML = `<button>  登录  </button>`;
  const node = document.querySelector("button").firstChild;
  const store = createUnitStore(document);
  store.register({ id: "u1", kind: "dom-text", node, anchor: node.parentElement, text: "登录" });
  store.setTranslation("u1", "Anmelden");
  store.setMode("translation");
  store.setMode("original");
  expect(node.nodeValue).toBe("  登录  ");
  store.setMode("bilingual");
  expect(document.querySelector("button").textContent).toContain("Anmelden");
});

it("replaces a stored source after a page-owned character-data update", () => {
  document.body.innerHTML = `<span>旧文本</span>`;
  const node = document.querySelector("span").firstChild;
  const store = createUnitStore(document);
  store.register({ id: "u1", kind: "dom-text", node, anchor: node.parentElement, text: "旧文本" });
  store.setTranslation("u1", "Alter Text");
  node.nodeValue = "新文本";
  store.replaceSource({ id: "u1", kind: "dom-text", node, anchor: node.parentElement, text: "新文本" });
  expect(store.get("u1")).toMatchObject({ original: "新文本", translation: null, lastRendered: "新文本" });
});
```

- [ ] **Step 3: Confirm both modules are missing**

```bash
npx vitest run tests/segment/translationUnits.test.js tests/content/unitStore.test.js
```

Expected: FAIL on missing modules.

- [ ] **Step 4: Implement exact text-unit collection**

Create `src/segment/translationUnits.js`:

```js
import { isPriceOrSymbolOnly, shouldSkip } from "./skipRules.js";

const MAX_LENGTH = 5000;
const ids = new WeakMap();
let nextId = 1;

function idFor(node) {
  if (!ids.has(node)) ids.set(node, `text-${nextId++}`);
  return ids.get(node);
}

function visible(element) {
  for (let current = element; current; current = current.parentElement) {
    const style = getComputedStyle(current);
    if (style.display === "none" || style.visibility === "hidden") return false;
    if (current.hidden || current.getAttribute("aria-hidden") === "true") return false;
  }
  return true;
}

function skippedByAncestor(node, root, ignoreVisibility) {
  for (let element = node.parentElement; element && element !== root; element = element.parentElement) {
    if (shouldSkip(element, { ignoreVisibility })) return true;
  }
  return false;
}

export function collectTranslationUnits(root, { includeHidden = false } = {}) {
  const document = root.ownerDocument || root;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const units = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const raw = node.nodeValue || "";
    const text = raw.replace(/\s+/g, " ").trim();
    const anchor = node.parentElement;
    if (!anchor || skippedByAncestor(node, root, includeHidden)) continue;
    if (!text || text.length > MAX_LENGTH || isPriceOrSymbolOnly(text)) continue;
    const isVisible = visible(anchor);
    if (!includeHidden && !isVisible) continue;
    units.push({
      id: idFor(node), kind: "dom-text", node, anchor, text,
      visible: isVisible, source: anchor.getRootNode() instanceof ShadowRoot ? "shadow-dom" : "light-dom",
    });
  }
  return units;
}
```

Change `shouldSkip()` in `skipRules.js` to accept `{ignoreVisibility = false}`. Semantic exclusions (`SCRIPT`, `STYLE`, editable, form controls, `[data-xlate]`, and `[data-xlate-ui]`) always return true; `display:none`/`visibility:hidden` return true only when `ignoreVisibility` is false. This lets `includeHidden:true` record hidden units for later visibility scheduling without translating them immediately. Permit SVG `<text>`/`<tspan>` in Task 11 while retaining the SVG-container/path exclusion.

- [ ] **Step 5: Implement exact reversible rendering**

Create `src/content/unitStore.js`:

```js
const trimParts = (value) => ({
  leading: value.match(/^\s*/)?.[0] || "",
  trailing: value.match(/\s*$/)?.[0] || "",
});

export function createUnitStore(document) {
  const records = new Map();
  const byNode = new WeakMap();
  let mode = "translation";

  function render(record) {
    const { leading, trailing } = trimParts(record.original);
    record.bilingualNode?.remove();
    record.bilingualNode = null;
    if (!record.translation || mode === "original") {
      record.node.nodeValue = record.original;
      record.lastRendered = record.original;
      return;
    }
    if (mode === "translation") {
      record.node.nodeValue = `${leading}${record.translation}${trailing}`;
      record.lastRendered = record.node.nodeValue;
      return;
    }
    record.node.nodeValue = record.original;
    record.lastRendered = record.original;
    const span = document.createElement("span");
    span.dataset.xlate = "1";
    span.className = "xlate-translation xlate-inline";
    span.textContent = record.translation;
    record.node.parentNode?.insertBefore(span, record.node.nextSibling);
    record.bilingualNode = span;
  }

  return {
    register(unit) {
      if (!records.has(unit.id)) records.set(unit.id, {
        ...unit, original: unit.node.nodeValue, translation: null, bilingualNode: null,
        lastRendered: unit.node.nodeValue,
      });
      const record = records.get(unit.id);
      byNode.set(unit.node, record);
      return record;
    },
    replaceSource(unit) {
      const record = records.get(unit.id);
      if (!record) {
        const created = {
          ...unit, original: unit.node.nodeValue, translation: null, bilingualNode: null,
          lastRendered: unit.node.nodeValue,
        };
        records.set(unit.id, created);
        byNode.set(unit.node, created);
        return created;
      }
      record.bilingualNode?.remove();
      Object.assign(record, unit, {
        original: unit.node.nodeValue,
        translation: null,
        bilingualNode: null,
        lastRendered: unit.node.nodeValue,
      });
      byNode.set(unit.node, record);
      return record;
    },
    setTranslation(id, translation) {
      const record = records.get(id);
      if (!record) throw new Error(`unknown translation unit: ${id}`);
      record.translation = translation;
      render(record);
    },
    setMode(nextMode) {
      mode = nextMode;
      for (const record of records.values()) render(record);
    },
    remove(id) {
      const record = records.get(id);
      if (!record) return;
      record.bilingualNode?.remove();
      if (record.node.isConnected) record.node.nodeValue = record.original;
      records.delete(id);
    },
    get(id) { return records.get(id); },
    isInternalTextValue(node) {
      const record = byNode.get(node);
      return !!record && node.nodeValue === record.lastRendered;
    },
    values() { return [...records.values()]; },
  };
}
```

- [ ] **Step 6: Keep the legacy segmenter as a compatibility facade**

Have `collectBlocks(root)` delegate to `collectTranslationUnits(root)` and return `{el: unit.anchor, text: unit.text, unit}` during the scheduler migration. Remove that compatibility path in Task 9 after `content.js` uses units directly.

- [ ] **Step 7: Run focused/full tests and commit**

```bash
npx vitest run tests/segment tests/content/unitStore.test.js
npm test -- --reporter=dot
git -C "$(git rev-parse --show-toplevel)" add AITranslate/extension/src/segment/translationUnits.js AITranslate/extension/src/segment/segmenter.js AITranslate/extension/src/segment/skipRules.js AITranslate/extension/src/content/unitStore.js AITranslate/extension/src/content/content.css AITranslate/extension/tests/segment/translationUnits.test.js AITranslate/extension/tests/segment/segmenter.test.js AITranslate/extension/tests/segment/skipRules.test.js AITranslate/extension/tests/content/unitStore.test.js
git -C "$(git rev-parse --show-toplevel)" commit -m "feat(content): model translations as exact reversible units"
```

---

### Task 9: Add measurable coverage state and the viewport-prioritized scheduler

**Files:**
- Create: `AITranslate/extension/src/content/coverageStore.js`
- Create: `AITranslate/extension/src/content/scheduler.js`
- Create: `AITranslate/extension/tests/content/coverageStore.test.js`
- Create: `AITranslate/extension/tests/content/scheduler.test.js`
- Modify: `AITranslate/extension/src/content/content.js`
- Modify: `AITranslate/extension/src/common/messages.js`
- Modify: `AITranslate/extension/src/background/worker.js`

- [ ] **Step 1: Write failing coverage-store tests**

Create `tests/content/coverageStore.test.js`:

```js
import { describe, expect, it } from "vitest";
import { createCoverageStore } from "../../src/content/coverageStore.js";

describe("coverage store", () => {
  it("distinguishes eligibility, translation, injection, failure, and unsupported", () => {
    const store = createCoverageStore({ historyLimit: 2 });
    store.discover("u1", "one");
    store.queued("u1");
    store.translated("u1", "provider");
    store.injected("u1");
    store.discover("u2", "two");
    store.failed("u2", "HTTP 429");
    store.unsupported("closed-shadow", "closed-shadow-root");
    expect(store.snapshot()).toMatchObject({
      eligible: 2, translated: 1, injected: 1, failed: 1, unsupported: 1,
      byReason: { "closed-shadow-root": 1 },
    });
  });

  it("bounds and redacts history previews", () => {
    const store = createCoverageStore({ historyLimit: 1 });
    store.failed("u1", "x".repeat(500));
    store.failed("u2", "second");
    const { recent } = store.snapshot();
    expect(recent).toHaveLength(1);
    expect(recent[0].unitId).toBe("u2");
    expect(JSON.stringify(recent)).not.toContain("apiKey");
  });
});
```

- [ ] **Step 2: Write failing scheduler tests**

Create `tests/content/scheduler.test.js`:

```js
// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createTranslationScheduler } from "../../src/content/scheduler.js";

it("translates visible units before background units and injects successes", async () => {
  const translate = vi.fn(async (units) => units.map((unit) => ({
    id: unit.id, ok: true, text: `${unit.text}:de`, providerId: "keyless",
  })));
  const inject = vi.fn();
  const scheduler = createTranslationScheduler({ translate, inject, batchSize: 2 });
  scheduler.enqueue({ id: "far", text: "远", visible: false, priority: 1000 });
  scheduler.enqueue({ id: "near", text: "近", visible: true, priority: 0 });
  await scheduler.flush();
  expect(translate.mock.calls[0][0][0].id).toBe("near");
  expect(inject).toHaveBeenCalledTimes(2);
});

it("deduplicates by unit id and source text", async () => {
  const translate = vi.fn(async (units) => units.map((unit) => ({
    id: unit.id, ok: true, text: "ok", providerId: "keyless",
  })));
  const scheduler = createTranslationScheduler({ translate, inject: vi.fn() });
  scheduler.enqueue({ id: "u1", text: "登录", visible: true, priority: 0 });
  scheduler.enqueue({ id: "u1", text: "登录", visible: true, priority: 0 });
  await scheduler.flush();
  expect(translate.mock.calls[0][0]).toHaveLength(1);
});

it("records every unit when the transport rejects a whole batch", async () => {
  const coverage = { discover: vi.fn(), queued: vi.fn(), failed: vi.fn() };
  const scheduler = createTranslationScheduler({
    translate: vi.fn(async () => { throw new Error("worker unavailable"); }),
    inject: vi.fn(), coverage,
  });
  scheduler.enqueue({ id: "u1", text: "一", visible: true, priority: 0 });
  scheduler.enqueue({ id: "u2", text: "二", visible: true, priority: 1 });
  await scheduler.flush();
  expect(coverage.failed).toHaveBeenCalledWith("u1", "worker unavailable");
  expect(coverage.failed).toHaveBeenCalledWith("u2", "worker unavailable");
});
```

- [ ] **Step 3: Confirm missing-module failures**

```bash
npx vitest run tests/content/coverageStore.test.js tests/content/scheduler.test.js
```

Expected: FAIL because both modules are missing.

- [ ] **Step 4: Implement the bounded coverage store**

Create `src/content/coverageStore.js`:

```js
const preview = (value) => String(value || "").replace(/api[_ -]?key\s*[:=]\s*\S+/gi, "[redacted]").slice(0, 160);

export function createCoverageStore({ historyLimit = 50 } = {}) {
  const units = new Map();
  const unsupportedRecords = new Map();
  const recent = [];

  const remember = (entry) => {
    recent.push({ ...entry, timestamp: Date.now() });
    if (recent.length > historyLimit) recent.splice(0, recent.length - historyLimit);
  };
  const update = (id, patch) => units.set(id, { ...(units.get(id) || {}), id, ...patch });

  return {
    discover(id, sourceText = "") {
      const prior = units.get(id);
      if (prior && prior.sourceText !== sourceText) {
        units.set(id, { id, sourceText, eligible: true, queued: false, translated: false,
          injected: false, failed: false, error: null });
      } else {
        update(id, { sourceText, eligible: true });
      }
    },
    queued(id) { update(id, { queued: true }); },
    translated(id, providerId) { update(id, { queued: false, translated: true, providerId }); },
    injected(id) { update(id, { queued: false, injected: true, failed: false, error: null }); },
    failed(id, error) {
      update(id, { queued: false, failed: true, error: preview(error) });
      remember({ unitId: id, type: "failure", preview: preview(error) });
    },
    unsupported(id, reason) { unsupportedRecords.set(`${id}|${reason}`, { id, reason }); },
    ocr(id, text) { remember({ unitId: id, type: "ocr", preview: preview(text) }); },
    retryable() { return [...units.values()].filter((unit) => unit.failed && !unit.injected); },
    snapshot() {
      const values = [...units.values()];
      const count = (field) => values.filter((unit) => unit[field]).length;
      const byReason = {};
      for (const item of unsupportedRecords.values()) {
        byReason[item.reason] = (byReason[item.reason] || 0) + 1;
      }
      return {
        eligible: count("eligible"),
        queued: count("queued"), translated: count("translated"), injected: count("injected"),
        failed: count("failed"), unsupported: unsupportedRecords.size, byReason,
        recent: recent.map((item) => ({ ...item })),
      };
    },
    reset() { units.clear(); unsupportedRecords.clear(); recent.length = 0; },
  };
}
```

- [ ] **Step 5: Implement the scheduler**

Create `src/content/scheduler.js`:

```js
export function createTranslationScheduler({
  translate,
  inject,
  coverage,
  batchSize = 20,
}) {
  const pending = new Map();
  let running = false;
  let paused = false;

  function enqueue(unit) {
    const prior = pending.get(unit.id);
    if (!prior || prior.text !== unit.text) pending.set(unit.id, unit);
    coverage?.discover(unit.id, unit.text);
    coverage?.queued(unit.id);
  }

  async function flush() {
    if (running || paused) return;
    running = true;
    try {
      while (pending.size && !paused) {
        const batch = [...pending.values()]
          .sort((a, b) => Number(b.visible) - Number(a.visible) || a.priority - b.priority)
          .slice(0, batchSize);
        batch.forEach((unit) => pending.delete(unit.id));
        let results;
        try {
          results = await translate(batch);
        } catch (error) {
          batch.forEach((unit) => coverage?.failed(unit.id, error?.message || error));
          continue;
        }
        for (const result of results) {
          const unit = batch.find((item) => item.id === result.id);
          if (!unit) continue;
          if (!result.ok) {
            coverage?.failed(unit.id, result.error);
            continue;
          }
          coverage?.translated(unit.id, result.providerId);
          try {
            inject(unit, result.text);
            coverage?.injected(unit.id);
          } catch (error) {
            coverage?.failed(unit.id, `injection: ${error?.message || error}`);
          }
        }
      }
    } finally {
      running = false;
    }
  }

  return {
    enqueue,
    flush,
    pause() { paused = true; },
    resume() { paused = false; return flush(); },
    clear() { pending.clear(); },
    size() { return pending.size; },
  };
}
```

- [ ] **Step 6: Route content translation through structured units**

Add `COVERAGE_GET`, `COVERAGE_RESET`, and `COVERAGE_RETRY_FAILED` to `messages.js`. Refactor `content.js` to create one `unitStore`, `coverageStore`, and scheduler. Its `translate(batch)` callback sends `TRANSLATE_UNITS`; its `inject(unit,text)` registers the unit and calls `unitStore.setTranslation()`. `TRIGGER_TRANSLATE` clears the scheduler/store, collects current units, enqueues them, awaits `flush()`, and starts observers from Task 10.

Continue exporting `translateBlocks()` beside `translateUnits()`, and leave the worker’s `TRANSLATE_BLOCKS` handler mapped to it so selection translation and existing adapter tests retain their current response shape.

- [ ] **Step 7: Run tests and commit**

```bash
npx vitest run tests/content/coverageStore.test.js tests/content/scheduler.test.js
npm test -- --reporter=dot
git -C "$(git rev-parse --show-toplevel)" add AITranslate/extension/src/content/coverageStore.js AITranslate/extension/src/content/scheduler.js AITranslate/extension/src/content/content.js AITranslate/extension/src/common/messages.js AITranslate/extension/src/background/worker.js AITranslate/extension/tests/content/coverageStore.test.js AITranslate/extension/tests/content/scheduler.test.js
git -C "$(git rev-parse --show-toplevel)" commit -m "feat(content): schedule and measure every translation unit"
```

---

### Task 10: Observe character changes, visibility reveals, all frames, and open shadow roots

**Files:**
- Create: `AITranslate/extension/src/content/rootRegistry.js`
- Create: `AITranslate/extension/src/content/shadowHook.js`
- Create: `AITranslate/extension/tests/content/rootRegistry.test.js`
- Create: `AITranslate/extension/src/background/frameMessaging.js`
- Create: `AITranslate/extension/tests/background/frameMessaging.test.js`
- Modify: `AITranslate/extension/src/content/content.js`
- Modify: `AITranslate/extension/src/background/worker.js`
- Modify: `AITranslate/extension/src/common/messages.js`
- Modify: `AITranslate/extension/src/popup/popup.js`
- Modify: `AITranslate/extension/manifest.json`
- Modify: `AITranslate/extension/build.js`

- [ ] **Step 1: Add failing mutation/root tests**

Create `tests/content/rootRegistry.test.js`:

```js
// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createRootRegistry } from "../../src/content/rootRegistry.js";

it("invalidates added nodes, direct character changes, and visibility attributes", async () => {
  document.body.innerHTML = `<div id="hidden" style="display:none">足迹</div><p id="text">初始文本</p>`;
  const invalidate = vi.fn();
  const registry = createRootRegistry({ invalidate, registerUnsupported: vi.fn() });
  registry.observe(document);
  document.querySelector("#text").firstChild.nodeValue = "后来换上的文本";
  document.querySelector("#hidden").style.display = "block";
  document.body.appendChild(Object.assign(document.createElement("span"), { textContent: "懒加载" }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(invalidate.mock.calls.flat().some((node) => node.textContent?.includes("后来"))).toBe(true);
  expect(invalidate.mock.calls.flat().some((node) => node.textContent?.includes("足迹"))).toBe(true);
  expect(invalidate.mock.calls.flat().some((node) => node.textContent?.includes("懒加载"))).toBe(true);
  registry.dispose();
});

it("discovers existing and announced open shadow roots", () => {
  const existingHost = document.createElement("div");
  existingHost.attachShadow({ mode: "open" }).innerHTML = `<span>影子文本</span>`;
  document.body.appendChild(existingHost);
  const invalidate = vi.fn();
  const registry = createRootRegistry({ invalidate, registerUnsupported: vi.fn() });
  registry.observe(document);
  expect(invalidate).toHaveBeenCalledWith(existingHost.shadowRoot);
  registry.dispose();
});

it("records a closed shadow root even when its host was detached", () => {
  const registerUnsupported = vi.fn();
  const registry = createRootRegistry({ invalidate: vi.fn(), registerUnsupported });
  registry.observe(document);
  document.dispatchEvent(new CustomEvent("xlate-closed-shadow"));
  expect(registerUnsupported).toHaveBeenCalledWith("closed-shadow-1", "closed-shadow-root");
  registry.dispose();
});
```

- [ ] **Step 2: Confirm failure**

```bash
npx vitest run tests/content/rootRegistry.test.js
```

Expected: FAIL because the registry does not exist.

- [ ] **Step 3: Implement per-root observers with filtered mutations**

Create `src/content/rootRegistry.js`:

```js
const ATTRIBUTES = ["class", "style", "hidden", "aria-hidden", "alt", "title", "aria-label", "placeholder"];

export function createRootRegistry({ invalidate, registerUnsupported }) {
  const observers = new Map();
  let closedShadowCount = 0;

  function discoverShadows(root) {
    const elements = root.querySelectorAll ? [root, ...root.querySelectorAll("*")] : [];
    for (const element of elements) {
      if (element.shadowRoot && !observers.has(element.shadowRoot)) observe(element.shadowRoot);
    }
  }

  function observe(root) {
    if (!root || observers.has(root)) return;
    invalidate(root);
    discoverShadows(root);
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "characterData") invalidate(mutation.target.parentElement);
        if (mutation.type === "attributes" && !mutation.target.closest?.("[data-xlate-ui]")) {
          invalidate(mutation.target);
        }
        for (const node of mutation.addedNodes || []) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            invalidate(node);
            discoverShadows(node);
          } else if (node.nodeType === Node.TEXT_NODE) {
            invalidate(node.parentElement);
          }
        }
      }
    });
    observer.observe(root, {
      childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ATTRIBUTES,
    });
    observers.set(root, observer);
  }

  const shadowListener = (event) => {
    const root = event.target?.shadowRoot;
    if (root) observe(root);
  };
  const closedShadowListener = () => {
    closedShadowCount += 1;
    registerUnsupported(`closed-shadow-${closedShadowCount}`, "closed-shadow-root");
  };

  document.addEventListener("xlate-open-shadow", shadowListener, true);
  document.addEventListener("xlate-closed-shadow", closedShadowListener, true);
  return {
    observe,
    dispose() {
      for (const observer of observers.values()) observer.disconnect();
      observers.clear();
      document.removeEventListener("xlate-open-shadow", shadowListener, true);
      document.removeEventListener("xlate-closed-shadow", closedShadowListener, true);
    },
  };
}
```

- [ ] **Step 4: Notify isolated content code about future open roots**

Create `src/content/shadowHook.js`:

```js
(() => {
  const original = Element.prototype.attachShadow;
  if (original.__xlatePatched) return;
  function attachShadow(init) {
    const root = original.call(this, init);
    if (init?.mode === "open") {
      this.dispatchEvent(new CustomEvent("xlate-open-shadow", { bubbles: true, composed: true }));
    } else {
      document.dispatchEvent(new CustomEvent("xlate-closed-shadow"));
    }
    return root;
  }
  Object.defineProperty(attachShadow, "__xlatePatched", { value: true });
Element.prototype.attachShadow = attachShadow;
})();
```

An open root created while its host is detached is found by `discoverShadows()` when the host is later inserted. A closed root emits the document-level unsupported event immediately, including when its host is still detached.

- [ ] **Step 5: Run content scripts in every matching frame**

Update the normal manifest content script:

```json
{
  "matches": ["<all_urls>"],
  "js": ["src/content/content.js", "src/content/selection.js"],
  "css": ["src/content/content.css"],
  "run_at": "document_idle",
  "all_frames": true,
  "match_about_blank": true,
  "match_origin_as_fallback": true
}
```

Add a Chrome-only first content-script entry for `shadowHook.js` with `run_at: "document_start"`, `all_frames: true`, and `world: "MAIN"`. In `build.js`, bundle `content/shadowHook.js`, rewrite its built path, and omit the MAIN-world entry from the Safari manifest while keeping document/open-root scans there.

- [ ] **Step 6: Broadcast manual translation, mode, and coverage messages to every frame**

Add `"webNavigation"` to manifest permissions. Create `src/background/frameMessaging.js`:

```js
export async function sendToAllFrames(tabId, message, { getAllFrames, sendMessage }) {
  const frames = await getAllFrames({ tabId });
  return Promise.all(frames.map(async ({ frameId }) => {
    try {
      return { frameId, ok: true, response: await sendMessage(tabId, message, { frameId }) };
    } catch (error) {
      return { frameId, ok: false, error: String(error?.message || error) };
    }
  }));
}

export function aggregateCoverage(frameResults) {
  const totals = {
    eligible: 0, queued: 0, translated: 0, injected: 0, failed: 0, unsupported: 0,
    byReason: {}, recent: [],
  };
  for (const item of frameResults.filter((result) => result.ok && result.response?.ok)) {
    const snapshot = item.response.coverage;
    for (const key of ["eligible", "queued", "translated", "injected", "failed", "unsupported"]) {
      totals[key] += Number(snapshot[key] || 0);
    }
    for (const [reason, count] of Object.entries(snapshot.byReason || {})) {
      totals.byReason[reason] = (totals.byReason[reason] || 0) + Number(count);
    }
    totals.recent.push(...(snapshot.recent || []).map((record) => ({ ...record, frameId: item.frameId })));
  }
  totals.recent = totals.recent.sort((a, b) => b.timestamp - a.timestamp).slice(0, 50);
  return totals;
}
```

Test that three frame IDs receive the message, one missing content script becomes a recorded frame error without failing the other two, and coverage sums correctly.

Add `TRANSLATE_TAB`, `SET_TAB_DISPLAY_MODE`, and `COVERAGE_TAB_GET` messages. The popup sends each to the worker with the active `tab.id`. The worker uses `browser.webNavigation.getAllFrames` plus `browser.tabs.sendMessage` through `sendToAllFrames()`. `COVERAGE_TAB_GET` aggregates successful frame snapshots. Add frame-level errors to `totals.byReason["unreachable-frame"]` and increment `totals.unsupported`; never claim them injected.

- [ ] **Step 7: Connect invalidation to the scheduler**

In `content.js`, debounce each invalidated root for 100 ms, recollect units with `includeHidden: true`, enqueue visible units immediately, and retain hidden units in a map. On class/style/hidden changes and on scroll/resize, recollect the nearest invalidated subtree and enqueue newly visible units. Ignore a `characterData` mutation when its current value equals the unit store’s last injected value. When it differs, call `unitStore.replaceSource(unit)` before `scheduler.enqueue(unit)` so a page-owned replacement becomes the new reversible original rather than being overwritten by the stale translation.

- [ ] **Step 8: Verify dynamic coverage and commit**

```bash
npx vitest run tests/content/rootRegistry.test.js tests/content/scheduler.test.js tests/background/frameMessaging.test.js
npm test -- --reporter=dot
npm run build:chrome
npm run build:safari
git -C "$(git rev-parse --show-toplevel)" add AITranslate/extension/src/content/rootRegistry.js AITranslate/extension/src/content/shadowHook.js AITranslate/extension/src/content/content.js AITranslate/extension/src/background/frameMessaging.js AITranslate/extension/src/background/worker.js AITranslate/extension/src/common/messages.js AITranslate/extension/src/popup/popup.js AITranslate/extension/manifest.json AITranslate/extension/build.js AITranslate/extension/tests/content/rootRegistry.test.js AITranslate/extension/tests/background/frameMessaging.test.js
git -C "$(git rev-parse --show-toplevel)" commit -m "feat(content): translate dynamic frames and open shadow roots"
```

Expected: direct text replacement, style reveal, lazy insertion, every matching frame, and open shadow roots enqueue units without self-trigger loops.

---

### Task 11: Translate attributes and SVG text reversibly

**Files:**
- Modify: `AITranslate/extension/src/background/storage.js`
- Modify: `AITranslate/extension/src/segment/translationUnits.js`
- Modify: `AITranslate/extension/src/content/unitStore.js`
- Modify: `AITranslate/extension/src/settings/settings.html`
- Modify: `AITranslate/extension/src/settings/settings.js`
- Modify: `AITranslate/extension/tests/segment/translationUnits.test.js`
- Modify: `AITranslate/extension/tests/content/unitStore.test.js`

- [ ] **Step 1: Add failing attribute/SVG tests**

Add to `tests/segment/translationUnits.test.js`:

```js
it("collects enabled semantic attributes and SVG text", () => {
  document.body.innerHTML = `
    <img alt="立即领取" title="优惠商品">
    <input placeholder="搜索商品" aria-label="搜索">
    <svg><text x="1" y="2">领券中心</text><path d="M0 0L1 1"></path></svg>`;
  const units = collectTranslationUnits(document.body, {
    attributes: ["alt", "title", "placeholder", "aria-label"], svgText: true,
  });
  expect(units.map((unit) => [unit.kind, unit.attribute, unit.text])).toEqual(expect.arrayContaining([
    ["attribute", "alt", "立即领取"],
    ["attribute", "title", "优惠商品"],
    ["attribute", "placeholder", "搜索商品"],
    ["attribute", "aria-label", "搜索"],
    ["svg-text", undefined, "领券中心"],
  ]));
});
```

Add to `tests/content/unitStore.test.js`:

```js
it("reversibly replaces an attribute without adding visible text", () => {
  document.body.innerHTML = `<img alt="立即领取">`;
  const image = document.querySelector("img");
  const store = createUnitStore(document);
  store.register({ id: "a1", kind: "attribute", element: image, attribute: "alt", text: "立即领取" });
  store.setTranslation("a1", "Jetzt abholen");
  store.setMode("translation");
  expect(image.alt).toBe("Jetzt abholen");
  expect(document.body.textContent).toBe("");
  store.setMode("original");
  expect(image.alt).toBe("立即领取");
});
```

- [ ] **Step 2: Confirm focused failures**

```bash
npx vitest run tests/segment/translationUnits.test.js tests/content/unitStore.test.js
```

Expected: no attribute units exist and `unitStore.register()` assumes a text node.

- [ ] **Step 3: Add default coverage settings**

Add to `DEFAULT_SETTINGS`:

```js
translateAttributes: ["alt", "title", "aria-label", "placeholder"],
translateSvgText: true,
```

Expose one checkbox per attribute and one SVG checkbox in Settings. Persist these arrays/booleans through the existing serialized save chain.

- [ ] **Step 4: Collect attribute units and allow SVG text nodes**

In `translationUnits.js`, after normal text collection, walk elements with each configured attribute. Create units shaped as:

```js
{
  id: `attr-${idFor(element)}-${attribute}`,
  kind: "attribute",
  element,
  attribute,
  text: element.getAttribute(attribute).trim(),
  visible: visible(element),
  source: "light-dom",
}
```

For SVG, accept text nodes whose parent is `<text>` or `<tspan>` when `svgText` is true. Continue treating SVG paths and canvas pixels as graphics/OCR, never as DOM text.

- [ ] **Step 5: Extend reversible rendering by unit kind**

In `unitStore.register()`:

```js
const original = unit.kind === "attribute"
  ? unit.element.getAttribute(unit.attribute)
  : unit.node.nodeValue;
```

Add `const byAttribute = new WeakMap()` beside `byNode`. During registration, call `byNode.set()` only for text/SVG records; for an attribute record, create/get a `Map` for `unit.element` and store it by attribute name. In `render(record)`, set/restore `record.element.setAttribute(record.attribute, value)` for attributes and update `record.lastRendered`. Original/Bilingual both keep the original attribute; Translation uses the translated attribute. Do not inject visible bilingual spans for attributes.

Extend Task 8's `replaceSource(unit)` branch for `unit.kind === "attribute"`: read `unit.element.getAttribute(unit.attribute)` into `original`/`lastRendered`, clear `translation`, refresh the `byAttribute` entry, and leave `byNode` untouched.

Expose this observer guard:

```js
isInternalAttributeValue(element, attribute) {
  const record = byAttribute.get(element)?.get(attribute);
  return !!record && element.getAttribute(attribute) === record.lastRendered;
},
```

`rootRegistry` ignores attribute mutations for which this returns true. For a different page-written value, recollect that attribute unit, call `unitStore.replaceSource(unit)`, then requeue it so reverting to Original restores the page's latest value rather than the stale startup value.

- [ ] **Step 6: Test, build, and commit**

```bash
npx vitest run tests/segment/translationUnits.test.js tests/content/unitStore.test.js
npm test -- --reporter=dot
npm run build:chrome
git -C "$(git rev-parse --show-toplevel)" add AITranslate/extension/src/background/storage.js AITranslate/extension/src/segment/translationUnits.js AITranslate/extension/src/content/unitStore.js AITranslate/extension/src/settings/settings.html AITranslate/extension/src/settings/settings.js AITranslate/extension/tests/segment/translationUnits.test.js AITranslate/extension/tests/content/unitStore.test.js
git -C "$(git rev-parse --show-toplevel)" commit -m "feat(content): translate semantic attributes and SVG text"
```

---

### Task 12: Bundle local Chinese OCR and route image/canvas recognition through offscreen

**Files:**
- Modify: `AITranslate/extension/package.json`
- Modify: `AITranslate/extension/package-lock.json`
- Modify: `AITranslate/extension/build.js`
- Modify: `AITranslate/extension/manifest.json`
- Create: `AITranslate/extension/src/ocr/tesseractEngine.js`
- Create: `AITranslate/extension/src/background/ocrService.js`
- Modify: `AITranslate/extension/src/background/offscreenClient.js`
- Create: `AITranslate/extension/tests/ocr/tesseractEngine.test.js`
- Create: `AITranslate/extension/tests/background/ocrService.test.js`
- Modify: `AITranslate/extension/src/offscreen/offscreen.js`
- Modify: `AITranslate/extension/src/background/worker.js`
- Modify: `AITranslate/extension/src/common/messages.js`

- [ ] **Step 1: Install pinned local OCR dependencies**

```bash
cd AITranslate/extension
npm install --save \
  tesseract.js@7.0.0 \
  @tesseract.js-data/eng@1.0.0 \
  @tesseract.js-data/chi_sim@1.0.0 \
  @tesseract.js-data/chi_tra@1.0.0
```

Expected: `package.json` and `package-lock.json` change; no CDN script is added to extension HTML.

- [ ] **Step 2: Add failing engine lifecycle tests with an injected worker factory**

Create `tests/ocr/tesseractEngine.test.js`:

```js
import { describe, expect, it, vi } from "vitest";
import { createTesseractEngine } from "../../src/ocr/tesseractEngine.js";

it("reuses one worker for repeated Chinese recognition", async () => {
  const worker = {
    recognize: vi.fn(async () => ({ data: { blocks: [{ text: "立即领取", confidence: 93, bbox: {
      x0: 1, y0: 2, x1: 20, y1: 12,
    } }] } })),
    terminate: vi.fn(),
  };
  const factory = vi.fn(async () => worker);
  const engine = createTesseractEngine({ createWorker: factory, runtimeUrl: (path) => `ext://${path}` });
  await engine.recognize("data:image/png;base64,AA==", { language: "zh-CN" });
  await engine.recognize("data:image/png;base64,AA==", { language: "zh-CN" });
  expect(factory).toHaveBeenCalledTimes(1);
  expect(worker.recognize).toHaveBeenCalledTimes(2);
  expect(worker.recognize).toHaveBeenCalledWith(
    "data:image/png;base64,AA==", {}, { text: true, blocks: true },
  );
});

it("normalizes confidence and bounding boxes", async () => {
  const factory = vi.fn(async () => ({
    recognize: async () => ({ data: { blocks: [{ text: "淘宝", confidence: 88, bbox: {
      x0: 5, y0: 7, x1: 45, y1: 27,
    } }] } }),
    terminate: vi.fn(),
  }));
  const engine = createTesseractEngine({ createWorker: factory, runtimeUrl: (path) => path });
  await expect(engine.recognize("image", { language: "zh-CN", minConfidence: 0.75 }))
    .resolves.toEqual([{ text: "淘宝", confidence: 0.88, rect: { x: 5, y: 7, width: 40, height: 20 } }]);
});
```

- [ ] **Step 3: Confirm the OCR module is missing**

```bash
npx vitest run tests/ocr/tesseractEngine.test.js
```

Expected: FAIL because `tesseractEngine.js` does not exist.

- [ ] **Step 4: Implement a lazy reusable Tesseract engine**

Create `src/ocr/tesseractEngine.js`:

```js
const OCR_CODES = new Map([
  ["zh", "chi_sim"], ["zh-CN", "chi_sim"], ["zh-Hans", "chi_sim"],
  ["zh-TW", "chi_tra"], ["zh-HK", "chi_tra"], ["zh-Hant", "chi_tra"],
  ["en", "eng"],
]);

export function createTesseractEngine({ createWorker, runtimeUrl }) {
  const workers = new Map();

  async function workerFor(language) {
    const code = OCR_CODES.get(language) || OCR_CODES.get(language?.split("-")[0]);
    if (!code) throw new Error(`OCR language ${language} is not locally installed`);
    if (!workers.has(code)) {
      workers.set(code, createWorker(code, 1, {
        workerPath: runtimeUrl("ocr/worker.min.js"),
        corePath: runtimeUrl("ocr/core"),
        langPath: runtimeUrl("ocr/lang"),
        gzip: true,
      }));
    }
    return workers.get(code);
  }

  return {
    async recognize(image, { language, minConfidence = 0.75 } = {}) {
      const worker = await workerFor(language);
      const result = await worker.recognize(image, {}, { text: true, blocks: true });
      return (result.data.blocks || [])
        .map((block) => ({
          text: String(block.text || "").trim(),
          confidence: Number(block.confidence || 0) / 100,
          rect: {
            x: block.bbox.x0,
            y: block.bbox.y0,
            width: block.bbox.x1 - block.bbox.x0,
            height: block.bbox.y1 - block.bbox.y0,
          },
        }))
        .filter((block) => block.text && block.confidence >= minConfidence);
    },
    async terminate() {
      const active = await Promise.all([...workers.values()]);
      await Promise.all(active.map((worker) => worker.terminate()));
      workers.clear();
    },
  };
}
```

In `offscreen.js`, import `createWorker` from `tesseract.js`, create one engine, and handle `OD_OCR_RECOGNIZE` only in the offscreen-owned listener.
Update `offscreenClient.js`'s `createDocument()` justification to `Runs local translation and OCR workers outside the extension service worker.` Keep the existing single-document/concurrent-creation guard and reuse `askOffscreen()` for OCR rather than creating a second offscreen document.

- [ ] **Step 5: Copy all executable/model assets locally during builds**

Add this asset map to `build.js` and copy each file after the icon step:

```js
const OCR_ASSETS = [
  ["node_modules/tesseract.js/dist/worker.min.js", "ocr/worker.min.js"],
  ["node_modules/tesseract.js-core/tesseract-core.wasm.js", "ocr/core/tesseract-core.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-simd.wasm.js", "ocr/core/tesseract-core-simd.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js", "ocr/core/tesseract-core-lstm.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "ocr/core/tesseract-core-simd-lstm.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-relaxedsimd.wasm.js", "ocr/core/tesseract-core-relaxedsimd.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js", "ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js"],
  ["node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "ocr/lang/eng.traineddata.gz"],
  ["node_modules/@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz", "ocr/lang/chi_sim.traineddata.gz"],
  ["node_modules/@tesseract.js-data/chi_tra/4.0.0_best_int/chi_tra.traineddata.gz", "ocr/lang/chi_tra.traineddata.gz"],
];

for (const [source, relativeDestination] of OCR_ASSETS) {
  const destination = path.join(OUT, relativeDestination);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}
```

Add Manifest V3 extension-page CSP needed by the bundled WASM:

```json
"content_security_policy": {
  "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'"
}
```

No remote JavaScript, WASM, or worker URL is permitted.

- [ ] **Step 6: Write failing OCR-service acquisition/routing tests**

Create `tests/background/ocrService.test.js`:

```js
import { describe, expect, it, vi } from "vitest";
import { createOcrService } from "../../src/background/ocrService.js";

it("fetches an image, recognizes blocks, and translates them in order", async () => {
  const sendOffscreen = vi.fn(async () => ({ ok: true, blocks: [
    { text: "立即领取", confidence: 0.9, rect: { x: 1, y: 2, width: 30, height: 10 } },
  ] }));
  const translateUnits = vi.fn(async ({ units }) => units.map((unit) => ({
    id: unit.id, ok: true, text: "Jetzt abholen", providerId: "keyless",
  })));
  const fetchImage = vi.fn(async () => "data:image/png;base64,AA==");
  const service = createOcrService({ sendOffscreen, translateUnits, fetchImage, captureVisible: vi.fn() });
  await expect(service.recognize({
    source: { kind: "img", url: "https://img.example/x.png" },
    sourceLang: "zh-CN", targetLang: "de",
  })).resolves.toMatchObject({ ok: true, blocks: [{ translatedText: "Jetzt abholen" }] });
});

it("uses a viewport capture for canvas/region sources", async () => {
  const captureVisible = vi.fn(async () => "data:image/png;base64,AA==");
  const service = createOcrService({
    sendOffscreen: vi.fn(async () => ({ ok: true, blocks: [] })),
    translateUnits: vi.fn(async () => []),
    fetchImage: vi.fn(), captureVisible,
  });
  await service.recognize({ source: { kind: "region", rect: { x: 0, y: 0, width: 100, height: 50 } } });
  expect(captureVisible).toHaveBeenCalledTimes(1);
});

it("falls back to a viewport crop when a displayed image rejects direct fetching", async () => {
  const captureVisible = vi.fn(async () => "data:image/png;base64,AA==");
  const sendOffscreen = vi.fn(async () => ({
    ok: true, blocks: [], imageWidth: 200, imageHeight: 80,
  }));
  const service = createOcrService({
    sendOffscreen, translateUnits: vi.fn(async () => []),
    fetchImage: vi.fn(async () => { throw new Error("HTTP 403"); }), captureVisible,
  });
  await service.recognize({
    source: { kind: "img", url: "https://img.example/x.png",
      rect: { x: 10, y: 20, width: 200, height: 80 }, devicePixelRatio: 2 },
    sender: { tab: { windowId: 4 } }, sourceLang: "zh-CN", targetLang: "de",
  });
  expect(captureVisible).toHaveBeenCalledWith(4);
  expect(sendOffscreen.mock.calls[0][0].payload.crop).toEqual({ x: 10, y: 20, width: 200, height: 80 });
});
```

- [ ] **Step 7: Implement OCR acquisition/orchestration**

Create `src/background/ocrService.js` with this public shape:

```js
export function createOcrService({ sendOffscreen, translateUnits, fetchImage, captureVisible }) {
  return {
    async recognize({ source, sourceLang, targetLang, providerId, sender }) {
      let image;
      let crop = null;
      if (source.kind === "img") {
        try {
          image = await fetchImage(source.url);
        } catch {
          if (sender?.frameId > 0) throw new Error("unsupported: frame-image-capture");
          image = await captureVisible(sender?.tab?.windowId);
          crop = source.rect;
        }
      } else {
        image = await captureVisible(sender?.tab?.windowId);
        crop = source.rect;
      }
      const ocr = await sendOffscreen({
        type: "OD_OCR_RECOGNIZE",
        payload: {
          image, language: sourceLang, crop,
          devicePixelRatio: source.devicePixelRatio || 1,
        },
      });
      if (!ocr?.ok) return { ok: false, error: ocr?.error || "OCR failed" };
      const units = ocr.blocks.map((block, index) => ({ id: `ocr-${index}`, text: block.text }));
      const translated = await translateUnits({ units, sourceLang, targetLang, providerId });
      return {
        ok: true,
        imageWidth: ocr.imageWidth,
        imageHeight: ocr.imageHeight,
        blocks: ocr.blocks.map((block, index) => ({
          ...block,
          translatedText: translated[index]?.ok ? translated[index].text : null,
          error: translated[index]?.ok ? null : translated[index]?.error,
        })),
      };
    },
  };
}
```

Implement `fetchImage(url)` as `fetch(url) → blob → data URL` in the worker. Implement `captureVisible()` with `browser.tabs.captureVisibleTab(windowId,{format:"png"})`; crop in offscreen using a canvas and the supplied CSS rectangle/device-pixel ratio. Direct image fetch is preferred because it preserves full image resolution; a failed/blocked fetch falls back to the visible-tab crop above. Reject rectangles above 16,000,000 pixels.

Use these exact acquisition helpers in the worker/offscreen modules:

```js
async function fetchImageAsDataUrl(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`ocr image: HTTP ${response.status}`);
  const blob = await response.blob();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return `data:${blob.type || "application/octet-stream"};base64,${btoa(binary)}`;
}

async function captureVisible(windowId) {
  return browser.tabs.captureVisibleTab(windowId, { format: "png" });
}
```

```js
async function prepareImage(dataUrl, rect, devicePixelRatio = 1) {
  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob);
  if (!rect) {
    const prepared = { image: dataUrl, width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return prepared;
  }
  const width = Math.round(rect.width * devicePixelRatio);
  const height = Math.round(rect.height * devicePixelRatio);
  if (width * height > 16_000_000) {
    bitmap.close();
    throw new Error("ocr image: selected region is too large");
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(
    bitmap,
    Math.round(rect.x * devicePixelRatio),
    Math.round(rect.y * devicePixelRatio),
    width,
    height,
    0,
    0,
    width,
    height,
  );
  bitmap.close();
  return { image: canvas.toDataURL("image/png"), width, height };
}
```

In the offscreen handler, call `prepareImage()` before `engine.recognize()`, recognize `prepared.image`, and return `{ok:true, blocks, imageWidth:prepared.width, imageHeight:prepared.height}`. A canvas inside a subframe whose top-viewport coordinates cannot be resolved is recorded as `unsupported: frame-canvas-capture`; an image in a subframe uses direct bytes when possible and records `unsupported: frame-image-capture` if those bytes cannot be fetched. Neither case is cropped at a false top-frame position.

- [ ] **Step 8: Add message ownership and sender-aware routing**

Add:

```js
OCR_RECOGNIZE: "OCR_RECOGNIZE",
OD_OCR_RECOGNIZE: "OD_OCR_RECOGNIZE",
```

Add `OD_OCR_RECOGNIZE` to the worker’s offscreen-owned set. Change the worker listener to `handleMessage(msg, sender)` and pass `sender` into `ocrService.recognize()`. Return only normalized OCR boxes/text/status; never log image data URLs.

Instantiate the service in `worker.js` with `sendOffscreen: ({type,payload}) => askOffscreen(type,payload)`, `translateUnits: (payload) => dispatcher.translateUnits(payload)`, `fetchImage: fetchImageAsDataUrl`, and `captureVisible`. Route `OCR_RECOGNIZE` through that singleton and convert thrown acquisition/offscreen errors to `{ok:false,error}` just like translation messages.

- [ ] **Step 9: Test real asset presence in both builds**

```bash
npx vitest run tests/ocr/tesseractEngine.test.js tests/background/ocrService.test.js
npm test -- --reporter=dot
npm run build:chrome
npm run build:safari
test -f dist/chrome/ocr/worker.min.js
test -f dist/chrome/ocr/lang/chi_sim.traineddata.gz
test -f dist/chrome/ocr/core/tesseract-core-simd-lstm.wasm.js
test -f dist/chrome/ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js
```

Expected: tests/builds pass and all four file checks exit 0. Safari may expose OCR as unsupported if its runtime lacks offscreen support; its build must still complete without broken imports.

- [ ] **Step 10: Commit**

```bash
git -C "$(git rev-parse --show-toplevel)" add AITranslate/extension/package.json AITranslate/extension/package-lock.json AITranslate/extension/build.js AITranslate/extension/manifest.json AITranslate/extension/src/ocr/tesseractEngine.js AITranslate/extension/src/background/ocrService.js AITranslate/extension/src/background/offscreenClient.js AITranslate/extension/src/background/worker.js AITranslate/extension/src/offscreen/offscreen.js AITranslate/extension/src/common/messages.js AITranslate/extension/tests/ocr/tesseractEngine.test.js AITranslate/extension/tests/background/ocrService.test.js
git -C "$(git rev-parse --show-toplevel)" commit -m "feat(ocr): bundle local Chinese image recognition"
```

---

### Task 13: Add clean clickable OCR controls, popovers, overlays, and compact history

**Files:**
- Create: `AITranslate/extension/src/content/graphicsController.js`
- Create: `AITranslate/extension/src/content/ocrOverlay.js`
- Create: `AITranslate/extension/src/content/coveragePanel.js`
- Create: `AITranslate/extension/tests/content/graphicsController.test.js`
- Create: `AITranslate/extension/tests/content/ocrOverlay.test.js`
- Create: `AITranslate/extension/tests/content/coveragePanel.test.js`
- Modify: `AITranslate/extension/tests/content/coverageStore.test.js`
- Modify: `AITranslate/extension/tests/background/frameMessaging.test.js`
- Modify: `AITranslate/extension/src/content/content.js`
- Modify: `AITranslate/extension/src/content/content.css`
- Modify: `AITranslate/extension/src/content/coverageStore.js`
- Modify: `AITranslate/extension/src/background/frameMessaging.js`
- Modify: `AITranslate/extension/src/popup/popup.html`
- Modify: `AITranslate/extension/src/popup/popup.js`
- Modify: `AITranslate/extension/src/popup/popup.css`

- [ ] **Step 1: Write failing graphic-control tests**

Create `tests/content/graphicsController.test.js`:

```js
// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { createGraphicsController } from "../../src/content/graphicsController.js";

it("shows one quiet control for an eligible hovered image and preserves image clicks", () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  document.body.innerHTML = `<a id="product" href="/p"><img id="banner" src="x.png"></a>`;
  const image = document.querySelector("#banner");
  image.getBoundingClientRect = () => ({ left: 20, top: 30, right: 220, bottom: 130, width: 200, height: 100 });
  const recognize = vi.fn();
  const controller = createGraphicsController({ document, recognize, minWidth: 80, minHeight: 40 });
  controller.register(image);
  image.dispatchEvent(new MouseEvent("pointerenter", { bubbles: true }));
  const button = document.querySelector("[data-xlate-ocr-button]");
  expect(button.dataset.visible).toBe("1");
  expect(document.querySelector("#product").getAttribute("href")).toBe("/p");
  button.click();
  expect(recognize).toHaveBeenCalledWith(image, "graphic-1");
});
```

- [ ] **Step 2: Write failing overlay/panel tests**

Create `tests/content/ocrOverlay.test.js`:

```js
// @vitest-environment jsdom
import { expect, it } from "vitest";
import { createOcrOverlay } from "../../src/content/ocrOverlay.js";

it("renders a popover first and overlays only after explicit toggle", () => {
  document.body.innerHTML = `<img id="source">`;
  const source = document.querySelector("#source");
  source.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 100 });
  const overlay = createOcrOverlay({ document });
  overlay.show(source, [{ text: "立即领取", translatedText: "Jetzt abholen", confidence: 0.9,
    rect: { x: 20, y: 10, width: 80, height: 20 } }], { imageWidth: 200, imageHeight: 100 });
  expect(document.querySelector("[data-xlate-ocr-popover]").textContent).toContain("Jetzt abholen");
  expect(document.querySelectorAll("[data-xlate-ocr-label]")).toHaveLength(0);
  document.querySelector("[data-xlate-ocr-overlay-toggle]").click();
  expect(document.querySelectorAll("[data-xlate-ocr-label]")).toHaveLength(1);
});
```

Create `tests/content/coveragePanel.test.js` with a snapshot containing injected/pending/failed/unsupported/recent OCR records plus `graphicsEligible`, `graphicsControls`, `ocrAttempted`, and `ocrSucceeded`; assert the panel is collapsed by default, shows short counts, expands on click, retries only failed DOM IDs, exposes separate retry buttons for failed OCR records, and never renders an image data URL.

Extend `tests/content/coverageStore.test.js`:

```js
it("tracks graphics separately from DOM eligibility", () => {
  const store = createCoverageStore();
  store.discover("dom-1", "登录");
  store.graphicEligible("img-1");
  store.graphicControl("img-1");
  store.ocrStarted("img-1");
  store.ocrSucceeded("img-1", "Anmelden");
  expect(store.snapshot()).toMatchObject({
    eligible: 1, graphicsEligible: 1, graphicsControls: 1,
    ocrAttempted: 1, ocrSucceeded: 1,
  });
});
```

Extend `tests/background/frameMessaging.test.js` with two frame snapshots and assert the aggregate sums all four graphics counters while leaving DOM `eligible` unchanged.

- [ ] **Step 3: Confirm modules are missing**

```bash
npx vitest run tests/content/graphicsController.test.js tests/content/ocrOverlay.test.js tests/content/coveragePanel.test.js tests/content/coverageStore.test.js tests/background/frameMessaging.test.js
```

Expected: FAIL on missing modules.

- [ ] **Step 4: Implement graphics discovery and hover/focus controls**

`graphicsController.js` must:

```js
export function createGraphicsController({ document, recognize, coverage, minWidth = 80, minHeight = 40 }) {
  const controls = new WeakMap();
  const eligibility = new WeakMap();
  let nextGraphicId = 1;
  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) eligibility.get(entry.target)?.();
  });
  const layer = document.createElement("div");
  layer.dataset.xlateUi = "graphics";
  layer.className = "xlate-graphics-layer";
  document.documentElement.appendChild(layer);

  function position(element, button) {
    const rect = element.getBoundingClientRect();
    button.style.left = `${rect.right - 30}px`;
    button.style.top = `${rect.top + 6}px`;
  }

  function register(element) {
    if (controls.has(element)) return;
    const graphicId = `graphic-${nextGraphicId++}`;
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.xlateOcrButton = "1";
    button.textContent = "译";
    button.title = "Translate text in this image";
    button.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      recognize(element, graphicId);
    };
    const show = () => {
      if (button.disabled) return;
      position(element, button);
      button.dataset.visible = "1";
    };
    const hide = () => {
      if (!button.matches(":hover, :focus-visible")) delete button.dataset.visible;
    };
    element.addEventListener("pointerenter", show);
    element.addEventListener("pointerleave", hide);
    button.addEventListener("focus", show);
    button.addEventListener("blur", hide);
    layer.appendChild(button);
    controls.set(element, button);
    const updateEligibility = () => {
      const rect = element.getBoundingClientRect();
      const eligible = element.isConnected && rect.width >= minWidth && rect.height >= minHeight;
      button.disabled = !eligible;
      button.tabIndex = eligible ? 0 : -1;
      if (eligible) {
        button.dataset.eligible = "1";
        button.dataset.graphicId = graphicId;
        coverage?.graphicEligible(graphicId);
        coverage?.graphicControl(graphicId);
        position(element, button);
      } else {
        delete button.dataset.eligible;
        delete button.dataset.visible;
      }
    };
    eligibility.set(element, updateEligibility);
    resizeObserver.observe(element);
    updateEligibility();
  }

  return {
    register,
    scan(root = document) { root.querySelectorAll("img,canvas").forEach(register); },
    reposition() { document.querySelectorAll("img,canvas").forEach((element) => {
      const button = controls.get(element); if (button) position(element, button);
    }); },
    dispose() { resizeObserver.disconnect(); layer.remove(); },
  };
}
```

Use one controller-owned `ResizeObserver` (not one observer per element in the final implementation) to re-evaluate images that gain dimensions after loading, plus a MutationObserver to register added `img,canvas` nodes. Use an IntersectionObserver to mark viewport-visible eligible graphics for the panel's `Scan visible graphics` action. Disconnect all three in `dispose()`. Do not start OCR during registration.

- [ ] **Step 5: Implement the anchored popover and optional overlay**

`ocrOverlay.js` must create one extension-owned shadow-root container. `show()` renders original/translated lines, confidence, retry, close, and “Overlay on image.” Overlay labels are `position:fixed`, `pointer-events:none`, scaled from OCR image coordinates into the source element’s current `getBoundingClientRect()`. Recompute positions on scroll, resize, and zoom; remove labels when the source disconnects. Only close/retry/toggle controls receive `pointer-events:auto`.

Use these coordinate calculations:

```js
const scaleX = sourceRect.width / imageWidth;
const scaleY = sourceRect.height / imageHeight;
label.style.left = `${sourceRect.left + block.rect.x * scaleX}px`;
label.style.top = `${sourceRect.top + block.rect.y * scaleY}px`;
label.style.width = `${block.rect.width * scaleX}px`;
label.style.minHeight = `${block.rect.height * scaleY}px`;
```

- [ ] **Step 6: Implement the compact panel and popup summary**

`coveragePanel.js` renders a collapsed fixed chip such as `Translated 214/219 · 2 failed`. Expanded content shows aggregate counts, `Retry failed`, `Scan visible graphics`, `Reset page coverage`, recent OCR translations, and explicit unsupported reasons. Keep at most 50 recent records and 160 characters per preview.

Extend `coverageStore` with `const graphics = new Map()` beside its DOM-unit map and add these methods so DOM acceptance counts remain exact:

```js
graphicEligible(id) { graphics.set(id, { ...(graphics.get(id) || {}), eligible: true }); },
graphicControl(id) { graphics.set(id, { ...(graphics.get(id) || {}), eligible: true, control: true }); },
ocrStarted(id) { graphics.set(id, { ...(graphics.get(id) || {}), attempted: true }); },
ocrSucceeded(id, text) {
  graphics.set(id, { ...(graphics.get(id) || {}), attempted: true, succeeded: true, error: null });
  remember({ unitId: id, type: "ocr", preview: preview(text) });
},
ocrFailed(id, error) {
  graphics.set(id, { ...(graphics.get(id) || {}), attempted: true, succeeded: false,
    error: preview(error) });
  remember({ unitId: id, type: "ocr-failure", preview: preview(error) });
},
```

In `snapshot()`, add `graphicsEligible`, `graphicsControls`, `ocrAttempted`, and `ocrSucceeded` by counting those flags. Clear `graphics` in `reset()`. Extend Task 10's `aggregateCoverage()` numeric-key loop with those same four fields so the popup reports all frames. `retryable()` continues returning DOM units only; the OCR retry button calls the original graphic controller callback for that record.

Add a small coverage row to the popup. It sends `COVERAGE_TAB_GET` with the active `tab.id` to the worker so Task 10 aggregates every frame; failure to reach content scripts hides the row rather than delaying popup controls.

- [ ] **Step 7: Connect OCR requests to current languages/provider**

When a control is clicked, send:

```js
const toPlainRect = (rect) => ({
  x: rect.x, y: rect.y, left: rect.left, top: rect.top,
  right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height,
});

{
  type: MSG.OCR_RECOGNIZE,
  payload: {
    source: {
      kind: element.tagName === "IMG" ? "img" : "region",
      ...(element.tagName === "IMG" ? { url: element.currentSrc || element.src } : {}),
      rect: toPlainRect(element.getBoundingClientRect()),
      devicePixelRatio,
    },
    sourceLang: resolvedSourceLang,
    targetLang: currentTargetLang,
    providerId: currentProviderId,
  },
}
```

The image rectangle is sent even for `<img>` so the worker can fall back to a screenshot crop when Taobao blocks direct image fetching. Call `ocrStarted(graphicId)` before messaging, pass the response’s `imageWidth`/`imageHeight` into `ocrOverlay.show()`, and call `ocrSucceeded()` only after at least one translated OCR block is present. When an OCR error starts with `unsupported:`, call `coverageStore.unsupported(graphicId, reason)`; otherwise call `ocrFailed(graphicId, error)`. This keeps DOM `eligible/injected/failed` counts independent from graphics. Canvas, CSS-generated content, and other raster surfaces are covered by the panel’s explicit `Scan visible graphics` action, which sends the current viewport rectangle. The response opens the popover; optional overlay remains off until clicked.

- [ ] **Step 8: Add restrained CSS**

In `content.css`, use neutral dark surfaces, 1px borders, no gradients, no animation, and no page-wide color changes. Required interaction rules:

```css
.xlate-graphics-layer { position: fixed; inset: 0; z-index: 2147483645; pointer-events: none; }
[data-xlate-ocr-button] { position: fixed; width: 24px; height: 24px; pointer-events: auto; opacity: 0; }
[data-xlate-ocr-button][data-visible], [data-xlate-ocr-button]:focus-visible { opacity: 1; }
.xlate-ocr-label { position: fixed; pointer-events: none; overflow: hidden; }
.xlate-coverage-panel { position: fixed; right: 12px; bottom: 12px; max-width: 340px; }
```

- [ ] **Step 9: Run focused/full tests and commit**

```bash
npx vitest run tests/content/graphicsController.test.js tests/content/ocrOverlay.test.js tests/content/coveragePanel.test.js tests/content/coverageStore.test.js tests/background/frameMessaging.test.js
npm test -- --reporter=dot
npm run build:chrome
git -C "$(git rev-parse --show-toplevel)" add AITranslate/extension/src/content/graphicsController.js AITranslate/extension/src/content/ocrOverlay.js AITranslate/extension/src/content/coveragePanel.js AITranslate/extension/src/content/coverageStore.js AITranslate/extension/src/content/content.js AITranslate/extension/src/content/content.css AITranslate/extension/src/background/frameMessaging.js AITranslate/extension/src/popup/popup.html AITranslate/extension/src/popup/popup.js AITranslate/extension/src/popup/popup.css AITranslate/extension/tests/content/graphicsController.test.js AITranslate/extension/tests/content/ocrOverlay.test.js AITranslate/extension/tests/content/coveragePanel.test.js AITranslate/extension/tests/content/coverageStore.test.js AITranslate/extension/tests/background/frameMessaging.test.js
git -C "$(git rev-parse --show-toplevel)" commit -m "feat(ocr): add clean clickable image translations"
```

---

### Task 14: Make deterministic E2E prove replacement, dynamics, providers, languages, and OCR

**Files:**
- Modify: `AITranslate/e2e/chrome-e2e.mjs`
- Modify: `AITranslate/e2e/coverage-audit.mjs`
- Modify: `AITranslate/e2e/package.json`
- Modify: `AITranslate/e2e/screenshots/chrome-e2e.png`
- Modify: `AITranslate/e2e/screenshots/settings.png`

- [ ] **Step 1: Add a real E2E script**

Replace the placeholder in `e2e/package.json`:

```json
"scripts": {
  "test": "node chrome-e2e.mjs",
  "audit:taobao": "node coverage-audit.mjs https://www.taobao.com/"
}
```

- [ ] **Step 2: Make translation deterministic with the fixture’s local OpenAI-compatible endpoint**

Extend the existing HTTP server before its HTML fallback:

```js
if (req.url === "/v1/chat/completions" && req.method === "POST") {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const user = body.messages.at(-1).content;
    const translated = user.includes("\n") || /^\d+\.\s/.test(user)
      ? user.split("\n").map((line) => line.replace(/^(\d+\.\s*)/, "$1DE:")).join("\n")
      : `DE:${user}`;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: translated } }] }));
  });
  return;
}
```

After discovering the extension service worker, persist this provider for the run:

```js
await sw.evaluate(async (apiUrl) => {
  await chrome.storage.local.set({
    settings: {
      settingsSchemaVersion: 2,
      providers: [{
        id: "e2e-local", name: "E2E Local", adapter: "openai-compat",
        apiUrl, apiKey: "", model: "e2e", requiresKey: false, enabled: true,
      }],
      defaultProviderId: "e2e-local",
      fallbackProviderIds: [],
      sourceLang: "zh-CN", targetLang: "de", displayMode: "translation",
      autoTranslateDomains: [],
    },
  });
}, `http://127.0.0.1:${PORT}/v1/chat/completions`);
```

This tests the full extension/service-worker/adapter pipeline without external availability or rate limits.

- [ ] **Step 3: Expand the fixture with every missed surface**

Add to `TEST_PAGE`:

```html
<a id="clickable" href="#clicked"><span>立即</span><b>购买</b></a>
<div id="reveal" style="display:none">稍后显示</div>
<p id="character-data">初始文本</p>
<iframe id="frame" srcdoc="<button>框架按钮</button>"></iframe>
<div id="shadow-host"></div>
<img id="ocr-image" alt="立即领取" width="320" height="120">
<canvas id="ocr-canvas" width="320" height="120"></canvas>
<svg><text id="svg-text" x="5" y="20">领券中心</text></svg>
```

Initialize the open shadow root, draw large Chinese canvas text, derive `#ocr-image.src` from the canvas, reveal `#reveal`, replace `#character-data.firstChild.nodeValue`, and append a lazy node after translation starts.

- [ ] **Step 4: Assert replacement without lost clicks**

After translation settles:

```js
const replacement = await page.evaluate(() => {
  function visibleChineseTextCount(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let count = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || parent.closest("script,style,[data-xlate-ui]")) continue;
      const style = getComputedStyle(parent);
      if (style.display === "none" || style.visibility === "hidden") continue;
      if (/\p{Script=Han}/u.test(node.nodeValue || "")) count += 1;
    }
    return count;
  }
  const link = document.querySelector("#clickable");
  link.click();
  return {
    text: link.textContent,
    href: link.getAttribute("href"),
    clicked: location.hash === "#clicked",
    visibleChineseText: visibleChineseTextCount(document.body),
  };
});
```

Expected: `href` unchanged, `clicked === true`, translated text begins with `DE:`, and zero eligible visible Chinese DOM units remain.

- [ ] **Step 5: Assert dynamic/frame/shadow/attribute/SVG completion**

Wait for coverage state after reveal, character replacement, frame load, shadow insertion, and lazy append. Assert every eligible unit state is `injected`, translated `alt/title/placeholder/aria-label` values are present, SVG text is translated, and `failed === 0`.

- [ ] **Step 6: Assert broad languages and provider configuration**

Import `assert` from `node:assert/strict` at the top of `chrome-e2e.mjs`. On the popup/settings pages, assert:

```js
assert.ok(sourceOptionCount >= 195); // auto + 194 concrete
assert.ok(targetOptionCount >= 194);
for (const name of [
  "Google Gemini", "Kimi (Moonshot)", "MiniMax", "Zhipu GLM (Z.ai)",
  "Custom (OpenAI-compatible)",
]) assert.ok(providerPresetNames.includes(name), `missing provider preset: ${name}`);
```

Record cold and warm time-to-controls-ready. Fail only if controls-ready exceeds 750 ms on the local fixture in three consecutive cold runs; log capability-probe completion separately.

- [ ] **Step 7: Assert real bundled OCR**

Hover `#ocr-image`, click its `译` control, wait for the popover, and assert it contains a non-empty German result. Toggle the per-image overlay, scroll/resize, and assert its bounding box remains within the source image bounds. Repeat with `#ocr-canvas` or `Scan visible graphics`.

- [ ] **Step 8: Upgrade the audit semantics**

Change `coverage-audit.mjs` so `covered` means a runtime unit reached successful `injected`, not merely that the segmenter returned an ancestor. Emit:

```json
{
  "eligibleVisible": 0,
  "translated": 0,
  "injected": 0,
  "failed": 0,
  "unsupported": 0,
  "unsupportedByReason": {},
  "graphicsEligible": 0,
  "graphicsControls": 0,
  "ocrAttempted": 0,
  "ocrSucceeded": 0,
  "mutationCounts": {},
  "frameCounts": {},
  "shadowRootCounts": {}
}
```

Populate these values from the content coverage API plus independent DOM checks.

- [ ] **Step 9: Run E2E twice and commit**

```bash
cd AITranslate/extension
npm run build:chrome
cd ../e2e
npm test
npm test
```

Expected on both runs: replacement, dynamic, frame, shadow, attributes, SVG, providers, 194-language selectors, and OCR assertions pass; screenshots update.

```bash
git -C "$(git rev-parse --show-toplevel)" add AITranslate/e2e/chrome-e2e.mjs AITranslate/e2e/coverage-audit.mjs AITranslate/e2e/package.json AITranslate/e2e/screenshots/chrome-e2e.png AITranslate/e2e/screenshots/settings.png
git -C "$(git rev-parse --show-toplevel)" commit -m "test(e2e): prove full DOM coverage and clickable OCR"
```

---

### Task 15: Run the live Taobao coverage acceptance protocol

**Files:**
- Modify only if a proven defect is found: the smallest source/test file owning that defect
- Evidence output: `/tmp/aitranslate-taobao-v1.1-audit/`

- [ ] **Step 1: Build a clean Chrome artifact**

```bash
cd AITranslate/extension
npm test -- --reporter=dot
npm run build:chrome
```

Expected: all tests pass and `dist/chrome/manifest.json` exists.

- [ ] **Step 2: Launch Chrome for Testing with only this unpacked build**

Use the existing E2E launcher and a fresh profile. Do not test against a different checkout or the registered v1.0 path.

- [ ] **Step 3: Execute the live protocol**

On `https://www.taobao.com/`:

1. Select Chinese (Simplified) → German and the Free Google provider.
2. Set Translation mode and trigger translation.
3. Wait ten seconds.
4. Scroll through the complete loaded page and back to the top.
5. Open top-navigation hover menus and category flyouts.
6. Let carousels rotate through at least two states.
7. Change a search/filter control that replaces existing label text.
8. Click OCR controls on a product/banner image and a canvas/viewport region.
9. Toggle one image overlay, then scroll and resize.
10. Open the compact panel and retry failures once.

- [ ] **Step 4: Generate the live audit**

```bash
cd AITranslate/e2e
AUDIT_OUT_DIR=/tmp/aitranslate-taobao-v1.1-audit node coverage-audit.mjs https://www.taobao.com/
```

Expected acceptance:

```text
eligibleVisible > 0
injected == eligibleVisible
failed == 0 after one retry
graphicsControls == graphicsEligible
ocrSucceeded == ocrAttempted for the selected image and viewport region
```

Any closed shadow root, inaccessible frame, generated CSS string, or low-confidence OCR appears in `unsupportedByReason`; none is silently counted as translated.

- [ ] **Step 5: Fix only evidence-backed failures with TDD**

For each defect, first add a minimal failing unit/E2E fixture reproducing its exact DOM/provider/OCR shape, run it to see the failure, implement the smallest correction, rerun the focused test, then rerun Task 15 from Step 1. Do not add Taobao selector-specific hacks when a semantic root/unit rule fixes the class of defect.

- [ ] **Step 6: Close the acceptance phase without an unscoped commit**

If Step 4 passes, create no additional commit. If Step 5 finds a defect, return to the owning task (Tasks 7–13), add the failing fixture and correction to that task’s exact file list, run that task’s focused/full tests, and commit with its listed `git add` command. Never use `git add -A` in this dirty shared worktree.

---

### Task 16: Version, package, deploy, reload, and verify v1.1.0

**Files:**
- Modify: `AITranslate/extension/manifest.json`
- Modify: `AITranslate/extension/package.json`
- Modify: `AITranslate/extension/src/popup/popup.html` only if the footer is still hard-coded (prefer the existing manifest-derived version)
- Modify: `AITranslate/extension/README.md`
- Modify: `docs/store/listing.md`

- [ ] **Step 1: Set one version everywhere**

Set `version` to `1.1.0` in `manifest.json` and `package.json`. Change the package script archive name to `bilingual-translate-1.1.0.zip`. Run `npm install --package-lock-only --ignore-scripts` from `AITranslate/extension` so the root package-lock metadata also becomes `1.1.0`. Keep popup version rendering sourced from `browser.runtime.getManifest().version`.

- [ ] **Step 2: Document exact capabilities and limits**

Update README/store listing with:

- Translation mode is the upgrade default.
- 194-language catalog with provider-specific availability.
- Provider list including Gemini, Kimi, MiniMax, GLM, and custom OpenAI-compatible.
- Dynamic frame/open-shadow/attribute/SVG coverage.
- Click-to-translate Chinese image/canvas OCR, optional per-image overlay, compact history/failure panel.
- Closed shadow roots and low-confidence OCR are reported explicitly rather than claimed translated.
- OCR image bytes are not logged or persisted.

- [ ] **Step 3: Run the full release gate**

```bash
cd AITranslate/extension
npm test -- --reporter=dot
npm run build:chrome
npm run build:safari
npm run package
cd ../e2e
npm test
```

Expected: all tests pass, both builds succeed, and `AITranslate/extension/dist/bilingual-translate-1.1.0.zip` exists.

- [ ] **Step 4: Verify the package contains local OCR and no secrets**

```bash
unzip -l AITranslate/extension/dist/bilingual-translate-1.1.0.zip | rg 'ocr/(worker|min|core|lang)'
rg -n --hidden --glob '!node_modules/**' --glob '!dist/**' \
  -e 'sk-[A-Za-z0-9]{20,}' \
  -e "api[_-]?key\s*[:=]\s*['\"][^'\"]{8,}['\"]" \
  AITranslate/extension
```

Expected: OCR worker/core/language assets are listed; inspect any secret-scan matches and confirm they are only explicit test placeholders, never a real credential value.

- [ ] **Step 5: Commit the release metadata**

```bash
git -C "$(git rev-parse --show-toplevel)" add AITranslate/extension/manifest.json AITranslate/extension/package.json AITranslate/extension/package-lock.json AITranslate/extension/README.md docs/store/listing.md
git -C "$(git rev-parse --show-toplevel)" commit -m "release: prepare Bilingual Translate 1.1.0"
```

- [ ] **Step 6: Back up the registered v1.0 directory**

From the worktree root, verify both exact paths:

```bash
test -f AITranslate/extension/dist/chrome/manifest.json
test -d "/Users/timur_Abi/All Codex Ai Projects/41_AITranslate/chrome-addon-restore-c6ccdb/AITranslate/chrome-dist"
test ! -e "/Users/timur_Abi/All Codex Ai Projects/41_AITranslate/chrome-addon-restore-c6ccdb/AITranslate/chrome-dist.backup-pre-1.1.0"
cp -a "/Users/timur_Abi/All Codex Ai Projects/41_AITranslate/chrome-addon-restore-c6ccdb/AITranslate/chrome-dist" "/Users/timur_Abi/All Codex Ai Projects/41_AITranslate/chrome-addon-restore-c6ccdb/AITranslate/chrome-dist.backup-pre-1.1.0"
```

Expected: all checks and copy exit 0; the backup is recoverable.

- [ ] **Step 7: Deploy only the tested Chrome artifact**

```bash
rsync -a --delete \
  "/Users/timur_Abi/All Codex Ai Projects/41_AITranslate/addon-logo-naming-publish-f3d3b5/AITranslate/extension/dist/chrome/" \
  "/Users/timur_Abi/All Codex Ai Projects/41_AITranslate/chrome-addon-restore-c6ccdb/AITranslate/chrome-dist/"
```

Expected: the registered directory exactly mirrors the tested `dist/chrome` artifact.

- [ ] **Step 8: Verify deployed bytes before reload**

```bash
node -e 'const m=require("/Users/timur_Abi/All Codex Ai Projects/41_AITranslate/chrome-addon-restore-c6ccdb/AITranslate/chrome-dist/manifest.json"); if(m.version!=="1.1.0") process.exit(1); console.log(m.version)'
shasum -a 256 \
  AITranslate/extension/dist/chrome/background/worker.js \
  "/Users/timur_Abi/All Codex Ai Projects/41_AITranslate/chrome-addon-restore-c6ccdb/AITranslate/chrome-dist/background/worker.js"
```

Expected: prints `1.1.0`; both worker hashes are identical.

- [ ] **Step 9: Reload the unpacked extension and verify the real user browser**

Use the explicitly requested `control-chrome` skill. Before browser UI work, query for an extension-specific API/CLI as required by that skill; if one exists, reload the registered unpacked extension through it. Otherwise connect to the user's named Chrome instance, use the existing Extensions tab to activate Reload for Bilingual Translate, and confirm the popup version changed before touching Taobao. Do not substitute Chrome for Testing or another profile for this deployment check. Only report a user-action blocker after the named Chrome connection and its documented reload surfaces have actually been exhausted. Then use the same Chrome instance on the normal Taobao tab to verify:

- Popup version `v1.1.0` and Translation active.
- New icon remains present.
- At least 194 target languages.
- New provider presets visible/configurable.
- Popup controls appear without the prior two-second blank/lag.
- Eligible Taobao DOM text is replaced while links still click.
- Image hover control opens OCR translation and optional overlay.
- Compact panel reports zero remaining eligible failures after retry.

- [ ] **Step 10: Record the final handoff**

Use Baton with status `done`, exact deployed path, backup path, commit IDs, test/E2E counts, live audit path, and any explicit unsupported buckets. Do not include credentials.

---

## Master acceptance checklist

- [ ] Existing user profile migrates to Translation once and later mode choices persist.
- [ ] Popup performs one settings read and does not block controls on capability probing.
- [ ] Source offers Auto + at least 194 languages; target offers at least 194.
- [ ] Existing providers remain functional.
- [ ] Gemini, Kimi, MiniMax, GLM, and custom OpenAI-compatible presets are present.
- [ ] Cache keys include provider, source, target, and text.
- [ ] One failed item cannot fail successful neighbors.
- [ ] Fallback providers run only when explicitly configured.
- [ ] Clickable DOM elements retain identity, href, event behavior, icons, and layout ownership.
- [ ] Child insertion, character-data replacement, and visibility changes translate automatically.
- [ ] Matching frames and existing/future open shadow roots translate.
- [ ] Enabled semantic attributes and SVG text translate reversibly.
- [ ] Every eligible image/canvas receives a quiet hover/focus control without automatic OCR.
- [ ] OCR uses locally packaged executable/WASM assets and bundled Chinese/English model data.
- [ ] Popover is the default OCR result; per-image overlay is explicit and remains aligned.
- [ ] Compact panel exposes counts, retry, unsupported reasons, and bounded history.
- [ ] Deterministic E2E passes twice.
- [ ] Live Taobao audit has `injected == eligibleVisible`, zero failed after retry, and explicit unsupported buckets.
- [ ] Chrome and Safari builds succeed; the Chrome v1.1.0 package contains the tested local assets.
- [ ] Registered deployment matches the tested build byte-for-byte and has a recoverable backup.
