const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "CODE", "PRE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "SVG", "PATH", "CANVAS"]);

export function shouldSkip(node, { ignoreVisibility = false } = {}) {
  if (!node || node.nodeType !== 1) return true; // not an element
  if (SKIP_TAGS.has(node.tagName?.toUpperCase())) return true;
  if (node.isContentEditable || node.getAttribute("contenteditable") === "true") return true;
  if (node.hasAttribute("data-xlate") || node.hasAttribute("data-xlate-ui")) return true; // our own injected/processed nodes
  // The original's own text gets wrapped/marked with this class at injection
  // time (see inject.js markOriginalText) so display mode can hide it on its
  // own. Skip it here too: without this, the mutation observer sees the
  // freshly-created wrapper span as newly-added content and re-translates it,
  // forever (each re-translate wraps its text again, which fires the observer
  // again).
  if (node.classList.contains("xlate-original-text")) return true;
  if (ignoreVisibility) return false;
  const window = node.ownerDocument?.defaultView;
  const getStyle = window?.getComputedStyle || globalThis.getComputedStyle;
  let style = null;
  try {
    style = typeof getStyle === "function" ? getStyle.call(window, node) : null;
  } catch {
    style = null;
  }
  if (style && (style.display === "none" || style.visibility === "hidden")) return true;
  return false;
}

// True when a string has no letters worth translating (prices, numbers, symbols).
export function isPriceOrSymbolOnly(text) {
  const t = (text || "").trim();
  if (!t) return true;
  // \p{L} = any kind of letter in any language (incl. CJK). No letters => skip.
  return !/\p{L}/u.test(t);
}
