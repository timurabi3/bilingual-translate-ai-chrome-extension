// A unit remains keyed by its source text while a request is running. If the
// page changes that text meanwhile, the newer unit stays pending and the stale
// result is never rendered over it.
export function createTranslationScheduler({ translate, inject, coverage, batchSize = 20 }) {
  const pending = new Map();
  const inFlight = new Map();
  let paused = false;
  let flushPromise = null;
  let generation = 0;

  function enqueue(unit) {
    const pendingUnit = pending.get(unit.id);
    const activeText = inFlight.get(unit.id);
    coverage?.discover(unit.id, unit.text);
    if (pendingUnit?.text === unit.text || activeText === unit.text) return;
    pending.set(unit.id, unit);
    coverage?.queued(unit.id);
  }

  async function drain() {
    while (pending.size && !paused) {
      const batch = [...pending.values()]
        .sort((a, b) => Number(b.visible) - Number(a.visible) || a.priority - b.priority)
        .slice(0, batchSize);
      batch.forEach((unit) => {
        pending.delete(unit.id);
        inFlight.set(unit.id, unit.text);
      });
      const batchGeneration = generation;

      let results;
      try {
        results = await translate(batch);
      } catch (error) {
        batch.forEach((unit) => {
          if (generation === batchGeneration && inFlight.get(unit.id) === unit.text) {
            coverage?.failed(unit.id, error?.message || error);
          }
        });
        batch.forEach((unit) => {
          if (inFlight.get(unit.id) === unit.text) inFlight.delete(unit.id);
        });
        continue;
      }

      const byId = new Map((Array.isArray(results) ? results : []).map((result) => [result.id, result]));
      for (const unit of batch) {
        const result = byId.get(unit.id);
        const current = generation === batchGeneration && inFlight.get(unit.id) === unit.text;
        if (!current) continue;
        inFlight.delete(unit.id);
        // A newer source value is waiting; its result must win.
        if (pending.has(unit.id)) continue;
        if (!result?.ok) {
          coverage?.failed(unit.id, result?.error || "missing translation result");
          continue;
        }
        coverage?.translated(unit.id, result.providerId);
        try {
          inject(unit, result.text);
          coverage?.injected(unit.id);
        } catch (error) {
          coverage?.failed(unit.id, `injection: ${error?.message || error}`);
        }
      }
    }
  }

  function flush() {
    if (paused) return Promise.resolve();
    if (!flushPromise) flushPromise = drain().finally(() => { flushPromise = null; });
    return flushPromise;
  }

  return {
    enqueue,
    flush,
    pause() { paused = true; },
    resume() { paused = false; return flush(); },
    clear() {
      generation += 1;
      pending.clear();
    },
    size() { return pending.size; },
  };
}
