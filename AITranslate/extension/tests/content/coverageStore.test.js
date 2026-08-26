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

it("tracks graphics separately from DOM eligibility", () => {
  const store = createCoverageStore();
  store.discover("dom-1", "登录");
  store.graphicEligible("img-1");
  store.graphicControl("img-1");
  store.ocrStarted("img-1");
  store.ocrSucceeded("img-1", "Anmelden");
  expect(store.snapshot()).toMatchObject({
    eligible: 1,
    graphicsEligible: 1,
    graphicsControls: 1,
    ocrAttempted: 1,
    ocrSucceeded: 1,
  });
});

it("keeps a failed image out of ocrSucceeded and retryable DOM units", () => {
  const store = createCoverageStore();
  store.graphicControl("img-1");
  store.ocrStarted("img-1");
  store.ocrFailed("img-1", "provider timeout");
  const snapshot = store.snapshot();
  expect(snapshot.ocrAttempted).toBe(1);
  expect(snapshot.ocrSucceeded).toBe(0);
  expect(store.retryable()).toEqual([]);
  expect(store.failedGraphics()).toEqual([{ id: "img-1", error: "provider timeout" }]);
});
