// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createRootRegistry } from "../../src/content/rootRegistry.js";
import { createCoverageStore } from "../../src/content/coverageStore.js";
import { collectTranslationUnits } from "../../src/segment/translationUnits.js";

it("invalidates added nodes, direct character changes, and visibility attributes", async () => {
  document.body.innerHTML = `<div id="hidden" style="display:none">足迹</div><p id="text">初始文本</p>`;
  const invalidate = vi.fn();
  const registry = createRootRegistry({ invalidate, registerUnsupported: vi.fn() });
  registry.observe(document);
  document.querySelector("#text").firstChild.nodeValue = "后来换上的文本";
  document.querySelector("#hidden").style.display = "block";
  document.body.appendChild(Object.assign(document.createElement("span"), { textContent: "懒加载" }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(invalidate.mock.calls.flat().some((node) => node.textContent?.includes("后来"))).toBe(true);
  expect(invalidate.mock.calls.flat().some((node) => node.textContent?.includes("足迹"))).toBe(true);
  expect(invalidate.mock.calls.flat().some((node) => node.textContent?.includes("懒加载"))).toBe(true);
  registry.dispose();
});

it("discovers existing and announced open shadow roots", () => {
  const existingHost = document.createElement("div");
  existingHost.attachShadow({ mode: "open" }).innerHTML = `<span>影子文本</span>`;
  document.body.appendChild(existingHost);
  const invalidate = vi.fn();
  const registry = createRootRegistry({ invalidate, registerUnsupported: vi.fn() });
  registry.observe(document);
  expect(invalidate).toHaveBeenCalledWith(existingHost.shadowRoot);
  registry.dispose();
});

it("records a closed shadow root even when its host was detached", () => {
  const registerUnsupported = vi.fn();
  const registry = createRootRegistry({ invalidate: vi.fn(), registerUnsupported });
  registry.observe(document);
  document.dispatchEvent(new CustomEvent("xlate-closed-shadow"));
  expect(registerUnsupported).toHaveBeenCalledWith("closed-shadow-1", "closed-shadow-root");
  registry.dispose();
});

it("does not discover extension UI roots or their nested rendering updates", async () => {
  document.body.innerHTML = `<p>页面内容</p>`;
  const coverage = createCoverageStore();
  const registry = createRootRegistry({
    invalidate(root) {
      for (const unit of collectTranslationUnits(root, { attributes: ["title"] })) {
        coverage.discover(unit.id, unit.text);
      }
    },
    registerUnsupported: vi.fn(),
  });
  registry.observe(document);
  const pageEligible = coverage.snapshot().eligible;

  const ui = document.createElement("aside");
  ui.setAttribute("data-xlate-ui", "coverage");
  ui.innerHTML = `<span>译</span><img title="不要翻译我">`;
  document.body.appendChild(ui);
  await new Promise((resolve) => setTimeout(resolve, 0));

  const nestedUiRoot = document.createElement("section");
  nestedUiRoot.innerHTML = `<span>覆盖率</span><img title="不要翻译我也">`;
  ui.appendChild(nestedUiRoot);
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(coverage.snapshot().eligible).toBe(pageEligible);
  registry.dispose();
});
