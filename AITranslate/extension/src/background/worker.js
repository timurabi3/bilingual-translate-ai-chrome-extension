import { getAdapter } from "../adapters/registry.js";
import { loadSettings, saveSettings } from "./storage.js";
import { createDispatcher } from "./dispatch.js";
import { aggregateCoverage, resolveTopFrameRect, sendToAllFrames } from "./frameMessaging.js";
import { askOffscreen } from "./offscreenClient.js";
import { createOcrService } from "./ocrService.js";
import { hostnameMatches } from "../common/domains.js";
import { MSG } from "../common/messages.js";

// Only extension pages need direct access to provider credentials.
if (browser.storage.local.setAccessLevel) {
  browser.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
    .catch(() => console.warn("Could not restrict direct extension storage access."));
}

const dispatcher = createDispatcher({ getAdapter, getSettings: loadSettings });

// Fetching the bytes directly keeps the image at full resolution, which is what
// makes small banner text readable at all. Built in chunks because spreading a
// multi-megabyte array into String.fromCharCode blows the argument limit.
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

async function resolveFrameRect(input) {
  return resolveTopFrameRect(input, {
    getFrame: (details) => browser.webNavigation.getFrame(details),
    getChildFrameRect: async ({ tabId, parentFrameId, childFrameUrl }) => {
      const response = await browser.tabs.sendMessage(
        tabId,
        { type: MSG.FRAME_ELEMENT_RECT, payload: { childFrameUrl } },
        { frameId: parentFrameId }
      );
      return response?.ok ? response.rect : null;
    },
  });
}

const ocrService = createOcrService({
  sendOffscreen: ({ type, payload }) => askOffscreen(type, payload),
  translateUnits: (payload) => dispatcher.translateUnits(payload),
  fetchImage: fetchImageAsDataUrl,
  captureVisible,
  resolveFrameRect,
});

// Toolbar badge: "!" when a translation request failed, cleared on success.
// A silent error count matters more than being pretty.
function setBadge(text) {
  try {
    if (browser.action?.setBadgeText) browser.action.setBadgeText({ text });
    if (browser.action?.setBadgeBackgroundColor && text) {
      browser.action.setBadgeBackgroundColor({ color: "#4338CA" });
    }
  } catch {
    // Badges are cosmetic; never let them break the worker.
  }
}

// Messages owned by the offscreen document. The registered listener below
// must return a synchronous `undefined` for these: `runtime.onMessage`
// treats a returned Promise as "I will respond to this", and an async
// function always returns a Promise even on the branch that means to
// decline. `runtime.sendMessage` delivers to every listener in the
// extension, so when this worker asks the offscreen document to translate,
// this same listener also receives that message — if it "handled" it with
// an eventual `undefined`, it could race the offscreen document's real
// answer and the caller would see `undefined` instead of a translation. See
// offscreen.js for the mirror-image rule.
const OFFSCREEN_OWNED = new Set([MSG.OD_TRANSLATE, MSG.OD_AVAILABILITY, MSG.OD_OCR_RECOGNIZE]);

// webNavigation.getAllFrames is the only way to learn every frame id in a tab.
// Where it is unavailable (Safari builds drop the permission) we can still
// address the top document, so degrade to that rather than failing outright.
const frameTransport = {
  getAllFrames: async ({ tabId }) =>
    (await browser.webNavigation?.getAllFrames({ tabId })) || [{ frameId: 0 }],
  sendMessage: (tabId, message, options) => browser.tabs.sendMessage(tabId, message, options),
};

function isSettingsUI(sender) {
  const page = sender?.url?.split(/[?#]/, 1)[0];
  return ["popup/popup.html", "settings/settings.html", "onboarding/welcome.html"]
    .some((path) => page === browser.runtime.getURL(path));
}

// Use the browser-provided frame address, never the top tab or message payload.
// Keep the full site list, provider credentials and suffix parser out of frames.
function documentSettings(settings, sender) {
  let autoTranslate = false;
  try {
    const url = new URL(sender?.url);
    autoTranslate = ["http:", "https:"].includes(url.protocol) &&
      hostnameMatches(url.hostname, settings.autoTranslateDomains);
  } catch {
    // A missing or opaque frame URL never authorizes automatic translation.
  }
  const { sourceLang, targetLang, displayMode, translateAttributes, translateSvgText } = settings;
  return { sourceLang, targetLang, displayMode, translateAttributes, translateSvgText, autoTranslate };
}

async function handleMessage(msg, sender) {
  if ((msg.type === MSG.SAVE_SETTINGS || msg.type === MSG.TEST_PROVIDER) && !isSettingsUI(sender)) {
    return { ok: false, error: "Open the extension to change settings or test a provider." };
  }
  switch (msg.type) {
    case MSG.OCR_RECOGNIZE:
      try {
        // sender identifies the tab/frame the image lives in, which decides
        // whether a viewport-crop fallback is even meaningful.
        return await ocrService.recognize({ ...msg.payload, sender });
      } catch (e) {
        return { ok: false, error: String(e.message || e) };
      }
    case MSG.TRANSLATE_BLOCKS:
      try {
        const translations = await dispatcher.translateBlocks(msg.payload);
        setBadge("");
        return { ok: true, translations };
      } catch (e) {
        setBadge("!");
        return { ok: false, error: String(e.message || e) };
      }
    case MSG.TRANSLATE_UNITS:
      try {
        const results = await dispatcher.translateUnits(msg.payload);
        setBadge(results.some((result) => !result.ok) ? "!" : "");
        return { ok: true, results };
      } catch (e) {
        setBadge("!");
        return { ok: false, error: String(e.message || e) };
      }
    case MSG.TRANSLATE_TAB: {
      const { tabId, ...payload } = msg.payload || {};
      const frames = await sendToAllFrames(tabId, { type: MSG.TRIGGER_TRANSLATE, payload }, frameTransport);
      return { ok: frames.some((frame) => frame.ok), frames };
    }
    case MSG.SET_TAB_DISPLAY_MODE: {
      const { tabId, mode } = msg.payload || {};
      const frames = await sendToAllFrames(
        tabId,
        { type: MSG.SET_DISPLAY_MODE, payload: { mode } },
        frameTransport
      );
      return { ok: frames.some((frame) => frame.ok), frames };
    }
    case MSG.COVERAGE_TAB_GET: {
      const { tabId } = msg.payload || {};
      const frames = await sendToAllFrames(tabId, { type: MSG.COVERAGE_GET }, frameTransport);
      return { ok: true, coverage: aggregateCoverage(frames) };
    }
    case MSG.GET_SETTINGS: {
      const settings = await loadSettings();
      return { ok: true, settings: isSettingsUI(sender) ? settings : documentSettings(settings, sender) };
    }
    case MSG.SAVE_SETTINGS:
      return { ok: true, settings: await saveSettings(msg.payload) };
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
    default:
      return { ok: false, error: `Unknown message type: ${msg.type}` };
  }
}

browser.runtime.onMessage.addListener((msg, sender) => {
  if (OFFSCREEN_OWNED.has(msg?.type)) return undefined;
  return handleMessage(msg, sender);
});

// Keyboard shortcut (Alt+A / ⌥A, rebindable in chrome://extensions/shortcuts).
// The popup's Translate button shows the same ⌥A kbd.
if (browser.commands?.onCommand) {
  browser.commands.onCommand.addListener(async (command) => {
    if (!["translate-page", "read-image-region"].includes(command)) return;
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) return;
      const settings = await loadSettings();
      if (command === "read-image-region") {
        await browser.tabs.sendMessage(tab.id, {
          type: MSG.START_REGION_OCR,
          payload: {
            sourceLang: settings.sourceLang,
            targetLang: settings.targetLang,
            providerId: settings.defaultProviderId,
          },
        }, { frameId: 0 });
        return;
      }
      // Carry the saved mode explicitly so a fresh document cannot render with
      // a stale per-frame mode while its own settings bootstrap is still racing.
      await sendToAllFrames(tab.id, {
        type: MSG.TRIGGER_TRANSLATE,
        payload: {
          sourceLang: settings.sourceLang,
          targetLang: settings.targetLang,
          displayMode: settings.displayMode,
        },
      }, frameTransport);
    } catch {
      // No content script (chrome:// pages, Web Store, …) — nothing to do.
    }
  });
}

// First run: show the welcome page so the user picks languages and downloads
// the on-device language pack before hitting a confusing empty state.
browser.runtime.onInstalled.addListener(async (details) => {
  if (details.reason !== "install") return;
  await browser.tabs.create({ url: browser.runtime.getURL("onboarding/welcome.html") });
});
