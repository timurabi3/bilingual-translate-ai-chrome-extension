import {
  captchaPromptLanguageHint,
  findCaptchaPrompts,
  isCaptchaPrompt,
  isCaptchaPromptCandidate,
} from "./captchaPrompt.js";

// Discovers images/canvases and offers one quiet control per graphic. Nothing
// is recognized until a person asks: OCR is expensive, and scanning every image
// on a storefront unprompted would burn CPU and provider quota for pictures
// nobody wanted read.
//
// Controls live in a separate fixed layer rather than inside the image's parent.
// Taobao wraps images in <a>, and a button nested inside a link is both invalid
// HTML and a broken product click; a sibling layer leaves the page untouched.
export function createGraphicsController({
  document,
  recognize,
  coverage,
  minWidth = 80,
  minHeight = 40,
}) {
  const controls = new Map();
  const eligibility = new Map();
  const visible = new Set();
  let intersectionObserver = null;
  let nextGraphicId = 1;

  // One observer for every element, not one per element: a storefront can hold
  // hundreds of images and per-element observers are a real cost.
  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) eligibility.get(entry.target)?.();
  });

  const layer = document.createElement("div");
  layer.dataset.xlateUi = "graphics";
  layer.className = "xlate-graphics-layer";
  document.documentElement.appendChild(layer);

  function position(element, button) {
    const rect = element.getBoundingClientRect();
    button.style.left = button.dataset.xlateCaptchaReader
      ? `${Math.max(8, rect.right - 142)}px`
      : `${rect.right - 30}px`;
    button.style.top = `${rect.top + 6}px`;
  }

  function register(element) {
    if (controls.has(element)) {
      eligibility.get(element)?.();
      return;
    }
    const graphicId = `graphic-${nextGraphicId++}`;

    const button = document.createElement("button");
    button.type = "button";
    button.dataset.xlateOcrButton = "1";
    button.dataset.graphicId = graphicId;
    button.textContent = "译";
    button.title = "Translate text in this image";
    button.onclick = async (event) => {
      // Both are required: the control sits over a product link, and without
      // stopPropagation the click would navigate as well as translate.
      event.preventDefault();
      event.stopPropagation();
      // Some challenge providers put their nine tiles in an opaque subtree or
      // a prompt-only marker wrapper. That can prevent strict grid proof even
      // though the wide raster and translated challenge instruction are both
      // visible. Route such read-only candidates through the stronger local
      // single-line OCR path; this still never touches tiles or submit.
      const captchaMode = Boolean(
        button.dataset.xlateCaptchaReader || isCaptchaPromptCandidate(element)
      );
      if (!captchaMode) {
        recognize(element, graphicId);
        return;
      }
      if (button.dataset.xlateOcrBusy) return;
      button.dataset.xlateOcrBusy = "1";
      // A canvas/CSS prompt is acquired from a viewport screenshot. Remove our
      // own control for one paint so "CAPTCHA lesen" cannot become part of the
      // pixels sent to OCR.
      button.style.visibility = "hidden";
      const nextFrame = globalThis.requestAnimationFrame || ((callback) => setTimeout(callback, 0));
      await new Promise((resolve) => nextFrame(resolve));
      try {
        const ocrLanguageHint = button.dataset.xlateOcrLanguageHint
          || captchaPromptLanguageHint(element);
        await recognize(element, graphicId, {
          mode: "captchaPrompt",
          ...(ocrLanguageHint ? { ocrLanguageHint } : {}),
        });
      } finally {
        button.style.visibility = "";
        delete button.dataset.xlateOcrBusy;
      }
    };

    const show = () => {
      if (button.disabled) return;
      position(element, button);
      button.dataset.visible = "1";
    };
    const hide = () => {
      if (button.dataset.xlateCaptchaReader) return;
      if (!button.matches(":hover, :focus-visible")) delete button.dataset.visible;
    };

    element.addEventListener("pointerenter", show);
    element.addEventListener("pointerleave", hide);
    button.addEventListener("focus", show);
    button.addEventListener("blur", hide);
    layer.appendChild(button);
    controls.set(element, button);

    // Images often have no size until they load, so eligibility is re-evaluated
    // rather than decided once at registration.
    const updateEligibility = () => {
      const rect = element.getBoundingClientRect();
      const eligible = element.isConnected && rect.width >= minWidth && rect.height >= minHeight;
      const captchaPrompt = eligible && isCaptchaPrompt(element);
      const detectedLanguageHint = eligible && captchaPromptLanguageHint(element);
      // Capture this before translation display mode replaces/hides the source
      // instruction. A later click can otherwise see only the German rendering
      // in a cross-origin frame that has no <html lang>.
      if (detectedLanguageHint) button.dataset.xlateOcrLanguageHint = detectedLanguageHint;
      if (captchaPrompt) {
        button.dataset.xlateCaptchaReader = "1";
        button.textContent = "CAPTCHA lesen";
        button.title = "Nur den CAPTCHA-Aufgabentext übersetzen";
        button.dataset.visible = "1";
      } else {
        delete button.dataset.xlateCaptchaReader;
        button.textContent = "译";
        button.title = "Translate text in this image";
      }
      button.disabled = !eligible;
      button.tabIndex = eligible ? 0 : -1;
      if (eligible) {
        button.dataset.eligible = "1";
        coverage?.graphicEligible(graphicId);
        coverage?.graphicControl(graphicId);
        position(element, button);
      } else {
        delete button.dataset.eligible;
        delete button.dataset.visible;
      }
    };
    eligibility.set(element, updateEligibility);
    resizeObserver.observe(element);
    intersectionObserver?.observe(element);
    updateEligibility();
  }

  function pruneDisconnected() {
    for (const [element, button] of controls) {
      if (element.isConnected) continue;
      const graphicId = button.dataset.graphicId;
      coverage?.removeGraphic?.(graphicId);
      resizeObserver.unobserve?.(element);
      intersectionObserver?.unobserve(element);
      visible.delete(element);
      button.remove();
      controls.delete(element);
      eligibility.delete(element);
    }
  }

  function scan(root = document) {
    pruneDisconnected();
    const scope = root.querySelectorAll ? root : document;
    if (scope.matches?.("img,canvas")) register(scope);
    scope.querySelectorAll("img,canvas").forEach(register);
    findCaptchaPrompts(scope).forEach(register);
  }

  // Graphics added after load (infinite scroll, carousels) need controls too.
  const mutationObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        scan(node);
      }
    }
    pruneDisconnected();
  });
  mutationObserver.observe(document.documentElement, { childList: true, subtree: true });

  // Tracks which eligible graphics are actually on screen, so the panel's
  // "Scan visible graphics" acts on what the reader can see.
  intersectionObserver =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver((entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) visible.add(entry.target);
            else visible.delete(entry.target);
          }
        })
      : null;

  return {
    register(element) {
      register(element);
    },
    scan(root) {
      scan(root);
    },
    visibleGraphics() {
      return [...visible].filter((element) => {
        const button = controls.get(element);
        return element.isConnected && button && !button.disabled;
      });
    },
    graphicIdFor(element) {
      return controls.get(element)?.dataset.graphicId || null;
    },
    reposition() {
      for (const [element, button] of controls) position(element, button);
    },
    dispose() {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      intersectionObserver?.disconnect();
      controls.clear();
      eligibility.clear();
      visible.clear();
      layer.remove();
    },
  };
}
