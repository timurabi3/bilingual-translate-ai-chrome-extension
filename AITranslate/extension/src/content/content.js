import { collectTranslationUnits, isTranslationUnitVisible } from "../segment/translationUnits.js";
import { removeAllTranslations } from "./inject.js";
import { createCoverageStore } from "./coverageStore.js";
import { createTranslationScheduler } from "./scheduler.js";
import { createTranslationRunController } from "./translationRunController.js";
import { createMutationWorkQueue } from "./mutationWorkQueue.js";
import { createRootRegistry } from "./rootRegistry.js";
import { createGraphicsController } from "./graphicsController.js";
import { isCaptchaPrompt } from "./captchaPrompt.js";
import { findChildFrameRect } from "./frameGeometry.js";
import { createRegionSelection } from "./regionSelection.js";
import { createOcrOverlay } from "./ocrOverlay.js";
import { createCoveragePanel } from "./coveragePanel.js";
import { createUnitStore } from "./unitStore.js";
import { MSG } from "../common/messages.js";
import { siteMatches } from "../common/domains.js";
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
let graphics = null;
let ocrOverlay = null;
let coveragePanel = null;
let regionSelection = null;
// graphicId -> element, so a retry from the panel knows what to re-read.
const graphicElements = new Map();
// Which non-body text to collect. Replaced from settings once they are known.
let collectOptions = { attributes: ["alt", "title", "aria-label", "placeholder"], svgText: true };

// An attribute unit is anchored to an element, a text unit to a text node.
const unitTarget = (unit) => (unit?.kind === "attribute" ? unit.element : unit?.node);

function isOwnRendering(unit) {
  return unit.kind === "attribute"
    ? unitStore.isInternalAttributeValue(unit.element, unit.attribute)
    : unitStore.isInternalTextValue(unit.node);
}

function applyCollectionSettings(settings) {
  if (!settings) return;
  if (Array.isArray(settings.translateAttributes)) {
    collectOptions = { ...collectOptions, attributes: settings.translateAttributes };
  }
  if (typeof settings.translateSvgText === "boolean") {
    collectOptions = { ...collectOptions, svgText: settings.translateSvgText };
  }
}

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

function retireUnit(id) {
  scheduler.remove(id);
  hiddenUnits.delete(id);
  knownUnits.delete(id);
  unitStore.remove(id);
  coverageStore.removeUnit(id);
}

function reconcileCurrentUnits() {
  for (const [id, unit] of [...knownUnits]) {
    if (!unitTarget(unit)?.isConnected) {
      retireUnit(id);
      continue;
    }
    if (!isTranslationUnitVisible(unit)) {
      hiddenUnits.set(id, unit);
      coverageStore.deactivate(id);
      continue;
    }
    if (hiddenUnits.has(id)) {
      hiddenUnits.delete(id);
      coverageStore.activate(id);
    }
  }
}

function acceptVisibleUnit(unit) {
  const known = knownUnits.get(unit.id);
  if (known) {
    hiddenUnits.delete(unit.id);
    coverageStore.activate(unit.id);
    // Order matters: once translated, this node's text IS the translation, so
    // a change check would fire forever. Ask "did I write this?" first.
    if (isOwnRendering(unit)) return false;
    if (known.text === unit.text) return false;
    // The page replaced the text itself. It becomes the new reversible
    // original; otherwise the stale translation would overwrite the page.
    unitStore.replaceSource(unit);
  }
  enqueueUnit(unit);
  return true;
}

// Collect with includeHidden so invisible units are remembered instead of
// dropped, and schedule only what is displayable right now.
function enqueueUnits(root) {
  for (const unit of collectTranslationUnits(root, { includeHidden: true, ...collectOptions })) {
    if (!unit.visible) {
      hiddenUnits.set(unit.id, unit);
      if (knownUnits.has(unit.id)) coverageStore.deactivate(unit.id);
      continue;
    }
    acceptVisibleUnit(unit);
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

// DOMRect does not survive runtime messaging; send plain numbers.
const toPlainRect = (rect) => ({
  x: rect.x,
  y: rect.y,
  left: rect.left,
  top: rect.top,
  right: rect.right,
  bottom: rect.bottom,
  width: rect.width,
  height: rect.height,
});

async function retryFailedUnits() {
  for (const item of coverageStore.retryable()) {
    const unit = knownUnits.get(item.id);
    if (unitTarget(unit)?.isConnected) {
      scheduler.enqueue({ ...unit, priority: viewportDistance(unit.anchor) });
    }
  }
  await scheduler.flush();
  coveragePanel?.render();
}

// Only ever called from a click on that image's own control.
async function recognizeGraphic(element, graphicId, { mode, ocrLanguageHint } = {}) {
  if (!element || !graphicId) return;
  const effectiveMode = mode || (isCaptchaPrompt(element) ? "captchaPrompt" : undefined);
  graphicElements.set(graphicId, element);
  coverageStore.ocrStarted(graphicId);
  try {
    const response = await browser.runtime.sendMessage({
      type: MSG.OCR_RECOGNIZE,
      payload: {
        source: {
          kind: element.tagName === "IMG" ? "img" : "region",
          ...(element.tagName === "IMG" ? { url: element.currentSrc || element.src } : {}),
          // Sent even for <img> so the worker can fall back to a screenshot
          // crop when the site refuses to serve us the bytes directly.
          rect: toPlainRect(element.getBoundingClientRect()),
          devicePixelRatio: globalThis.devicePixelRatio || 1,
        },
        sourceLang: translationOptions.sourceLang,
        targetLang: translationOptions.targetLang,
        providerId: translationOptions.providerId,
        mode: effectiveMode,
        ocrLanguageHint,
      },
    });

    if (!response?.ok) {
      const error = String(response?.error || "OCR failed");
      // "unsupported:" means we structurally cannot read it, which is not the
      // same as trying and failing -- keep the two apart in coverage.
      if (error.startsWith("unsupported:")) {
        coverageStore.unsupported(graphicId, error.slice("unsupported:".length).trim());
      } else {
        coverageStore.ocrFailed(graphicId, error);
      }
      coveragePanel?.render();
      return;
    }

    const blocks = response.blocks || [];
    ocrOverlay?.show(element, blocks, {
      imageWidth: response.imageWidth,
      imageHeight: response.imageHeight,
    });
    const translated = blocks.map((block) => block.translatedText).filter(Boolean);
    // Success means text was actually produced, not merely that OCR returned.
    if (translated.length) coverageStore.ocrSucceeded(graphicId, translated.join(" "));
    else coverageStore.ocrFailed(graphicId, "no readable text found");
    coveragePanel?.render();
  } catch (e) {
    coverageStore.ocrFailed(graphicId, String(e.message || e));
    coveragePanel?.render();
  }
}

async function recognizeSelectedRegion(rect, anchor) {
  const graphicId = "manual-region";
  graphicElements.set(graphicId, anchor);
  coverageStore.ocrStarted(graphicId);
  // Removing a fixed overlay and capturing in the same event turn can bake the
  // overlay into Chrome's screenshot. Wait for one actual paint first.
  const nextFrame = globalThis.requestAnimationFrame || ((callback) => setTimeout(callback, 0));
  await new Promise((resolve) => nextFrame(resolve));
  try {
    const response = await browser.runtime.sendMessage({
      type: MSG.OCR_RECOGNIZE,
      payload: {
        source: {
          kind: "region",
          rect,
          devicePixelRatio: globalThis.devicePixelRatio || 1,
        },
        sourceLang: translationOptions.sourceLang,
        targetLang: translationOptions.targetLang,
        providerId: translationOptions.providerId,
        // Reuse single-line cleanup without claiming that every manually
        // selected region is a detected Chinese CAPTCHA prompt.
        mode: "manualRegion",
      },
    });
    if (!response?.ok) {
      coverageStore.ocrFailed(graphicId, String(response?.error || "OCR failed"));
      coveragePanel?.render();
      return;
    }
    const blocks = response.blocks || [];
    ocrOverlay?.show(anchor, blocks, {
      imageWidth: response.imageWidth,
      imageHeight: response.imageHeight,
      retry: () => startRegionOcr(),
    });
    const translated = blocks.map((block) => block.translatedText).filter(Boolean);
    if (translated.length) coverageStore.ocrSucceeded(graphicId, translated.join(" "));
    else coverageStore.ocrFailed(graphicId, "no readable text found");
    coveragePanel?.render();
  } catch (error) {
    coverageStore.ocrFailed(graphicId, String(error?.message || error));
    coveragePanel?.render();
  }
}

function startRegionOcr(options = {}) {
  translationOptions = {
    ...translationOptions,
    sourceLang: resolveSourceLang(options.sourceLang || translationOptions.sourceLang),
    targetLang: options.targetLang || translationOptions.targetLang,
    providerId: options.providerId || translationOptions.providerId,
  };
  ensureGraphicsUi();
  ocrOverlay?.close();
  if (!regionSelection) {
    regionSelection = createRegionSelection({
      document,
      label: browser.i18n.getMessage("regionSelectHint") || "Select image text · Esc to cancel",
      onSelect: ({ rect, anchor }) => recognizeSelectedRegion(rect, anchor),
    });
  }
  regionSelection.start();
}

function ensureGraphicsUi() {
  if (graphics) {
    graphics.scan(document);
    return;
  }
  ocrOverlay = createOcrOverlay({
    document,
    onRetry: (element) => recognizeGraphic(element, graphics?.graphicIdFor(element)),
  });
  graphics = createGraphicsController({
    document,
    recognize: recognizeGraphic,
    coverage: coverageStore,
  });
  graphics.scan(document);
  coveragePanel = createCoveragePanel({
    document,
    getSnapshot: () => coverageStore.snapshot(),
    onRetryFailed: retryFailedUnits,
    onScanGraphics: () => {
      for (const element of graphics.visibleGraphics()) {
        recognizeGraphic(element, graphics.graphicIdFor(element));
      }
    },
    onReset: () => {
      coverageStore.reset();
      coveragePanel.render();
    },
    onRetryGraphic: (graphicId) => recognizeGraphic(graphicElements.get(graphicId), graphicId),
  });
  // Controls are position:fixed, so they have to follow the page.
  addEventListener("scroll", () => graphics.reposition(), { passive: true, capture: true });
  addEventListener("resize", () => graphics.reposition(), { passive: true });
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
  reconcileCurrentUnits();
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
    if (!unitTarget(unit)?.isConnected) {
      hiddenUnits.delete(id);
      continue;
    }
    const fresh = collectTranslationUnits(unit.anchor, {
      includeHidden: true,
      ...collectOptions,
    }).find((candidate) => candidate.id === id);
    if (!fresh) {
      hiddenUnits.delete(id);
      continue;
    }
    if (!fresh.visible) continue;
    if (acceptVisibleUnit(fresh)) revealed = true;
  }
  if (revealed) await scheduler.flush();
}

async function runTranslation({ sourceLang, targetLang, providerId, displayMode, settings, ...rest } = {}) {
  applyCollectionSettings(settings);
  // The popup sends the mode with the translation request. Applying it before
  // any unit is rendered prevents a newly loaded document from briefly or
  // permanently using a stale bilingual mode while settings bootstrap races.
  if (["bilingual", "original", "translation"].includes(displayMode)) {
    currentDisplayMode = displayMode;
    unitStore.setMode(currentDisplayMode);
  }
  translationOptions = {
    ...rest,
    ...(settings ? { settings } : {}),
    sourceLang: resolveSourceLang(sourceLang),
    targetLang,
    providerId,
  };
  clearUnitTranslations();
  coverageStore.resetTranslationUnits();
  enqueueUnits(document.body);
  // The document collector cannot cross shadow boundaries. On later runs the
  // registry already knows every open root, so include them before the run is
  // reported complete instead of relying on delayed restoration mutations.
  for (const root of registry?.roots() || []) {
    if (root.nodeType === Node.DOCUMENT_FRAGMENT_NODE && root.host?.isConnected) enqueueUnits(root);
  }
  await scheduler.flush();
  observeDocument();
  // Offer the image controls only once the page has actually been translated,
  // so an untouched page gets no extension chrome at all.
  ensureGraphicsUi();
  coveragePanel?.render();
}

function translatePage(options = {}) {
  return translationRuns.request(options);
}

browser.runtime.onMessage.addListener(async (msg) => {
  if (msg.type === MSG.FRAME_ELEMENT_RECT) {
    const rect = findChildFrameRect(document, msg.payload?.childFrameUrl);
    return rect ? { ok: true, rect } : { ok: false, error: "child frame element not found" };
  }
  if (msg.type === MSG.TRIGGER_TRANSLATE) {
    // Return the in-flight run instead of clearing its DOM half way through.
    await translatePage(msg.payload);
    return { ok: true };
  }
  if (msg.type === MSG.START_REGION_OCR) {
    startRegionOcr(msg.payload);
    return { ok: true };
  }
  if (msg.type === MSG.SET_DISPLAY_MODE) {
    currentDisplayMode = msg.payload.mode;
    unitStore.setMode(currentDisplayMode);
    return { ok: true };
  }
  if (msg.type === MSG.COVERAGE_GET) {
    reconcileCurrentUnits();
    return { ok: true, coverage: coverageStore.snapshot() };
  }
  if (msg.type === MSG.COVERAGE_RESET) {
    coverageStore.reset();
    return { ok: true, coverage: coverageStore.snapshot() };
  }
  if (msg.type === MSG.COVERAGE_RETRY_FAILED) {
    await retryFailedUnits();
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
    applyCollectionSettings(settings);
    if (settings?.displayMode) {
      currentDisplayMode = settings.displayMode;
      unitStore.setMode(currentDisplayMode);
    }
    if (!settings?.autoTranslateDomains?.some((domain) => siteMatches(location.hostname, domain))) return;
    await translatePage({
      sourceLang: settings.sourceLang,
      targetLang: settings.targetLang,
      displayMode: settings.displayMode,
    });
  } catch {
    // Service worker may be restarting; the next load retries.
  }
})();
