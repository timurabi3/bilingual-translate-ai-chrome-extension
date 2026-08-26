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

it("collects enabled semantic attributes and SVG text", () => {
  document.body.innerHTML = `
    <img alt="立即领取" title="优惠商品">
    <input placeholder="搜索商品" aria-label="搜索">
    <svg><text x="1" y="2">领券中心</text><path d="M0 0L1 1"></path></svg>`;
  const units = collectTranslationUnits(document.body, {
    attributes: ["alt", "title", "placeholder", "aria-label"],
    svgText: true,
  });
  expect(units.map((unit) => [unit.kind, unit.attribute, unit.text])).toEqual(
    expect.arrayContaining([
      ["attribute", "alt", "立即领取"],
      ["attribute", "title", "优惠商品"],
      ["attribute", "placeholder", "搜索商品"],
      ["attribute", "aria-label", "搜索"],
      ["svg-text", undefined, "领券中心"],
    ])
  );
});

it("collects no attribute units when none are enabled", () => {
  document.body.innerHTML = `<img alt="立即领取">`;
  const units = collectTranslationUnits(document.body, { attributes: [] });
  expect(units.filter((unit) => unit.kind === "attribute")).toEqual([]);
});

it("never treats an SVG path as translatable text", () => {
  document.body.innerHTML = `<svg><path d="M0 0L1 1"></path></svg>`;
  const units = collectTranslationUnits(document.body, { svgText: true });
  expect(units).toEqual([]);
});

it("skips attributes on our own injected UI", () => {
  document.body.innerHTML = `<div data-xlate-ui="coverage" title="不要翻译我"></div>`;
  const units = collectTranslationUnits(document.body, { attributes: ["title"] });
  expect(units).toEqual([]);
});

it("excludes extension UI when an observer invalidates it or one of its nested roots", () => {
  document.body.innerHTML = `
    <p>页面内容</p>
    <aside data-xlate-ui="coverage">
      <section id="ui-update"><span>译</span><img title="不要翻译我"></section>
    </aside>`;
  const ui = document.querySelector("[data-xlate-ui]");
  const nestedUiRoot = document.querySelector("#ui-update");
  const options = { attributes: ["title"] };

  expect(collectTranslationUnits(ui, options)).toEqual([]);
  expect(collectTranslationUnits(nestedUiRoot, options)).toEqual([]);
  expect(collectTranslationUnits(document.body, options).map((unit) => unit.text)).toEqual(["页面内容"]);
});
