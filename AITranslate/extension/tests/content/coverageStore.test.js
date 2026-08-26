import { describe, expect, it } from "vitest";
import { createCoverageStore } from "../../src/content/coverageStore.js";

describe("coverage store", () => {
  it("distinguishes eligibility, translation, injection, failure, and unsupported", () => {
    const store = createCoverageStore({ historyLimit: 2 });
    store.discover("u1", "one");
    store.queued("u1");
    store.translated("u1", "provider");
    store.injected("u1");
    store.discover("u2", "two");
    store.failed("u2", "HTTP 429");
    store.unsupported("closed-shadow", "closed-shadow-root");

    expect(store.snapshot()).toMatchObject({
      eligible: 2,
      translated: 1,
      injected: 1,
      failed: 1,
      unsupported: 1,
      byReason: { "closed-shadow-root": 1 },
    });
  });

  it("bounds and redacts history previews", () => {
    const store = createCoverageStore({ historyLimit: 1 });
    const secret = "sk-test-secret";
    store.failed("u1", `request rejected: apiKey=${secret}`);
    store.failed("u2", "second");
    const { recent } = store.snapshot();

    expect(recent).toHaveLength(1);
    expect(recent[0].unitId).toBe("u2");
    const firstFailure = createCoverageStore();
    firstFailure.failed("u1", `request rejected: apiKey=${secret}`);
    const serialized = JSON.stringify(firstFailure.snapshot());
    expect(serialized).not.toContain(secret);
    expect(serialized).toContain("[redacted]");
  });
});
