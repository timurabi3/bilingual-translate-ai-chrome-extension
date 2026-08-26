// A small, collapsed status chip. Its point is that untranslated content stops
// being invisible: without it, a page that silently failed on 40 blocks looks
// exactly like a page that translated perfectly.
const MAX_RECENT = 50;
const MAX_PREVIEW = 160;

export function createCoveragePanel({
  document,
  getSnapshot,
  onRetryFailed,
  onScanGraphics,
  onReset,
  onRetryGraphic,
}) {
  const root = document.createElement("div");
  root.dataset.xlateUi = "coverage";
  root.className = "xlate-coverage-panel";

  const chip = document.createElement("button");
  chip.type = "button";
  chip.dataset.xlateCoverageChip = "1";
  chip.className = "xlate-coverage-chip";

  const body = document.createElement("div");
  body.dataset.xlateCoverageBody = "1";
  body.className = "xlate-coverage-body";
  body.hidden = true;

  chip.onclick = () => {
    body.hidden = !body.hidden;
    if (!body.hidden) render();
  };

  root.appendChild(chip);
  root.appendChild(body);
  document.documentElement.appendChild(root);

  function summarize(snapshot) {
    const parts = [`Translated ${snapshot.injected}/${snapshot.eligible}`];
    if (snapshot.failed) parts.push(`${snapshot.failed} failed`);
    if (snapshot.unsupported) parts.push(`${snapshot.unsupported} unsupported`);
    if (snapshot.ocrSucceeded) parts.push(`${snapshot.ocrSucceeded} images`);
    return parts.join(" · ");
  }

  function button(label, dataKey, handler) {
    const element = document.createElement("button");
    element.type = "button";
    element.dataset[dataKey] = "1";
    element.textContent = label;
    element.onclick = handler;
    return element;
  }

  function render() {
    const snapshot = getSnapshot();
    chip.textContent = summarize(snapshot);
    if (body.hidden) return;

    body.textContent = "";

    const counts = document.createElement("div");
    counts.className = "xlate-coverage-counts";
    for (const [label, value] of [
      ["Eligible", snapshot.eligible],
      ["Translated", snapshot.injected],
      ["Pending", snapshot.queued],
      ["Failed", snapshot.failed],
      ["Unsupported", snapshot.unsupported],
      ["Images with a control", snapshot.graphicsControls || 0],
      ["Images read", snapshot.ocrSucceeded || 0],
    ]) {
      const row = document.createElement("div");
      row.textContent = `${label}: ${value ?? 0}`;
      counts.appendChild(row);
    }
    body.appendChild(counts);

    const actions = document.createElement("div");
    actions.className = "xlate-coverage-actions";
    actions.appendChild(button("Retry failed", "xlateCoverageRetry", onRetryFailed));
    actions.appendChild(button("Scan visible graphics", "xlateCoverageScan", onScanGraphics));
    actions.appendChild(button("Reset page coverage", "xlateCoverageReset", onReset));
    body.appendChild(actions);

    const reasons = Object.entries(snapshot.byReason || {});
    if (reasons.length) {
      const list = document.createElement("div");
      list.className = "xlate-coverage-reasons";
      for (const [reason, count] of reasons) {
        const row = document.createElement("div");
        // Say plainly what could not be handled rather than hiding it.
        row.textContent = `${reason}: ${count}`;
        list.appendChild(row);
      }
      body.appendChild(list);
    }

    const recent = (snapshot.recent || []).slice(-MAX_RECENT).reverse();
    if (recent.length) {
      const history = document.createElement("div");
      history.className = "xlate-coverage-history";
      for (const record of recent) {
        const row = document.createElement("div");
        row.className = "xlate-coverage-record";
        // textContent only, and never an image data URL -- previews are text.
        row.textContent = `${record.type}: ${String(record.preview || "").slice(0, MAX_PREVIEW)}`;
        if (record.type === "ocr-failure" && onRetryGraphic) {
          row.appendChild(button("Retry", "xlateCoverageRetryOcr", () => onRetryGraphic(record.unitId)));
        }
        history.appendChild(row);
      }
      body.appendChild(history);
    }
  }

  render();

  return {
    render,
    element: root,
    dispose() {
      root.remove();
    },
  };
}
