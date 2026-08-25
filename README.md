# Bilingual Translate

In-page translation, the way I wanted it. The original text stays where it is, and the
translation appears right below it. No switching tabs, no copy-paste into Google
Translate, no Pro tier, no account. You open a page, you read it in both languages.

It started as a Safari extension (that's why the repo name says Safari), and now runs
in Chrome too. Same codebase, one build.

## What it does

- Translates pages in place: every paragraph gets its translation injected under it,
  so you read the original and the translation at the same time.
- Select any text and a tooltip shows up with the translation.
- **Always translate this site**: tick the checkbox in the popup and the page
  translates itself on every load. No clicks.
- Keyboard shortcut: Alt+A (⌥A on Mac), rebindable in chrome://extensions/shortcuts.
- Three view modes: Bilingual, Original-only, Translation-only.
- Dynamic pages work. Infinite scroll, lazy-loaded content, whatever shows up later
  gets translated as it appears.
- Works out of the box: translates on-device by default, via Chrome's built-in
  Translator API. No signup, no key, and your page text never leaves your computer.
  A free keyless online provider is included too, as a fallback for language pairs
  (or browsers) the on-device model doesn't cover.
- Import/export your provider config as JSON (keys optional) to move between
  machines or share with a friend.
- First run opens a short welcome page: pick your languages, download the on-device
  language pack, done.
- Extension UI ships in six languages: English, Deutsch, Español, Français, 日本語,
  中文.

![The popup](screenshots/popup.png)

![A Chinese travel-guide page translated inline to English, original and translation stacked under each heading](screenshots/translation.png)

## Any AI provider, your own API keys

The translation backend is just data, nothing is hardcoded. Pick a preset or define
your own service in the settings:

- **On-device (Chrome, private)** — the default. Runs locally via Chrome's built-in
  Translator API. No key, no signup, nothing ever leaves your device.
- **Free (Google Translate)** — keyless fallback, no signup, works immediately.
- **OpenAI-compatible** — OpenAI, DeepSeek, Groq, OpenRouter, or your local Ollama
  instance.
- **Classic MT** — DeepL or Google Cloud Translate.
- **Anthropic Claude**.

Every BYOK provider is just URL + key + model. You can add any service that speaks
one of these APIs, hit the Test button to check it, and set it as your default. Keys
live in your browser's local storage and are only ever sent to the provider you
picked. Nothing phones home. No accounts, no tracking, no telemetry, no "Pro" badge.

![Settings: providers, adapter types, model picker](screenshots/settings.png)

## Install (Chrome)

Chrome Web Store submission is packaged and ready (listing copy, screenshots,
permission justifications — see `docs/store/listing.md`) but not live yet as of this
writing. Until it's approved, install from source:

1. Clone or download the repo.
2. Build it: `cd AITranslate/extension && npm install && npm run build:chrome`. This
   produces `AITranslate/extension/dist/chrome/`.
3. Open `chrome://extensions`, turn on Developer mode, click **Load unpacked**.
4. Pick the `AITranslate/extension/dist/chrome/` folder.
5. A welcome tab opens automatically: pick your languages, optionally download the
   on-device language pack, then click the extension icon and hit **Translate**.

The settings page (right-click the icon → Options, or the gear in the popup) is where
you add providers and keys.

## Privacy

Full policy: [`docs/PRIVACY.md`](docs/PRIVACY.md). Short version: with the on-device
default, page text never leaves your computer. If you pick a different provider
instead, the text you ask to translate goes only to that provider, only to translate
it — nothing is logged, sold, or reused. A landing page lives at `docs/index.html`,
meant for GitHub Pages once repo Settings → Pages is turned on for this repo (not
live yet — same caveat as the Store listing above).

## Safari

The whole thing was built as a Safari Web Extension first, so the code is there too.
Safari requires a native app shell around web extensions, which you generate with
`xcrun safari-web-extension-converter` — the extension code itself is the same
`src/` tree. `build.js` produces a Safari-compatible bundle (IIFE, no ES modules).
On-device translation needs `chrome.offscreen` and Chrome's Translator API, neither
of which exist in Safari, so for now it's Chrome-only. Packaging the native Safari
app (Xcode shell, icon set, App Store submission) is scoped as its own phase, after
the Chrome Web Store listing is live — not part of this build.

## Develop

```bash
npm install             # in AITranslate/extension/
npm test                # unit tests, pure logic, no browser needed
npm run build:chrome    # esbuild → dist/chrome/ (bundles + browser shim)
npm run build:safari    # esbuild → dist/safari/
```

`AITranslate/extension/dist/chrome/` is the same output the Chrome Web Store build
uses, ready to load unpacked. `e2e/chrome-e2e.mjs` launches Chrome for Testing with
the extension loaded, translates a test page and checks the result, so you can prove
the build works before shipping it.

## Why the browser shim

The code uses the `browser.*` namespace, which is how Safari and Firefox roll. Chrome
doesn't define `browser` at all, so the build injects
`globalThis.browser ??= globalThis.chrome;` at the top of every bundle. One codebase,
both browsers, no fork.

## Notes

The keyless provider is Google's unofficial translate endpoint — a fallback for
language pairs (or browsers) the on-device model doesn't cover. Free, but unofficial,
and it could break one day. That's exactly why the bring-your-own-key providers
exist: pick whatever API you trust, and the extension doesn't care.

MIT licensed. If it saves you one tab switch a day, it already paid for itself.
