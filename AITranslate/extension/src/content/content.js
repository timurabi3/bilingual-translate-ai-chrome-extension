import { collectTranslationUnits } from "../segment/translationUnits.js";
import { removeAllTranslations } from "./inject.js";
import { createCoverageStore } from "./coverageStore.js";
import { createTranslationScheduler } from "./scheduler.js";
import { createTranslationRunController } from "./translationRunController.js";
import { createMutationWorkQueue } from "./mutationWorkQueue.js";
import { createRootRegistry } from "./rootRegistry.js";
import { createUnitStore } from "./unitStore.js";
import { MSG } from "../common/messages.js";
import { domainMatches } from "../common/domains.js";
import { resolveSourceLang } from "../common/langs.js";

const BATCH = 20;
// Invalidations arrive in bursts while a page settles; 100 ms coalesces a burst
// without letting freshly revealed content sit visibly untranslated.
const INVALIDATION_DEBOUNCE = 100;
const REVEAL_DEBOUNCE = 150;
const unitStore = createUnitStore(document);
const coverageStore = createCoverageStore();
const knownUnits = new Map();
// Units that exist but cannot be displayed yet: collapsed menus, inactive tabs,
// carousel slides. Remembered so a later reveal translates them rather than
// losing them, which is how short labels went missing on heavy pages.
const hiddenUnits = new Map();

let translationOptions = { sourceLang: "auto", targetLang: undefined };
let currentDisplayMode = "translation";
let registry = null;
let revealTimer = null;
let mutationWork;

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
      providerId: translationOptions.providerId,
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

const translationRuns = createTranslationRunController({
  run: runTranslation,
  invalidate: clearUnitTranslations,
});

mutationWork = createMutationWorkQueue({
  currentRevision: () => translationRuns.revision(),
  process: processInvalidatedRoots,
  delay: INVALIDATION_DEBOUNCE,
});

function enqueueUnit(unit) {
  const scheduled = { ...unit, priority: viewportDistance(unit.anchor) };
  knownUnits.set(scheduled.id, scheduled);
  hiddenUnits.delete(scheduled.id);
  scheduler.enqueue(scheduled);
}

// Collect with includeHidden so invisible units are remembered instead of
// dropped, and schedule only what is displayable right now.
function enqueueUnits(root) {
  for (const unit of collectTranslationUnits(root, { includeHidden: true })) {
    if (!unit.visible) {
      if (!knownUnits.has(unit.id)) hiddenUnits.set(unit.id, unit);
      continue;
    }
    const known = knownUnits.get(unit.id);
    if (known) {
      // Order matters: once translated, this node's text IS the translation, so
      // a change check would fire forever. Ask "did I write this?" first.
      if (unitStore.isInternalTextValue(unit.node)) continue;
      if (known.text === unit.text) continue;
      // The page replaced the text itself. It becomes the new reversible
      // original; otherwise the stale translation would overwrite the page.
      unitStore.replaceSource(unit);
    }
    enqueueUnit(unit);
  }
}

function clearUnitTranslations() {
  mutationWork?.clear();
  scheduler.clear();
  knownUnits.clear();
  hiddenUnits.clear();
  for (const record of unitStore.values()) unitStore.remove(record.id);
  // Remove a stale legacy/error rendering from an earlier extension version.
  removeAllTranslations(document.body);
}

// A text node has no subtree of its own; its parent is the useful unit root.
function invalidateRoot(node) {
  if (!node) return;
  const root = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  if (root) mutationWork.enqueue([root]);
}

function observeDocument() {
  if (registry) return;
  registry = createRootRegistry({
    invalidate: invalidateRoot,
    // A closed shadow root is unreachable by design. Record it so coverage
    // stays honest instead of quietly under-counting the page.
    registerUnsupported: (id, reason) => coverageStore.unsupported(id, reason),
  });
  registry.observe(document);
  // Lazy content is often revealed by scrolling; re-check what was hidden.
  addEventListener("scroll", scheduleRevealCheck, { passive: true, capture: true });
  addEventListener("resize", scheduleRevealCheck, { passive: true });
}

async function processInvalidatedRoots(roots) {
  // The replacement run re-collects the document. Drop roots observed while
  // its predecessor is settling instead of translating them under old options.
  if (translationRuns.restartPending()) return;
  for (const root of roots) {
    if (root.isConnected) enqueueUnits(root);
  }
  await scheduler.flush();
}

function scheduleRevealCheck() {
  clearTimeout(revealTimer);
  revealTimer = setTimeout(flushRevealedUnits, REVEAL_DEBOUNCE);
}

// Re-test remembered hidden units against current styles and schedule the ones
// that became displayable.
async function flushRevealedUnits() {
  if (!hiddenUnits.size || translationRuns.restartPending()) return;
  let revealed = false;
  for (const [id, unit] of [...hiddenUnits]) {
    if (!unit.node.isConnected) {
      hiddenUnits.delete(id);
      continue;
    }
    const fresh = collectTranslationUnits(unit.anchor, { includeHidden: true }).find(
      (candidate) => candidate.id === id
    );
    if (!fresh) {
      hiddenUnits.delete(id);
      continue;
    }
    if (!fresh.visible) continue;
    enqueueUnit(fresh);
    revealed = true;
  }
  if (revealed) await scheduler.flush();
}

async function runTranslation({ sourceLang, targetLang, providerId, settings, ...rest } = {}) {
  translationOptions = {
    ...rest,
    ...(settings ? { settings } : {}),
    sourceLang: resolveSourceLang(sourceLang),
    targetLang,
    providerId,
  };
  clearUnitTranslations();
  coverageStore.reset();
  enqueueUnits(document.body);
  await scheduler.flush();
  observeDocument();
}

function translatePage(options = {}) {
  return translationRuns.request(options);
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
