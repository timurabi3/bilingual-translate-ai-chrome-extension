import { getAdapter } from "../adapters/registry.js";
import { loadSettings, saveSettings } from "./storage.js";
import { createDispatcher } from "./dispatch.js";
import { aggregateCoverage, sendToAllFrames } from "./frameMessaging.js";
import { MSG } from "../common/messages.js";

const dispatcher = createDispatcher({ getAdapter, getSettings: loadSettings });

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
const OFFSCREEN_OWNED = new Set([MSG.OD_TRANSLATE, MSG.OD_AVAILABILITY]);

// webNavigation.getAllFrames is the only way to learn every frame id in a tab.
// Where it is unavailable (Safari builds drop the permission) we can still
// address the top document, so degrade to that rather than failing outright.
const frameTransport = {
  getAllFrames: async ({ tabId }) =>
    (await browser.webNavigation?.getAllFrames({ tabId })) || [{ frameId: 0 }],
  sendMessage: (tabId, message, options) => browser.tabs.sendMessage(tabId, message, options),
};

async function handleMessage(msg) {
  switch (msg.type) {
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
    case MSG.GET_SETTINGS:
      return { ok: true, settings: await loadSettings() };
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

browser.runtime.onMessage.addListener((msg) => {
  if (OFFSCREEN_OWNED.has(msg?.type)) return undefined;
  return handleMessage(msg);
});

// Keyboard shortcut (Alt+A / ⌥A, rebindable in chrome://extensions/shortcuts).
// The popup's Translate button shows the same ⌥A kbd.
if (browser.commands?.onCommand) {
  browser.commands.onCommand.addListener(async (command) => {
    if (command !== "translate-page") return;
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) return;
      // Empty payload: content script falls back to the saved languages. Fan out
      // so the shortcut reaches iframe content too, not just the top document.
      await sendToAllFrames(tab.id, { type: MSG.TRIGGER_TRANSLATE, payload: {} }, frameTransport);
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
