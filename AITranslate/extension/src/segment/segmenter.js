import { isPriceOrSymbolOnly, shouldSkip } from "./skipRules.js";
import { collectTranslationUnits } from "./translationUnits.js";

// The content scheduler and inject.js still render one translation per element
// until Task 9 moves them to exact DOM text units. Keep that renderer supplied
// with one unique element per block: handing it several units with the same
// anchor causes injectTranslation() to accept the first and drop the rest.
const MAX_BLOCK_LENGTH = 5000;
const MERGE_MAX_LENGTH = 300;
const INLINE_FORMATTING = new Set([
  "SPAN", "B", "I", "EM", "STRONG", "U", "SMALL", "SUP", "SUB", "MARK",
  "FONT", "ABBR", "BDI", "BDO", "RUBY", "RT",
]);

function ownText(element) {
  let text = "";
  for (const child of element.childNodes) {
    if (child.nodeType === 3) text += child.nodeValue;
  }
  return text.trim();
}

function hasTextElementChild(element) {
  for (const child of element.children) {
    if (shouldSkip(child)) continue;
    if (child.textContent?.trim()) return true;
  }
  return false;
}

function onlyFormattingChildren(element) {
  let any = false;
  for (const child of element.children) {
    if (shouldSkip(child)) continue;
    if (!child.textContent?.trim()) continue;
    if (!INLINE_FORMATTING.has(child.tagName)) return false;
    if (child.children.length > 0 && !onlyFormattingChildren(child)) return false;
    any = true;
  }
  return any;
}

function unitsWithin(element, units) {
  return units.filter((unit) => element.contains(unit.node) && !unit.anchor.closest("svg"));
}

function pushBlock(blocks, element, units) {
  const text = element.textContent.replace(/\s+/g, " ").trim();
  if (!text || text.length > MAX_BLOCK_LENGTH || isPriceOrSymbolOnly(text)) return;

  const blockUnits = unitsWithin(element, units);
  if (blockUnits.length === 0) return;
  blocks.push({
    el: element,
    text,
    // `unit` is retained for the short-lived Task 8 facade shape. New code
    // should use collectTranslationUnits() directly; `units` explains exactly
    // which source nodes this legacy renderer block covers.
    unit: blockUnits[0],
    units: blockUnits,
  });
}

function collect(element, blocks, units) {
  // Legacy rendering must leave SVG labels alone. Exact SVG units remain
  // available through collectTranslationUnits() for the future unit renderer.
  if (shouldSkip(element)) return;
  const full = element.textContent;
  if (!full?.trim()) return;

  if (ownText(element)) {
    pushBlock(blocks, element, units);
    return;
  }
  if (full.trim().length <= MERGE_MAX_LENGTH && onlyFormattingChildren(element)) {
    pushBlock(blocks, element, units);
    return;
  }
  if (hasTextElementChild(element)) {
    for (const child of element.children) collect(child, blocks, units);
    return;
  }
  pushBlock(blocks, element, units);
}

// Temporary renderer-compatible facade. The exact, one-text-node API is
// collectTranslationUnits(); this groups those units by the legacy injection
// boundary so active content.js cannot silently drop sibling text nodes.
export function collectBlocks(rootEl) {
  if (!rootEl || rootEl.nodeType !== 1) return [];
  const units = collectTranslationUnits(rootEl);
  const blocks = [];
  collect(rootEl, blocks, units);
  return blocks;
}
