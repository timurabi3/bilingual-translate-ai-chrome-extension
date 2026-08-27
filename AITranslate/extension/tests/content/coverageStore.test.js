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

it("resets DOM translation state without losing structural or OCR coverage", () => {
  const store = createCoverageStore();
  store.discover("dom-ok", "登录");
  store.injected("dom-ok");
  store.discover("dom-failed", "失败");
  store.failed("dom-failed", "provider timeout");
  store.unsupported("closed-shadow-1", "closed-shadow-root");
  store.graphicControl("img-1");
  store.ocrStarted("img-1");
  store.ocrSucceeded("img-1", "Sign in");
  store.graphicControl("img-2");
  store.ocrStarted("img-2");
  store.ocrFailed("img-2", "no readable text found");

  store.resetTranslationUnits();

  expect(store.snapshot()).toMatchObject({
    eligible: 0,
    queued: 0,
    translated: 0,
    injected: 0,
    failed: 0,
    unsupported: 1,
    byReason: { "closed-shadow-root": 1 },
    graphicsEligible: 2,
    graphicsControls: 2,
    ocrAttempted: 2,
    ocrSucceeded: 1,
  });
  expect(store.retryable()).toEqual([]);
  expect(store.snapshot().recent.map(({ type }) => type)).toEqual(["ocr", "ocr-failure"]);

  store.discover("dom-new", "账户");
  store.translated("dom-new", "provider");
  store.injected("dom-new");
  expect(store.snapshot()).toMatchObject({
    eligible: 1,
    translated: 1,
    injected: 1,
    graphicsEligible: 2,
    graphicsControls: 2,
    unsupported: 1,
  });
});

it("keeps the explicit full reset destructive across every coverage category", () => {
  const store = createCoverageStore();
  store.discover("dom-1", "登录");
  store.failed("dom-1", "provider timeout");
  store.unsupported("closed-shadow-1", "closed-shadow-root");
  store.graphicControl("img-1");
  store.ocrStarted("img-1");
  store.ocrSucceeded("img-1", "Sign in");

  store.reset();

  expect(store.snapshot()).toEqual({
    eligible: 0,
    queued: 0,
    translated: 0,
    injected: 0,
    failed: 0,
    unsupported: 0,
    graphicsEligible: 0,
    graphicsControls: 0,
    ocrAttempted: 0,
    ocrSucceeded: 0,
    byReason: {},
    recent: [],
  });
});

it("removes stale graphic state without removing structural unsupported records", () => {
  const store = createCoverageStore();
  store.unsupported("closed-shadow-1", "closed-shadow-root");
  store.graphicControl("img-1");
  store.ocrStarted("img-1");
  store.ocrFailed("img-1", "provider timeout");
  store.unsupported("img-1", "image-bytes-unavailable");

  store.removeGraphic("img-1");

  expect(store.snapshot()).toMatchObject({
    graphicsEligible: 0,
    graphicsControls: 0,
    ocrAttempted: 0,
    ocrSucceeded: 0,
    unsupported: 1,
    byReason: { "closed-shadow-root": 1 },
    recent: [],
  });
});

it("limits failures and retries to active current DOM units without erasing history", () => {
  const store = createCoverageStore();
  store.discover("dom-1", "失败");
  store.failed("dom-1", "provider timeout");

  store.deactivate("dom-1");
  expect(store.snapshot()).toMatchObject({ eligible: 0, failed: 0 });
  expect(store.retryable()).toEqual([]);

  store.activate("dom-1");
  expect(store.snapshot()).toMatchObject({ eligible: 1, failed: 1 });
  expect(store.retryable()).toEqual([expect.objectContaining({ id: "dom-1" })]);

  store.removeUnit("dom-1");
  expect(store.snapshot()).toMatchObject({ eligible: 0, failed: 0 });
  expect(store.snapshot().recent).toEqual([
    expect.objectContaining({ unitId: "dom-1", type: "failure" }),
  ]);
});
