// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { createRegionSelection } from "../../src/content/regionSelection.js";

beforeEach(() => {
  document.body.innerHTML = "<main>page</main>";
  document.querySelectorAll("[data-xlate-ui]").forEach((node) => node.remove());
});

it("returns a selected viewport rectangle without clicking the page underneath", () => {
  const onSelect = vi.fn();
  const selector = createRegionSelection({ document, onSelect, label: "Select text" });
  selector.start();

  const layer = document.querySelector("[data-xlate-region-layer]");
  expect(layer.textContent).toContain("Select text");
  layer.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 40, clientY: 70 }));
  window.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 280, clientY: 150 }));
  window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: 280, clientY: 150 }));

  expect(document.querySelector("[data-xlate-region-layer]")).toBeNull();
  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(onSelect.mock.calls[0][0].rect).toEqual({
    x: 40,
    y: 70,
    left: 40,
    top: 70,
    right: 280,
    bottom: 150,
    width: 240,
    height: 80,
  });
  expect(onSelect.mock.calls[0][0].anchor.dataset.xlateRegionAnchor).toBe("1");
});

it("cancels on Escape and ignores an accidental tiny drag", () => {
  const onSelect = vi.fn();
  const selector = createRegionSelection({ document, onSelect, label: "Select text" });
  selector.start();
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(document.querySelector("[data-xlate-region-layer]")).toBeNull();
  expect(onSelect).not.toHaveBeenCalled();

  selector.start();
  const layer = document.querySelector("[data-xlate-region-layer]");
  layer.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 10, clientY: 10 }));
  window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: 15, clientY: 17 }));
  expect(onSelect).not.toHaveBeenCalled();
});
