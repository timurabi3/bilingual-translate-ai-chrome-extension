# Chrome Web Store listing — Bilingual Translate v1.1.4

Copy-paste-ready text for the Chrome Web Store developer dashboard. Every
factual claim below (permissions, providers, default provider, keyboard
shortcuts, OCR behavior, features) was checked against the current v1.1.4
source — see "Sources checked" at the bottom for the exact files.

---

## Store listing tab

**Name:**
```
Bilingual Translate
```
19 characters (limit 75).

**Summary** (132-character limit):
```
Read any page in two languages at once. Translation appears under each paragraph. On-device by default — free, private, no account.
```
131 characters.

**Category:** Productivity

**Language:** English (`default_locale`). Additional locales bundled and
selectable: German (`de`), Spanish (`es`), French (`fr`), Japanese (`ja`),
Chinese — Simplified (`zh_CN`).

**Homepage URL:** `<PENDING — enable GitHub Pages on main /docs, verify base URL>/`
**Support URL:** same as Homepage URL (the landing page links to GitHub Issues
for support)
**Privacy policy URL:** `<PENDING — enable GitHub Pages on main /docs, verify base URL>/privacy.html`

> **Single remaining field before submission:** `docs/index.html`,
> `docs/privacy.html`, `docs/PRIVACY.md`, and `docs/.nojekyll` are all in place
> in the repository. Once `main` is pushed to
> `github.com/timurabi3/bilingual-translate` and **Settings → Pages** is enabled
> for `main` / `/docs`, the expected live base URL is
> `https://timurabi3.github.io/bilingual-translate/` (with the privacy policy
> served cleanly as static HTML at
> `https://timurabi3.github.io/bilingual-translate/privacy.html` thanks to
> `docs/.nojekyll`). Load both URLs in a browser to confirm HTTP 200 and paste
> that verified base URL into the fields above before submitting.

### Detailed description

```
Read any page in two languages at once. Bilingual Translate translates directly
on the page you're already reading. In the default Translation mode, translated
text is shown in place and the source text is hidden; Original-only restores the
source, while Bilingual shows both. The existing DOM elements, links, and event
behavior remain intact. No tab-switching to a separate translator, no
copy-pasting text back and forth, no Pro tier, no account.

On-device by default. Out of the box, translation runs entirely on your
own device using Chrome's built-in Translator API: no translation network
request, no API key, nothing about the page you're reading is ever sent
anywhere. It works after a one-time language-pack download and keeps
working offline from then on. This is the default provider, not an
opt-in extra.

Want a different engine — for a language pair the on-device model
doesn't cover, or for a particular model's translation quality? The UI offers
a 194-language catalog with provider-specific availability. The 15 built-in
provider presets are listed below; you can also add a fully custom endpoint:

  - On-device (Chrome, private) — the default, no key, no network
  - Google Translate (free, unofficial endpoint) — no key required
  - OpenAI
  - DeepSeek
  - Groq
  - OpenRouter
  - Ollama (local)
  - DeepL
  - Google Cloud Translate
  - Anthropic (Claude)
  - Google Gemini
  - Kimi (Moonshot)
  - MiniMax
  - Zhipu GLM (Z.ai)
  - Custom (OpenAI-compatible)

Every provider beyond the default is optional and configured by you —
nothing is gated behind a subscription or upsell.

Other features:
  - Selection tooltip — highlight any text on any page for an instant
    translation popup, without translating the whole page
  - Always-translate-this-site — add a domain once and it translates
    automatically on every future visit, no clicks needed
  - Keyboard shortcuts (both rebindable in chrome://extensions/shortcuts):
      • Alt+A (⌥A on Mac) — translate the current page instantly
      • Alt+Shift+A (⌥⇧A on Mac, read-image-region) — drag-select any image or
        CAPTCHA region on the page to run local OCR and translate the text
  - Three display modes: translation only (default), bilingual (both languages,
    stacked), or original only
  - Handles dynamic pages — content that loads later (infinite scroll,
    single-page apps) is detected and translated automatically as it
    appears
  - Translation mode is the upgrade default for existing profiles; the one-time
    migration preserves later display-mode choices
  - Covers matching frames, open shadow roots, enabled semantic attributes
    (`alt`, `title`, `aria-label`, `placeholder`), and SVG text
  - Click-to-translate Chinese and English text in images and canvases with
    locally bundled OCR (Tesseract.js WASM + PaddleOCR PP-OCRv6 ONNX via
    ONNX Runtime Web); the result is shown in a popover, with an optional
    per-image overlay
  - Read-only CAPTCHA prompt translation: a manual control (or Alt+Shift+A
    region selection) reads and translates the noisy instruction strip locally
    without selecting tiles or submitting the form
  - Compact history/failure panel with counts, retry controls, and explicit
    reasons for unsupported content
  - Closed shadow roots and inaccessible frame/canvas surfaces are reported as
    explicit unsupported cases. Low-confidence OCR is filtered out and reported
    as retryable `no readable text found`/OCR failure, rather than as structural
    unsupported coverage; OCR image bytes never leave the device and are not
    logged or persisted
  - Import and export your provider configuration, optionally including
    API keys, to move settings between machines or back them up
  - Free and open source, MIT licensed — the code is auditable and
    nothing about how it works is hidden
```

---

## Permissions tab — justifications

Every entry below corresponds 1:1 with `AITranslate/extension/manifest.json`,
which currently requests exactly:
`"permissions": ["storage", "offscreen", "webNavigation"]` and
`"host_permissions": ["<all_urls>"]`
(no `scripting`, no `activeTab`, no `tabs`, no `history`, no `cookies`, no `webRequest`).

**storage**
```
Stores the user's language preferences, display mode, provider
configuration, API keys, and auto-translate site list locally on their
device via chrome.storage.local. This data never leaves the browser through
this permission — it is only read back to restore the user's own settings.
```

**offscreen**
```
Chrome's built-in on-device Translator API cannot be called from an
extension service worker — worker contexts are excluded from that API.
The locally bundled OCR engines (Tesseract.js WebAssembly and PaddleOCR
PP-OCRv6 via ONNX Runtime Web) also require DOM canvas APIs unavailable in
a service worker. Bilingual Translate creates a single hidden offscreen
document solely to host the on-device Translator API and local WASM/ONNX
OCR and relay results back to the extension over runtime messaging; nothing
is ever rendered to the user in that document. This permission is required
for the default (on-device) translator and local image OCR to function.
```

**webNavigation**
```
Reads the frame tree for the tab being translated (`getAllFrames`,
`getFrame`) so the extension can address every matching frame, including
nested frames, with its content script messages, aggregate translation
coverage, and resolve subframe image/region OCR coordinates. It is used
for frame discovery and translation coverage only; the extension does not
use it to record browsing history or navigation activity.
```

**Host permission — `<all_urls>`**
```
This extension translates the page the user is currently viewing, in
place, provides user-triggered local OCR on images/regions on that page,
and lets the user pick from 15 built-in provider presets or a fully
custom API endpoint. Three things require broad host access:

1. The content script needs to run on whatever page the user opens, in
   order to read its visible text and insert the translation in place.
   Translation only ever starts when the user acts: clicking the toolbar
   button, pressing Alt+A or Alt+Shift+A, selecting text, clicking an
   image OCR control, or having previously added that exact site to their
   auto-translate list.

2. When the user triggers on-demand image/region OCR on a page, the
   extension reads the image locally (or captures the visible viewport
   region as a fallback) to run bundled local WASM/ONNX OCR in the
   offscreen document; image bytes never leave the device.

3. When the user chooses an API-based provider — including a fully
   custom endpoint, such as a self-hosted Ollama server on their own
   network — the background service worker needs permission to send
   that provider a cross-origin request. Because the user can point
   this at literally any host they configure, the extension cannot
   pre-declare a fixed, narrower set of origins.

No browsing history, page content, image pixels, or activity is collected,
transmitted, or retained by the extension beyond the single translation
request the user triggers.
```

**Remote code**
```
None. All executable code, WebAssembly runtimes (Tesseract.js and ONNX
Runtime Web), trained language data, and the SHA-256-verified PaddleOCR
ONNX model ship inside the extension package. Nothing is fetched,
downloaded, or evaluated as remote code at runtime.
```

---

## Data-usage disclosures (Privacy practices tab)

- Personally identifiable information: **No**
- Health information: **No**
- Financial and payment information: **No**
- Authentication information: **No**
- Personal communications: **No**
- Location: **No**
- Web history: **No**
- User activity (clicks, mouse position, keystroke logging, etc.): **No**
- **Website content: Yes** — the text of the page (or selection, or text
  extracted locally by on-device OCR) being translated is sent to whichever
  translation provider is currently active, since that is what makes
  translation possible.

  **With the default provider (on-device), no website content or image data
  ever leaves the device.** Translation runs locally through Chrome's
  built-in Translator API and OCR runs locally via bundled Tesseract.js /
  PaddleOCR WASM/ONNX with zero external network requests. The "Yes" answer
  above exists only because the user can opt into a provider that sends
  text externally (Google Translate's free endpoint, OpenAI, DeepSeek,
  Groq, OpenRouter, Ollama if pointed remotely, DeepL, Google Cloud
  Translate, Anthropic (Claude), Google Gemini, Kimi (Moonshot), MiniMax,
  Zhipu GLM (Z.ai), or a custom endpoint) — not because the default
  configuration does. This is the honest answer to "why does a translator
  need `<all_urls>`": the permission is broad because the set of pages and
  the set of possible provider hosts are both user-chosen and unbounded,
  not because the extension collects anything by default.

**Certifications:**
- [ ] I do not sell or transfer user data to third parties, outside of the
      approved use cases.
- [ ] I do not use or transfer user data for purposes unrelated to the
      item's single purpose.
- [ ] I do not use or transfer user data to determine creditworthiness or
      for lending purposes.

---

*Sources checked while writing this listing: `AITranslate/extension/manifest.json`
(permissions array, host_permissions, commands `translate-page` &
`read-image-region`, CSP, version `1.1.4`);
`AITranslate/extension/src/offscreen/offscreen.js` (on-device Translator API and
local Tesseract.js + PaddleOCR OCR in the offscreen document);
`AITranslate/extension/src/presets.js` (all 15 provider presets, names, order,
endpoints); `AITranslate/extension/src/common/languageCatalog.generated.js`
(194-language catalog); `AITranslate/extension/src/background/storage.js`
(`defaultProviderId: "on-device"`, `displayMode: "translation"`, migration);
`AITranslate/extension/src/content/content.js`, `src/content/selection.js`,
`src/content/regionSelection.js`, `src/content/graphicsController.js`,
`src/content/ocrOverlay.js`, `src/content/captchaPrompt.js`, and
`src/content/coveragePanel.js`;
`AITranslate/extension/src/ocr/tesseractEngine.js` and
`AITranslate/extension/src/ocr/paddleEngine.js` (local bundled WASM/ONNX OCR,
SHA-256 verification, zero network);
`AITranslate/extension/_locales/en/messages.json` and `_locales/*` (6 bundled
locales); `AITranslate/extension/package.json` (`1.1.4`); `LICENSE` (MIT);
`docs/PRIVACY.md`, `docs/privacy.html`, `docs/index.html`, and `docs/.nojekyll`;
`git remote -v` (`origin` = `github.com/timurabi3/bilingual-translate`).*
