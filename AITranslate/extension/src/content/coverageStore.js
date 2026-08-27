const preview = (value) => String(value || "")
  .replace(/api[_ -]?key\s*[:=]\s*\S+/gi, "[redacted]")
  .slice(0, 160);

export function createCoverageStore({ historyLimit = 50 } = {}) {
  const units = new Map();
  // Images are tracked apart from DOM text units on purpose: folding them into
  // `eligible`/`injected` would make the text-acceptance numbers unreadable,
  // and an image nobody asked to OCR is not a translation failure.
  const graphics = new Map();
  const unsupportedRecords = new Map();
  const recent = [];

  const remember = (entry) => {
    recent.push({ ...entry, timestamp: Date.now() });
    if (recent.length > historyLimit) recent.splice(0, recent.length - historyLimit);
  };
  const update = (id, patch) => units.set(id, { ...(units.get(id) || {}), id, ...patch });

  return {
    discover(id, sourceText = "") {
      const prior = units.get(id);
      if (prior && prior.sourceText !== sourceText) {
        units.set(id, {
          id,
          sourceText,
          eligible: true,
          active: true,
          queued: false,
          translated: false,
          injected: false,
          failed: false,
          error: null,
        });
      } else {
        update(id, { sourceText, eligible: true, active: true });
      }
    },
    activate(id) {
      if (units.has(id)) update(id, { active: true });
    },
    deactivate(id) {
      if (units.has(id)) update(id, { active: false, queued: false });
    },
    removeUnit(id) { units.delete(id); },
    queued(id) { update(id, { queued: true }); },
    translated(id, providerId) { update(id, { queued: false, translated: true, providerId }); },
    injected(id) { update(id, { queued: false, injected: true, failed: false, error: null }); },
    failed(id, error) {
      update(id, { queued: false, failed: true, error: preview(error) });
      remember({ unitId: id, type: "failure", preview: preview(error) });
    },
    unsupported(id, reason) { unsupportedRecords.set(`${id}|${reason}`, { id, reason }); },
    ocr(id, text) { remember({ unitId: id, type: "ocr", preview: preview(text) }); },
    graphicEligible(id) { graphics.set(id, { ...(graphics.get(id) || {}), eligible: true }); },
    graphicControl(id) { graphics.set(id, { ...(graphics.get(id) || {}), eligible: true, control: true }); },
    ocrStarted(id) { graphics.set(id, { ...(graphics.get(id) || {}), attempted: true }); },
    ocrSucceeded(id, text) {
      graphics.set(id, { ...(graphics.get(id) || {}), attempted: true, succeeded: true, error: null });
      remember({ unitId: id, type: "ocr", preview: preview(text) });
    },
    ocrFailed(id, error) {
      graphics.set(id, {
        ...(graphics.get(id) || {}),
        attempted: true,
        succeeded: false,
        error: preview(error),
      });
      remember({ unitId: id, type: "ocr-failure", preview: preview(error) });
    },
    removeGraphic(id) {
      graphics.delete(id);
      for (const [key, item] of unsupportedRecords) {
        if (item.id === id) unsupportedRecords.delete(key);
      }
      for (let index = recent.length - 1; index >= 0; index -= 1) {
        if (recent[index].unitId === id) recent.splice(index, 1);
      }
    },
    // DOM units only: a failed image is retried through its own control, which
    // still knows which element to re-read.
    retryable() {
      return [...units.values()].filter((unit) => unit.active !== false && unit.failed && !unit.injected);
    },
    failedGraphics() {
      return [...graphics.entries()]
        .filter(([, graphic]) => graphic.attempted && graphic.succeeded === false)
        .map(([id, graphic]) => ({ id, error: graphic.error }));
    },
    snapshot() {
      const values = [...units.values()].filter((unit) => unit.active !== false);
      const count = (field) => values.filter((unit) => unit[field]).length;
      const graphicValues = [...graphics.values()];
      const countGraphics = (field) => graphicValues.filter((graphic) => graphic[field]).length;
      const byReason = {};
      for (const item of unsupportedRecords.values()) {
        byReason[item.reason] = (byReason[item.reason] || 0) + 1;
      }
      return {
        eligible: count("eligible"),
        queued: count("queued"),
        translated: count("translated"),
        injected: count("injected"),
        failed: count("failed"),
        unsupported: unsupportedRecords.size,
        graphicsEligible: countGraphics("eligible"),
        graphicsControls: countGraphics("control"),
        ocrAttempted: countGraphics("attempted"),
        ocrSucceeded: countGraphics("succeeded"),
        byReason,
        recent: recent.map((item) => ({ ...item })),
      };
    },
    // A new DOM translation run replaces the text-unit attempt, but does not
    // recreate existing graphic controls, OCR results, or closed-shadow facts.
    // Keep those structural records and discard only DOM failure history.
    resetTranslationUnits() {
      units.clear();
      for (let index = recent.length - 1; index >= 0; index -= 1) {
        if (recent[index].type === "failure") recent.splice(index, 1);
      }
    },
    reset() {
      units.clear();
      graphics.clear();
      unsupportedRecords.clear();
      recent.length = 0;
    },
  };
}
