// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createTranslationScheduler } from "../../src/content/scheduler.js";
import { createCoverageStore } from "../../src/content/coverageStore.js";

describe("translation scheduler", () => {
  it("translates visible units before background units and injects successes", async () => {
    const translate = vi.fn(async (units) => units.map((unit) => ({
      id: unit.id,
      ok: true,
      text: `${unit.text}:de`,
      providerId: "keyless",
    })));
    const inject = vi.fn();
    const scheduler = createTranslationScheduler({ translate, inject, batchSize: 2 });

    scheduler.enqueue({ id: "far", text: "远", visible: false, priority: 1000 });
    scheduler.enqueue({ id: "near", text: "近", visible: true, priority: 0 });
    await scheduler.flush();

    expect(translate.mock.calls[0][0][0].id).toBe("near");
    expect(inject).toHaveBeenCalledTimes(2);
  });

  it("deduplicates by unit id and source text", async () => {
    const translate = vi.fn(async (units) => units.map((unit) => ({
      id: unit.id,
      ok: true,
      text: "ok",
      providerId: "keyless",
    })));
    const scheduler = createTranslationScheduler({ translate, inject: vi.fn() });

    scheduler.enqueue({ id: "u1", text: "登录", visible: true, priority: 0 });
    scheduler.enqueue({ id: "u1", text: "登录", visible: true, priority: 0 });
    await scheduler.flush();

    expect(translate.mock.calls[0][0]).toHaveLength(1);
  });

  it("records every unit when the transport rejects a whole batch", async () => {
    const coverage = { discover: vi.fn(), queued: vi.fn(), failed: vi.fn() };
    const scheduler = createTranslationScheduler({
      translate: vi.fn(async () => { throw new Error("worker unavailable"); }),
      inject: vi.fn(),
      coverage,
    });

    scheduler.enqueue({ id: "u1", text: "一", visible: true, priority: 0 });
    scheduler.enqueue({ id: "u2", text: "二", visible: true, priority: 1 });
    await scheduler.flush();

    expect(coverage.failed).toHaveBeenCalledWith("u1", "worker unavailable");
    expect(coverage.failed).toHaveBeenCalledWith("u2", "worker unavailable");
  });

  it("does not inject a result from a batch cleared while it was in flight", async () => {
    let complete;
    const translate = vi.fn(() => new Promise((resolve) => { complete = resolve; }));
    const inject = vi.fn();
    const scheduler = createTranslationScheduler({ translate, inject });

    scheduler.enqueue({ id: "u1", text: "旧", visible: true, priority: 0 });
    const flush = scheduler.flush();
    scheduler.clear();
    complete([{ id: "u1", ok: true, text: "old", providerId: "keyless" }]);
    await flush;

    expect(inject).not.toHaveBeenCalled();
  });

  it("re-enqueues the same unit after clear and ignores the stale result", async () => {
    const deferred = [];
    const translate = vi.fn(() => new Promise((resolve) => deferred.push(resolve)));
    const inject = vi.fn();
    const scheduler = createTranslationScheduler({ translate, inject });

    scheduler.enqueue({ id: "u1", text: "same", visible: true, priority: 0 });
    const flush = scheduler.flush();
    scheduler.clear();
    scheduler.enqueue({ id: "u1", text: "same", visible: true, priority: 0 });
    deferred[0]([{ id: "u1", ok: true, text: "stale", providerId: "keyless" }]);

    await vi.waitFor(() => expect(translate).toHaveBeenCalledTimes(2));
    deferred[1]([{ id: "u1", ok: true, text: "fresh", providerId: "keyless" }]);
    await flush;

    expect(inject).toHaveBeenCalledTimes(1);
    expect(inject).toHaveBeenCalledWith(expect.objectContaining({ id: "u1" }), "fresh");
  });

  it("records missing and malformed successful results as retryable failures", async () => {
    const coverage = createCoverageStore();
    const inject = vi.fn();
    const scheduler = createTranslationScheduler({
      translate: vi.fn(async () => [
        { id: "empty", ok: true, text: "   ", providerId: "keyless" },
        { id: "wrong", ok: true, text: 4, providerId: "keyless" },
      ]),
      inject,
      coverage,
    });

    scheduler.enqueue({ id: "missing", text: "a", visible: true, priority: 0 });
    scheduler.enqueue({ id: "empty", text: "b", visible: true, priority: 1 });
    scheduler.enqueue({ id: "wrong", text: "c", visible: true, priority: 2 });
    await scheduler.flush();

    expect(inject).not.toHaveBeenCalled();
    expect(coverage.retryable().map((unit) => unit.id).sort()).toEqual(["empty", "missing", "wrong"]);
    expect(coverage.snapshot()).toMatchObject({ translated: 0, injected: 0, failed: 3 });
  });
});
