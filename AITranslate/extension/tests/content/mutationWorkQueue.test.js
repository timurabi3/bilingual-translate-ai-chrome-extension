import { describe, expect, it, vi } from "vitest";
import { createMutationWorkQueue } from "../../src/content/mutationWorkQueue.js";
import { createTranslationScheduler } from "../../src/content/scheduler.js";
import { createTranslationRunController } from "../../src/content/translationRunController.js";

describe("mutation work queue", () => {
  it("discards a pre-trigger root instead of translating it after the replacement run", async () => {
    vi.useFakeTimers();
    try {
      const deferred = [];
      let targetLang;
      const translate = vi.fn((units) => new Promise((resolve) => {
        deferred.push({ targetLang, units, resolve });
      }));
      const inject = vi.fn();
      const scheduler = createTranslationScheduler({ translate, inject });
      let mutationWork;
      const run = async ({ targetLang: nextTarget }) => {
        targetLang = nextTarget;
        mutationWork?.clear();
        scheduler.clear();
        scheduler.enqueue({ id: "page-unit", text: "Hello", visible: true, priority: 0 });
        await scheduler.flush();
      };
      const controller = createTranslationRunController({
        run,
        invalidate: () => {
          mutationWork?.clear();
          scheduler.clear();
        },
      });
      mutationWork = createMutationWorkQueue({
        currentRevision: () => controller.revision(),
        process: async (roots) => {
          for (const root of roots) {
            scheduler.enqueue({ ...root, visible: true, priority: 0 });
          }
          await scheduler.flush();
        },
      });

      const first = controller.request({ targetLang: "de" });
      deferred[0].resolve([{ id: "page-unit", ok: true, text: "Hallo", providerId: "old" }]);
      await first;
      expect(inject).toHaveBeenCalledWith(expect.objectContaining({ id: "page-unit" }), "Hallo");

      // This root was observed under the old revision but has not reached its
      // debounce timeout when the user asks for a fresh target language.
      mutationWork.enqueue([{ id: "late-root", text: "Hallo" }]);
      const second = controller.request({ targetLang: "fr" });
      deferred[1].resolve([{ id: "page-unit", ok: true, text: "Bonjour", providerId: "new" }]);
      await second;

      await vi.advanceTimersByTimeAsync(400);
      expect(translate).toHaveBeenCalledTimes(2);
      expect(inject).toHaveBeenLastCalledWith(expect.objectContaining({ id: "page-unit" }), "Bonjour");
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops roots captured under an older revision even without an explicit clear", async () => {
    vi.useFakeTimers();
    try {
      let revision = 1;
      const process = vi.fn();
      const queue = createMutationWorkQueue({ currentRevision: () => revision, process });
      queue.enqueue(["old-root"]);
      revision = 2;

      await vi.advanceTimersByTimeAsync(400);
      expect(process).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
