# Bilingual Translate

Free, open-source browser extension for bilingual inline web-page translation
(Immersive Translate style). Translates on-device by default via Chrome's built-in
Translator API — no key, no signup, nothing leaves the device. Bring your own API
key for any other provider, or fall back to the free keyless default. No Pro tier,
no account.

**Targets: Chrome (unpacked extension, Chrome Web Store submission pending) and
Safari (native app shell; full packaging is a later phase — see the Safari runbook
below).** One codebase — the build injects a `browser → chrome` shim so both work.

## Features
- Inline translation preserves the page's DOM elements and click behavior. In the
  default Translation mode, the translated text is shown in place and the source
  text is hidden; Original-only restores the source, while Bilingual shows both.
- Selection translate: select text → tooltip translation.
- Always-translate-this-site and a rebindable `Alt+A` keyboard shortcut.
- Three display modes: bilingual, original-only, translation-only.
- Translation mode is the upgrade default for existing profiles; the one-time
  settings migration preserves later mode choices.
- A 194-language catalog is available in the UI, with actual language-pair
  availability depending on the selected provider.
- First-run onboarding: pick languages, download the on-device language pack, learn
  the three ways to translate.
- Fifteen built-in provider presets: **on-device** (Chrome's built-in Translator
  API, the default), **keyless** (Google, fallback), **OpenAI**, **DeepSeek**,
  **Groq**, **OpenRouter**, **Ollama**, **DeepL**, **Google Cloud Translate**,
  **Anthropic (Claude)**, **Google Gemini**, **Kimi (Moonshot)**, **MiniMax**,
  **Zhipu GLM (Z.ai)**, and **Custom (OpenAI-compatible)**.
- Dynamic content is covered across matching frames, existing and future open
  shadow roots, enabled semantic attributes (`alt`, `title`, `aria-label`,
  `placeholder`), and SVG text.
- Chinese image and canvas text can be translated on demand by clicking the local
  OCR control. The result opens in a popover; an overlay per image is optional,
  and a compact history/failure panel exposes counts, retries, and reasons.
- Image CAPTCHAs with a noisy raster prompt get a persistent `CAPTCHA lesen`
  control, including prompts inside nested cross-origin frames. It translates
  only the instruction strip after a user click and never selects challenge
  tiles or submits the form.
- If a CAPTCHA or other image surface cannot be detected automatically, choose
  `Read CAPTCHA / image text` in the popup (or press `Alt+Shift+A`) and drag a
  rectangle around the instruction text. The extension captures only that
  visible region, removes its selection UI before OCR, and shows the source and
  translation in the same read-only popover.
- Noisy Chinese instruction strips first use the lightweight bundled Tesseract
  path. Below its confidence floor, a bundled PP-OCRv6 line recognizer runs via
  ONNX Runtime Web. The build verifies the Apache-2.0 model and dictionary by
  SHA-256 before packaging them; CAPTCHA pixels never leave the browser.
- Closed shadow roots and inaccessible frame/canvas surfaces are reported as
  explicit unsupported cases. Low-confidence OCR is filtered out and reported as
  retryable `no readable text found`/OCR failure rather than as structural
  unsupported coverage. OCR image bytes are neither logged nor persisted.
- Add custom providers (URL + key + model).
- Settings import/export as JSON (API keys optional) to move config between machines.
- Localized UI: `en`, `de`, `es`, `fr`, `ja`, `zh_CN` (`_locales/`).

## Develop / run locally (Safari)
1. `cd extension && npm install && npm test`
2. Bundle for Safari (esbuild → IIFE, no ES modules): `npm run build:safari` → outputs
   `dist/safari/`. (`npm run build` runs both targets — `build:chrome` and
   `build:safari` — each into its own `dist/<target>/`.)
3. Generate the Safari app wrapper from the bundle:
   `xcrun safari-web-extension-converter extension/dist/safari --project-location xcode --app-name "Bilingual Translate" --bundle-identifier com.timur.bilingualtranslate --macos-only --no-open`
4. The converter sets the parent-app and extension bundle IDs inconsistently; make the
   app ID equal the extension's prefix. In `xcode/Bilingual Translate/Bilingual Translate.xcodeproj/project.pbxproj`,
   set the app target's `PRODUCT_BUNDLE_IDENTIFIER` to `com.timur.bilingualtranslate`
   (the extension is `com.timur.bilingualtranslate.Extension`).
5. Build (ad-hoc signed, for local use):
   `xcodebuild -project "xcode/Bilingual Translate/Bilingual Translate.xcodeproj" -scheme "Bilingual Translate" -configuration Debug -derivedDataPath build CODE_SIGN_IDENTITY="-" CODE_SIGNING_REQUIRED=NO CODE_SIGNING_ALLOWED=NO`
6. Open the built `Bilingual Translate.app` once (registers the extension).
7. Safari → Settings → Advanced → "Show features for web developers".
8. Safari → Develop → Allow Unsigned Extensions; enable the extension in Settings → Extensions.

### Why bundle?
Safari (current version) does not support `"type": "module"` service workers / module
content scripts in the manifest. `build.js` bundles each entry into a single
self-contained IIFE and rewrites the manifest, so it loads in Safari. The source stays
ES-modules (and is unit-tested as such); only the shipped `dist/<target>/` output is
bundled.

### Chrome
`npm run build:chrome` produces `dist/chrome/`, the same shape as the Safari bundle
but with a per-target manifest (it also carries the Chrome-only `offscreen`
permission that Safari's manifest omits, since Safari has no `chrome.offscreen`).
The build injects `globalThis.browser ??= globalThis.chrome;` as a banner into every
bundle, because Chrome (unlike Safari/Firefox) has no `browser` global. Load
`dist/chrome/` as an unpacked extension via `chrome://extensions` → Developer mode →
Load unpacked. `npm run package` (in this directory) builds Chrome and zips
`dist/chrome/` into `dist/bilingual-translate-<version>.zip`, ready to upload to the
Chrome Web Store dashboard. The automated E2E test lives at `../e2e/chrome-e2e.mjs`
(`cd ../e2e && node chrome-e2e.mjs`) — it loads the built extension into real Chrome
and drives an actual translation.

## Architecture
- `src/adapters/` — provider adapters behind one `translate(blocks, src, tgt, config)`
  interface: `on-device`, `keyless`, `openai-compat`, `classic-mt`, `anthropic`, `gemini`.
- `src/segment/` — DOM → translatable block list (pure, jsdom-tested).
- `src/background/` — service worker: dispatch, per-provider cache, settings storage,
  install/onboarding and keyboard-command listeners.
- `src/offscreen/` — Chrome-only offscreen document that hosts the built-in
  Translator API (unavailable in service workers); `src/background/offscreenClient.js`
  creates it on demand and round-trips messages to it.
- `src/content/` — segment → translate → inject bilingual nodes; mutation observer;
  selection tooltip.
- `src/popup/`, `src/settings/` — toolbar popup and config UI.
- `src/onboarding/` — first-run welcome page (language pick, language-pack download,
  how-to).
- `src/common/` — shared utilities: safe DOM builders (`dom.js`, no `innerHTML`),
  language-tag resolution (`langs.js`), domain matching (`domains.js`), message
  types (`messages.js`).

## Tests
`npm test` runs the Vitest suite (adapters, segmentation, dispatch, injection,
domains, dynamic/frame/shadow coverage, OCR, icon alpha, build targets, CWS
compliance, and DOM safety — 43 test files). The pure logic is unit-tested
without a browser; injection/observers and the end-to-end flow are verified
against real Chrome via `e2e/chrome-e2e.mjs`. The Safari bundle build is
verified with `npm run build:safari`; native Safari runtime loading is not part
of this release gate.

## License
MIT
