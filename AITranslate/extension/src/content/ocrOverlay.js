// Shows what was read out of an image. The popover comes first and labels over
// the picture are opt-in: covering a product photo with boxes by default makes
// a storefront harder to read, not easier. Labels are pointer-events:none so
// the image underneath stays clickable.
export function createOcrOverlay({ document, onRetry }) {
  const host = document.createElement("div");
  host.dataset.xlateUi = "ocr";
  document.documentElement.appendChild(host);

  let popover = null;
  let labels = [];
  let current = null; // { source, blocks, imageWidth, imageHeight }

  function clearLabels() {
    for (const label of labels) label.remove();
    labels = [];
  }

  function close() {
    clearLabels();
    popover?.remove();
    popover = null;
    current = null;
  }

  // OCR coordinates are in the recognized image's pixel space, which is rarely
  // the element's displayed size, so every box is scaled into the live rect.
  function renderLabels() {
    clearLabels();
    if (!current) return;
    const { source, blocks, imageWidth, imageHeight } = current;
    if (!imageWidth || !imageHeight) return;
    const sourceRect = source.getBoundingClientRect();
    const scaleX = sourceRect.width / imageWidth;
    const scaleY = sourceRect.height / imageHeight;
    for (const block of blocks) {
      if (!block.translatedText) continue;
      const label = document.createElement("div");
      label.dataset.xlateOcrLabel = "1";
      label.className = "xlate-ocr-label";
      label.textContent = block.translatedText;
      label.style.left = `${sourceRect.left + block.rect.x * scaleX}px`;
      label.style.top = `${sourceRect.top + block.rect.y * scaleY}px`;
      label.style.width = `${block.rect.width * scaleX}px`;
      label.style.minHeight = `${block.rect.height * scaleY}px`;
      host.appendChild(label);
      labels.push(label);
    }
  }

  function reposition() {
    if (!current) return;
    if (!current.source.isConnected) {
      close();
      return;
    }
    if (labels.length) renderLabels();
    if (popover) placePopover(current.source);
  }

  function placePopover(source) {
    const rect = source.getBoundingClientRect();
    popover.style.left = `${Math.max(8, rect.left)}px`;
    popover.style.top = `${rect.bottom + 8}px`;
  }

  function show(source, blocks, { imageWidth, imageHeight, retry } = {}) {
    close();
    current = { source, blocks, imageWidth, imageHeight, retry };

    popover = document.createElement("div");
    popover.dataset.xlateOcrPopover = "1";
    popover.className = "xlate-ocr-popover";

    const list = document.createElement("div");
    list.className = "xlate-ocr-list";
    if (!blocks.length) {
      const empty = document.createElement("div");
      empty.className = "xlate-ocr-empty";
      empty.textContent = "No readable text found in this image.";
      list.appendChild(empty);
    }
    for (const block of blocks) {
      const row = document.createElement("div");
      row.className = "xlate-ocr-row";

      const translated = document.createElement("div");
      translated.className = "xlate-ocr-translated";
      // A block that failed to translate says so instead of showing nothing.
      translated.textContent = block.translatedText || block.error || "(not translated)";
      row.appendChild(translated);

      const original = document.createElement("div");
      original.className = "xlate-ocr-original";
      original.textContent = block.text;
      row.appendChild(original);

      if (typeof block.confidence === "number") {
        const confidence = document.createElement("span");
        confidence.className = "xlate-ocr-confidence";
        confidence.textContent = `${Math.round(block.confidence * 100)}%`;
        row.appendChild(confidence);
      }
      list.appendChild(row);
    }
    popover.appendChild(list);

    const actions = document.createElement("div");
    actions.className = "xlate-ocr-actions";

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.dataset.xlateOcrOverlayToggle = "1";
    toggle.textContent = "Overlay on image";
    toggle.onclick = () => {
      if (labels.length) {
        clearLabels();
        toggle.textContent = "Overlay on image";
      } else {
        renderLabels();
        toggle.textContent = "Hide overlay";
      }
    };
    actions.appendChild(toggle);

    const retryAction = retry || (onRetry ? () => onRetry(source) : null);
    if (retryAction) {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.dataset.xlateOcrRetry = "1";
      retry.textContent = "Retry";
      retry.onclick = retryAction;
      actions.appendChild(retry);
    }

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.dataset.xlateOcrClose = "1";
    closeButton.textContent = "Close";
    closeButton.onclick = close;
    actions.appendChild(closeButton);

    popover.appendChild(actions);
    host.appendChild(popover);
    placePopover(source);
  }

  addEventListener("scroll", reposition, { passive: true, capture: true });
  addEventListener("resize", reposition, { passive: true });

  return {
    show,
    close,
    reposition,
    dispose() {
      removeEventListener("scroll", reposition, { capture: true });
      removeEventListener("resize", reposition);
      close();
      host.remove();
    },
  };
}
