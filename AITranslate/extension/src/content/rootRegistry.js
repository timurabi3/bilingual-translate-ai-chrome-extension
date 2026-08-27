// One MutationObserver per root (the document plus every open shadow root).
// Watching only childList misses two thirds of how a page like Taobao changes:
// a label swapped in place is a characterData change, and a carousel slide or
// tab panel becomes translatable through a class/style flip, never through an
// insertion. Both are observed here and handed to the caller as invalidations.
const ATTRIBUTES = ["class", "style", "hidden", "aria-hidden", "alt", "title", "aria-label", "placeholder"];

function parentElementAcrossShadowBoundary(node) {
  if (node?.parentElement) return node.parentElement;
  if (node?.nodeType === 11 && node.host) return node.host;
  const root = node?.getRootNode?.();
  return root?.nodeType === 11 && root.host ? root.host : null;
}

function extensionOwned(node) {
  let element = node?.nodeType === 1 ? node : parentElementAcrossShadowBoundary(node);
  for (; element; element = parentElementAcrossShadowBoundary(element)) {
    if (
      element.hasAttribute?.("data-xlate") ||
      element.hasAttribute?.("data-xlate-ui") ||
      element.classList?.contains("xlate-original-text")
    ) return true;
  }
  return false;
}

export function createRootRegistry({ invalidate, registerUnsupported }) {
  const observers = new Map();
  let closedShadowCount = 0;

  function discoverShadows(root) {
    const elements = root.querySelectorAll ? [root, ...root.querySelectorAll("*")] : [];
    for (const element of elements) {
      if (element.shadowRoot && !observers.has(element.shadowRoot)) observe(element.shadowRoot);
    }
  }

  function observe(root) {
    if (!root || observers.has(root)) return;
    invalidate(root);
    discoverShadows(root);
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        // Decide ownership from the mutation's original container now. Work is
        // collected later, by which point a renderer may have detached or
        // reparented the added node and erased the ancestry that identified it
        // as extension UI.
        if (extensionOwned(mutation.target)) continue;
        if (mutation.type === "characterData") invalidate(mutation.target.parentElement);
        // Our own injected UI mutates while rendering; re-invalidating it would
        // feed the observer its own output forever.
        if (mutation.type === "attributes") invalidate(mutation.target);
        // Added nodes are useful collection roots, but removed nodes no longer
        // have a connected root. Invalidate their former parent so the current
        // unit tracker gets a chance to retire the disconnected records.
        if (mutation.type === "childList" && mutation.removedNodes.length) invalidate(mutation.target);
        for (const node of mutation.addedNodes || []) {
          if (extensionOwned(node)) continue;
          if (node.nodeType === Node.ELEMENT_NODE) {
            invalidate(node);
            discoverShadows(node);
          } else if (node.nodeType === Node.TEXT_NODE) {
            invalidate(node.parentElement);
          }
        }
      }
    });
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRIBUTES,
    });
    observers.set(root, observer);
  }

  const shadowListener = (event) => {
    const root = event.target?.shadowRoot;
    if (root) observe(root);
  };
  // A closed root is unreachable by design -- element.shadowRoot stays null for
  // us. Record it as unsupported rather than letting it vanish from coverage.
  const closedShadowListener = () => {
    closedShadowCount += 1;
    registerUnsupported(`closed-shadow-${closedShadowCount}`, "closed-shadow-root");
  };

  document.addEventListener("xlate-open-shadow", shadowListener, true);
  document.addEventListener("xlate-closed-shadow", closedShadowListener, true);

  return {
    observe,
    // Retranslation must synchronously revisit existing shadow roots. Waiting
    // for mutations from restoring their prior text makes coverage depend on
    // observer/debounce timing instead of the page's actual units.
    roots() {
      return [...observers.keys()];
    },
    dispose() {
      for (const observer of observers.values()) observer.disconnect();
      observers.clear();
      document.removeEventListener("xlate-open-shadow", shadowListener, true);
      document.removeEventListener("xlate-closed-shadow", closedShadowListener, true);
    },
  };
}
