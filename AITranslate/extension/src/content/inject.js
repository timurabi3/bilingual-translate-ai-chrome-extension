const MARK = "data-xlate";
const ORIG_MARK = "data-xlate-orig";
// Tags the synthetic <span> that markOriginalText() creates around a bare text
// node, as opposed to a real element that only had the xlate-original-text
// CLASS added to it (see markOriginalText below). removeAllTranslations() must
// tell these apart: the synthetic span gets unwrapped and discarded, while a
// real element (an existing <span>/<b> that was already part of the page)
// keeps its identity and just loses the marker classes.
const WRAP_MARK = "data-xlate-wrap";
const ORIGINAL_TEXT_CLASS = "xlate-original-text";
const HIDDEN_CLASS = "xlate-hidden-original";

const INLINE_DISPLAYS = new Set(["inline", "inline-block", "inline-flex", "inline-grid", "contents", "ruby"]);

// Inherently inline-flow tags: treated as inline context regardless of computed
// style — appending a span inside them is always DOM-valid and layout-safe,
// while a block sibling next to a styled link/button rarely is.
const INLINE_TAGS = new Set(["A", "SPAN", "B", "I", "EM", "STRONG", "U", "SMALL", "LABEL", "BUTTON", "SUP", "SUB", "MARK", "FONT", "ABBR", "CITE", "Q", "TIME"]);

// Elements whose parents only allow specific children (tr>td, ul>li, …) — a
// sibling translation would be invalid HTML, so it goes inside instead.
const APPEND_INSIDE = new Set(["LI", "TD", "TH", "DT", "DD", "CAPTION", "FIGCAPTION", "SUMMARY", "OPTION"]);

function computedDisplay(el) {
  const win = el.ownerDocument.defaultView;
  if (!win || typeof win.getComputedStyle !== "function") return "block";
  return win.getComputedStyle(el).display;
}

// In these contexts a block sibling would distort the layout (it becomes a new
// flex/grid item or breaks an inline flow) — Taobao/Weidian headers and navs
// are exactly this. The translation is appended inside as an inline span.
function isInlineContext(el) {
  if (INLINE_TAGS.has(el.tagName)) return true;
  if (INLINE_DISPLAYS.has(computedDisplay(el))) return true;
  const parent = el.parentElement;
  if (parent) {
    const pd = computedDisplay(parent);
    if (pd === "flex" || pd === "inline-flex" || pd === "grid" || pd === "inline-grid") return true;
  }
  return false;
}

// Marks the original element's own content so "translation" display mode can
// hide it independently of the injected translation, without restructuring the
// DOM. A single wrapper around *all* children would also hide non-text
// siblings (icons, <img>) and could break the page's own CSS child selectors,
// so each direct child is handled on its own terms instead:
//   - a bare text node (nodeType 3) with real content gets wrapped in a fresh
//     <span class="xlate-original-text">, so it can be hidden by itself;
//   - an element child that already carries visible text just gets the class
//     added in place — it is not wrapped, moved, or restructured.
// Non-text children (icons, <img>, empty elements) are left completely alone,
// so they stay visible no matter what display mode is active. Nodes that are
// themselves an already-injected translation are skipped, making this safe to
// call unconditionally before either injection branch.
function markOriginalText(el) {
  const doc = el.ownerDocument;
  Array.from(el.childNodes).forEach((node) => {
    if (node.nodeType === 3) {
      if (!node.nodeValue || node.nodeValue.trim() === "") return; // whitespace only
      const span = doc.createElement("span");
      span.className = ORIGINAL_TEXT_CLASS;
      span.setAttribute(WRAP_MARK, "1");
      node.parentNode.insertBefore(span, node);
      span.appendChild(node);
    } else if (node.nodeType === 1) {
      if (node.hasAttribute(MARK)) return; // an already-injected translation node
      if (node.textContent && node.textContent.trim() !== "") {
        node.classList.add(ORIGINAL_TEXT_CLASS);
      }
    }
  });
}

export function injectTranslation(originalEl, translatedText) {
  if (originalEl.hasAttribute(ORIG_MARK)) return; // already translated
  originalEl.setAttribute(ORIG_MARK, "1");
  const doc = originalEl.ownerDocument;

  // Mark the original's own text BEFORE the translation is appended — in both
  // branches below, so "translation" mode can later hide just that text and
  // leave icons/images and the injected translation itself untouched. This
  // must happen before either branch since both append content that must NOT
  // be marked as "original" (see the MARK skip above).
  markOriginalText(originalEl);

  if (isInlineContext(originalEl)) {
    const span = doc.createElement("span");
    span.setAttribute(MARK, "1");
    span.className = "xlate-translation xlate-inline";
    span.textContent = translatedText;
    originalEl.appendChild(span);
    return;
  }

  const node = doc.createElement("div");
  node.setAttribute(MARK, "1");
  node.className = "xlate-translation xlate-block";
  node.textContent = translatedText;
  if (APPEND_INSIDE.has(originalEl.tagName)) originalEl.appendChild(node);
  else originalEl.after(node);
}

// Fully restores rootEl to its pre-translation DOM: translation nodes are
// removed, synthetic text-wrapper spans are unwrapped (not just hidden), real
// elements that only had marker classes added get those classes stripped, and
// the "translated" marker itself is cleared. This makes "original" mode safe
// to implement as a non-destructive display toggle (see setDisplayMode) — full
// removal is now only needed when a fresh translate pass must start clean
// (e.g. switching target language).
// classList.remove() leaves a stray class="" behind once the list is empty
// (it never deletes the attribute) — strip it so an element that never had a
// class before translation doesn't come back out of removeAllTranslations
// carrying an empty one, which would make the "restored" DOM only
// approximately, not exactly, equal to the pre-translation DOM.
function removeClasses(n, ...classes) {
  n.classList.remove(...classes);
  if (n.classList.length === 0) n.removeAttribute("class");
}

export function removeAllTranslations(rootEl) {
  // 1. Drop every injected translation (the error-marker span shares MARK too).
  rootEl.querySelectorAll(`[${MARK}]`).forEach((n) => n.remove());

  // 2. Unwrap the synthetic spans markOriginalText() created around bare text
  // nodes: put the text node back where the span was, drop the span, then
  // normalize so adjacent text merges back the way the parser produced it.
  rootEl.querySelectorAll(`[${WRAP_MARK}]`).forEach((span) => {
    const parent = span.parentNode;
    if (!parent) return;
    while (span.firstChild) parent.insertBefore(span.firstChild, span);
    parent.removeChild(span);
    parent.normalize();
  });

  // 3. Real elements that only had the marker class added (not wrapped, see
  // above) keep their identity in the DOM — just strip the marker classes.
  rootEl.querySelectorAll(`.${ORIGINAL_TEXT_CLASS}`).forEach((n) => {
    removeClasses(n, ORIGINAL_TEXT_CLASS, HIDDEN_CLASS);
  });

  // 4. Clear the "this element has been translated" marker itself.
  rootEl.querySelectorAll(`[${ORIG_MARK}]`).forEach((n) => {
    n.removeAttribute(ORIG_MARK);
    removeClasses(n, HIDDEN_CLASS);
  });
}

// Pure display toggle — never removes or moves anything, so switching between
// modes back and forth costs nothing (no re-translate needed).
export function setDisplayMode(rootEl, mode) {
  // Hide (or reveal) the original's own text, marked by markOriginalText() at
  // injection time. This is what makes "translation" mode actually replace
  // the text for inline/append-inside injections, where the translation lives
  // *inside* the original and the coarser sibling-hiding below would also
  // hide the translation if applied there.
  rootEl.querySelectorAll(`.${ORIGINAL_TEXT_CLASS}`).forEach((n) => {
    n.classList.toggle(HIDDEN_CLASS, mode === "translation");
  });

  // Block-context originals whose translation is a *sibling* can additionally
  // be hidden wholesale. This overlaps harmlessly with the per-span hiding
  // above, and also hides any non-text content (e.g. a bare icon with no
  // wrapped text) that markOriginalText() intentionally left untouched.
  rootEl.querySelectorAll(`[${ORIG_MARK}]`).forEach((orig) => {
    const sib = orig.nextElementSibling;
    const hidable = sib && sib.hasAttribute(MARK);
    orig.classList.toggle(HIDDEN_CLASS, mode === "translation" && !!hidable);
  });

  // Translation nodes are hidden only in "original" mode — display:none, never
  // removed, so switching back to "translation"/"bilingual" is instant.
  rootEl.querySelectorAll(`[${MARK}]`).forEach((n) => {
    n.style.display = mode === "original" ? "none" : "";
  });
}
