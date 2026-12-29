<p align="center">
  <img src="assets/banner.svg" alt="Bilingual Translate — read any page in two languages at once" width="100%">
</p>

<p align="center">
  <a href="https://timurabi3.github.io/bilingual-translate-ai-chrome-extension/"><img alt="Live Demo & Docs" src="https://img.shields.io/badge/demo%20%26%20docs-live-4338ca.svg?style=flat-square"></a>
  <a href="https://github.com/timurabi3/bilingual-translate-ai-chrome-extension/releases/latest"><img alt="Release v1.1.9" src="https://img.shields.io/badge/release-v1.1.9-7c3aed.svg?style=flat-square"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-2dd4bf.svg?style=flat-square"></a>
  <img alt="Chrome MV3 + Safari" src="https://img.shields.io/badge/Manifest-V3-38bdf8.svg?style=flat-square&logo=googlechrome&logoColor=white">
  <img alt="269 unit & compliance tests" src="https://img.shields.io/badge/tests-269%20passing-22c55e.svg?style=flat-square">
  <img alt="On-device privacy" src="https://img.shields.io/badge/privacy-on--device%20default-14b8a6.svg?style=flat-square">
</p>

<h1 align="center">Bilingual Translate</h1>
<p align="center">
  <b>In-page web translation — private by default, free forever, no account or Pro tier.</b><br>
  Read any page in <b>Translation-only</b> (default), <b>Bilingual</b> (original + translation stacked), or <b>Original-only</b> mode directly inside the page DOM, with 15 built-in AI/MT providers and 100% local image &amp; CAPTCHA OCR.
</p>

<p align="center">
  <a href="https://timurabi3.github.io/bilingual-translate-ai-chrome-extension/#demo"><b>Try Interactive Demo</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/timurabi3/bilingual-translate-ai-chrome-extension/releases/latest"><b>Download v1.1.9 (.zip)</b></a>
  &nbsp;·&nbsp;
  <a href="https://timurabi3.github.io/bilingual-translate-ai-chrome-extension/privacy.html"><b>Privacy Policy</b></a>
  &nbsp;·&nbsp;
  <a href="docs/store/listing.md"><b>Chrome Web Store Docs</b></a>
</p>

<p align="center">
  <img src="assets/showcase/hero-macbook.jpg" alt="Bilingual Translate Chrome extension translating the Chinese Wikipedia article on artificial intelligence into English, paragraph by paragraph, on a MacBook" width="100%">
</p>

---

## Why Bilingual Translate?

Most page translators either replace your entire tab with a stripped proxy page, charge a monthly "Pro" subscription for bilingual mode or LLM providers, or ship your browsing content to third-party servers.

**Bilingual Translate** (`v1.1.9`) keeps everything simple and yours:

- **Works out of the box, 100% on-device**: Uses Chrome's built-in **Translator API** (`chrome.offscreen`) as the default provider — no signup, no API key, and your page text never leaves your computer.
- **Full-page DOM coverage**: Translates paragraphs, nested iframes (`webNavigation`), open shadow roots (`world: "MAIN"` hook), semantic attributes (`alt`, `title`, `aria-label`, `placeholder`), SVG text, and dynamic SPAs / infinite-scroll feeds while preserving links and interactivity.
- **Three view modes**: Switch instantly between **Translation-only** (default), **Bilingual** (stacked original + translation), and **Original-only** from the popup.
- **Local on-device image & CAPTCHA OCR**: Translate Chinese and English text inside images, canvases, dragged screen regions (`Alt+Shift+A` / `⌥⇧A`), or noisy CAPTCHA instruction strips (read-only) using locally bundled **Tesseract.js** WASM and SHA-256-verified **PaddleOCR (`PP-OCRv6`)** ONNX Runtime Web. Image pixels never leave your machine.
- **Instant selection tooltip**: Highlight any phrase on any page to translate just that selection without translating the whole tab.
- **Always translate this site**. Check the address shown under the switch. Saving `alpha.github.io` also covers `shop.alpha.github.io`. Another customer’s `beta.github.io` stays separate. Older entries for a shared domain such as `github.io` are inactive. Visit each site you want and enable it again. You can remove inactive entries in Settings.
- **15 built-in presets + 194 languages**: Plug in your own API key (or local Ollama) across 6 adapter types, chain fallbacks, and import/export configs as JSON.
- **Localized UI in 6 languages**: English, Deutsch, Español, Français, 日本語, 中文.

---

## See it on real websites

<img src="assets/showcase/zh-wikipedia-bilingual.jpg" alt="Chinese Wikipedia article on artificial intelligence with an English translation injected under every paragraph" width="100%">

<table>
  <tr>
    <td width="50%" valign="top"><b>Translation-only mode</b> — clean in-place English reading<br><br><img src="assets/showcase/zh-wikipedia-translation-only.jpg" alt="Chinese Wikipedia page switched to translation-only mode"></td>
    <td width="50%" valign="top"><b>Chinese tech news (36Kr)</b> — original + translation stacked per block<br><br><img src="assets/showcase/36kr-news-article-bilingual.jpg" alt="36Kr Chinese news article translated paragraph by paragraph into English"></td>
  </tr>
</table>

<p align="center">
  <img src="screenshots/popup.png" alt="Bilingual Translate toolbar popup" width="46%">
  &nbsp;&nbsp;
  <img src="screenshots/settings.png" alt="Bilingual Translate provider settings page" width="46%">
</p>

<p align="center">
  <img src="screenshots/translation.png" alt="Inline bilingual translation with selection tooltip" width="76%">
</p>

---

## Try It / Install in 60 Seconds

### One-line download & unpack

Downloads the latest prebuilt release ZIP and unpacks it to `~/Downloads/bilingual-translate`:

```bash
curl -fsSL https://raw.githubusercontent.com/timurabi3/bilingual-translate-ai-chrome-extension/main/install.sh | bash
```

Then open `chrome://extensions` → **Developer mode** → **Load unpacked** → select `~/Downloads/bilingual-translate`.

- **Live interactive preview & docs:** [timurabi3.github.io/bilingual-translate-ai-chrome-extension](https://timurabi3.github.io/bilingual-translate-ai-chrome-extension/#demo)
- **Chrome Web Store:** `v1.1.9` package (`AITranslate/extension/dist/bilingual-translate-1.1.9.zip`) passes the local package checks ([store listing & justifications](docs/store/listing.md)).

### Option A — Install prebuilt Release ZIP (fastest)

1. Download `bilingual-translate-1.1.9.zip` from the [Latest Release](https://github.com/timurabi3/bilingual-translate-ai-chrome-extension/releases/latest) and unzip it into a folder.
2. Open `chrome://extensions` in Chrome and toggle **Developer mode** (top right).
3. Click **Load unpacked** and select the unzipped folder.
4. Pick your languages in the welcome tab, optionally download Chrome's on-device language pack, and press `Alt+A` (`⌥A` on Mac) on any page.

### Option B — Build from source

```bash
git clone https://github.com/timurabi3/bilingual-translate-ai-chrome-extension.git
cd bilingual-translate-ai-chrome-extension/AITranslate/extension
npm install             # preserves cached 21 MB PaddleOCR ONNX model (never use `npm ci`)
npm run build:chrome    # outputs dist/chrome/
```

Then open `chrome://extensions` → **Developer mode** → **Load unpacked** → select `AITranslate/extension/dist/chrome/`.

---

## Keyboard Shortcuts

Rebindable anytime at `chrome://extensions/shortcuts`:

| Shortcut (Windows/Linux) | Shortcut (macOS) | Action |
|---|---|---|
| `Alt+A` | `⌥A` | Translate the current page in place |
| `Alt+Shift+A` | `⌥⇧A` | Drag-select any image or CAPTCHA prompt region for local OCR + translation |

---

## 15 Built-in Provider Presets + Custom Endpoints

| Provider | Adapter | Access | Notes |
|---|---|---|---|
| **On-device (Chrome, private)** | `on-device` | **Default (Local)** | Chrome built-in Translator API — zero network requests, no key |
| **Google Translate (free)** | `keyless` | **Free fallback** | Unofficial public endpoint — no key required |
| **Ollama (local)** | `openai-compat` | **Local** | Points at `http://localhost:11434` by default |
| **OpenAI** | `openai-compat` | Bring your own key | Default model `gpt-4o-mini` |
| **DeepSeek** | `openai-compat` | Bring your own key | Default model `deepseek-chat` |
| **Groq** | `openai-compat` | Bring your own key | Default model `llama-3.3-70b-versatile` |
| **OpenRouter** | `openai-compat` | Bring your own key | Route to any OpenRouter model |
| **Kimi (Moonshot)** | `openai-compat` | Bring your own key | Default model `kimi-k3` |
| **MiniMax** | `openai-compat` | Bring your own key | Default model `MiniMax-M3` |
| **Zhipu GLM (Z.ai)** | `openai-compat` | Bring your own key | Default model `glm-5.1` |
| **Custom (OpenAI-compatible)** | `openai-compat` | Custom URL | Any self-hosted or third-party `/chat/completions` endpoint |
| **DeepL** | `classic-mt` | Bring your own key | DeepL Free or Pro API |
| **Google Cloud Translate** | `classic-mt` | Bring your own key | Cloud Translation v2 API |
| **Anthropic (Claude)** | `anthropic` | Bring your own key | Native `/v1/messages` API |
| **Google Gemini** | `gemini` | Bring your own key | Native `generateContent` API |

Provider keys are stored in `chrome.storage.local`. When a provider is used, its key goes to the configured endpoint.

Settings files include provider URLs and your auto-translate site list. Exports omit API keys by default. You can include them for one export. Any keys you include are saved in plain text. Review the file before sharing it, including any credentials in custom URLs. The extension asks before an import can replace saved keys or change their providers.

---

## Privacy & Permissions

Full policy: [`docs/PRIVACY.md`](docs/PRIVACY.md) · Web view: [`privacy.html`](https://timurabi3.github.io/bilingual-translate-ai-chrome-extension/privacy.html)

- **Zero servers, zero accounts, zero analytics.**
- **`storage`**: saves language preferences, providers, API keys, and auto-translate domains locally.
- **`offscreen`**: hosts Chrome's on-device Translator API and locally bundled Tesseract.js WASM / PaddleOCR ONNX OCR (neither can run inside an MV3 service worker).
- **`webNavigation`**: discovers tab frames (`getAllFrames`, `getFrame`) so translation, mode toggles, coverage stats, and OCR work across nested iframes (never logs browsing history).
- **`<all_urls>`**: injects translations on the pages you visit when triggered, crops local page images for on-demand OCR, and lets the service worker reach any custom or BYOK API endpoint you configure.

---

## Develop & Test

```bash
cd AITranslate/extension
npm install             # installs deps + preserves cached PaddleOCR ONNX model
npm test                # 43 suites, 269 unit + CWS compliance tests (vitest)
npm run build           # builds both dist/chrome/ and dist/safari/
npm run package         # validates MV3/CSP/locales/assets → dist/bilingual-translate-1.1.9.zip
```

Safari builds (`dist/safari/`) use the same `src/` tree via `globalThis.browser ??= globalThis.chrome;` while stripping Chrome-only `offscreen` and `world: "MAIN"` manifest entries. Automated Chrome for Testing E2E checks live in `AITranslate/e2e/chrome-e2e.mjs` and `AITranslate/e2e/coverage-audit.mjs`.

---

MIT licensed. If it saves you one tab switch a day, it already paid for itself. — [Timur Oral](https://github.com/timurabi3)
