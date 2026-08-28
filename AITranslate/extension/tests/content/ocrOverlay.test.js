// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { createOcrOverlay } from "../../src/content/ocrOverlay.js";

beforeEach(() => {
  document.body.innerHTML = "";
  document.querySelectorAll("[data-xlate-ui]").forEach((node) => node.remove());
});

it("renders a popover first and overlays only after explicit toggle", () => {
  document.body.innerHTML = `<img id="source">`;
  const source = document.querySelector("#source");
  source.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 100 });
  const overlay = createOcrOverlay({ document });
  overlay.show(
    source,
    [{ text: "立即领取", translatedText: "Jetzt abholen", confidence: 0.9, rect: { x: 20, y: 10, width: 80, height: 20 } }],
    { imageWidth: 200, imageHeight: 100 }
  );
  expect(document.querySelector("[data-xlate-ocr-popover]").textContent).toContain("Jetzt abholen");
  expect(document.querySelectorAll("[data-xlate-ocr-label]")).toHaveLength(0);
  document.querySelector("[data-xlate-ocr-overlay-toggle]").click();
  expect(document.querySelectorAll("[data-xlate-ocr-label]")).toHaveLength(1);
  overlay.dispose();
});

it("scales overlay boxes from image space into the displayed element", () => {
  document.body.innerHTML = `<img id="source">`;
  const source = document.querySelector("#source");
  // Displayed at half the recognized image's size.
  source.getBoundingClientRect = () => ({ left: 100, top: 50, width: 200, height: 100 });
  const overlay = createOcrOverlay({ document });
  overlay.show(source, [{ text: "淘宝", translatedText: "Taobao", rect: { x: 40, y: 20, width: 80, height: 40 } }], {
    imageWidth: 400,
    imageHeight: 200,
  });
  document.querySelector("[data-xlate-ocr-overlay-toggle]").click();
  const label = document.querySelector("[data-xlate-ocr-label]");
  expect(label.style.left).toBe("120px"); // 100 + 40 * 0.5
  expect(label.style.top).toBe("60px"); // 50 + 20 * 0.5
  expect(label.style.width).toBe("40px"); // 80 * 0.5
  overlay.dispose();
});

it("shows a per-block translation failure instead of dropping the block", () => {
  document.body.innerHTML = `<img id="source">`;
  const source = document.querySelector("#source");
  source.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 50 });
  const overlay = createOcrOverlay({ document });
  overlay.show(source, [{ text: "淘宝", translatedText: null, error: "provider timeout", rect: { x: 0, y: 0, width: 10, height: 10 } }], {
    imageWidth: 100,
    imageHeight: 50,
  });
  expect(document.querySelector("[data-xlate-ocr-popover]").textContent).toContain("provider timeout");
  overlay.dispose();
});

it("closes and removes every label", () => {
  document.body.innerHTML = `<img id="source">`;
  const source = document.querySelector("#source");
  source.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 50 });
  const overlay = createOcrOverlay({ document });
  overlay.show(source, [{ text: "淘宝", translatedText: "Taobao", rect: { x: 0, y: 0, width: 10, height: 10 } }], {
    imageWidth: 100,
    imageHeight: 50,
  });
  document.querySelector("[data-xlate-ocr-overlay-toggle]").click();
  document.querySelector("[data-xlate-ocr-close]").click();
  expect(document.querySelector("[data-xlate-ocr-popover]")).toBeNull();
  expect(document.querySelectorAll("[data-xlate-ocr-label]")).toHaveLength(0);
  overlay.dispose();
});

it("uses a region-specific retry action when one is supplied", () => {
  document.body.innerHTML = `<div id="region"></div>`;
  const source = document.querySelector("#region");
  source.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 80 });
  const defaultRetry = vi.fn();
  const regionRetry = vi.fn();
  const overlay = createOcrOverlay({ document, onRetry: defaultRetry });
  overlay.show(source, [], { imageWidth: 200, imageHeight: 80, retry: regionRetry });

  document.querySelector("[data-xlate-ocr-retry]").click();

  expect(regionRetry).toHaveBeenCalledTimes(1);
  expect(defaultRetry).not.toHaveBeenCalled();
  overlay.dispose();
});
