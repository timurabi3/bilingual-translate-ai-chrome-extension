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

it("filters extension-owned mutations before delayed collection can reparent them", async () => {
  document.body.innerHTML = `<p>页面内容</p>`;
  const coverage = createCoverageStore();
  const pending = [];
  const registry = createRootRegistry({
    invalidate(root) {
      pending.push(root);
    },
    registerUnsupported: vi.fn(),
  });
  registry.observe(document);
  pending.length = 0;

  const host = document.createElement("div");
  host.dataset.xlateUi = "ocr";
  document.documentElement.appendChild(host);
  await new Promise((resolve) => setTimeout(resolve, 0));
  pending.length = 0;

  const actions = document.createElement("div");
  actions.innerHTML = `<button>Pending overlay</button><button>Pending retry</button><button>Pending close</button>`;
  host.appendChild(actions);
  await new Promise((resolve) => setTimeout(resolve, 0));
  pending.length = 0;

  const [toggle, retry, close] = actions.querySelectorAll("button");
  toggle.textContent = "Overlay on image";
  retry.textContent = "Retry";
  retry.title = "Retry image OCR";
  close.textContent = "Close";
  await new Promise((resolve) => setTimeout(resolve, 0));

  // The production queue collects later. By then a renderer may have detached
  // or reparented a nested node, so ownership must be decided by the observer,
  // not from the node's eventual ancestry at collection time.
  document.body.appendChild(actions);
  for (const root of pending) {
    for (const unit of collectTranslationUnits(root)) coverage.discover(unit.id, unit.text);
  }

  expect(coverage.snapshot().eligible).toBe(0);
  registry.dispose();
});

it("retains every observed open shadow root for synchronous retranslation", () => {
  document.body.innerHTML = `<p>页面内容</p><div id="first"></div><div id="second"></div>`;
  const first = document.querySelector("#first").attachShadow({ mode: "open" });
  first.innerHTML = `<button aria-label="影子标签">影子树文本</button>`;
  const second = document.querySelector("#second").attachShadow({ mode: "open" });
  second.innerHTML = `<span>动态影子文本</span>`;

  const registry = createRootRegistry({ invalidate: vi.fn(), registerUnsupported: vi.fn() });
  registry.observe(document);

  expect(registry.roots()).toEqual(expect.arrayContaining([document, first, second]));
  registry.dispose();
});
