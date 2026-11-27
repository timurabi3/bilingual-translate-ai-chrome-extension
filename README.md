# Bilingual Translate

In-page translation, the way I wanted it. Translate any web page directly in place —
in Translation-only mode (default), Bilingual stacked mode, or Original-only mode.
No switching tabs, no copy-paste into Google Translate, no Pro tier, no account.

It started as a Safari extension (that's why the repo history mentions Safari), and
now ships for Chrome too. Same codebase, one build (`v1.1.4`).

## What it does

- **In-place translation across the real DOM**: translates paragraphs, nested frames,
  open shadow roots, semantic attributes (`alt`, `title`, `aria-label`, `placeholder`),
  and SVG text — keeping links and page interactivity intact.
- **Three view modes**: Translation-only (default), Bilingual (original + translation
  stacked), or Original-only — switch anytime from the popup.
- **Selection tooltip**: highlight any text on any page for an instant translation
  popup without translating the whole page.
- **Always translate this site**: tick the checkbox in the popup and that domain
  translates automatically on every future visit.
- **Keyboard shortcuts** (rebindable in `chrome://extensions/shortcuts`):
  - `Alt+A` (`⌥A` on Mac) — translate the current page.
  - `Alt+Shift+A` (`⌥⇧A` on Mac) — drag-select any image or CAPTCHA region to run
    local OCR and translate the text.
- **Local on-device image & CAPTCHA prompt OCR**: click-to-translate Chinese and
  English text in images, canvases, or noisy CAPTCHA instruction strips (read-only)
  using locally bundled **Tesseract.js** WASM and **PaddleOCR** (`PP-OCRv6`) ONNX
  Runtime Web. Image pixels never leave your machine and are never logged or persisted.
- **Compact coverage & failure panel**: shows translated/unsupported counts, explicit
  reasons (e.g., closed shadow roots), and one-click retries.
- **Dynamic pages**: infinite scroll, SPAs, and lazy-loaded content translate
  automatically as new nodes appear.
- **Works out of the box**: translates on-device by default via Chrome's built-in
  Translator API — no signup, no API key, and your page text never leaves your machine.
  A keyless free online fallback is also included, plus a 194-language catalog.
- **Import/export provider config** as JSON (API keys optional) to move between
  machines or share settings.
- **First-run onboarding**: pick your languages and download the on-device language pack.
- **Extension UI in six languages**: English, Deutsch, Español, Français, 日本語, 中文.

![The popup](screenshots/popup.png)

![A Chinese travel-guide page translated inline to English, original and translation stacked under each heading](screenshots/translation.png)

## 15 built-in provider presets + custom endpoints

The translation backend is pure data — nothing is hardcoded. Pick any of the 15
built-in presets or define your own endpoint in settings:

- **On-device (Chrome, private)** — the default. Runs locally via Chrome's built-in
  Translator API. No key, no signup, nothing ever leaves your device.
- **Google Translate (free, unofficial endpoint)** — keyless fallback, no signup,
  works immediately.
- **OpenAI-compatible** — OpenAI, DeepSeek, Groq, OpenRouter, Ollama (local),
  Kimi (Moonshot), MiniMax, Zhipu GLM (Z.ai), and **Custom (OpenAI-compatible)**.
- **Classic MT** — DeepL and Google Cloud Translate.
- **Native LLM adapters** — Anthropic (Claude) and Google Gemini.

Every BYOK provider is just URL + key + model. Hit **Test** to verify it and set it
as your default or optional fallback. Keys live only in your browser's local storage
(`chrome.storage.local`) and are only sent to the provider you picked. Nothing phones
home. No accounts, no tracking, no telemetry, no "Pro" badge.

![Settings: providers, adapter types, model picker](screenshots/settings.png)

## Install (Chrome)

Chrome Web Store submission (`v1.1.4`) is packaged and ready (listing copy,
screenshots, permission justifications — see `docs/store/listing.md`) but not live
yet. Until it's approved, install from source:

1. Clone or download the repo.
2. Build it: `cd AITranslate/extension && npm install && npm run build:chrome`. This
   produces `AITranslate/extension/dist/chrome/`.
   (On Windows PowerShell, use `npm.cmd`; prefer `npm install` over `npm ci` to keep
   the cached 21 MB PaddleOCR ONNX model in `node_modules/.cache/aitranslate-paddle/`.)
3. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**.
4. Pick the `AITranslate/extension/dist/chrome/` folder.
5. A welcome tab opens automatically: pick your languages, optionally download the
   on-device language pack, then click the extension icon and hit **Translate**.

The settings page (right-click the icon → Options, or the gear in the popup) is where
you add providers and keys.

## Privacy

Full policy: [`docs/PRIVACY.md`](docs/PRIVACY.md) (HTML version for GitHub Pages:
[`docs/privacy.html`](docs/privacy.html)). Short version: with the on-device default,
page text and OCR image pixels never leave your computer. If you pick a cloud provider,
only the text you ask to translate goes directly to that provider — nothing is logged,
sold, or relayed. A static landing page lives at `docs/index.html` (with `docs/.nojekyll`),
ready for GitHub Pages once **Settings → Pages** (`main` / `/docs`) is enabled.

## Safari

The extension started as a Safari Web Extension, and `build.js` produces a dedicated
Safari bundle (`dist/safari/`, IIFE without ES modules, stripping Chrome-only
`offscreen` and `world: "MAIN"` manifest entries). Safari requires a native Xcode app
shell via `xcrun safari-web-extension-converter` and does not expose Chrome's
`offscreen` / built-in Translator APIs. Rebuilding and shipping the Safari `.app`
wrapper is scoped as Phase 2 after the Chrome Web Store launch.

## Develop

```bash
cd AITranslate/extension
npm install             # installs dependencies (use npm.cmd on Windows; avoid npm ci to keep OCR cache)
npm test                # unit + build-target tests (vitest)
npm run build:chrome    # esbuild → dist/chrome/ (IIFE + browser shim + local OCR assets)
npm run build:safari    # esbuild → dist/safari/ (IIFE, Chrome-only manifest entries stripped)
npm run package         # builds dist/chrome/ and creates dist/bilingual-translate-1.1.4.zip (cross-platform)
```

`AITranslate/extension/dist/chrome/` is the exact bundle packaged for the Chrome Web
Store and ready to load unpacked. `AITranslate/e2e/chrome-e2e.mjs` and
`coverage-audit.mjs` launch Chrome for Testing with the extension loaded to verify
end-to-end translation and DOM/OCR coverage.

## Why the browser shim

The code uses the `browser.*` namespace (Safari/Firefox convention). Chrome does not
define `browser`, so `build.js` prepends `globalThis.browser ??= globalThis.chrome;`
to each bundle. Safari keeps its native `browser` object untouched; one codebase serves
both browsers with no fork.

## Notes

The keyless provider uses Google's unofficial translate endpoint — a convenient
fallback for language pairs or browsers the on-device model doesn't cover, though
unofficial and subject to change. That's why 13 additional BYOK/local presets plus
custom endpoints are built in: choose whatever API you trust.

MIT licensed. If it saves you one tab switch a day, it already paid for itself.
