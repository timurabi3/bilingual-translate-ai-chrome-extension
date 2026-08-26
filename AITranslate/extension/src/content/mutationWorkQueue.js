// Mutation batches are delayed so a page can finish adding a subtree. Keep the
// run revision with each root: a later translation request must never collect
// a root after its text has been replaced by the prior run's translation.
export function createMutationWorkQueue({ currentRevision, process, delay = 400, clock = globalThis }) {
  let pending = [];
  let timer = null;

  async function drain() {
    timer = null;
    const revision = currentRevision();
    const roots = pending
      .filter((entry) => entry.revision === revision)
      .map((entry) => entry.root);
    pending = [];
    if (roots.length) await process(roots);
  }

  return {
    enqueue(roots, revision = currentRevision()) {
      pending.push(...roots.map((root) => ({ root, revision })));
      if (timer != null) clock.clearTimeout(timer);
      timer = clock.setTimeout(drain, delay);
    },
    clear() {
      if (timer != null) clock.clearTimeout(timer);
      timer = null;
      pending = [];
    },
  };
}
