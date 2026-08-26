// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { injectTranslation, removeAllTranslations, setDisplayMode } from "../../src/content/inject.js";
import { collectBlocks } from "../../src/segment/segmenter.js";

function root(html) {
  const d = document.createElement("div");
  d.innerHTML = html;
  document.body.appendChild(d);
  return d;
}

describe("injectTranslation — block context", () => {
  it("inserts a sibling [data-xlate] node after a paragraph", () => {
    const r = root(`<p id="o">淘宝企业购</p>`);
    const orig = r.querySelector("#o");
    injectTranslation(orig, "Taobao-Unternehmenskäufe");
    const next = orig.nextElementSibling;
    expect(next.getAttribute("data-xlate")).toBe("1");
    expect(next.textContent).toBe("Taobao-Unternehmenskäufe");
    expect(orig.textContent).toBe("淘宝企业购"); // original untouched
  });

  it("does not inject twice for the same original", () => {
    const r = root(`<p id="o">x</p>`);
    const orig = r.querySelector("#o");
    injectTranslation(orig, "X1");
    injectTranslation(orig, "X2");
    expect(r.querySelectorAll("[data-xlate]")).toHaveLength(1);
  });
});

describe("injectTranslation — inline / layout-sensitive contexts", () => {
  it("translates a mixed-markup link through the legacy facade without dropping text", () => {
    const r = root(`<a id="buy" href="/buy">立即 <b>购买</b> 商品</a>`);
    const link = r.querySelector("#buy");
    const [block] = collectBlocks(r);

    // content.js currently translates and injects these facade blocks by `el`.
    // A single block is essential: duplicate A anchors make later units no-op.
    expect(block).toMatchObject({ text: "立即 购买 商品", el: link });
    expect(block.units.map((unit) => unit.text)).toEqual(["立即", "购买", "商品"]);
    injectTranslation(block.el, "Jetzt kaufen");
    setDisplayMode(r, "translation");

    expect(r.querySelector("#buy")).toBe(link);
    expect(link.getAttribute("href")).toBe("/buy");
    expect(link.querySelectorAll(".xlate-original-text")).toHaveLength(3);
    expect(link.querySelector("[data-xlate]").textContent).toBe("Jetzt kaufen");
  });

  it("appends an inline span inside flex-row items (no new sibling)", () => {
    const r = root(`<div style="display:flex"><div id="o">电脑</div></div>`);
    const orig = r.querySelector("#o");
    injectTranslation(orig, "Computer");
    expect(orig.nextElementSibling).toBeNull();
    const inner = orig.querySelector("[data-xlate]");
    expect(inner.tagName).toBe("SPAN");
    expect(inner.textContent).toBe("Computer");
  });

  it("appends an inline span inside anchors", () => {
    const r = root(`<a id="o" href="#">手机</a>`);
    const orig = r.querySelector("#o");
    injectTranslation(orig, "Phone");
    expect(orig.nextElementSibling).toBeNull();
    expect(orig.querySelector("[data-xlate]").tagName).toBe("SPAN");
  });

  it("appends inside table cells so the row stays valid", () => {
    const r = root(`<table><tbody><tr><td id="o">名称</td></tr></tbody></table>`);
    const orig = r.querySelector("#o");
    injectTranslation(orig, "Name");
    expect(orig.querySelector("[data-xlate]")).not.toBeNull();
    expect(orig.parentElement.children).toHaveLength(1); // tr has only the td
  });

  it("appends inside list items so the list stays valid", () => {
    const r = root(`<ul><li id="o">项目</li></ul>`);
    const orig = r.querySelector("#o");
    injectTranslation(orig, "Item");
    expect(orig.querySelector("[data-xlate]")).not.toBeNull();
    expect(orig.parentElement.children).toHaveLength(1); // ul has only the li
  });
});

describe("removal + display modes", () => {
  it("removeAllTranslations strips injected nodes only (block + inline)", () => {
    const r = root(`<p id="a">x</p><div style="display:flex"><div id="b">y</div></div>`);
    injectTranslation(r.querySelector("#a"), "X");
    injectTranslation(r.querySelector("#b"), "Y");
    removeAllTranslations(r);
    expect(r.querySelectorAll("[data-xlate]")).toHaveLength(0);
    expect(r.querySelector("#a")).not.toBeNull();
    expect(r.querySelector("#b").textContent).toBe("y");
  });

  it("setDisplayMode 'translation' hides only originals with a sibling translation", () => {
    const r = root(`<p id="a">x</p><div style="display:flex"><div id="b">y</div></div>`);
    injectTranslation(r.querySelector("#a"), "X");
    injectTranslation(r.querySelector("#b"), "Y");
    setDisplayMode(r, "translation");
    expect(r.querySelector("#a").classList.contains("xlate-hidden-original")).toBe(true);
    // inline-injected element keeps showing (hiding it would hide the translation too)
    expect(r.querySelector("#b").classList.contains("xlate-hidden-original")).toBe(false);
    setDisplayMode(r, "bilingual");
    expect(r.querySelector("#a").classList.contains("xlate-hidden-original")).toBe(false);
  });
});

// Regression coverage for the "Translation" mode bug: replace mode must
// actually replace the original with the translation, not just fail silently
// (the doubled "电脑 Computer" symptom) in the two contexts where the
// translation is appended *inside* the original rather than as its sibling.
describe("setDisplayMode 'translation' — replace behavior", () => {
  it("hides the original text inside an inline-context element, keeping the translation visible", () => {
    const r = root(`<a id="o" href="#">手机</a>`);
    const orig = r.querySelector("#o");
    injectTranslation(orig, "Phone");
    setDisplayMode(r, "translation");

    const wrapped = orig.querySelector(".xlate-original-text");
    expect(wrapped).not.toBeNull();
    expect(wrapped.textContent).toBe("手机"); // still present in the DOM, just hidden via CSS
    expect(wrapped.classList.contains("xlate-hidden-original")).toBe(true);

    const translation = orig.querySelector("[data-xlate]");
    expect(translation.textContent).toBe("Phone");
    expect(translation.classList.contains("xlate-hidden-original")).toBe(false);
    expect(translation.style.display).not.toBe("none");
  });

  it("hides the original text inside a list item (append-inside context)", () => {
    const r = root(`<ul><li id="o">项目</li></ul>`);
    const orig = r.querySelector("#o");
    injectTranslation(orig, "Item");
    setDisplayMode(r, "translation");

    const wrapped = orig.querySelector(".xlate-original-text");
    expect(wrapped.classList.contains("xlate-hidden-original")).toBe(true);
    const translation = orig.querySelector("[data-xlate]");
    expect(translation.textContent).toBe("Item");
    expect(translation.style.display).not.toBe("none");
    expect(orig.parentElement.children).toHaveLength(1); // still just the one <li>
  });

  it("hides the whole original block whose translation is a sibling", () => {
    const r = root(`<p id="o">淘宝企业购</p>`);
    const orig = r.querySelector("#o");
    injectTranslation(orig, "Taobao business purchasing");
    setDisplayMode(r, "translation");

    expect(orig.classList.contains("xlate-hidden-original")).toBe(true);
    const translation = orig.nextElementSibling;
    expect(translation.getAttribute("data-xlate")).toBe("1");
    expect(translation.textContent).toBe("Taobao business purchasing");
    expect(translation.style.display).not.toBe("none");
  });

  it("keeps a non-text child (e.g. an <img> icon) visible when the original text is hidden", () => {
    const r = root(`<a id="o" href="#"><img src="icon.png" alt="">立即 <b>购买</b> 商品</a>`);
    const orig = r.querySelector("#o");
    injectTranslation(orig, "Buy Now");
    setDisplayMode(r, "translation");

    const img = orig.querySelector("img");
    expect(img).not.toBeNull();
    expect(img.classList.contains("xlate-original-text")).toBe(false);
    expect(img.classList.contains("xlate-hidden-original")).toBe(false);

    // <b> carries visible text, so it gets the class added in place — not
    // wrapped or restructured.
    const b = orig.querySelector("b");
    expect(b.classList.contains("xlate-original-text")).toBe(true);
    expect(b.classList.contains("xlate-hidden-original")).toBe(true);
    expect(b.textContent).toBe("购买");

    // The two bare text nodes ("立即 " and " 商品") get wrapped and hidden too.
    const hiddenSpans = orig.querySelectorAll(".xlate-original-text.xlate-hidden-original");
    expect(hiddenSpans.length).toBe(3); // the two wrapped text nodes + <b>

    const translation = orig.querySelector("[data-xlate]");
    expect(translation.textContent).toBe("Buy Now");
    expect(translation.classList.contains("xlate-hidden-original")).toBe(false);
    expect(translation.style.display).not.toBe("none");
  });

  it("cycles translation -> bilingual -> original -> translation without losing or re-injecting content", () => {
    const r = root(`<p id="a">你好</p><a id="b" href="#">按钮</a>`);
    const a = r.querySelector("#a");
    const b = r.querySelector("#b");
    injectTranslation(a, "Hello");
    injectTranslation(b, "Button");

    setDisplayMode(r, "translation");
    expect(a.classList.contains("xlate-hidden-original")).toBe(true);
    expect(b.querySelector(".xlate-original-text").classList.contains("xlate-hidden-original")).toBe(true);
    expect(a.nextElementSibling.style.display).not.toBe("none");
    expect(b.querySelector("[data-xlate]").style.display).not.toBe("none");

    setDisplayMode(r, "bilingual");
    expect(a.classList.contains("xlate-hidden-original")).toBe(false);
    expect(b.querySelector(".xlate-original-text").classList.contains("xlate-hidden-original")).toBe(false);
    expect(a.nextElementSibling.style.display).not.toBe("none");
    expect(b.querySelector("[data-xlate]").style.display).not.toBe("none");

    setDisplayMode(r, "original");
    expect(a.classList.contains("xlate-hidden-original")).toBe(false);
    expect(b.querySelector(".xlate-original-text").classList.contains("xlate-hidden-original")).toBe(false);
    expect(a.nextElementSibling.style.display).toBe("none");
    expect(b.querySelector("[data-xlate]").style.display).toBe("none");
    // Non-destructive: nothing was removed, content for every mode is intact.
    expect(a.nextElementSibling.textContent).toBe("Hello");
    expect(b.querySelector("[data-xlate]").textContent).toBe("Button");
    expect(a.textContent).toBe("你好");
    expect(b.querySelector(".xlate-original-text").textContent).toBe("按钮");

    setDisplayMode(r, "translation");
    expect(a.classList.contains("xlate-hidden-original")).toBe(true);
    expect(b.querySelector(".xlate-original-text").classList.contains("xlate-hidden-original")).toBe(true);
    expect(a.nextElementSibling.style.display).not.toBe("none");
    expect(b.querySelector("[data-xlate]").style.display).not.toBe("none");
    // Still exactly one translation node each — toggling never re-injects.
    expect(r.querySelectorAll("[data-xlate]")).toHaveLength(2);
  });
});

describe("removeAllTranslations — full DOM restoration", () => {
  it("restores the DOM exactly: unwraps text spans, strips marker classes, keeps real elements", () => {
    const html = `<a id="o" href="#"><img src="icon.png" alt="">立即 <b>购买</b> 商品</a>`;
    const r = root(html);
    const originalHTML = r.innerHTML;

    const orig = r.querySelector("#o");
    injectTranslation(orig, "Buy Now");
    // Exercise the hidden-original classes too, so cleanup is proven to strip
    // them back off rather than merely being untested with them present.
    setDisplayMode(r, "translation");
    removeAllTranslations(r);

    expect(r.innerHTML).toBe(originalHTML);
    expect(r.querySelectorAll("[data-xlate]")).toHaveLength(0);
    expect(r.querySelectorAll(".xlate-original-text")).toHaveLength(0);
    expect(r.querySelectorAll(".xlate-hidden-original")).toHaveLength(0);
    expect(r.querySelector("#o").hasAttribute("data-xlate-orig")).toBe(false);
  });

  it("restores a block-context original (translation as sibling) exactly, including a re-translate afterwards", () => {
    const r = root(`<p id="o">淘宝企业购</p>`);
    const originalHTML = r.innerHTML;
    const orig = r.querySelector("#o");

    injectTranslation(orig, "Taobao business purchasing");
    setDisplayMode(r, "translation");
    removeAllTranslations(r);

    expect(r.innerHTML).toBe(originalHTML);

    // The DOM must be genuinely fresh, not just visually — re-injecting has to
    // work again (this is what TRIGGER_TRANSLATE relies on when switching
    // target language).
    injectTranslation(r.querySelector("#o"), "Taobao Corporate Purchase");
    expect(r.querySelector("#o").nextElementSibling.textContent).toBe("Taobao Corporate Purchase");
  });
});
