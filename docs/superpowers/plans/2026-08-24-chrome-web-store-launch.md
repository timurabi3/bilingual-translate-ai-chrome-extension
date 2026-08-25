# Bilingual Translate 1.0 — Chrome Web Store Launch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Bilingual Translate 1.0 to the Chrome Web Store with a policy-clean manifest, an on-device default translator, a redesigned icon that does not resemble Immersive Translate, and complete store assets.

**Architecture:** Keep the existing adapter/dispatcher design. Add a Chrome-only `on-device` adapter backed by the built-in Translator API, which cannot run in a service worker — so it runs in an **offscreen document** driven by the existing background dispatcher, with the one-time language-pack download triggered from the popup (the only extension context that reliably has user activation). Replace the hand-maintained `chrome-dist/` with a single reproducible per-target build.

**Tech Stack:** Manifest V3, vanilla ES modules, esbuild (IIFE bundling for Safari), Vitest + jsdom, Python 3 + Pillow (icon generation), GitHub Pages (privacy policy + landing page).

**Decisions locked in (2026-08-24):**
| Decision | Choice |
|---|---|
| Name | **Unchanged — "Bilingual Translate"** |
| Free default provider | Chrome built-in **Translator API** (on-device); keyless Google demoted to opt-in fallback |
| v1.0 scope | Blockers + review risks + polish (i18n, promo assets, landing page, onboarding) |
| Safari | Chrome first; Safari phase begins only after CWS approval |

**Out of scope for 1.0:** Safari/Xcode shell, App Store submission, iOS target, PDF/video translation.

---

## Context an engineer needs before starting

**The white-edge icon bug (root cause, already diagnosed):** the shipped PNGs are not missing transparency — they have *opaque white* corner pixels. `icon-128.png` pixel `(0,0)` is `(255,255,255,255)`; the rounded-rect corners were rasterized onto a white matte and flattened. Alpha is `255` across the whole image. Any fix must produce genuinely transparent corners, and a test must lock that in.

**The Translator API constraint (verified against Chrome docs):**
- Chrome 138+ / Edge 148+, **desktop only**.
- **Not available in Web Workers** — and an MV3 extension service worker *is* a worker context. The reason given in Chrome's docs is that a "responsible document" is required to evaluate Permissions Policy. So `src/background/worker.js` cannot call it.
- `Translator.create()` requires **user activation** (at minimum to trigger a language-pack download).
- Surface: `'Translator' in self`, `Translator.availability({sourceLanguage, targetLanguage})` → `'available' | 'downloadable' | 'unsupported'`, `Translator.create({sourceLanguage, targetLanguage, monitor})`, `translator.translate(text)`, `translator.translateStreaming(text)`. BCP 47 codes. No `sourceLanguage: 'auto'` — a concrete language is required.
- Language packs are browser-level, so a pack downloaded from the popup is usable from the offscreen document afterwards.

**Architecture consequence:** translation requests keep flowing content script → service worker → dispatcher → adapter. The `on-device` adapter is a thin proxy that forwards to an offscreen document over `runtime.sendMessage`. Task 5 is a spike that must prove this before Tasks 6–9 are built on it.

---

## Amendments — measured findings, 2026-08-24

These come from probing the **user's real branded Chrome 151.0.7922.170** (a throwaway profile, driven over CDP), not from documentation. They override anything above that contradicts them.

### A. The Translator API works, and downloads its model on demand

On a fresh profile, from an ordinary `https://` page:

```
hasTranslator:       true
hasLanguageDetector: true
avail_en_de:  downloadable      avail_zh_de:  downloadable
avail_en_ja:  downloadable      avail_de_en:  downloadable
create() + translate("Hello world, this is a test.")
  → "Hallo Welt, das ist ein Test."
```

`create()` succeeded from `downloadable` state and produced correct German. So the API is live, the model self-downloads on first use, and the whole premise of Phase 2 is sound in the browser this will actually ship to.

### B. `LanguageDetector` is exposed but its model is NOT available — do not build on it

```
LanguageDetector.availability()  → "unavailable"
LanguageDetector.create()        → NotSupportedError: Model not available
```

The global exists, which makes it look usable; it is not. **Do not use `LanguageDetector` to resolve the source language.** Recorded so nobody rediscovers this the expensive way.

### C. BLOCKER introduced by Task 8 — `sourceLang: "auto"` versus the on-device default

`DEFAULT_SETTINGS.sourceLang` is `"auto"`, and Task 8 makes `on-device` the default provider. But `Translator.availability()`/`create()` require concrete BCP 47 codes, and Task 7's adapter throws on `"auto"`. **A fresh install would therefore fail on the very first translate.** Finding B rules out the obvious fix.

**Resolution — implement in Task 7, surfaced in Task 9:** resolve `"auto"` in this order.

1. **The page's own declaration.** The content script reads `document.documentElement.lang`, normalises it to a bare subtag (`zh-CN` → `zh`), and sends it as `sourceLang`. Most real pages declare this — the project's own E2E fixture is `<html lang="zh">`.
2. **Fall back to the popup prompt** already specified in Task 9 when the page declares nothing usable, asking the user to pick a source language.

Never silently reroute to the keyless provider instead: that would move the user's page text off-device without their knowledge, which is exactly the property the on-device default exists to provide.

Task 7's adapter keeps throwing on `"auto"` — that guard is correct and stays. The resolution happens upstream, in the content script, before the adapter is ever reached.

### D. Spike result (Task 5) — **CONFIRMED**. Proceed with Tasks 6–9 as written.

Measured in Chrome for Testing 149, three fresh sessions, plus a branded-Chrome cross-check.

| Context | `'Translator' in self` |
|---|---|
| Control web page | `true` |
| **Offscreen document** | **`true`** ← the answer |

Per the decision table, page `true` + offscreen `true` = **CONFIRMED**. Playwright never surfaced the offscreen document via `pages()`/`backgroundPages()` (raw CDP reports its target type as `background_page`), so it was reached by `runtime.sendMessage` round-trip — a tooling quirk, not an architectural signal.

**`chrome.offscreen.Reason` includes `WORKERS`**, and `createDocument({reasons:["WORKERS"]})` succeeded, verified by `hasDocument()` and by raw CDP. Task 6 keeps that value.

**The offscreen `create()` error is the design confirming itself:**

```
NotAllowedError: Requires a user gesture when availability is "downloading" or "downloadable".
```

Thrown fast and spec-shaped — only a genuinely wired-up API produces that. Its own wording ("when availability is downloading or downloadable") implies no gesture is needed once the state is `available`, which is exactly why Task 9 downloads the pack from the popup and lets the offscreen document use it afterwards.

**Resolved anomaly — do not act on the earlier reading.** The spike measured `'Translator' in self === true` in the Chrome-for-Testing 149 *extension* service worker, contradicting Chrome's docs, and correctly flagged it as needing a branded-Chrome cross-check. That check was run against real Chrome 151 by registering an ordinary page service worker:

```
page → hasTranslator: true
service worker (ServiceWorkerGlobalScope) → hasTranslator: false
```

Branded Chrome behaves as documented. The CfT reading was a quirk of that build, not a reason to drop the offscreen document. **Had it been taken at face value, the tempting "simplification" — calling `Translator` straight from the service worker and deleting Task 6 entirely — would have shipped an extension whose default provider silently fails for every user.**

### E. Content scripts do NOT receive their own `runtime.sendMessage` broadcasts — confirmed, no fix needed

Before implementing Amendment C's upstream language resolution, checked whether `content.js`'s registered listener (also a bare `async (msg) => {...}` that falls through to an implicit `undefined` for message types it doesn't own, e.g. `TRANSLATE_BLOCKS`, which `content.js` itself sends) has the same self-answering hazard Task 6 fixed for `worker.js`/`offscreen.js`.

Measured with a throwaway probe extension: a content script sent itself a message its own listener didn't handle, while the service worker answered it after a real delay. The content script's own listener was **never invoked** for its own outgoing message — confirmed by a log statement inside it that never printed — and the sender correctly received the service worker's delayed response every time.

**Conclusion:** a content script does not receive its own `runtime.sendMessage` broadcasts; the self-answer hazard is specific to two non-tab-scoped extension contexts talking to each other (worker ↔ offscreen), which is exactly the situation Task 6 addressed. `content.js` and `selection.js` need no routing changes — only the language-resolution change below.

### F. Task 7.5 — upstream source-language resolution (new interstitial task, required before Task 8)

Amendment C specified this resolution but didn't audit every call site. Doing so surfaced a gap: `worker.js`'s Alt+A handler sends `TRIGGER_TRANSLATE` with **an empty payload** (`{}`), so `translatePage` receives `sourceLang: undefined` — not the string `"auto"`. A resolver that only checks `sourceLang === "auto"` would silently skip the keyboard-shortcut path. All three entry points into translation were audited:

| Entry point | What `translatePage` receives |
|---|---|
| Alt+A (`worker.js` → `TRIGGER_TRANSLATE`, empty payload) | `sourceLang: undefined` |
| Popup "Translate" click | `sourceLang: sourceSel.value` — `"auto"` or a concrete code |
| Auto-translate-on-load | `sourceLang: s.sourceLang` — `"auto"` by default |

Plus a fourth, parallel path: `selection.js`'s tooltip translate hardcodes `sourceLang: "auto"` at its own send site, entirely outside `translatePage`.

**Files:**
- Modify: `AITranslate/extension/src/common/langs.js`
- Create: `AITranslate/extension/tests/common/langs.test.js`
- Modify: `AITranslate/extension/src/content/content.js`
- Modify: `AITranslate/extension/src/content/selection.js`

- [ ] **Step 1: Write the failing test**

```js
// AITranslate/extension/tests/common/langs.test.js
// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { normalizeLang, resolveSourceLang } from "../../src/common/langs.js";

describe("normalizeLang", () => {
  it("extracts the bare primary subtag", () => {
    expect(normalizeLang("zh-CN")).toBe("zh");
    expect(normalizeLang("en_US")).toBe("en");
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
    expect(resolveSourceLang("auto")).toBe("zh");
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
```

- [ ] **Step 2: Run it to confirm it fails**

```bash
cd AITranslate/extension && npx vitest run tests/common/langs.test.js
```

Expected: FAIL — `normalizeLang`/`resolveSourceLang` are not exported yet.

- [ ] **Step 3: Implement both functions in `langs.js`**

Add to `AITranslate/extension/src/common/langs.js` (keep the existing `LANGS` export unchanged):

```js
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
```

- [ ] **Step 4: Run the test to confirm it passes**

```bash
cd AITranslate/extension && npx vitest run tests/common/langs.test.js
```

Expected: PASS, 6 tests.

- [ ] **Step 5: Resolve once per `translatePage()` call in `content.js`**

```js
import { resolveSourceLang } from "../common/langs.js";
```

```js
async function translatePage({ sourceLang, targetLang }) {
  if (translating) return;
  translating = true;
  try {
    const resolvedSource = resolveSourceLang(sourceLang);
    const blocks = collectBlocks(document.body)
      .filter((b) => !b.el.hasAttribute("data-xlate-orig"))
      .sort((a, b) => viewportDistance(a.el) - viewportDistance(b.el));

    for (let i = 0; i < blocks.length; i += BATCH) {
      await translateBatch(blocks.slice(i, i + BATCH), { sourceLang: resolvedSource, targetLang });
    }
    observeMutations({ sourceLang: resolvedSource, targetLang });
  } finally {
    translating = false;
  }
}
```

This single chokepoint covers all three `translatePage` entry points in the table above — Alt+A's empty payload included, since `resolveSourceLang` treats falsy the same as `"auto"`.

- [ ] **Step 6: Resolve at the selection-tooltip send site in `selection.js`**

```js
import { resolveSourceLang } from "../common/langs.js";
```

```js
    const res = await browser.runtime.sendMessage({
      type: MSG.TRANSLATE_BLOCKS,
      payload: { blocks: [text], sourceLang: resolveSourceLang("auto"), targetLang: undefined },
    });
```

- [ ] **Step 7: Full suite, both builds**

```bash
cd AITranslate/extension && npm test && npm run build:chrome && npm run build:safari
```

Expected: all tests pass (69 prior + 6 new = 75); both builds succeed.

- [ ] **Step 8: Confirm the resolution actually fires, on the real message path**

The project's E2E fixture (`AITranslate/e2e/chrome-e2e.mjs`) is `<html lang="zh">` and calls translate with `sourceLang: "auto"`. Run the E2E test and additionally capture the `TRANSLATE_BLOCKS` payload the content script actually sends — via a `console.log` temporarily added at the top of `requestTranslate` in `content.js`, read back from the page/worker console, then removed before committing — and confirm `sourceLang` arrives at the dispatcher as `"zh"`, not `"auto"`. This distinguishes "the fix works" from "the fix silently no-ops and the E2E passes anyway because Google's keyless endpoint also auto-detects correctly."

- [ ] **Step 9: Commit**

```bash
git add AITranslate/extension/src/common/langs.js AITranslate/extension/tests/common/langs.test.js AITranslate/extension/src/content/content.js AITranslate/extension/src/content/selection.js
git commit -m "feat(content): resolve auto source language to the page's declared lang

Required before Task 8 makes on-device the default provider: the
Translator API rejects sourceLang \"auto\", and two of three translate
entry points (Alt+A, auto-translate-on-load) never touch the popup, so
Task 9's popup prompt alone cannot cover them.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

**Two build outputs exist and have already drifted:** `AITranslate/chrome-dist/` is hand-maintained, `AITranslate/extension/dist/` comes from `build.js`. Task 2 deletes `chrome-dist/` and makes `build.js` the only source of shippable output.

### G. Task 9.5 — unbounded hang in the offscreen translate path (new interstitial task, required before Task 10)

Found while independently verifying Task 9: the project's own E2E test hung indefinitely on step "re-translate to a new language" (an uncached pair), reproduced twice. Root cause, confirmed by reading the actual code: **`src/offscreen/offscreen.js` has no timeout anywhere**, unlike every other adapter in the codebase —

```
keyless.js, anthropic.js, classicMt.js, openaiCompat.js all define:
  const FETCH_TIMEOUT_MS = 30000;
  ... AbortSignal.timeout(FETCH_TIMEOUT_MS) ...
  "${id}: timed out after ${FETCH_TIMEOUT_MS / 1000}s"
```

`offscreen.js`'s `getTranslator()` calls `Translator.create({sourceLanguage, targetLanguage})` with no monitor and no bound. If the pair was never downloaded via the popup's Task 9 flow (or the user skipped that prompt, or used Alt+A on a page whose language they never opened the popup for), `create()` silently starts an unmonitored download attempt that can hang indefinitely — `Translator.create`/`translate` don't accept an `AbortSignal`, so the existing `AbortSignal.timeout` pattern doesn't directly apply; a `Promise.race` timeout is needed instead.

**This is not cosmetic.** `content.js`'s `translatePage()` sets `translating = true` and only clears it in a `finally` block after the awaited call settles. An unbounded hang means `translating` never clears, so `if (translating) return;` silently blocks every subsequent translate attempt on that page too — one stuck request permanently wedges the page, with no visible error.

**Fix — two changes, both in `src/offscreen/offscreen.js` only.** Scoped narrowly to the confirmed, reproduced bug; the popup's own `Translator.create()` call (Task 9) has a visible "Downloading…" state and a user who can just close the popup, so it is not a silent hang in the same way and is left alone here.

1. **Check `availability()` before `create()`.** If the state isn't `"available"`, fail immediately with a clear, actionable error instead of attempting an unbounded inline download. This also means each retry after the user downloads the pack via the popup gets a fresh, honest check — an old design that let `create()` hang could never recover even after a later successful download, since the original stuck promise never settles.
2. **Wrap `create()` and each `translate()` call in a bounded timeout**, defense in depth for the case where `availability()` says `"available"` but the call still stalls.

**Files:**
- Modify: `AITranslate/extension/src/offscreen/offscreen.js`

- [ ] **Step 1: Add the timeout helper and constants**

```js
// Translator.create()/translate() don't accept an AbortSignal (unlike every
// fetch-based adapter in this codebase, which all use AbortSignal.timeout),
// so a Promise.race timeout is the only way to bound them. Without this, an
// uncached language pair hangs the request forever — and since content.js's
// translatePage() only clears its `translating` flag in a finally block
// after this promise settles, an unbounded hang here silently wedges the
// whole page against ever translating again.
const CREATE_TIMEOUT_MS = 8000;
const TRANSLATE_TIMEOUT_MS = 30000; // matches FETCH_TIMEOUT_MS in the other adapters

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`on-device: ${label} timed out after ${ms / 1000}s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
```

- [ ] **Step 2: Rewrite `getTranslator` to check availability first and bound `create()`**

```js
async function getTranslator(sourceLanguage, targetLanguage) {
  const key = `${sourceLanguage}|${targetLanguage}`;
  const cached = translators.get(key);
  if (cached) return cached;

  const state = await Translator.availability({ sourceLanguage, targetLanguage });
  if (state !== "available") {
    throw new Error(
      `on-device: ${sourceLanguage} → ${targetLanguage} needs its language pack downloaded first. Open the popup to download it.`
    );
  }
  const t = await withTimeout(
    Translator.create({ sourceLanguage, targetLanguage }),
    CREATE_TIMEOUT_MS,
    "translator setup"
  );
  translators.set(key, t);
  return t;
}
```

- [ ] **Step 3: Bound each `translate()` call in `handleTranslate`**

```js
async function handleTranslate(payload) {
  if (!supported()) {
    return { ok: false, error: "on-device: Translator API unavailable in this browser" };
  }
  try {
    const { blocks, sourceLang, targetLang } = payload;
    const t = await getTranslator(sourceLang, targetLang);
    const translations = [];
    for (const b of blocks) {
      translations.push(await withTimeout(t.translate(b), TRANSLATE_TIMEOUT_MS, "translate"));
    }
    return { ok: true, translations };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}
```

- [ ] **Step 4: Verify the fix actually closes the hang — reproduce, then confirm it's fixed**

Rebuild, then re-run the E2E test that previously hung:

```bash
cd AITranslate/extension && npm run build:chrome
cd ../e2e && node chrome-e2e.mjs
```

Expected: the test now completes (does not hang) on the re-translate-to-a-new-language step. Given no language pack actually downloads in this sandboxed profile (no path to Chrome's component update server), the realistic outcome is a clean, fast `on-device: ... needs its language pack downloaded first` error surfacing as a per-block error badge — not a hang, and not necessarily a translated result. Confirm the test reaches completion either way (pass or a clean, explicit failure) rather than hanging past the ~35s the timeouts bound it to.

- [ ] **Step 5: Full suite, both builds**

```bash
cd AITranslate/extension && npm test && npm run build:chrome && npm run build:safari
```

Expected: 77 tests still pass (this is a runtime-behavior fix with no new pure logic to unit test — jsdom can't host the real `Translator` global, so coverage is the E2E reproduction in Step 4, consistent with how the rest of `offscreen.js` is verified).

- [ ] **Step 6: Commit**

```bash
git add AITranslate/extension/src/offscreen/offscreen.js
git commit -m "fix(offscreen): bound Translator calls, fail fast on an undownloaded pack

Every other adapter times out via AbortSignal.timeout; Translator.create()/
translate() don't accept a signal, so nothing bounded them, and an
uncached language pair could hang a translate request forever. Since
content.js only clears its translating flag after this promise settles,
the hang silently wedged the whole page against ever translating again.
Found by the project's own E2E test hanging on step 7c.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

### H. Task 10.5 — the "文A" mark and the old magenta palette are still hardcoded in the popup and settings UI (new interstitial task, required before Task 12)

Found while independently verifying Task 10. Task 10 replaced the *toolbar/extensions-page* icon files (`icons/icon-*.png`, `icons/icon.svg`). It did not touch two other places carrying the old identity:

1. **The literal glyph mark.** `src/popup/popup.html` and `src/settings/settings.html` both hardcode `<span class="logo">文<span class="logo-a">A</span></span>` — the exact Chinese-character-plus-Latin-A pairing that is the direct visual collision with Immersive Translate's logo the user asked to fix. This is rendered as real text in both the popup header and the settings sidebar, so a user sees it on every single open, regardless of what the toolbar icon looks like.
2. **The old magenta/pink theme.** Both `popup.css` and `settings.css` define `--accent: #e0457b; --accent-2: #b5359a;` and use it throughout — the logo background gradient, primary buttons, focus rings, selected-provider borders, checkboxes' `accent-color`. `src/background/worker.js` hardcodes the same `#e0457b` for the toolbar error badge. None of this matches the new icon's indigo/violet/mint palette (`#4338CA` → `#7C3AED`, mint `#5EEAD4`), so shipping Task 10 alone would leave the toolbar icon on the new palette while the entire in-app UI stays on the old one — a visibly unfinished-looking split identity, and the in-app mark would still carry the exact collision the user asked to fix.

Confirmed by exhaustive grep that this is the complete scope: `content.css` (the on-page translation styling, visible on every translated page) uses an unrelated neutral blue/red and needs no change; no other file references the old hex or the `文`/`logo-a` markup.

**Files:**
- Modify: `AITranslate/extension/src/popup/popup.html`
- Modify: `AITranslate/extension/src/popup/popup.css`
- Modify: `AITranslate/extension/src/settings/settings.html`
- Modify: `AITranslate/extension/src/settings/settings.css`
- Modify: `AITranslate/extension/src/background/worker.js`

- [ ] **Step 1: Replace the popup's text mark with the real icon**

In `popup.html`, replace:
```html
    <span class="logo">文<span class="logo-a">A</span></span>
```
with:
```html
    <img class="logo" src="../icons/icon-64.png" alt="Bilingual Translate" />
```
(64px source for a 30px display box — crisp at 2x on retina. Path is dist-relative: `popup/popup.html` → `../icons/` matches the build output layout already verified in Task 10 — `icons/` sits alongside `popup/`, `settings/`, `background/`, `content/`, `offscreen/` in both `dist/chrome/` and `dist/safari/`.)

In `popup.css`, replace the `.logo`/`.logo-a` block:
```css
.logo {
  display: inline-flex; align-items: center; justify-content: center;
  width: 30px; height: 30px; border-radius: 9px;
  background: linear-gradient(135deg, var(--accent), var(--accent-2));
  font-size: 15px; font-weight: 700; color: #fff; line-height: 1;
}
.logo-a { font-size: 11px; transform: translateY(-3px); margin-left: -1px; }
```
with:
```css
.logo { width: 30px; height: 30px; flex: 0 0 auto; display: block; }
```
No `border-radius` here — the PNG already has its rounded corners baked in with real alpha (Task 10/11), so clipping it again in CSS is redundant at best and a mismatched double-round at worst. `.logo-a` is deleted outright: nothing references it once the text content is gone.

- [ ] **Step 2: The same replacement in settings**

In `settings.html`, replace:
```html
        <span class="logo">文<span class="logo-a">A</span></span>
```
with:
```html
        <img class="logo" src="../icons/icon-96.png" alt="Bilingual Translate" />
```
(96px source for a 38px display box — comfortably over 2x.)

In `settings.css`, replace the `.logo`/`.logo-a` block:
```css
.logo {
  display: inline-flex; align-items: center; justify-content: center;
  width: 38px; height: 38px; border-radius: 11px; flex: 0 0 auto;
  background: linear-gradient(135deg, var(--accent), var(--accent-2));
  font-size: 19px; font-weight: 700; color: #fff;
}
.logo-a { font-size: 13px; transform: translateY(-4px); }
```
with:
```css
.logo { width: 38px; height: 38px; flex: 0 0 auto; display: block; }
```

- [ ] **Step 3: Retheme both `:root` blocks to match the new icon**

In both `popup.css` and `settings.css`, change:
```css
  --accent: #e0457b;
  --accent-2: #b5359a;
```
to:
```css
  --accent: #4338CA;
  --accent-2: #7C3AED;
```
Every other `:root` variable (`--bg`, `--card`, `--line`, `--text`, `--muted`, `--blue`, `--green`, etc.) stays exactly as-is — this is a two-line change per file, not a redesign. Every rule that already references `var(--accent)`/`var(--accent-2)` (buttons, focus rings, checkboxes, the selected-provider border) picks up the new color automatically; do not hand-edit those individual rules.

- [ ] **Step 4: Match the toolbar badge color**

In `worker.js`, change:
```js
      browser.action.setBadgeBackgroundColor({ color: "#e0457b" });
```
to:
```js
      browser.action.setBadgeBackgroundColor({ color: "#4338CA" });
```

- [ ] **Step 5: Confirm nothing was missed**

```bash
cd AITranslate/extension && grep -rn "e0457b\|b5359a\|logo-a" src/ && echo "FOUND STALE REFS — fix before proceeding" || echo "clean"
```
Expected: `clean`.

- [ ] **Step 6: Build and visually confirm**

```bash
cd AITranslate/extension && npm test && npm run build:chrome && npm run build:safari
```
Expected: 93 tests still pass (this task changes no logic, only markup/CSS/one color literal — no new tests needed); both builds succeed. Then open `dist/chrome/popup/popup.html` and `dist/chrome/settings/settings.html` directly in a browser tab (or via the same Chrome-for-Testing pattern used elsewhere in this plan) and confirm: the popup header and settings sidebar now show the real stacked-bars icon, not "文A"; buttons, the selected-provider border, and checkboxes render in indigo/violet, not magenta/pink.

- [ ] **Step 7: Commit**

```bash
git add AITranslate/extension/src/popup/popup.html AITranslate/extension/src/popup/popup.css AITranslate/extension/src/settings/settings.html AITranslate/extension/src/settings/settings.css AITranslate/extension/src/background/worker.js
git commit -m "fix(ui): replace the 文A text mark and old magenta palette with the new icon

Task 10 only replaced the toolbar/extensions-page icon files. The popup
and settings pages still hardcoded the literal glyph pairing that
collided with Immersive Translate's logo, plus the old #e0457b/#b5359a
theme throughout both pages' buttons, focus states, and the toolbar
error badge — leaving the in-app UI on a different identity than the
toolbar icon.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

### I. Task 15.5 — the settings detail pane doesn't know "on-device" exists (new interstitial task, required before Task 18)

Found while independently verifying Task 15 (its agent hit this and correctly routed around it for the screenshot rather than fixing it — flagged, not fixed, out of that task's scope). `AITranslate/extension/src/settings/settings.js`'s `ADAPTER_TYPES` array, the `p.adapter !== "keyless"` field-visibility check, and `worker.js`'s `TEST_PROVIDER` handler all predate the on-device adapter (Task 7) and were never updated for it. Three concrete, confirmed problems, all in the settings detail pane for whichever provider has `adapter === "on-device"` — which, since Task 8, is the provider every fresh install defaults to:

1. **Silent provider corruption — the serious one.** `ADAPTER_TYPES` has no `on-device` entry. `selectField()` builds a real `<select>` from that array and tries to mark the option matching `p.adapter` as selected — none matches, so no `<option>` gets `selected`, and the browser falls back to displaying whatever option is first in DOM order (`ADAPTER_TYPES[0]`, `"Free (Google Translate)"`). The dropdown *shows* the wrong label — but the real danger is what happens if the user clicks it: `onChange` fires `p.adapter = v` unconditionally, so selecting **any** option — including the one already wrongly displayed — silently rewrites `p.adapter` from `"on-device"` to `"keyless"` (or whatever they picked), while `p.name` stays `"On-device (Chrome, private)"`. Since on-device is the *default* provider, this means a user who merely opens the dropdown to see what's there can silently convert their default provider into one that sends page text to Google's endpoint, while the UI keeps calling it "On-device (Chrome, private)" everywhere else. That directly defeats the "private by default" promise this entire redesign (Tasks 6–9.5) was built around.
2. **API URL / API key fields shown for a provider that needs neither.** `if (p.adapter !== "keyless") { …show URL+key fields… }` doesn't know about `"on-device"` either, so the on-device row shows two empty, pointless fields — undermining the "no key, no signup" claim made in the store listing and landing page (both written in this same session).
3. **The Test button always fails for on-device, regardless of real state.** `worker.js`'s `TEST_PROVIDER` handler hardcodes `adapter.translate(["Hello world"], "auto", "de", ...)`. The on-device adapter (Task 7) deliberately throws on a literal `"auto"` source language — that guard is correct and stays. The result: clicking Test on the on-device provider *always* reports failure, even when the user's actual configured language pair is fully downloaded and working. A false "it's broken" signal on the extension's own default, private-by-default feature.

All three share the same root cause and are fixed together in one pass, so the detail pane is verified as a whole rather than patched three times.

**Files:**
- Modify: `AITranslate/extension/src/settings/settings.js`
- Modify: `AITranslate/extension/src/background/worker.js`

- [ ] **Step 1: Add the missing `ADAPTER_TYPES` entry**

Add an entry for `on-device`, positioned first to match its position as `PRESETS[0]` and the provider list's own ordering:

```js
const ADAPTER_TYPES = [
  { value: "on-device", label: "On-device (Chrome, private)", hint: "Runs locally via Chrome's built-in Translator API. No key, no signup, nothing ever leaves your device." },
  { value: "keyless", label: "Free (Google Translate)", hint: "Google's free endpoint. No key, no signup, works immediately." },
  { value: "openai-compat", label: "OpenAI-compatible (OpenAI, DeepSeek, Groq, Ollama…)", hint: "Any service that speaks the OpenAI /chat/completions API. Pick the model below or type your own." },
  { value: "classic-mt", label: "Classic MT (DeepL / Google Cloud)", hint: "Dedicated translation APIs instead of LLMs. Usually cheaper and faster for whole pages." },
  { value: "anthropic", label: "Anthropic (Claude)", hint: "Claude directly via Anthropic's /v1/messages API." },
];
```

Do not add an `ADAPTER_TEMPLATES["on-device"]` entry — `ADAPTER_TEMPLATES[v] || {}` already defaults to `{}` for any id not in that map, which is exactly correct for on-device (it has no URL/model to prefill). Adding an explicit empty entry would be redundant.

Update the stale fallback index — `ADAPTER_TYPES[1]` was an arbitrary leftover from before this array had five entries, not a meaningful choice:

```js
const adapterMeta = ADAPTER_TYPES.find((t) => t.value === p.adapter) || ADAPTER_TYPES[0];
```

- [ ] **Step 2: Give on-device its own branch in the field-visibility logic**

Replace the two-way `if (p.adapter !== "keyless") { … } else { … }` with a three-way branch — on-device needs neither URL/key/model fields nor the classic-mt variant picker, same as keyless, but with its own accurate hint:

```js
  if (p.adapter === "keyless") {
    host.appendChild(hint("No key needed — this is the free default."));
  } else if (p.adapter === "on-device") {
    host.appendChild(hint("No key, no network — translation runs locally using Chrome's built-in Translator API."));
  } else {
    host.appendChild(
      field("API URL", p.apiUrl, (v) => {
        p.apiUrl = v;
        persist();
      })
    );
    host.appendChild(
      field("API key", p.apiKey, (v) => {
        p.apiKey = v;
        persist();
      }, "password")
    );

    if (p.adapter === "classic-mt") {
      const VARIANT_URLS = {
        deepl: "https://api-free.deepl.com/v2/translate",
        "google-cloud": "https://translation.googleapis.com/language/translate/v2",
      };
      host.appendChild(
        selectField(
          "Service",
          [
            { value: "deepl", label: "DeepL" },
            { value: "google-cloud", label: "Google Cloud Translate" },
          ],
          p.variant || "deepl",
          (v) => {
            p.variant = v;
            if (!p.apiUrl || Object.values(VARIANT_URLS).includes(p.apiUrl)) p.apiUrl = VARIANT_URLS[v];
            persist();
            renderDetail();
          }
        )
      );
    } else {
      host.appendChild(
        field("Model", p.model, (v) => {
          p.model = v;
          persist();
        }, "text", modelSuggestionsFor(p))
      );
    }
  }
```

The `classic-mt`/model-field logic inside the `else` branch is unchanged from the current code — only the outer two-way branch became three-way.

- [ ] **Step 3: Give the Test button a source language on-device can actually accept**

In `worker.js`'s `TEST_PROVIDER` handler:

```js
    case MSG.TEST_PROVIDER:
      try {
        const adapter = getAdapter(msg.payload.adapter);
        // The on-device adapter rejects a literal "auto" (the Translator API
        // needs a concrete source language); every other adapter accepts it.
        const src = msg.payload.adapter === "on-device" ? "en" : "auto";
        const out = await adapter.translate(["Hello world"], src, "de", msg.payload);
        return { ok: true, sample: out[0] };
      } catch (e) {
        return { ok: false, error: String(e.message || e) };
      }
```

This makes Test reflect real state — it now fails only when the en→de pack genuinely isn't downloaded yet, not unconditionally.

- [ ] **Step 4: Verify all five provider types render correctly, not just on-device**

This change touches shared branching logic — a mistake here could regress `keyless`, `openai-compat`, `classic-mt`, or `anthropic`, not just fix `on-device`. Using the Chrome-for-Testing/Playwright pattern used throughout this project, load the built extension's settings page and click through the detail pane for **all five** provider rows (add one of each missing type from "Add from presets" if the seeded list doesn't already have them), confirming for each:
- The dropdown displays the correct label and stays selected as itself (not falling back to a different option)
- The hint text matches the selected type
- `on-device` and `keyless` show no API URL/key fields; the other three do
- `classic-mt` still shows its Service (DeepL / Google Cloud) picker; the other BYOK types show the Model field instead
- Clicking each row's own dropdown and re-selecting the same option leaves `p.adapter` unchanged (confirm via `chrome.storage.local.get` afterward) — this is the direct regression check for the corruption bug in finding 1

Then confirm the Test button: click it for `on-device` and for `keyless` (the only providers guaranteed to attempt a real request in this sandboxed profile without a BYOK key) and quote the actual result text shown. For on-device, the plan's own established precedent (Task 9.5) is a clean, fast, worded error — `on-device: en → de needs its language pack downloaded first...` or similar — is the expected, acceptable outcome here (no real pack can download in this sandbox); a **hang** or an "auto"/source-language-shaped error would mean Step 3 didn't take effect.

- [ ] **Step 5: Full suite, both builds**

```bash
cd AITranslate/extension && npm test && npm run build:chrome && npm run build:safari
```

Expected: 93 tests still pass (this is UI-branching logic with no new pure functions to unit test; Step 4's interactive pass across all five provider types is the real coverage, consistent with how the rest of `settings.js` has been verified all session). Both builds succeed.

- [ ] **Step 6: Commit**

```bash
git add AITranslate/extension/src/settings/settings.js AITranslate/extension/src/background/worker.js
git commit -m "fix(settings): on-device adapter type was missing from the detail pane

ADAPTER_TYPES, the API-key field visibility check, and TEST_PROVIDER's
hardcoded source language all predate the on-device adapter (Task 7)
and never accounted for it. Worst consequence: the adapter-type
dropdown had no matching option for on-device, so it silently fell
back to displaying (and, on any click, silently switching to) 'Free
(Google Translate)' — meaning a user could unknowingly convert their
default provider away from on-device while the UI kept calling it
'On-device (Chrome, private)'. Also fixed: API URL/key fields shown
for a provider that needs neither, and the Test button unconditionally
failing on-device regardless of real pack state.

Found independently while verifying Task 15's store screenshots.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## File Structure

**Created:**
| Path | Responsibility |
|---|---|
| `AITranslate/extension/src/offscreen/offscreen.html` | Minimal document host for the Translator API |
| `AITranslate/extension/src/offscreen/offscreen.js` | Owns `Translator` instances, answers translate/availability messages |
| `AITranslate/extension/src/background/offscreenClient.js` | Creates the offscreen doc on demand, round-trips messages |
| `AITranslate/extension/src/adapters/onDevice.js` | `on-device` adapter — proxies to offscreen |
| `AITranslate/extension/src/common/dom.js` | Safe DOM builders replacing `innerHTML` |
| `AITranslate/extension/src/onboarding/welcome.html`/`.css`/`.js` | First-run page |
| `AITranslate/extension/_locales/{en,de,zh_CN,es,fr,ja}/messages.json` | i18n catalogs |
| `AITranslate/extension/tools/make_icons.py` | Icon generator (correct alpha) |
| `AITranslate/extension/tools/png.mjs` | Dependency-free PNG reader for tests |
| `AITranslate/extension/tests/icons/alpha.test.js` | Locks the transparent-corner regression |
| `AITranslate/extension/tests/adapters/onDevice.test.js` | On-device adapter unit tests |
| `AITranslate/extension/tests/common/dom.test.js` | XSS-safety tests |
| `docs/PRIVACY.md`, `docs/index.html` | Privacy policy + landing page (GitHub Pages) |
| `docs/store/listing.md` | Listing copy + permission justifications |
| `.github/workflows/ci.yml` | Test + build on push |

**Modified:** `manifest.json`, `build.js`, `package.json`, `src/presets.js`, `src/background/storage.js`, `src/background/worker.js`, `src/adapters/registry.js`, `src/settings/settings.js`, `src/popup/popup.{html,js,css}`, `src/common/messages.js`, both READMEs.

**Deleted:** `AITranslate/chrome-dist/` (entire directory).

---

# Phase 0 — Foundation

## Task 1: Get the test suite running and add CI

**Files:**
- Modify: `AITranslate/extension/package.json`
- Create: `.github/workflows/ci.yml`

- [ ] **Step 1: Install dependencies**

```bash
cd AITranslate/extension && npm install
```

Expected: `node_modules/` created, no errors. (`npm test` currently fails with `sh: vitest: command not found` purely because dependencies were never installed.)

- [ ] **Step 2: Run the existing suite to establish a baseline**

```bash
cd AITranslate/extension && npm test
```

Expected: the existing tests (adapters, segmentation, dispatch, injection, domains) pass. If any fail, fix them before continuing — every later task depends on a green baseline.

- [ ] **Step 3: Create the CI workflow**

```yaml
# .github/workflows/ci.yml
name: CI
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: AITranslate/extension
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - run: npm ci
      - run: npm test
      - run: npm run build:chrome
```

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/ci.yml AITranslate/extension/package-lock.json
git commit -m "ci: run tests and Chrome build on push"
```

---

## Task 2: One canonical build; kill the chrome-dist drift; version 1.0.0

`chrome-dist/` is a hand-maintained copy that already differs from `build.js` output. Two outputs means shipping stale code. `build.js` becomes the only producer, with a per-target manifest so the Chrome-only `offscreen` permission never reaches Safari.

**Files:**
- Modify: `AITranslate/extension/build.js`
- Modify: `AITranslate/extension/package.json`
- Modify: `AITranslate/extension/manifest.json`
- Delete: `AITranslate/chrome-dist/`

- [ ] **Step 1: Add target support to `build.js`**

Replace the top-of-file constants and the manifest-rewrite block:

```js
const SRC = "src";
const TARGET = (process.argv.find((a) => a.startsWith("--target=")) || "--target=chrome").split("=")[1];
if (!["chrome", "safari"].includes(TARGET)) {
  throw new Error(`Unknown --target=${TARGET} (expected chrome|safari)`);
}
const OUT = `dist/${TARGET}`;
```

Then replace the manifest-rewrite section at the bottom of the file:

```js
// Rewrite manifest: strip "type: module" and point paths at dist-relative files.
const manifest = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
manifest.background = { service_worker: "background/worker.js" };
manifest.action.default_popup = "popup/popup.html";
manifest.options_ui.page = "settings/settings.html";
manifest.content_scripts[0].js = ["content/content.js", "content/selection.js"];
manifest.content_scripts[0].css = ["content/content.css"];

if (TARGET === "safari") {
  // Safari has no chrome.offscreen; declaring the permission would be a dead entry.
  manifest.permissions = manifest.permissions.filter((p) => p !== "offscreen");
}

fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`\nBuilt to ${OUT}/ (target: ${TARGET}).`);
```

Add `offscreen/offscreen.html` to the `STATIC` array and `"offscreen/offscreen.js"` to `ENTRIES` (the files arrive in Task 6; add the entries now so the build shape is final):

```js
const ENTRIES = {
  "background/worker.js": "src/background/worker.js",
  "content/content.js": "src/content/content.js",
  "content/selection.js": "src/content/selection.js",
  "popup/popup.js": "src/popup/popup.js",
  "settings/settings.js": "src/settings/settings.js",
  "offscreen/offscreen.js": "src/offscreen/offscreen.js",
  "onboarding/welcome.js": "src/onboarding/welcome.js",
};
```

Also copy `_locales/` alongside icons (catalogs arrive in Task 12; the copy is a no-op until then):

```js
// Copy locale catalogs if present.
if (fs.existsSync("_locales")) {
  fs.cpSync("_locales", path.join(OUT, "_locales"), { recursive: true });
}
```

- [ ] **Step 2: Add build scripts and align the version**

In `package.json`, set `"version": "1.0.0"` and replace the `scripts` block:

```json
"scripts": {
  "test": "vitest run",
  "test:watch": "vitest",
  "build": "npm run build:chrome && npm run build:safari",
  "build:chrome": "node build.js --target=chrome",
  "build:safari": "node build.js --target=safari",
  "package": "npm run build:chrome && cd dist/chrome && zip -r ../bilingual-translate-1.0.0.zip . -x '.*'"
}
```

- [ ] **Step 3: Set the manifest version to 1.0.0**

In `AITranslate/extension/manifest.json`, change `"version": "0.2.0"` to `"version": "1.0.0"`.

- [ ] **Step 4: Delete the stale hand-maintained output**

```bash
git rm -r AITranslate/chrome-dist
```

- [ ] **Step 5: Verify the build produces a loadable extension**

```bash
cd AITranslate/extension && npm run build:chrome && ls dist/chrome
```

Expected: `manifest.json`, `background/`, `content/`, `popup/`, `settings/`, `icons/`. (`offscreen/` and `onboarding/` will appear once Tasks 6 and 17 land; until then esbuild errors on the missing entry — temporarily comment those two `ENTRIES` lines out and restore them in Task 6/17.)

- [ ] **Step 6: Update the install instructions in both READMEs**

Replace every reference to `chrome-dist/` with `AITranslate/extension/dist/chrome/`, and note that it is produced by `npm run build:chrome`.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "build: single per-target build output, drop hand-maintained chrome-dist, v1.0.0"
```

---

# Phase 1 — Policy and security fixes

## Task 3: Remove the unused `scripting` and redundant `activeTab` permissions

Unused permissions are a documented Chrome Web Store rejection reason. `grep -rn "scripting\|executeScript" src/` returns **zero** hits. `activeTab` grants temporary host access on user gesture, which is redundant because the extension already declares `host_permissions: ["<all_urls>"]` plus a static `<all_urls>` content script. `browser.tabs.query`/`sendMessage` as used in `popup.js` and `worker.js` need neither permission — only `tab.id` is read, and `tab.id` is not gated.

**Files:**
- Modify: `AITranslate/extension/manifest.json`

- [ ] **Step 1: Narrow the permissions**

```json
"permissions": ["storage", "offscreen"],
"host_permissions": ["<all_urls>"],
```

(`offscreen` is added here because Task 6 needs it; `storage` stays; `activeTab` and `scripting` are removed.)

- [ ] **Step 2: Rebuild and load unpacked, then verify nothing regressed**

```bash
cd AITranslate/extension && npm run build:chrome
```

Load `dist/chrome/` at `chrome://extensions` → Developer mode → Load unpacked. Verify by hand:
1. Popup opens and lists languages.
2. Clicking **Translate** translates the page.
3. `Alt+A` translates the page.
4. Selecting text shows the tooltip.

Expected: all four still work. If (1)–(3) break, the cause is `tabs.query` returning no tab — re-add only `activeTab`, never `scripting`.

- [ ] **Step 3: Run the E2E test**

```bash
cd AITranslate/e2e && npm install && node chrome-e2e.mjs
```

Expected: the test page translates and the assertion passes. Update the extension path inside `chrome-e2e.mjs` from `chrome-dist` to `../extension/dist/chrome` first.

- [ ] **Step 4: Commit**

```bash
git add AITranslate/extension/manifest.json AITranslate/e2e/chrome-e2e.mjs
git commit -m "fix(manifest): drop unused scripting and redundant activeTab permissions"
```

---

## Task 4: Fix the settings-page XSS

`src/settings/settings.js` interpolates user-controlled values into `innerHTML` at lines 133, 153 and 169. Provider `name` is user-entered **and arrives via the JSON import feature**, so a shared config file can inject markup into the options page. This is both a real vulnerability and a reviewer red flag.

**Files:**
- Create: `AITranslate/extension/src/common/dom.js`
- Create: `AITranslate/extension/tests/common/dom.test.js`
- Modify: `AITranslate/extension/src/settings/settings.js`

- [ ] **Step 1: Write the failing test**

```js
// AITranslate/extension/tests/common/dom.test.js
// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { el, text } from "../../src/common/dom.js";

describe("dom helpers", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("text() never interprets markup", () => {
    const span = text("span", '<img src=x onerror="alert(1)">');
    document.body.appendChild(span);
    expect(span.querySelector("img")).toBeNull();
    expect(span.textContent).toBe('<img src=x onerror="alert(1)">');
  });

  it("el() applies className and children without parsing HTML", () => {
    const node = el("li", { className: "row" }, text("span", "<b>x</b>"));
    expect(node.className).toBe("row");
    expect(node.querySelector("b")).toBeNull();
    expect(node.textContent).toBe("<b>x</b>");
  });

  it("el() sets properties, not attributes, for checked inputs", () => {
    const box = el("input", { type: "checkbox", checked: true });
    expect(box.checked).toBe(true);
  });
});
```

- [ ] **Step 2: Run it to confirm it fails**

```bash
cd AITranslate/extension && npx vitest run tests/common/dom.test.js
```

Expected: FAIL — `Failed to resolve import "../../src/common/dom.js"`.

- [ ] **Step 3: Implement the helpers**

```js
// AITranslate/extension/src/common/dom.js
// Safe DOM builders. Nothing here ever parses a string as HTML, so
// user-supplied values (provider names, imported configs, hostnames)
// cannot inject markup.

/** el("li", {className, title, type, checked, onclick}, ...children) */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    node[k] = v; // property assignment, never setAttribute with raw strings
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

/** text("span", value) — value is always rendered literally. */
export function text(tag, value, props = {}) {
  const node = el(tag, props);
  node.textContent = String(value ?? "");
  return node;
}

/** Remove all children without parsing or replacing markup. */
export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}
```

- [ ] **Step 4: Run the test to confirm it passes**

```bash
cd AITranslate/extension && npx vitest run tests/common/dom.test.js
```

Expected: PASS, 3 tests.

- [ ] **Step 5: Replace every `innerHTML` use in `settings.js`**

Add the import at the top of `src/settings/settings.js`:

```js
import { el, text, clear } from "../common/dom.js";
```

Replace the provider list body (currently lines ~128–147):

```js
function renderList() {
  const ul = document.getElementById("provider-list");
  clear(ul);
  for (const p of settings.providers) {
    const name = text("span", p.name, { className: "name" });
    name.onclick = () => {
      selectedId = p.id;
      render();
    };

    const badges = el("span", { className: "badges" });
    if (settings.defaultProviderId === p.id) {
      badges.appendChild(text("em", "default", { className: "default" }));
    }

    const box = el("input", {
      type: "checkbox",
      checked: !!p.enabled,
      title: "Enable or disable this provider",
    });
    box.onchange = async (e) => {
      p.enabled = e.target.checked;
      await persist();
    };

    ul.appendChild(el("li", { className: p.id === selectedId ? "selected" : "" }, name, badges, box));
  }
```

Replace the preset list body (currently lines ~149–162):

```js
  const presetUl = document.getElementById("preset-list");
  clear(presetUl);
  for (const preset of PRESETS) {
    const btn = text("button", `+ ${preset.name}`);
    btn.onclick = async () => {
      const clone = { ...preset, id: uid(), enabled: true };
      settings.providers.push(clone);
      selectedId = clone.id;
      await persist();
      render();
    };
    presetUl.appendChild(el("li", {}, btn));
  }
```

Replace the auto-translate domain list body (currently lines ~164–178):

```js
  const autoUl = document.getElementById("auto-list");
  clear(autoUl);
  for (const d of settings.autoTranslateDomains || []) {
    const btn = text("button", "✕", { title: "Stop auto-translating this site" });
    btn.onclick = async () => {
      settings.autoTranslateDomains = (settings.autoTranslateDomains || []).filter((x) => x !== d);
      await persist();
      renderList();
    };
    autoUl.appendChild(el("li", {}, text("span", d, { className: "name" }), btn));
  }
}
```

In `renderDetail()` replace `host.innerHTML = "";` with `clear(host);` and `host.innerHTML = '<p class="empty">…</p>';` with:

```js
    host.appendChild(text("p", "Select a provider to edit.", { className: "empty" }));
```

Also replace the two `wrap.innerHTML = \`<span>${...}</span>\`` uses near lines 83 and 106 with `wrap.appendChild(text("span", label));` (and `labelText` respectively), clearing `wrap` first if it may already contain nodes.

- [ ] **Step 6: Verify no `innerHTML` remains**

```bash
cd AITranslate/extension && grep -rn "innerHTML" src/ || echo "CLEAN"
```

Expected: `CLEAN`.

- [ ] **Step 7: Run the full suite and check the page by hand**

```bash
cd AITranslate/extension && npm test && npm run build:chrome
```

Expected: all tests pass. Then reload the extension, open Settings, and confirm the provider list, preset buttons, auto-translate list, and detail pane all render and remain interactive. Add a provider literally named `<img src=x onerror=alert(1)>` and confirm the name renders as visible text with no dialog.

- [ ] **Step 8: Commit**

```bash
git add AITranslate/extension/src/common/dom.js AITranslate/extension/tests/common/dom.test.js AITranslate/extension/src/settings/settings.js
git commit -m "fix(settings): eliminate innerHTML XSS via imported provider names"
```

---

# Phase 2 — On-device Translator API

## Task 5: SPIKE — prove the Translator API works from an offscreen document

**This task is a gate.** Tasks 6–9 assume the API is reachable from an offscreen document without user activation once a language pack is downloaded. That is a reasoned inference from Chrome's docs, not a documented guarantee. Verify it before building on it. Timebox: 1 hour.

**Files:** temporary throwaway (do not commit the scratch extension).

- [ ] **Step 1: Build a minimal probe extension**

Create a scratch directory with:

```json
{
  "manifest_version": 3,
  "name": "TranslatorProbe",
  "version": "1.0",
  "permissions": ["offscreen"],
  "background": { "service_worker": "sw.js" }
}
```

```js
// sw.js
async function probe() {
  await chrome.offscreen.createDocument({
    url: "off.html",
    reasons: ["WORKERS"],
    justification: "Runs the built-in Translator API, unavailable in service workers.",
  });
  const res = await chrome.runtime.sendMessage({ probe: true });
  console.log("PROBE RESULT", res);
}
chrome.runtime.onInstalled.addListener(probe);
```

```html
<!-- off.html --><!doctype html><meta charset="utf-8"><script src="off.js"></script>
```

```js
// off.js
chrome.runtime.onMessage.addListener((msg, _s, respond) => {
  if (!msg.probe) return;
  (async () => {
    const out = { hasTranslator: "Translator" in self };
    try {
      out.availability = await Translator.availability({ sourceLanguage: "en", targetLanguage: "de" });
      const t = await Translator.create({ sourceLanguage: "en", targetLanguage: "de" });
      out.sample = await t.translate("Hello world");
    } catch (e) {
      out.error = String(e && e.message ? e.message : e);
    }
    respond(out);
  })();
  return true;
});
```

- [ ] **Step 2: Load it and read the service-worker console**

Load unpacked at `chrome://extensions`, click the extension's **service worker** link, read `PROBE RESULT`.

- [ ] **Step 3: Decide the branch based on the result**

| Result | Meaning | Action |
|---|---|---|
| `hasTranslator: true`, `sample: "Hallo Welt"` | Offscreen works fully | **Proceed with Tasks 6–9 as written.** |
| `hasTranslator: true`, `availability: "downloadable"`, error mentioning user activation | Works, but the pack must be downloaded from an activated context | **Proceed as written** — Task 9 downloads from the popup, which has activation. Re-run the probe after downloading to confirm `create()` then succeeds offscreen. |
| `hasTranslator: false` | Offscreen documents do not expose the API | **Fallback:** move the adapter into the content script (`src/content/onDeviceLocal.js`), calling `Translator` in the page document, and have `content.js` bypass the background dispatcher for this provider. Note that a site's `Permissions-Policy: translator=()` will then disable it — detect and fall back to keyless. |
| `reasons: ["WORKERS"]` rejected | Wrong offscreen reason enum | Log `chrome.offscreen.Reason` and pick the closest valid value; keep the justification string accurate. |

- [ ] **Step 4: Record the outcome**

Append a short "Spike result" section to this plan file stating which branch was taken and the observed values. Do not skip this — Tasks 6–9 read differently depending on the branch.

- [ ] **Step 5: Commit the finding only**

```bash
git add docs/superpowers/plans/2026-08-24-chrome-web-store-launch.md
git commit -m "docs: record Translator API offscreen spike result"
```

---

## Task 6: Offscreen document plumbing

**Files:**
- Create: `AITranslate/extension/src/offscreen/offscreen.html`
- Create: `AITranslate/extension/src/offscreen/offscreen.js`
- Create: `AITranslate/extension/src/background/offscreenClient.js`
- Modify: `AITranslate/extension/src/common/messages.js`

- [ ] **Step 1: Add the message types**

```js
// AITranslate/extension/src/common/messages.js
export const MSG = {
  TRANSLATE_BLOCKS: "TRANSLATE_BLOCKS",
  TRANSLATE_RESULT: "TRANSLATE_RESULT",
  GET_SETTINGS: "GET_SETTINGS",
  SAVE_SETTINGS: "SAVE_SETTINGS",
  TEST_PROVIDER: "TEST_PROVIDER",
  TRIGGER_TRANSLATE: "TRIGGER_TRANSLATE",
  SET_DISPLAY_MODE: "SET_DISPLAY_MODE",
  // On-device Translator API (Chrome only, runs in the offscreen document).
  OD_TRANSLATE: "OD_TRANSLATE",       // {blocks, sourceLang, targetLang} -> {ok, translations}
  OD_AVAILABILITY: "OD_AVAILABILITY", // {sourceLang, targetLang} -> {ok, state}
};
```

- [ ] **Step 2: Create the offscreen document**

```html
<!-- AITranslate/extension/src/offscreen/offscreen.html -->
<!doctype html>
<meta charset="utf-8" />
<title>Bilingual Translate — on-device translator host</title>
<script type="module" src="offscreen.js"></script>
```

```js
// AITranslate/extension/src/offscreen/offscreen.js
// Hosts the Chrome built-in Translator API. The extension service worker cannot
// call it (worker contexts are excluded), so all on-device translation is
// delegated here and answered over runtime messaging.
import { MSG } from "../common/messages.js";

const translators = new Map(); // `${src}|${tgt}` -> Translator

function supported() {
  return "Translator" in self;
}

async function getTranslator(sourceLanguage, targetLanguage) {
  const key = `${sourceLanguage}|${targetLanguage}`;
  const cached = translators.get(key);
  if (cached) return cached;
  const t = await Translator.create({ sourceLanguage, targetLanguage });
  translators.set(key, t);
  return t;
}

browser.runtime.onMessage.addListener(async (msg) => {
  if (msg.type === MSG.OD_AVAILABILITY) {
    if (!supported()) return { ok: true, state: "unsupported" };
    try {
      const state = await Translator.availability({
        sourceLanguage: msg.payload.sourceLang,
        targetLanguage: msg.payload.targetLang,
      });
      return { ok: true, state };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  }

  if (msg.type === MSG.OD_TRANSLATE) {
    if (!supported()) {
      return { ok: false, error: "on-device: Translator API unavailable in this browser" };
    }
    try {
      const { blocks, sourceLang, targetLang } = msg.payload;
      const t = await getTranslator(sourceLang, targetLang);
      const translations = [];
      for (const b of blocks) translations.push(await t.translate(b));
      return { ok: true, translations };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  }
  return undefined; // not ours
});
```

- [ ] **Step 3: Create the background-side client**

```js
// AITranslate/extension/src/background/offscreenClient.js
// Creates the offscreen document on demand and round-trips messages to it.
// Chrome-only: browser.offscreen does not exist in Safari.

const OFFSCREEN_URL = "offscreen/offscreen.html";
let creating = null; // de-dupes concurrent creation

export function offscreenSupported() {
  return typeof browser !== "undefined" && !!browser.offscreen;
}

async function hasDocument() {
  if (!browser.runtime.getContexts) return false;
  const contexts = await browser.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
  });
  return contexts.length > 0;
}

export async function ensureOffscreen() {
  if (!offscreenSupported()) throw new Error("on-device: offscreen documents unsupported");
  if (await hasDocument()) return;
  if (creating) return creating;
  creating = browser.offscreen
    .createDocument({
      url: OFFSCREEN_URL,
      reasons: ["WORKERS"],
      justification:
        "Runs the Chrome built-in Translator API, which is unavailable in extension service workers.",
    })
    .finally(() => {
      creating = null;
    });
  return creating;
}

export async function askOffscreen(type, payload) {
  await ensureOffscreen();
  const res = await browser.runtime.sendMessage({ type, payload });
  if (!res) throw new Error("on-device: no response from offscreen document");
  if (!res.ok) throw new Error(res.error || "on-device: unknown error");
  return res;
}
```

- [ ] **Step 4: Guard the worker against answering offscreen messages**

The offscreen document and the service worker share `runtime.onMessage`. Add an early return at the top of the listener in `src/background/worker.js` so the worker ignores its own on-device round-trips:

```js
browser.runtime.onMessage.addListener(async (msg) => {
  // Handled by the offscreen document, not here.
  if (msg.type === MSG.OD_TRANSLATE || msg.type === MSG.OD_AVAILABILITY) return undefined;
  switch (msg.type) {
```

- [ ] **Step 5: Restore the offscreen entry in `build.js`**

Uncomment `"offscreen/offscreen.js"` in `ENTRIES` and add `"offscreen/offscreen.html"` to `STATIC` (both from Task 2).

- [ ] **Step 6: Build and confirm the document is created**

```bash
cd AITranslate/extension && npm run build:chrome
```

Reload unpacked, then at `chrome://extensions` open the service worker console and run:

```js
await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })
```

Expected: an empty array before any translation, and a one-element array after the first on-device translation (Task 7).

- [ ] **Step 7: Commit**

```bash
git add AITranslate/extension/src/offscreen AITranslate/extension/src/background/offscreenClient.js AITranslate/extension/src/common/messages.js AITranslate/extension/src/background/worker.js AITranslate/extension/build.js
git commit -m "feat(offscreen): host document for the built-in Translator API"
```

---

## Task 7: The `on-device` adapter

**Files:**
- Create: `AITranslate/extension/src/adapters/onDevice.js`
- Create: `AITranslate/extension/tests/adapters/onDevice.test.js`
- Modify: `AITranslate/extension/src/adapters/registry.js`

- [ ] **Step 1: Write the failing test**

```js
// AITranslate/extension/tests/adapters/onDevice.test.js
import { describe, it, expect, vi } from "vitest";
import { createOnDeviceAdapter } from "../../src/adapters/onDevice.js";

describe("on-device adapter", () => {
  it("forwards blocks to the offscreen document and returns translations", async () => {
    const ask = vi.fn().mockResolvedValue({ ok: true, translations: ["Hallo", "Welt"] });
    const adapter = createOnDeviceAdapter({ askOffscreen: ask });
    const out = await adapter.translate(["Hello", "World"], "en", "de");
    expect(out).toEqual(["Hallo", "Welt"]);
    expect(ask).toHaveBeenCalledWith("OD_TRANSLATE", {
      blocks: ["Hello", "World"],
      sourceLang: "en",
      targetLang: "de",
    });
  });

  it("rejects 'auto' source because the Translator API needs a concrete language", async () => {
    const ask = vi.fn();
    const adapter = createOnDeviceAdapter({ askOffscreen: ask });
    await expect(adapter.translate(["Hi"], "auto", "de")).rejects.toThrow(/source language/i);
    expect(ask).not.toHaveBeenCalled();
  });

  it("surfaces offscreen errors verbatim", async () => {
    const ask = vi.fn().mockRejectedValue(new Error("on-device: Translator API unavailable"));
    const adapter = createOnDeviceAdapter({ askOffscreen: ask });
    await expect(adapter.translate(["Hi"], "en", "de")).rejects.toThrow(/unavailable/);
  });

  it("returns an empty array without calling offscreen when given no blocks", async () => {
    const ask = vi.fn();
    const adapter = createOnDeviceAdapter({ askOffscreen: ask });
    expect(await adapter.translate([], "en", "de")).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run it to confirm it fails**

```bash
cd AITranslate/extension && npx vitest run tests/adapters/onDevice.test.js
```

Expected: FAIL — `Failed to resolve import "../../src/adapters/onDevice.js"`.

- [ ] **Step 3: Implement the adapter**

```js
// AITranslate/extension/src/adapters/onDevice.js
// Chrome built-in Translator API (on-device, no network, no key).
// The API is unavailable in worker contexts, so the real call happens in the
// offscreen document; this adapter is the service-worker-side proxy.
import { askOffscreen as defaultAsk } from "../background/offscreenClient.js";
import { MSG } from "../common/messages.js";

/** Dependency-injected so it is unit-testable without browser globals. */
export function createOnDeviceAdapter({ askOffscreen }) {
  return {
    id: "on-device",
    async translate(blocks, sourceLang, targetLang) {
      if (!blocks.length) return [];
      // Translator.availability()/create() require concrete BCP 47 codes.
      if (!sourceLang || sourceLang === "auto") {
        throw new Error(
          "On-device translation needs an explicit source language. Pick one in the popup, or switch provider."
        );
      }
      const res = await askOffscreen(MSG.OD_TRANSLATE, { blocks, sourceLang, targetLang });
      return res.translations;
    },
  };
}

export const onDeviceAdapter = createOnDeviceAdapter({ askOffscreen: defaultAsk });
```

- [ ] **Step 4: Run the test to confirm it passes**

```bash
cd AITranslate/extension && npx vitest run tests/adapters/onDevice.test.js
```

Expected: PASS, 4 tests.

- [ ] **Step 5: Register the adapter**

```js
// AITranslate/extension/src/adapters/registry.js
import { keylessAdapter } from "./keyless.js";
import { openaiCompatAdapter } from "./openaiCompat.js";
import { classicMtAdapter } from "./classicMt.js";
import { anthropicAdapter } from "./anthropic.js";
import { onDeviceAdapter } from "./onDevice.js";

const ADAPTERS = {
  "on-device": onDeviceAdapter,
  keyless: keylessAdapter,
  "openai-compat": openaiCompatAdapter,
  "classic-mt": classicMtAdapter,
  anthropic: anthropicAdapter,
};

export function getAdapter(id) {
  const a = ADAPTERS[id];
  if (!a) throw new Error(`Unknown adapter: ${id}`);
  return a;
}
```

- [ ] **Step 6: Extend the registry test**

Add to `AITranslate/extension/tests/adapters/registry.test.js`:

```js
it("resolves the on-device adapter", () => {
  expect(getAdapter("on-device").id).toBe("on-device");
});
```

- [ ] **Step 7: Run the full suite**

```bash
cd AITranslate/extension && npm test
```

Expected: all green.

- [ ] **Step 8: Commit**

```bash
git add AITranslate/extension/src/adapters AITranslate/extension/tests/adapters
git commit -m "feat(adapters): on-device Translator API adapter"
```

---

## Task 8: Make on-device the default, demote keyless to opt-in

**Files:**
- Modify: `AITranslate/extension/src/presets.js`
- Modify: `AITranslate/extension/src/background/storage.js`
- Modify: `AITranslate/extension/tests/background/storage.test.js`

- [ ] **Step 1: Add the preset and relabel keyless honestly**

```js
// AITranslate/extension/src/presets.js — first two entries
export const PRESETS = [
  {
    id: "on-device",
    name: "On-device (Chrome, private)",
    adapter: "on-device",
    apiUrl: "",
    apiKey: "",
    model: "",
  },
  {
    id: "keyless",
    name: "Google Translate (free, unofficial endpoint)",
    adapter: "keyless",
    apiUrl: "",
    apiKey: "",
    model: "",
  },
  // …existing openai / deepseek / groq / openrouter / ollama / deepl / google-cloud / anthropic entries unchanged
];
```

The keyless rename matters: the listing and privacy policy must describe this provider accurately, and "Free (Google Translate)" implies an official Google integration that does not exist.

- [ ] **Step 2: Update the seeded defaults**

```js
// AITranslate/extension/src/background/storage.js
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
  displayMode: "bilingual",
  autoTranslateDomains: [],
};
```

- [ ] **Step 3: Add a migration for existing installs**

Existing users have `defaultProviderId: "keyless"` in storage. Do **not** silently switch their provider — that changes where their data goes. Instead, add the new provider to their list while leaving their default alone. Append to `loadSettings`:

```js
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
```

- [ ] **Step 4: Write tests for the defaults and the migration**

Add to `AITranslate/extension/tests/background/storage.test.js`:

```js
it("defaults to the on-device provider", () => {
  expect(DEFAULT_SETTINGS.defaultProviderId).toBe("on-device");
  expect(DEFAULT_SETTINGS.providers[0].adapter).toBe("on-device");
});

it("adds on-device to pre-1.0 installs without changing their default", async () => {
  const stored = {
    providers: [{ id: "keyless", name: "Free (Google Translate)", adapter: "keyless", enabled: true }],
    defaultProviderId: "keyless",
  };
  browser.storage.local.get = async () => ({ settings: stored });
  const out = await loadSettings();
  expect(out.defaultProviderId).toBe("keyless");
  expect(out.providers.some((p) => p.adapter === "on-device")).toBe(true);
});
```

Match the existing mock style already used in that file for `browser.storage.local`.

- [ ] **Step 5: Run the suite**

```bash
cd AITranslate/extension && npm test
```

Expected: all green.

- [ ] **Step 6: Commit**

```bash
git add AITranslate/extension/src/presets.js AITranslate/extension/src/background/storage.js AITranslate/extension/tests/background/storage.test.js
git commit -m "feat: default to on-device translation, relabel keyless provider accurately"
```

---

## Task 9: Language-pack download UX in the popup

`Translator.create()` requires user activation to download a pack. The popup is the one extension context where activation is guaranteed — the user just clicked the toolbar icon. Packs are browser-level, so downloading here makes them usable from the offscreen document afterwards.

**Files:**
- Modify: `AITranslate/extension/src/popup/popup.html`
- Modify: `AITranslate/extension/src/popup/popup.js`
- Modify: `AITranslate/extension/src/popup/popup.css`

- [ ] **Step 1: Add the download prompt markup**

Insert into `popup.html`, directly above the existing `#status` element:

```html
<div id="pack" hidden>
  <p id="pack-msg"></p>
  <button id="pack-btn" type="button">Download language pack</button>
  <progress id="pack-progress" max="100" value="0" hidden></progress>
</div>
```

- [ ] **Step 2: Style it**

```css
/* popup.css */
#pack {
  margin: 8px 0;
  padding: 8px;
  border-radius: 8px;
  background: rgba(99, 102, 241, 0.1);
  font-size: 12px;
}
#pack-msg { margin: 0 0 6px; }
#pack progress { width: 100%; margin-top: 6px; }
```

- [ ] **Step 3: Wire the flow**

Add to `popup.js`:

```js
// The Translator API needs user activation to fetch a language pack, and the
// popup is the only extension context that reliably has it. Packs are
// browser-level, so downloading here unlocks the offscreen document too.
async function refreshPackState(sourceLang, targetLang) {
  const box = document.getElementById("pack");
  const msg = document.getElementById("pack-msg");
  const btn = document.getElementById("pack-btn");
  const bar = document.getElementById("pack-progress");

  const settings = await getSettings();
  const provider = settings.providers.find((p) => p.id === settings.defaultProviderId);
  if (!provider || provider.adapter !== "on-device" || !("Translator" in self)) {
    box.hidden = true;
    return;
  }
  if (!sourceLang || sourceLang === "auto") {
    box.hidden = false;
    btn.hidden = true;
    bar.hidden = true;
    msg.textContent = "On-device translation needs a specific source language — pick one above.";
    return;
  }

  let state;
  try {
    state = await Translator.availability({ sourceLanguage: sourceLang, targetLanguage: targetLang });
  } catch {
    box.hidden = true;
    return;
  }

  if (state === "available") {
    box.hidden = true;
    return;
  }

  box.hidden = false;
  if (state === "unsupported") {
    btn.hidden = true;
    bar.hidden = true;
    msg.textContent = `On-device translation does not support ${sourceLang} → ${targetLang}. Pick another provider in Settings.`;
    return;
  }

  // state === "downloadable"
  btn.hidden = false;
  bar.hidden = true;
  msg.textContent = `Download the ${sourceLang} → ${targetLang} language pack to translate on your device.`;
  btn.onclick = async () => {
    btn.disabled = true;
    bar.hidden = false;
    msg.textContent = "Downloading…";
    try {
      await Translator.create({
        sourceLanguage: sourceLang,
        targetLanguage: targetLang,
        monitor(m) {
          m.addEventListener("downloadprogress", (e) => {
            bar.value = Math.round(e.loaded * 100);
          });
        },
      });
      box.hidden = true;
    } catch (e) {
      msg.textContent = `Download failed: ${e.message || e}`;
      bar.hidden = true;
    } finally {
      btn.disabled = false;
    }
  };
}
```

Call it at the end of `init()` and from the `change` handlers on both language selects:

```js
  await refreshPackState(sourceSel.value, targetSel.value);
  sourceSel.addEventListener("change", () => refreshPackState(sourceSel.value, targetSel.value));
  targetSel.addEventListener("change", () => refreshPackState(sourceSel.value, targetSel.value));
```

- [ ] **Step 4: Verify by hand**

```bash
cd AITranslate/extension && npm run build:chrome
```

Reload unpacked. In the popup pick source `English` and target `German`:
1. First open → the download prompt appears with a button.
2. Click it → the progress bar advances, then the prompt disappears.
3. Click **Translate** on an English page → it translates with no network request to any translation endpoint (confirm in DevTools → Network).
4. Set source to `auto` → the prompt explains a specific source language is required.

- [ ] **Step 5: Commit**

```bash
git add AITranslate/extension/src/popup
git commit -m "feat(popup): language-pack download flow for on-device translation"
```

---

# Phase 3 — Icon redesign

## Task 10: Generate a new icon with correct alpha

**Design rationale:** the current mark (magenta rounded square + 文 + A) is structurally identical to Immersive Translate's. Since the name is unchanged, the icon carries all of the differentiation. The new mark is **three stacked text bars** — two white lines (the original paragraph) and one mint line beneath them (its translation), on a deep indigo→violet gradient. It encodes exactly what the product does, reads at 16px, and shares neither the colour family nor the glyph pair with Immersive Translate.

**Files:**
- Create: `AITranslate/extension/tools/make_icons.py`
- Modify: `AITranslate/extension/icons/icon.svg`
- Replace: all `AITranslate/extension/icons/icon-*.png`

- [ ] **Step 1: Write the generator**

```python
#!/usr/bin/env python3
"""Generate extension icons with a genuine alpha channel.

The previous icons were rasterized onto a white matte and flattened, so the
rounded-rect corners shipped as opaque white pixels (255,255,255,255) and
showed as white edges on Chrome's dark toolbar. Everything here is drawn on a
fully transparent canvas at 4x and downsampled with LANCZOS, so corners keep
alpha 0 and edges stay clean.

Usage:  python3 tools/make_icons.py
"""
from PIL import Image, ImageDraw

SIZES = [16, 32, 48, 64, 96, 128, 256, 512]
SS = 4                      # supersample factor
RADIUS_RATIO = 0.22         # matches the original rx=112/512
GRAD_TOP = (67, 56, 202)    # indigo  #4338CA
GRAD_BOT = (124, 58, 237)   # violet  #7C3AED
INK = (255, 255, 255)       # original text
ACCENT = (94, 234, 212)     # mint #5EEAD4 — the translated line

# (y_center, width, colour, alpha) as fractions of the canvas
BARS = [
    (0.355, 0.60, INK, 255),
    (0.495, 0.44, INK, 140),
    (0.680, 0.54, ACCENT, 255),
]
BAR_H = 0.085
BAR_X = 0.20


def diagonal_gradient(n):
    """Small gradient, later scaled up — far faster than a per-pixel loop at 2048px."""
    g = Image.new("RGB", (256, 256))
    px = g.load()
    for y in range(256):
        for x in range(256):
            t = (x + y) / 510.0
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(GRAD_TOP, GRAD_BOT))
    return g.resize((n, n), Image.BILINEAR)


def make_icon(size):
    n = size * SS
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))   # transparent — this is the fix

    mask = Image.new("L", (n, n), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, n - 1, n - 1], radius=int(n * RADIUS_RATIO), fill=255
    )
    img.paste(diagonal_gradient(n).convert("RGBA"), (0, 0), mask)

    bars = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(bars)
    h = BAR_H * n
    for ycenter, width, colour, alpha in BARS:
        x0 = BAR_X * n
        x1 = x0 + width * n
        y0 = ycenter * n - h / 2
        d.rounded_rectangle([x0, y0, x1, y0 + h], radius=h / 2, fill=(*colour, alpha))
    img = Image.alpha_composite(img, bars)

    return img.resize((size, size), Image.LANCZOS)


def main():
    for s in SIZES:
        icon = make_icon(s)
        out = f"icons/icon-{s}.png"
        icon.save(out)
        corner = icon.getpixel((0, 0))
        centre = icon.getpixel((s // 2, s // 2))
        assert corner[3] == 0, f"{out}: corner alpha {corner[3]}, expected 0"
        assert centre[3] == 255, f"{out}: centre alpha {centre[3]}, expected 255"
        print(f"{out}  corner={corner}  centre={centre}")


if __name__ == "__main__":
    main()
```

- [ ] **Step 2: Run it**

```bash
cd AITranslate/extension && python3 tools/make_icons.py
```

Expected output — every line must show `corner=(0, 0, 0, 0)`:

```
icons/icon-16.png  corner=(0, 0, 0, 0)  centre=(...)
…
icons/icon-512.png  corner=(0, 0, 0, 0)  centre=(...)
```

If any assertion fires, the icon is still being flattened — do not proceed.

- [ ] **Step 3: Update the SVG source to match**

```xml
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#4338CA"/>
      <stop offset="1" stop-color="#7C3AED"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#g)"/>
  <rect x="102.4" y="159.5" width="307.2" height="43.5" rx="21.8" fill="#ffffff"/>
  <rect x="102.4" y="231.2" width="225.3" height="43.5" rx="21.8" fill="#ffffff" opacity="0.55"/>
  <rect x="102.4" y="326.4" width="276.5" height="43.5" rx="21.8" fill="#5EEAD4"/>
</svg>
```

- [ ] **Step 4: Look at the result at real size**

Reload the extension and check the toolbar icon on both a light and a dark Chrome theme. The white L-shaped edge must be gone. Also check it in `chrome://extensions` (48px) and the puzzle-piece overflow menu (16px).

- [ ] **Step 5: Commit**

```bash
git add AITranslate/extension/tools/make_icons.py AITranslate/extension/icons
git commit -m "feat(icons): new stacked-lines mark, genuine alpha channel, no white edges"
```

---

## Task 11: Lock the transparent-corner regression with a test

The white-edge bug shipped once. A test makes it impossible to ship twice.

**Files:**
- Create: `AITranslate/extension/tools/png.mjs`
- Create: `AITranslate/extension/tests/icons/alpha.test.js`

- [ ] **Step 1: Write the failing test**

```js
// AITranslate/extension/tests/icons/alpha.test.js
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { decodePng } from "../../tools/png.mjs";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../icons");
const SIZES = [16, 32, 48, 64, 96, 128, 256, 512];

describe("icon alpha channel", () => {
  it.each(SIZES)("icon-%i.png has fully transparent corners", (size) => {
    const { width, height, pixel } = decodePng(readFileSync(join(ICONS_DIR, `icon-${size}.png`)));
    expect(width).toBe(size);
    expect(height).toBe(size);
    for (const [x, y] of [
      [0, 0],
      [width - 1, 0],
      [0, height - 1],
      [width - 1, height - 1],
    ]) {
      expect(pixel(x, y)[3], `corner (${x},${y}) of icon-${size}.png must be transparent`).toBe(0);
    }
  });

  it.each(SIZES)("icon-%i.png is opaque at the centre", (size) => {
    const { width, height, pixel } = decodePng(readFileSync(join(ICONS_DIR, `icon-${size}.png`)));
    expect(pixel(Math.floor(width / 2), Math.floor(height / 2))[3]).toBe(255);
  });
});
```

- [ ] **Step 2: Run it to confirm it fails**

```bash
cd AITranslate/extension && npx vitest run tests/icons/alpha.test.js
```

Expected: FAIL — `Failed to resolve import "../../tools/png.mjs"`.

- [ ] **Step 3: Implement the PNG reader (no dependencies)**

```js
// AITranslate/extension/tools/png.mjs
// Minimal PNG reader: enough to check pixels in tests without adding a dependency.
// Handles 8-bit RGBA/RGB non-interlaced, which is what our generator emits.
import { inflateSync } from "node:zlib";

const FILTER = { NONE: 0, SUB: 1, UP: 2, AVERAGE: 3, PAETH: 4 };

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG");

  let pos = 8;
  let width = 0;
  let height = 0;
  let colourType = 0;
  let bitDepth = 0;
  const idat = [];

  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colourType = data[9];
      if (bitDepth !== 8) throw new Error(`unsupported bit depth ${bitDepth}`);
      if (data[12] !== 0) throw new Error("interlaced PNGs unsupported");
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
    pos += 12 + len;
  }

  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colourType];
  if (!channels) throw new Error(`unsupported colour type ${colourType}`);

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);

  let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src++];
    const row = out.subarray(y * stride, (y + 1) * stride);
    raw.copy(row, 0, src, src + stride);
    src += stride;
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? row[x - channels] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= channels ? prev[x - channels] : 0;
      switch (filter) {
        case FILTER.NONE: break;
        case FILTER.SUB: row[x] = (row[x] + a) & 0xff; break;
        case FILTER.UP: row[x] = (row[x] + b) & 0xff; break;
        case FILTER.AVERAGE: row[x] = (row[x] + ((a + b) >> 1)) & 0xff; break;
        case FILTER.PAETH: row[x] = (row[x] + paeth(a, b, c)) & 0xff; break;
        default: throw new Error(`unknown filter ${filter}`);
      }
    }
  }

  return {
    width,
    height,
    channels,
    /** @returns {[number,number,number,number]} RGBA; alpha is 255 when the image has none. */
    pixel(x, y) {
      const o = (y * width + x) * channels;
      if (channels === 4) return [out[o], out[o + 1], out[o + 2], out[o + 3]];
      if (channels === 3) return [out[o], out[o + 1], out[o + 2], 255];
      throw new Error(`pixel() unsupported for ${channels} channels`);
    },
  };
}
```

- [ ] **Step 4: Run the test to confirm it passes**

```bash
cd AITranslate/extension && npx vitest run tests/icons/alpha.test.js
```

Expected: PASS, 16 tests (8 sizes × 2 assertions).

- [ ] **Step 5: Prove the test would have caught the original bug**

Temporarily flatten one icon onto white and confirm the test fails:

```bash
cd AITranslate/extension && python3 -c "
from PIL import Image
i = Image.open('icons/icon-128.png')
bg = Image.new('RGBA', i.size, (255,255,255,255))
Image.alpha_composite(bg, i).save('/tmp/flat.png')
" && cp icons/icon-128.png /tmp/good.png && cp /tmp/flat.png icons/icon-128.png && npx vitest run tests/icons/alpha.test.js; cp /tmp/good.png icons/icon-128.png
```

Expected: the run FAILS on `icon-128.png` corners, then the original is restored. Re-run `npx vitest run tests/icons/alpha.test.js` to confirm it is green again.

- [ ] **Step 6: Commit**

```bash
git add AITranslate/extension/tools/png.mjs AITranslate/extension/tests/icons
git commit -m "test(icons): assert transparent corners on every icon size"
```

---

# Phase 4 — Internationalisation

## Task 12: `_locales` catalogs and message extraction

The Chrome Web Store indexes localised listings separately, and a *translation* extension that ships English-only is leaving discovery on the table. Ship `en`, `de`, `zh_CN`, `es`, `fr`, `ja`.

**Files:**
- Create: `AITranslate/extension/_locales/{en,de,zh_CN,es,fr,ja}/messages.json`
- Modify: `AITranslate/extension/manifest.json`
- Modify: `src/popup/popup.html`, `src/settings/settings.html`, `src/popup/popup.js`, `src/settings/settings.js`

- [ ] **Step 1: Create the English catalog**

```json
{
  "extName":        { "message": "Bilingual Translate" },
  "extDescription": { "message": "Free, open-source bilingual inline page translation. On-device by default, or bring your own API key for any provider." },
  "actionTitle":    { "message": "Bilingual Translate" },
  "cmdTranslate":   { "message": "Translate the current page" },
  "popupTranslate": { "message": "Translate" },
  "popupSource":    { "message": "From" },
  "popupTarget":    { "message": "To" },
  "popupProvider":  { "message": "Provider" },
  "popupAutoSite":  { "message": "Always translate this site" },
  "modeBilingual":  { "message": "Bilingual" },
  "modeOriginal":   { "message": "Original only" },
  "modeTranslation":{ "message": "Translation only" },
  "packDownload":   { "message": "Download language pack" },
  "packPrompt":     { "message": "Download the $SRC$ → $TGT$ language pack to translate on your device.", "placeholders": { "src": { "content": "$1" }, "tgt": { "content": "$2" } } },
  "packDownloading":{ "message": "Downloading…" },
  "settingsTitle":  { "message": "Settings" },
  "settingsProviders": { "message": "Providers" },
  "settingsAddPreset": { "message": "Add a provider" },
  "settingsAutoSites": { "message": "Auto-translate sites" },
  "settingsTest":   { "message": "Test" },
  "settingsSave":   { "message": "Save" }
}
```

- [ ] **Step 2: Reference the catalog from the manifest**

```json
"name": "__MSG_extName__",
"description": "__MSG_extDescription__",
"default_locale": "en",
```

and inside `action`: `"default_title": "__MSG_actionTitle__"`, and inside `commands.translate-page`: `"description": "__MSG_cmdTranslate__"`.

- [ ] **Step 3: Localise the UI at runtime**

Add `data-i18n` attributes to the static labels in `popup.html` and `settings.html`, e.g. `<label data-i18n="popupSource">From</label>`, then add this to both `popup.js` and `settings.js`:

```js
// Replace [data-i18n] text with the localised message; the inline English
// text stays as the fallback if a key is ever missing.
function localise() {
  for (const node of document.querySelectorAll("[data-i18n]")) {
    const msg = browser.i18n.getMessage(node.dataset.i18n);
    if (msg) node.textContent = msg;
  }
}
```

Call `localise()` as the first statement of each page's `init()`.

- [ ] **Step 4: Create the other five catalogs**

Copy `en/messages.json` to each of `de`, `zh_CN`, `es`, `fr`, `ja` and translate the `message` values, keeping every key and placeholder identical.

- [ ] **Step 5: Verify**

```bash
cd AITranslate/extension && npm run build:chrome && ls dist/chrome/_locales
```

Expected: all six locale directories present. Reload unpacked; the extension name and popup labels must still render correctly. Switch Chrome's UI language to German and confirm the popup follows.

- [ ] **Step 6: Commit**

```bash
git add AITranslate/extension/_locales AITranslate/extension/manifest.json AITranslate/extension/src
git commit -m "feat(i18n): localise UI and listing metadata into 6 languages"
```

---

# Phase 5 — Store assets and submission

## Task 13: Privacy policy

A public privacy-policy URL is **mandatory** — the extension stores API keys and transmits page text to third parties. It must describe the on-device default, the unofficial Google endpoint, and the BYO-key providers accurately.

**Files:**
- Create: `docs/PRIVACY.md`

- [ ] **Step 1: Write the policy**

```markdown
# Privacy Policy — Bilingual Translate

_Last updated: 2026-08-24_

Bilingual Translate has no servers, no accounts, and no analytics. We do not
collect, store, transmit, or sell any personal data. There is no telemetry of
any kind.

## What is stored, and where

All settings — your chosen languages, display mode, provider list, API keys, and
auto-translate site list — are stored using your browser's local extension
storage on your own device. They are never uploaded anywhere by this extension.

API keys you enter are sent **only** to the provider endpoint you configured
them for, and only as part of a translation request you initiated.

## Where page text goes

When you translate a page, the text of that page is sent to whichever provider
you have selected. This depends entirely on your configuration:

| Provider | Where your text goes |
|---|---|
| **On-device (Chrome, private)** — the default | Nowhere. Translation runs locally in Chrome's built-in translator. No network request is made. |
| **Google Translate (free, unofficial endpoint)** | Google, via `translate.googleapis.com/translate_a/single`. This is an undocumented public endpoint, not an official Google Cloud product, and is not covered by a service agreement between us and Google. It may change or stop working at any time. |
| **OpenAI, DeepSeek, Groq, OpenRouter, Anthropic, DeepL, Google Cloud Translate** | The endpoint you configured, under that provider's own privacy policy and terms. |
| **Ollama (local)** | Your own machine. |
| **Custom provider** | Whatever URL you entered. |

We do not see, log, proxy, or retain any of this text. Requests go directly from
your browser to the provider you chose.

## Permissions, and why each is needed

- **`storage`** — saves your settings and provider list on your device.
- **`offscreen`** — hosts Chrome's built-in on-device translator, which cannot
  run in an extension service worker.
- **`<all_urls>` host permission** — the extension inserts translations into the
  page you are reading. Because you may want to translate any page, it needs
  access to any page. It does nothing until you invoke it, except on sites you
  explicitly added to the auto-translate list.

## Children

This extension is not directed at children and collects no data from anyone.

## Changes

Material changes will be reflected here with an updated date, and in the
extension's changelog.

## Contact

Open an issue: https://github.com/timurabi3/bilingual-translate/issues
```

Replace the repository URL with the real one before publishing.

- [ ] **Step 2: Commit**

```bash
git add docs/PRIVACY.md
git commit -m "docs: privacy policy for store submission"
```

---

## Task 14: Landing page on GitHub Pages

One page satisfies three separate store fields: privacy policy URL, homepage URL, and support URL.

**Files:**
- Create: `docs/index.html`

- [ ] **Step 1: Build a single self-contained page**

`docs/index.html` should be one file with inlined CSS, no external requests, containing: the new icon, the name, a one-line pitch ("Read any page in two languages at once — on-device, free, no account"), a screenshot, a feature list, an "Install from the Chrome Web Store" button, a provider table, a link to `PRIVACY.md`, and a GitHub issues link for support. Match the icon palette (`#4338CA` → `#7C3AED`, mint `#5EEAD4`) and include a `prefers-color-scheme: dark` block.

- [ ] **Step 2: Enable Pages**

In the GitHub repository settings → Pages → Source: `main` branch, `/docs` folder. Note the resulting URL — it is needed in Task 16.

- [ ] **Step 3: Verify it loads and renders on mobile**

Open the Pages URL and check it at 375px width.

- [ ] **Step 4: Commit**

```bash
git add docs/index.html
git commit -m "docs: landing page for store listing and support URL"
```

---

## Task 15: Store imagery at spec

Current screenshots are **1280×720**. The Chrome Web Store requires **1280×800** or 640×400 — 720 is not accepted.

**Files:**
- Replace: `screenshots/*.png`
- Create: `screenshots/promo-440x280.png`

- [ ] **Step 1: Retake the screenshots at 1280×800**

Set the browser window so the captured viewport is exactly 1280×800 and retake all three: the popup in context, a page mid-translation showing the bilingual layout, and the settings page with the provider list. Add a fourth showing the on-device provider selected with no network activity.

- [ ] **Step 2: Verify the dimensions**

```bash
cd "$(git rev-parse --show-toplevel)" && for f in screenshots/*.png; do printf "%-40s " "$f"; sips -g pixelWidth -g pixelHeight "$f" | tail -2 | tr '\n' ' '; echo; done
```

Expected: every file reports `pixelWidth: 1280` and `pixelHeight: 800`.

- [ ] **Step 3: Create the 440×280 small promo tile**

The tile is what surfaces the extension in category browsing. It should carry the new icon, the name, and the one-line pitch on the indigo→violet gradient. Generate it with a Pillow script in `tools/make_promo.py` reusing the palette constants from `make_icons.py`, then verify:

```bash
sips -g pixelWidth -g pixelHeight screenshots/promo-440x280.png
```

Expected: `pixelWidth: 440`, `pixelHeight: 280`.

- [ ] **Step 4: Commit**

```bash
git add screenshots AITranslate/extension/tools/make_promo.py
git commit -m "assets: store screenshots at 1280x800 and 440x280 promo tile"
```

---

## Task 16: Listing copy and permission justifications

Every permission needs a written justification in the developer dashboard. `<all_urls>` is the one that drives review length — write it carefully.

**Files:**
- Create: `docs/store/listing.md`

- [ ] **Step 1: Write the listing document**

```markdown
# Chrome Web Store listing — Bilingual Translate 1.0

**Name:** Bilingual Translate

**Summary (≤132 chars):**
Read any page in two languages at once. Translation appears under each paragraph. On-device by default — free, private, no account.

**Category:** Productivity
**Language:** English (with de, zh_CN, es, fr, ja locales)

**Homepage / Support URL:** <GitHub Pages URL from Task 14>
**Privacy policy URL:** <GitHub Pages URL>/PRIVACY

## Detailed description

(Opening paragraph: the original text stays where it is and the translation
appears directly beneath it — no tab switching, no copy-paste, no Pro tier, no
account. Then: on-device default, bring-your-own-key providers, selection
tooltip, always-translate-this-site, Alt+A shortcut, three display modes,
dynamic/infinite-scroll support, import/export, open source and MIT licensed.)

## Permission justifications

**storage** — Stores the user's language preferences, display mode, provider
configuration and auto-translate site list locally on their device. No data
leaves the browser through this permission.

**offscreen** — Chrome's built-in Translator API is unavailable in extension
service workers. The extension creates a single offscreen document to host the
on-device translator, which is the default provider. Nothing is rendered to the
user in that document.

**Host permission `<all_urls>`** — This is a page translator: it reads the text
of the page the user is viewing and inserts translated text beneath each
paragraph, in place. Because a user may want to translate any page in any
language, the extension needs access to any page. It performs no action on any
site until the user clicks Translate, presses the keyboard shortcut, selects
text, or has explicitly added that site to their auto-translate list. No
browsing data is collected, transmitted, or retained.

**Remote code:** None. All executable code is bundled in the package. No code is
fetched or evaluated at runtime.

## Data-usage disclosures (dashboard checkboxes)

- Personally identifiable information: **No**
- Health / financial / authentication information: **No**
- Personal communications: **No**
- Location, web history, user activity: **No**
- **Website content: Yes** — page text is sent to the translation provider the
  user selects, in order to translate it. With the default on-device provider,
  no text leaves the device at all.
- Certify: not sold to third parties; not used for unrelated purposes; not used
  for creditworthiness/lending.
```

- [ ] **Step 2: Commit**

```bash
git add docs/store/listing.md
git commit -m "docs: store listing copy and permission justifications"
```

---

## Task 17: First-run onboarding page

Without onboarding, a new user sees a popup with no obvious next step, and the on-device provider needs a one-time language-pack download.

**Files:**
- Create: `AITranslate/extension/src/onboarding/welcome.html`, `welcome.css`, `welcome.js`
- Modify: `AITranslate/extension/src/background/worker.js`
- Modify: `AITranslate/extension/build.js`

- [ ] **Step 1: Open the page on install**

Append to `src/background/worker.js`:

```js
// First run: show the welcome page so the user picks languages and downloads
// the on-device language pack before hitting a confusing empty state.
browser.runtime.onInstalled.addListener(async (details) => {
  if (details.reason !== "install") return;
  await browser.tabs.create({ url: browser.runtime.getURL("onboarding/welcome.html") });
});
```

- [ ] **Step 2: Build the page**

Three steps, styled to match the landing page: (1) pick your languages, saved via `MSG.SAVE_SETTINGS`; (2) download the on-device language pack — reuse the `refreshPackState` flow from Task 9, which works here because a button click provides user activation; (3) how to translate — the toolbar button, `Alt+A`, and selecting text. Add a "Open settings to add your own API key" link.

- [ ] **Step 3: Restore the onboarding entry in `build.js`**

Uncomment `"onboarding/welcome.js"` in `ENTRIES` and add `onboarding/welcome.html` and `onboarding/welcome.css` to `STATIC`.

- [ ] **Step 4: Verify**

```bash
cd AITranslate/extension && npm run build:chrome
```

Remove the extension entirely, then load it fresh. Expected: the welcome tab opens automatically; setting languages and downloading a pack both work; the popup then reflects the chosen languages.

- [ ] **Step 5: Commit**

```bash
git add AITranslate/extension/src/onboarding AITranslate/extension/src/background/worker.js AITranslate/extension/build.js
git commit -m "feat(onboarding): first-run welcome page"
```

---

## Task 18: Package and submit

**Files:**
- Modify: `README.md`, `AITranslate/extension/README.md`

- [ ] **Step 1: Full green run**

```bash
cd AITranslate/extension && npm test && npm run build:chrome && npm run build:safari
```

Expected: all tests pass; both `dist/chrome/` and `dist/safari/` produced.

- [ ] **Step 2: Verify the shipped manifest**

```bash
cd AITranslate/extension && cat dist/chrome/manifest.json
```

Check: `"version": "1.0.0"`; permissions are exactly `["storage","offscreen"]`; `host_permissions` is `["<all_urls>"]`; `default_locale` is `"en"`; no `"type": "module"`; all icon paths resolve. Then confirm `dist/safari/manifest.json` has **no** `offscreen` permission.

- [ ] **Step 3: End-to-end check on a clean profile**

```bash
cd AITranslate/e2e && node chrome-e2e.mjs
```

Then load `dist/chrome/` into a fresh Chrome profile and manually verify: onboarding opens → language pack downloads → page translates on-device with no translation network request → selection tooltip works → `Alt+A` works → always-translate-this-site persists across reload → settings import/export round-trips → adding an API-key provider and pressing Test succeeds.

- [ ] **Step 4: Build the upload package**

```bash
cd AITranslate/extension && npm run package && ls -la dist/*.zip
```

Expected: `dist/bilingual-translate-1.0.0.zip`. Confirm it contains no `.map`, no `node_modules`, and no source directory.

- [ ] **Step 5: Update both READMEs**

Replace `chrome-dist/` install instructions with the Chrome Web Store link plus `npm run build:chrome` → `dist/chrome/` for development. Document the on-device default and the new provider table. Remove the stale "Known cosmetic gap — no custom toolbar icon" note from the extension README, which no longer applies.

- [ ] **Step 6: Submit**

Manual, in the developer dashboard — requires the $5 one-time registration fee, 2FA on the account, and publisher verification:

1. Upload `bilingual-translate-1.0.0.zip`.
2. Paste the listing copy, summary, category, and language from `docs/store/listing.md`.
3. Upload the four 1280×800 screenshots and the 440×280 promo tile.
4. Set homepage, support, and privacy-policy URLs to the Pages URLs.
5. Paste each permission justification.
6. Complete the data-usage disclosures and certifications.
7. Submit for review.

- [ ] **Step 7: Tag the release**

```bash
git add -A
git commit -m "docs: update READMEs for 1.0 store release"
git tag -a v1.0.0 -m "Bilingual Translate 1.0.0 — Chrome Web Store release"
```

---

# Phase 6 — Safari (blocked until Chrome is approved)

Not scoped in detail here by decision. When Chrome is approved, write a separate plan covering: Apple Developer Program enrolment ($99/year), `xcrun safari-web-extension-converter` against `dist/safari/`, the bundle-ID correction already documented in the extension README, a macOS-only container app with real content (Apple rejects empty shells), the full macOS app icon set, App Store privacy nutrition labels, per-device screenshots, App Sandbox entitlements, Developer ID signing, and notarisation. The `on-device` provider must be hidden on Safari, since neither `chrome.offscreen` nor the Translator API exists there — Safari's default falls back to the keyless provider.

---

# Self-review

**Spec coverage:** every blocker (developer account → Task 18 step 6; icon alpha → Tasks 10–11; screenshots → Task 15; listing copy → Task 16; privacy policy → Task 13; permission justifications → Task 16; single build artifact → Task 2) and every review risk (unused `scripting` → Task 3; settings XSS → Task 4; keyless default → Tasks 8, 13, 16; version drift → Task 2; failing tests → Task 1) has a task. Polish: name unchanged by decision; icon → Task 10; promo tile → Task 15; i18n → Task 12; landing page → Task 14; onboarding → Task 17. Safari deferred by decision → Phase 6.

**Known open risk:** Task 5 is a gate. If the Translator API turns out to be unreachable from an offscreen document, Tasks 6–9 change shape — the fallback (content-script execution, with a keyless fallback where a site's Permissions Policy blocks it) is specified in Task 5 step 3 but not written out task-by-task. Re-plan Phase 2 if that branch is taken.

**Sequencing note:** Task 2 removes `chrome-dist/` and adds build entries for files that do not exist until Tasks 6 and 17. Step 5 of Task 2 says to comment those entries out temporarily; Tasks 6 and 17 restore them. Do not skip that.
