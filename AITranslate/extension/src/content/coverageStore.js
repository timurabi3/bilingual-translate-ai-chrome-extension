const preview = (value) => String(value || "")
  .replace(/api[_ -]?key\s*[:=]\s*\S+/gi, "[redacted]")
  .slice(0, 160);

export function createCoverageStore({ historyLimit = 50 } = {}) {
  const units = new Map();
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
          queued: false,
          translated: false,
          injected: false,
          failed: false,
          error: null,
        });
      } else {
        update(id, { sourceText, eligible: true });
      }
    },
    queued(id) { update(id, { queued: true }); },
    translated(id, providerId) { update(id, { queued: false, translated: true, providerId }); },
    injected(id) { update(id, { queued: false, injected: true, failed: false, error: null }); },
    failed(id, error) {
      update(id, { queued: false, failed: true, error: preview(error) });
      remember({ unitId: id, type: "failure", preview: preview(error) });
    },
    unsupported(id, reason) { unsupportedRecords.set(`${id}|${reason}`, { id, reason }); },
    ocr(id, text) { remember({ unitId: id, type: "ocr", preview: preview(text) }); },
    retryable() { return [...units.values()].filter((unit) => unit.failed && !unit.injected); },
    snapshot() {
      const values = [...units.values()];
      const count = (field) => values.filter((unit) => unit[field]).length;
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
        byReason,
        recent: recent.map((item) => ({ ...item })),
      };
    },
    reset() {
      units.clear();
      unsupportedRecords.clear();
      recent.length = 0;
    },
  };
}
