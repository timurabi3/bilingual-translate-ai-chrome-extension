// @vitest-environment jsdom
import { expect, it } from "vitest";
import { createUnitStore } from "../../src/content/unitStore.js";

it("replaces text inside a link without replacing the link", () => {
  document.body.innerHTML = `<a id="buy" href="/buy">立即购买</a>`;
  const link = document.querySelector("#buy");
  const node = link.firstChild;
  const store = createUnitStore(document);
  store.register({ id: "u1", kind: "dom-text", node, anchor: link, text: "立即购买" });
  store.setTranslation("u1", "Jetzt kaufen");
  store.setMode("translation");
  expect(document.querySelector("#buy")).toBe(link);
  expect(link.textContent).toBe("Jetzt kaufen");
  expect(link.getAttribute("href")).toBe("/buy");
});

it("restores exact whitespace and supports bilingual mode without another translation", () => {
  document.body.innerHTML = `<button>  登录  </button>`;
  const node = document.querySelector("button").firstChild;
  const store = createUnitStore(document);
  store.register({ id: "u1", kind: "dom-text", node, anchor: node.parentElement, text: "登录" });
  store.setTranslation("u1", "Anmelden");
  store.setMode("translation");
  store.setMode("original");
  expect(node.nodeValue).toBe("  登录  ");
  store.setMode("bilingual");
  expect(document.querySelector("button").textContent).toContain("Anmelden");
});

it("replaces a stored source after a page-owned character-data update", () => {
  document.body.innerHTML = `<span>旧文本</span>`;
  const node = document.querySelector("span").firstChild;
  const store = createUnitStore(document);
  store.register({ id: "u1", kind: "dom-text", node, anchor: node.parentElement, text: "旧文本" });
  store.setTranslation("u1", "Alter Text");
  node.nodeValue = "新文本";
  store.replaceSource({ id: "u1", kind: "dom-text", node, anchor: node.parentElement, text: "新文本" });
  expect(store.get("u1")).toMatchObject({ original: "新文本", translation: null, lastRendered: "新文本" });
});
