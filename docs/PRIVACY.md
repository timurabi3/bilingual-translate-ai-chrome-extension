# Privacy Policy — Bilingual Translate

_Last updated: 2026-12-28_

Bilingual Translate needs no account and includes no analytics. The default translator works locally. Your provider and fallback settings determine whether text is shared with another service.

## What is stored, and where

All settings — your chosen languages, display mode, provider list, API keys,
fallback preferences, and auto-translate site list — are stored in your
browser's local extension storage (`chrome.storage.local`), on your own device.
The extension does not sync these settings through your Google account.

The extension sends a configured API key to the provider endpoint when you use that provider. Check the endpoint before adding your key.

## Settings backups

Settings files include provider URLs and your auto-translate site list. Exports omit API keys by default. You can include them for one export. Any keys you include are saved in plain text. Review the file before sharing it, including any credentials in custom URLs. The extension asks before an import can replace saved keys or change their providers.

## Where your text goes

When you translate a page, select text, or translate text recognized locally
from an image, that text is sent to whichever translation provider you currently
have selected (and any fallback provider you explicitly enabled). Where it goes
depends entirely on your configuration:

| Provider | Where your text goes |
|---|---|
| **On-device (Chrome, private)** — the default | Nowhere. Translation runs locally, using Chrome's built-in Translator API. No network request carries your text. (The first time you use a given language pair, Chrome may need to download that pair's language pack — that's Chrome fetching its own model files, not this extension transmitting your page text anywhere.) |
| **Google Translate (free, unofficial endpoint)** | Google, via `translate.googleapis.com/translate_a/single`. This is an undocumented public endpoint, not an official Google Cloud product, and is not covered by any service agreement between us and Google. It may change or stop working at any time. |
| **OpenAI** | OpenAI (`api.openai.com`), under OpenAI's privacy policy and terms. |
| **DeepSeek** | DeepSeek (`api.deepseek.com`), under DeepSeek's privacy policy and terms. |
| **Groq** | Groq (`api.groq.com`), under Groq's privacy policy and terms. |
| **OpenRouter** | OpenRouter (`openrouter.ai`), under OpenRouter's privacy policy and terms. |
| **Ollama (local)** | Your own machine, by default (`http://localhost:11434`). Nothing leaves your computer unless you deliberately point it at a remote Ollama server. |
| **DeepL** | DeepL (`api-free.deepl.com` or your configured DeepL Pro endpoint), under DeepL's privacy policy and terms. |
| **Google Cloud Translate** | Google Cloud (`translation.googleapis.com`), under Google Cloud's privacy policy and terms. |
| **Anthropic (Claude)** | Anthropic (`api.anthropic.com`), under Anthropic's privacy policy and terms. |
| **Google Gemini** | Google (`generativelanguage.googleapis.com`), under Google's Gemini API privacy policy and terms. |
| **Kimi (Moonshot)** | Moonshot AI (`api.moonshot.ai`), under Moonshot's privacy policy and terms. |
| **MiniMax** | MiniMax (`api.minimax.io`), under MiniMax's privacy policy and terms. |
| **Zhipu GLM (Z.ai)** | Z.ai / Zhipu (`api.z.ai`), under Z.ai's privacy policy and terms. |
| **Custom (OpenAI-compatible)** | Whatever URL you entered when you configured it. |

There is no relay or intermediary server: every network request this extension
makes goes directly from your browser to the API URL configured for the provider
you picked. The extension itself does not see, log, proxy, or retain any of this
text.

## Local on-device OCR and image processing

Bilingual Translate includes optional, user-initiated optical character
recognition (OCR) for translating text inside images, canvases, manual regions
(`Alt+Shift+A` / `⌥⇧A`), and noisy CAPTCHA instruction prompts (read-only).

- **100% local recognition:** OCR runs entirely on your device inside the
  extension's hidden offscreen document using locally bundled **Tesseract.js**
  WebAssembly (`eng`, `chi_sim`, `chi_sim_vert`, `chi_tra`, `chi_tra_vert`) and
  a locally bundled, SHA-256-verified **PaddleOCR** (`PP-OCRv6_rec_small.onnx`)
  model executed via **ONNX Runtime Web** (`onnxruntime-web`) WebAssembly.
- **No image uploads or retention:** Image pixels and screenshots captured for
  OCR stay strictly in local memory while OCR runs. They are never uploaded to
  any external OCR service, never logged, and never persisted to disk or
  extension storage.
- **Only recognized text is translated:** Once OCR extracts text locally, that
  text is translated using your selected translation provider — which defaults
  to Chrome's on-device Translator API, so by default neither the image nor the
  extracted text ever leaves your machine.

## Permissions, and why each is needed

The extension requests these manifest permissions:

- **`storage`** — saves your settings, provider list, API keys, and
  auto-translate site list locally on your device (`chrome.storage.local`).
- **`offscreen`** — creates a single hidden offscreen document to host Chrome's
  built-in on-device Translator API and the locally bundled Tesseract.js WASM
  and PaddleOCR ONNX Runtime Web OCR engines, neither of which can run inside a
  Manifest V3 extension service worker.
- **`webNavigation`** — inspects the frame tree of the tab you are translating
  (`getAllFrames`, `getFrame`) so translation commands, display-mode switches,
  coverage counts, and image/region OCR coordinates work across nested iframes.
  It is never used to record browsing history or navigation activity.
- **`<all_urls>` host permission** — needed so the extension can inject
  translations into whichever page you choose to translate, read or crop images
  locally when you trigger on-demand OCR, and send translation requests from the
  background service worker to whichever optional third-party or self-hosted API
  endpoint you configure. It does nothing until you invoke it (toolbar button,
  `Alt+A`, `Alt+Shift+A`, text selection, clicking an image OCR control, or
  visiting a site you explicitly added to your auto-translate list).

It requests nothing else — no `tabs`, `history`, `cookies`, `webRequest`,
`scripting`, or `activeTab` permission. All executable code, WASM runtimes, and
OCR models ship inside the extension package; no remote code is ever fetched or
executed.

## Children

This extension is not directed at children and collects no data from anyone.

## Changes

Material changes will be reflected here with an updated date, and in the
extension's changelog.

## Contact

Open an issue: https://github.com/timurabi3/bilingual-translate-ai-chrome-extension/issues
