// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { el, text } from "../../src/common/dom.js";

describe("dom helpers", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("text() never interprets markup", () => {
    const span = text("span", '<img src=x onerror="alert(1)">');
    document.body.appendChild(span);
    expect(span.querySelector("img")).toBeNull();
    expect(span.textContent).toBe('<img src=x onerror="alert(1)">');
  });

  it("el() applies className and children without parsing HTML", () => {
    const node = el("li", { className: "row" }, text("span", "<b>x</b>"));
    expect(node.className).toBe("row");
    expect(node.querySelector("b")).toBeNull();
    expect(node.textContent).toBe("<b>x</b>");
  });

  it("el() sets properties, not attributes, for checked inputs", () => {
    const box = el("input", { type: "checkbox", checked: true });
    expect(box.checked).toBe(true);
  });
});
