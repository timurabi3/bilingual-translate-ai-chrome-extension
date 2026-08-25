# Privacy Policy — Bilingual Translate

_Last updated: 2026-08-25_

Bilingual Translate has no servers, no accounts, and no analytics. It does not
collect, store, transmit, or sell any personal data, and it contains no
telemetry of any kind.

## What is stored, and where

All settings — your chosen languages, display mode, provider list, API keys,
and auto-translate site list — are stored in your browser's local extension
storage (`chrome.storage.local`), on your own device. This storage is **not**
synced through your Google account or to any other device, and it is never
uploaded anywhere by this extension.

API keys you enter are sent **only** to the provider endpoint you configured
them for, and only as part of a translation request you initiated.

## Where your text goes

When you translate a page, or select text to translate it, that text is sent
to whichever provider you currently have selected. Where it goes depends
entirely on your configuration:

| Provider | Where your text goes |
|---|---|
| **On-device (Chrome, private)** — the default | Nowhere. Translation runs locally, using Chrome's built-in Translator API. No network request carries your text. (The first time you use a given language pair, Chrome may need to download that pair's language pack — that's Chrome fetching its own model files, not this extension transmitting your page text anywhere.) |
| **Google Translate (free, unofficial endpoint)** | Google, via `translate.googleapis.com/translate_a/single`. This is an undocumented public endpoint, not an official Google Cloud product, and is not covered by any service agreement between us and Google. It may change or stop working at any time. |
| **OpenAI, DeepSeek, Groq, OpenRouter, Anthropic, DeepL, Google Cloud Translate** | The endpoint for the provider you configured, under that provider's own privacy policy and terms. |
| **Ollama (local)** | Your own machine, by default (`http://localhost:11434`). Nothing leaves your computer unless you deliberately point it at a remote Ollama server. |
| **Custom provider** | Whatever URL you entered when you added it. |

There is no relay or intermediary server: every request this extension makes
goes directly from your browser to the API URL configured for the provider you
picked. The extension itself does not see, log, proxy, or retain any of this
text.

## Permissions, and why each is needed

The extension requests exactly three permissions:

- **`storage`** — saves your settings and provider list, locally, on your
  device.
- **`offscreen`** — hosts Chrome's built-in on-device translator, which cannot
  run inside an extension service worker.
- **`<all_urls>` host permission** — the extension inserts translations into
  the page you are reading, and because you may want to translate any page, it
  needs the ability to run on any page. It does nothing until you invoke it,
  except on sites you explicitly added to the auto-translate list.

It requests nothing else — no `tabs`, `history`, `cookies`, `webRequest`, or
any other permission.

## Children

This extension is not directed at children and collects no data from anyone.

## Changes

Material changes will be reflected here with an updated date, and in the
extension's changelog.

## Contact

Open an issue: https://github.com/timurabi3/bilingual-translate/issues
