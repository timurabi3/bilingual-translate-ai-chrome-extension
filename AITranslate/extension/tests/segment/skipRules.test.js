// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { shouldSkip, isPriceOrSymbolOnly } from "../../src/segment/skipRules.js";

function el(html) {
  const d = document.createElement("div");
  d.innerHTML = html;
  return d.firstElementChild;
}

describe("shouldSkip", () => {
  it("skips script/style/code/pre", () => {
    for (const tag of ["script", "style", "code", "pre"]) {
      expect(shouldSkip(el(`<${tag}>x</${tag}>`))).toBe(true);
    }
  });
  it("skips contenteditable and inputs", () => {
    expect(shouldSkip(el(`<div contenteditable="true">x</div>`))).toBe(true);
    expect(shouldSkip(el(`<textarea>x</textarea>`))).toBe(true);
  });
  it("skips already-translated nodes", () => {
    expect(shouldSkip(el(`<p data-xlate="1">x</p>`))).toBe(true);
  });
  it("skips extension UI nodes", () => {
    expect(shouldSkip(el(`<p data-xlate-ui="1">x</p>`))).toBe(true);
  });
  it("skips original-text markers (inject.js's markOriginalText output)", () => {
    // Without this, the mutation observer would see the synthetic wrapper span
    // markOriginalText() creates as "new" content and re-translate it forever.
    expect(shouldSkip(el(`<span class="xlate-original-text">x</span>`))).toBe(true);
  });
  it("does NOT skip a normal paragraph", () => {
    expect(shouldSkip(el(`<p>Hello world</p>`))).toBe(false);
  });
  it("can retain hidden nodes for later visibility scheduling", () => {
    const hidden = el(`<p style="display:none">Hello world</p>`);
    expect(shouldSkip(hidden)).toBe(true);
    expect(shouldSkip(hidden, { ignoreVisibility: true })).toBe(false);
  });
  it("keeps SVG containers and paths excluded while allowing text elements", () => {
    expect(shouldSkip(el(`<svg><text>label</text></svg>`))).toBe(true);
    expect(shouldSkip(el(`<svg><path d="M0 0" /></svg>`).firstElementChild)).toBe(true);
    expect(shouldSkip(el(`<text>label</text>`))).toBe(false);
  });
});

describe("isPriceOrSymbolOnly", () => {
  it("treats prices/numbers/symbols as non-translatable", () => {
    expect(isPriceOrSymbolOnly("¥209.9")).toBe(true);
    expect(isPriceOrSymbolOnly("  123  ")).toBe(true);
    expect(isPriceOrSymbolOnly("→ ★")).toBe(true);
  });
  it("treats real text as translatable", () => {
    expect(isPriceOrSymbolOnly("淘宝企业购")).toBe(false);
    expect(isPriceOrSymbolOnly("Hello")).toBe(false);
  });
});
