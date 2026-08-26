function stableValue(value) {
  if (Array.isArray(value)) return `[${value.map(stableValue).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableValue(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

// Content-script translation requests have to remain serial: a provider call
// cannot be cancelled, but its result can be invalidated and replaced by the
// newest requested settings as soon as it settles.
export function createTranslationRunController({ run, invalidate }) {
  let active = null;
  let requested = null;
  let requestedKey = null;
  let revision = 0;
  let runningRevision = null;

  async function drain() {
    try {
      while (true) {
        const runRevision = revision;
        const options = requested;
        runningRevision = runRevision;
        await run(options);
        if (runRevision === revision) return;
      }
    } finally {
      runningRevision = null;
      active = null;
    }
  }

  return {
    request(options = {}) {
      const nextKey = stableValue(options);
      if (active && nextKey === requestedKey) return active;

      requested = { ...options };
      requestedKey = nextKey;
      revision += 1;
      if (active) invalidate();
      else active = drain();
      return active;
    },
    restartPending() {
      return runningRevision != null && runningRevision !== revision;
    },
    revision() {
      return revision;
    },
  };
}
