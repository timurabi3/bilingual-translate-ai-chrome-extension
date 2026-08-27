import { isPriceOrSymbolOnly, shouldSkip } from "./skipRules.js";

const MAX_LENGTH = 5000;
const ids = new WeakMap();
let nextId = 1;

function idFor(node) {
  if (!ids.has(node)) ids.set(node, `text-${nextId++}`);
  return ids.get(node);
}

function parentElementAcrossShadowBoundary(element) {
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode?.();
  return root?.nodeType === 11 && root.host ? root.host : null;
}

function computedStyle(element) {
  const window = element.ownerDocument?.defaultView;
  const getStyle = window?.getComputedStyle || globalThis.getComputedStyle;
  if (typeof getStyle !== "function") return null;
  try {
    return getStyle.call(window, element);
  } catch {
    return null;
  }
}

function visible(element) {
  for (let current = element; current; current = parentElementAcrossShadowBoundary(current)) {
    const style = computedStyle(current);
    if (style && (style.display === "none" || style.visibility === "hidden")) return false;
    if (current.hidden || current.getAttribute("aria-hidden") === "true") return false;
  }
  return true;
}

export function isTranslationUnitVisible(unit) {
  const element = unit?.kind === "attribute" ? unit.element : unit?.anchor;
  return !!element?.isConnected && visible(element);
}

function belongsToSvgText(node) {
  for (let element = node.parentElement; element; element = element.parentElement) {
    const tagName = element.tagName?.toUpperCase();
    if (tagName === "TEXT" || tagName === "TSPAN") return true;
    if (tagName === "SVG") return false;
  }
  return false;
}

function skippedByAncestor(node, ignoreVisibility, allowSvgText = true) {
  const svgText = allowSvgText && belongsToSvgText(node);
  for (let element = node.parentElement; element; element = parentElementAcrossShadowBoundary(element)) {
    // SVG stays a semantic exclusion for the legacy segmenter and for paths,
    // but visible text/tspan labels are an intentional future translation unit.
    const allowedSvgText = svgText && element.tagName?.toUpperCase() === "SVG";
    if (!allowedSvgText && shouldSkip(element, { ignoreVisibility })) return true;
  }
  return false;
}

function extensionOwned(element) {
  for (let current = element; current; current = parentElementAcrossShadowBoundary(current)) {
    if (current.hasAttribute?.("data-xlate") || current.hasAttribute?.("data-xlate-ui")) return true;
  }
  return false;
}

export function collectTranslationUnits(
  root,
  { includeHidden = false, attributes = [], svgText = true } = {}
) {
  const document = root?.nodeType === 9 ? root : root?.ownerDocument;
  if (!document || !root) return [];

  // NodeFilter/ShadowRoot are window-scoped in browsers and not necessarily
  // globals in jsdom, so derive the filter constant from the owning document.
  const showText = document.defaultView?.NodeFilter?.SHOW_TEXT ?? globalThis.NodeFilter?.SHOW_TEXT ?? 4;
  const walker = document.createTreeWalker(root, showText);
  const units = [];

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const raw = node.nodeValue || "";
    const text = raw.replace(/\s+/g, " ").trim();
    const anchor = node.parentElement;
    if (!anchor || skippedByAncestor(node, includeHidden, svgText)) continue;
    if (!text || text.length > MAX_LENGTH || isPriceOrSymbolOnly(text)) continue;

    const isVisible = visible(anchor);
    if (!includeHidden && !isVisible) continue;
    const nodeRoot = anchor.getRootNode?.();
    units.push({
      id: idFor(node),
      kind: svgText && belongsToSvgText(node) ? "svg-text" : "dom-text",
      node,
      anchor,
      text,
      visible: isVisible,
      source: nodeRoot?.nodeType === 11 && nodeRoot.host ? "shadow-dom" : "light-dom",
    });
  }

  if (attributes.length) collectAttributeUnits(root, units, { includeHidden, attributes });
  return units;
}

// Attribute text is invisible to a TreeWalker, so it needs its own pass.
// shouldSkip() cannot be reused here: it rejects INPUT/TEXTAREA/SELECT
// outright, and a search box's placeholder is exactly the text worth having.
function skippedAttributeHost(element) {
  const tagName = element.tagName?.toUpperCase();
  if (tagName === "SCRIPT" || tagName === "STYLE" || tagName === "NOSCRIPT") return true;
  // A mutation observer can hand us either our UI root or a newly inserted
  // descendant of it. Check through the root boundary so neither can become
  // a coverage unit.
  return extensionOwned(element);
}

function collectAttributeUnits(root, units, { includeHidden, attributes }) {
  if (!root.querySelectorAll) return;
  const elements = root.nodeType === 1 ? [root, ...root.querySelectorAll("*")] : [...root.querySelectorAll("*")];
  for (const element of elements) {
    if (element.nodeType !== 1 || skippedAttributeHost(element)) continue;
    const isVisible = visible(element);
    if (!includeHidden && !isVisible) continue;
    for (const attribute of attributes) {
      const raw = element.getAttribute?.(attribute);
      if (!raw) continue;
      const text = raw.replace(/\s+/g, " ").trim();
      if (!text || text.length > MAX_LENGTH || isPriceOrSymbolOnly(text)) continue;
      units.push({
        id: `attr-${idFor(element)}-${attribute}`,
        kind: "attribute",
        element,
        // anchor keeps scheduling/priority uniform with text units.
        anchor: element,
        attribute,
        text,
        visible: isVisible,
        source: "light-dom",
      });
    }
  }
}
