// DOM-independent OCR fallback. The user marks visible pixels, so this works
// even when the text lives in a canvas, CSS background, cross-origin frame, or
// an otherwise unreachable challenge widget.
export function createRegionSelection({ document, onSelect, label, minSize = 12 }) {
  const view = document.defaultView;
  let layer = null;
  let selection = null;
  let anchor = null;
  let startPoint = null;

  const rectFrom = (start, end) => {
    const left = Math.min(start.x, end.x);
    const top = Math.min(start.y, end.y);
    const right = Math.max(start.x, end.x);
    const bottom = Math.max(start.y, end.y);
    return {
      x: left,
      y: top,
      left,
      top,
      right,
      bottom,
      width: right - left,
      height: bottom - top,
    };
  };

  function paint(rect) {
    selection.style.left = `${rect.left}px`;
    selection.style.top = `${rect.top}px`;
    selection.style.width = `${rect.width}px`;
    selection.style.height = `${rect.height}px`;
    selection.hidden = false;
  }

  function detachListeners() {
    view.removeEventListener("mousemove", onMouseMove, true);
    view.removeEventListener("mouseup", onMouseUp, true);
    view.removeEventListener("keydown", onKeyDown, true);
  }

  function cancel() {
    detachListeners();
    layer?.remove();
    layer = null;
    selection = null;
    startPoint = null;
  }

  function onMouseDown(event) {
    if (event.button !== 0) return;
    startPoint = { x: event.clientX, y: event.clientY };
    paint(rectFrom(startPoint, startPoint));
    event.preventDefault();
    event.stopPropagation();
  }

  function onMouseMove(event) {
    if (!startPoint) return;
    paint(rectFrom(startPoint, { x: event.clientX, y: event.clientY }));
    event.preventDefault();
    event.stopPropagation();
  }

  function onMouseUp(event) {
    if (!startPoint) return;
    const rect = rectFrom(startPoint, { x: event.clientX, y: event.clientY });
    cancel();
    if (rect.width < minSize || rect.height < minSize) return;

    anchor?.remove();
    anchor = document.createElement("div");
    anchor.dataset.xlateUi = "region-anchor";
    anchor.dataset.xlateRegionAnchor = "1";
    anchor.style.cssText = [
      "position:fixed",
      `left:${rect.left}px`,
      `top:${rect.top}px`,
      `width:${rect.width}px`,
      `height:${rect.height}px`,
      "pointer-events:none",
      "visibility:hidden",
    ].join(";");
    document.documentElement.appendChild(anchor);
    onSelect?.({ rect, anchor });
    event.preventDefault();
    event.stopPropagation();
  }

  function onKeyDown(event) {
    if (event.key !== "Escape") return;
    cancel();
    event.preventDefault();
    event.stopPropagation();
  }

  function start() {
    cancel();
    layer = document.createElement("div");
    layer.dataset.xlateUi = "region-selection";
    layer.dataset.xlateRegionLayer = "1";
    layer.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:2147483646",
      "cursor:crosshair",
      "background:rgba(0,0,0,.14)",
    ].join(";");

    const hint = document.createElement("div");
    hint.textContent = label || "Select image text · Esc to cancel";
    hint.style.cssText = [
      "position:fixed",
      "top:14px",
      "left:50%",
      "transform:translateX(-50%)",
      "padding:8px 12px",
      "border-radius:8px",
      "background:#171719",
      "color:#fff",
      "font:600 13px/1.2 system-ui,sans-serif",
      "box-shadow:0 2px 12px rgba(0,0,0,.35)",
      "pointer-events:none",
    ].join(";");
    layer.appendChild(hint);

    selection = document.createElement("div");
    selection.dataset.xlateRegionSelection = "1";
    selection.hidden = true;
    selection.style.cssText = [
      "position:fixed",
      "z-index:2147483647",
      "border:2px solid #5b8cff",
      "background:rgba(76,155,255,.1)",
      "box-sizing:border-box",
      "pointer-events:none",
    ].join(";");
    layer.appendChild(selection);

    layer.addEventListener("mousedown", onMouseDown, true);
    view.addEventListener("mousemove", onMouseMove, true);
    view.addEventListener("mouseup", onMouseUp, true);
    view.addEventListener("keydown", onKeyDown, true);
    document.documentElement.appendChild(layer);
  }

  return {
    start,
    cancel,
    active: () => Boolean(layer),
    dispose() {
      cancel();
      anchor?.remove();
      anchor = null;
    },
  };
}
