import { collectTranslationUnits } from "../segment/translationUnits.js";
import { removeAllTranslations } from "./inject.js";
import { createCoverageStore } from "./coverageStore.js";
import { createTranslationScheduler } from "./scheduler.js";
import { createUnitStore } from "./unitStore.js";
import { MSG } from "../common/messages.js";
import { domainMatches } from "../common/domains.js";
import { resolveSourceLang } from "../common/langs.js";

const BATCH = 20;
const unitStore = createUnitStore(document);
const coverageStore = createCoverageStore();
const knownUnits = new Map();

let translationOptions = { sourceLang: "auto", targetLang: undefined };
let currentDisplayMode = "translation";
let activeTranslation = null;
let observer = null;

function viewportDistance(anchor) {
  const rect = anchor.getBoundingClientRect();
  if (rect.bottom < 0) return Math.abs(rect.bottom) + 100000;
  return Math.max(0, rect.top);
}

async function translate(units) {
  const response = await browser.runtime.sendMessage({
    type: MSG.TRANSLATE_UNITS,
    payload: {
      units: units.map(({ id, text }) => ({ id, text })),
      sourceLang: translationOptions.sourceLang,
      targetLang: translationOptions.targetLang,
    },
  });
  if (!response?.ok) throw new Error(response?.error || "translation worker unavailable");
  return response.results;
}

function inject(unit, text) {
  unitStore.register(unit);
  unitStore.setTranslation(unit.id, text);
}

const scheduler = createTranslationScheduler({
  translate,
  inject,
  coverage: coverageStore,
  batchSize: BATCH,
});

function enqueueUnits(root) {
  for (const unit of collectTranslationUnits(root)) {
    const scheduled = { ...unit, priority: viewportDistance(unit.anchor) };
    knownUnits.set(scheduled.id, scheduled);
    scheduler.enqueue(scheduled);
  }
}

function clearUnitTranslations() {
  scheduler.clear();
  knownUnits.clear();
  for (const record of unitStore.values()) unitStore.remove(record.id);
  // Remove a stale legacy/error rendering from an earlier extension version.
  removeAllTranslations(document.body);
}

function observeMutations() {
  if (observer) return;
  let pendingRoots = [];
  let timer = null;
  observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType === 1 && !node.hasAttribute("data-xlate")) pendingRoots.push(node);
      }
    }
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const roots = pendingRoots;
      pendingRoots = [];
      for (const root of roots) {
        if (root.isConnected) enqueueUnits(root);
      }
      await scheduler.flush();
    }, 400);
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

async function translatePage({ sourceLang, targetLang } = {}) {
  if (activeTranslation) return activeTranslation;

  activeTranslation = (async () => {
    translationOptions = { sourceLang: resolveSourceLang(sourceLang), targetLang };
    clearUnitTranslations();
    coverageStore.reset();
    enqueueUnits(document.body);
    await scheduler.flush();
    observeMutations();
  })().finally(() => { activeTranslation = null; });
  return activeTranslation;
}

browser.runtime.onMessage.addListener(async (msg) => {
  if (msg.type === MSG.TRIGGER_TRANSLATE) {
    // Return the in-flight run instead of clearing its DOM half way through.
    await translatePage(msg.payload);
    return { ok: true };
  }
  if (msg.type === MSG.SET_DISPLAY_MODE) {
    currentDisplayMode = msg.payload.mode;
    unitStore.setMode(currentDisplayMode);
    return { ok: true };
  }
  if (msg.type === MSG.COVERAGE_GET) return { ok: true, coverage: coverageStore.snapshot() };
  if (msg.type === MSG.COVERAGE_RESET) {
    coverageStore.reset();
    return { ok: true, coverage: coverageStore.snapshot() };
  }
  if (msg.type === MSG.COVERAGE_RETRY_FAILED) {
    for (const item of coverageStore.retryable()) {
      const unit = knownUnits.get(item.id);
      if (unit?.node?.isConnected) scheduler.enqueue({ ...unit, priority: viewportDistance(unit.anchor) });
    }
    await scheduler.flush();
    return { ok: true, coverage: coverageStore.snapshot() };
  }
  return undefined;
});

// Auto-translate: pages whose domain is in the settings list translate on load,
// no clicks needed.
(async () => {
  try {
    const response = await browser.runtime.sendMessage({ type: MSG.GET_SETTINGS });
    const settings = response?.settings;
    if (settings?.displayMode) {
      currentDisplayMode = settings.displayMode;
      unitStore.setMode(currentDisplayMode);
    }
    if (!settings?.autoTranslateDomains?.some((domain) => domainMatches(location.hostname, domain))) return;
    await translatePage({ sourceLang: settings.sourceLang, targetLang: settings.targetLang });
  } catch {
    // Service worker may be restarting; the next load retries.
  }
})();
