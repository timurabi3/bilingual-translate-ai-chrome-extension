// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { createCoveragePanel } from "../../src/content/coveragePanel.js";

const SNAPSHOT = {
  eligible: 219,
  queued: 3,
  translated: 214,
  injected: 214,
  failed: 2,
  unsupported: 1,
  graphicsEligible: 8,
  graphicsControls: 8,
  ocrAttempted: 2,
  ocrSucceeded: 1,
  byReason: { "closed-shadow-root": 1 },
  recent: [
    { unitId: "graphic-1", type: "ocr", preview: "Jetzt abholen", timestamp: 2 },
    { unitId: "graphic-2", type: "ocr-failure", preview: "provider timeout", timestamp: 3 },
  ],
};

beforeEach(() => {
  document.body.innerHTML = "";
  document.querySelectorAll("[data-xlate-ui]").forEach((node) => node.remove());
});

it("starts collapsed and shows a short count", () => {
  const panel = createCoveragePanel({ document, getSnapshot: () => SNAPSHOT });
  const chip = document.querySelector("[data-xlate-coverage-chip]");
  expect(document.querySelector("[data-xlate-coverage-body]").hidden).toBe(true);
  expect(chip.textContent).toContain("214/219");
  expect(chip.textContent).toContain("2 failed");
  panel.dispose();
});

it("expands on click and exposes the three page actions", () => {
  const onRetryFailed = vi.fn();
  const onScanGraphics = vi.fn();
  const onReset = vi.fn();
  const panel = createCoveragePanel({
    document,
    getSnapshot: () => SNAPSHOT,
    onRetryFailed,
    onScanGraphics,
    onReset,
  });
  document.querySelector("[data-xlate-coverage-chip]").click();
  expect(document.querySelector("[data-xlate-coverage-body]").hidden).toBe(false);
  document.querySelector("[data-xlate-coverage-retry]").click();
  document.querySelector("[data-xlate-coverage-scan]").click();
  document.querySelector("[data-xlate-coverage-reset]").click();
  expect(onRetryFailed).toHaveBeenCalledTimes(1);
  expect(onScanGraphics).toHaveBeenCalledTimes(1);
  expect(onReset).toHaveBeenCalledTimes(1);
  panel.dispose();
});

it("offers a separate retry for a failed OCR record", () => {
  const onRetryGraphic = vi.fn();
  const panel = createCoveragePanel({ document, getSnapshot: () => SNAPSHOT, onRetryGraphic });
  document.querySelector("[data-xlate-coverage-chip]").click();
  const retry = document.querySelector("[data-xlate-coverage-retry-ocr]");
  expect(retry).not.toBeNull();
  retry.click();
  expect(onRetryGraphic).toHaveBeenCalledWith("graphic-2");
  panel.dispose();
});

it("states unsupported reasons rather than hiding them", () => {
  const panel = createCoveragePanel({ document, getSnapshot: () => SNAPSHOT });
  document.querySelector("[data-xlate-coverage-chip]").click();
  expect(document.querySelector("[data-xlate-coverage-body]").textContent).toContain("closed-shadow-root");
  panel.dispose();
});

it("never renders an image data URL", () => {
  const panel = createCoveragePanel({
    document,
    getSnapshot: () => ({
      ...SNAPSHOT,
      recent: [{ unitId: "graphic-9", type: "ocr", preview: "data:image/png;base64,AAAA", timestamp: 1 }],
    }),
  });
  document.querySelector("[data-xlate-coverage-chip]").click();
  const html = document.querySelector("[data-xlate-coverage-body]").innerHTML;
  expect(html).not.toContain("<img");
  expect(html).not.toContain("src=");
  panel.dispose();
});
