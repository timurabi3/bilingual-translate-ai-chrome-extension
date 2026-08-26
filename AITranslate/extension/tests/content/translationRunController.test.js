import { describe, expect, it, vi } from "vitest";
import { createTranslationScheduler } from "../../src/content/scheduler.js";
import { createTranslationRunController } from "../../src/content/translationRunController.js";

describe("translation run controller", () => {
  it("restarts a changed target after a slow run without injecting its stale result", async () => {
    const deferred = [];
    let targetLang;
    const translate = vi.fn((units) => new Promise((resolve) => {
      deferred.push({ targetLang, units, resolve });
    }));
    const inject = vi.fn();
    const scheduler = createTranslationScheduler({ translate, inject });
    const run = vi.fn(async ({ targetLang: nextTarget }) => {
      targetLang = nextTarget;
      scheduler.clear();
      scheduler.enqueue({ id: "u1", text: "Hello", visible: true, priority: 0 });
      await scheduler.flush();
    });
    const controller = createTranslationRunController({ run, invalidate: () => scheduler.clear() });

    const first = controller.request({ sourceLang: "en", targetLang: "de" });
    await vi.waitFor(() => expect(translate).toHaveBeenCalledTimes(1));
    const second = controller.request({ sourceLang: "en", targetLang: "fr", providerId: "new-provider" });
    deferred[0].resolve([{ id: "u1", ok: true, text: "Hallo", providerId: "old-provider" }]);

    await vi.waitFor(() => expect(translate).toHaveBeenCalledTimes(2));
    expect(deferred[1].targetLang).toBe("fr");
    deferred[1].resolve([{ id: "u1", ok: true, text: "Bonjour", providerId: "new-provider" }]);
    await Promise.all([first, second]);

    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1][0]).toMatchObject({ targetLang: "fr", providerId: "new-provider" });
    expect(inject).toHaveBeenCalledTimes(1);
    expect(inject).toHaveBeenCalledWith(expect.objectContaining({ id: "u1" }), "Bonjour");
  });
});
