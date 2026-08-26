// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { collectTranslationUnits } from "../../src/segment/translationUnits.js";

describe("collectTranslationUnits", () => {
  it("returns exact text nodes inside clickable controls", () => {
    document.body.innerHTML = `<a id="buy" href="/buy">立即 <b>购买</b></a>`;
    const units = collectTranslationUnits(document.body);
    expect(units.map((unit) => unit.text)).toEqual(["立即", "购买"]);
    expect(units.every((unit) => unit.anchor.closest("a")?.id === "buy")).toBe(true);
  });

  it("does not duplicate nested text", () => {
    document.body.innerHTML = `<div><span>电脑</span><span>配件</span></div>`;
    expect(collectTranslationUnits(document.body).map((unit) => unit.text))
      .toEqual(["电脑", "配件"]);
  });

  it("records hidden units without marking them eligible yet", () => {
    document.body.innerHTML = `<div style="display:none">足迹</div>`;
    const [unit] = collectTranslationUnits(document.body, { includeHidden: true });
    expect(unit).toMatchObject({ text: "足迹", visible: false, kind: "dom-text" });
  });

  it("collects text inside an open shadow root without relying on global DOM constructors", () => {
    const host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `<a href="/buy">购买</a>`;
    document.body.append(host);

    expect(collectTranslationUnits(shadow)).toMatchObject([
      { text: "购买", source: "shadow-dom" },
    ]);
  });

  it("allows SVG text while keeping SVG paths excluded", () => {
    document.body.innerHTML = `<svg><text>标签</text><path>路径</path></svg>`;
    expect(collectTranslationUnits(document.body).map((unit) => unit.text)).toEqual(["标签"]);
  });
});
