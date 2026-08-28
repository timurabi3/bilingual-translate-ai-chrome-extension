// A tab is not one document. Taobao renders parts of the page into iframes, and
// a message sent without a frameId only ever reaches the top frame -- so every
// nested document would silently stay untranslated. Fan the message out to all
// frames and report per-frame outcomes instead of a single tab-level result.
export async function sendToAllFrames(tabId, message, { getAllFrames, sendMessage }) {
  const frames = await getAllFrames({ tabId });
  return Promise.all(
    frames.map(async ({ frameId }) => {
      try {
        return { frameId, ok: true, response: await sendMessage(tabId, message, { frameId }) };
      } catch (error) {
        // A frame without our content script (sandboxed, cross-origin blocked,
        // or still loading) must not fail the frames that did answer.
        return { frameId, ok: false, error: String(error?.message || error) };
      }
    })
  );
}

export async function resolveTopFrameRect(
  { tabId, frameId, rect },
  { getFrame, getChildFrameRect }
) {
  let currentFrameId = frameId;
  let mapped = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  const visited = new Set();

  while (currentFrameId > 0) {
    if (visited.has(currentFrameId)) throw new Error("frame geometry: parent cycle");
    visited.add(currentFrameId);
    const frame = await getFrame({ tabId, frameId: currentFrameId });
    if (!frame || frame.parentFrameId == null || frame.parentFrameId < 0) {
      throw new Error(`frame geometry: frame ${currentFrameId} disappeared`);
    }
    const placement = await getChildFrameRect({
      tabId,
      parentFrameId: frame.parentFrameId,
      childFrameId: currentFrameId,
      childFrameUrl: frame.url,
    });
    if (!placement) throw new Error(`frame geometry: parent cannot locate frame ${currentFrameId}`);
    mapped = {
      x: placement.x + mapped.x * placement.scaleX,
      y: placement.y + mapped.y * placement.scaleY,
      width: mapped.width * placement.scaleX,
      height: mapped.height * placement.scaleY,
    };
    currentFrameId = frame.parentFrameId;
  }
  return mapped;
}

const COUNTERS = [
  "eligible",
  "queued",
  "translated",
  "injected",
  "failed",
  "unsupported",
  // Graphics counters stay alongside, never folded into `eligible`, so text
  // acceptance and image OCR can be read independently.
  "graphicsEligible",
  "graphicsControls",
  "ocrAttempted",
  "ocrSucceeded",
];

export function aggregateCoverage(frameResults) {
  const totals = {
    eligible: 0,
    queued: 0,
    translated: 0,
    injected: 0,
    failed: 0,
    unsupported: 0,
    graphicsEligible: 0,
    graphicsControls: 0,
    ocrAttempted: 0,
    ocrSucceeded: 0,
    byReason: {},
    recent: [],
  };
  for (const item of frameResults) {
    if (item.ok && item.response?.ok) {
      const snapshot = item.response.coverage;
      for (const key of COUNTERS) totals[key] += Number(snapshot[key] || 0);
      for (const [reason, count] of Object.entries(snapshot.byReason || {})) {
        totals.byReason[reason] = (totals.byReason[reason] || 0) + Number(count);
      }
      totals.recent.push(...(snapshot.recent || []).map((record) => ({ ...record, frameId: item.frameId })));
      continue;
    }
    // An unreachable frame is content we could not translate. Counting it as
    // unsupported keeps the total honest; claiming it injected would not.
    totals.unsupported += 1;
    totals.byReason["unreachable-frame"] = (totals.byReason["unreachable-frame"] || 0) + 1;
  }
  totals.recent = totals.recent.sort((a, b) => b.timestamp - a.timestamp).slice(0, 50);
  return totals;
}
