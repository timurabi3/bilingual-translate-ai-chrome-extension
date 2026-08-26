// Runs in the MAIN world at document_start. A content script lives in an
// isolated world, so a patch applied there would never be seen by the page --
// this must sit next to the page's own globals to observe attachShadow at all.
// It reports across the world boundary the only way that works: DOM events.
(() => {
  const original = Element.prototype.attachShadow;
  if (original.__xlatePatched) return;
  function attachShadow(init) {
    const root = original.call(this, init);
    if (init?.mode === "open") {
      // Composed so it escapes any shadow tree it was created inside.
      this.dispatchEvent(new CustomEvent("xlate-open-shadow", { bubbles: true, composed: true }));
    } else {
      // A closed host may still be detached, so announce on the document.
      document.dispatchEvent(new CustomEvent("xlate-closed-shadow"));
    }
    return root;
  }
  Object.defineProperty(attachShadow, "__xlatePatched", { value: true });
  Element.prototype.attachShadow = attachShadow;
})();
