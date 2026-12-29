import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";

const html = readFileSync(new URL("../../../../docs/index.html", import.meta.url), "utf8");

function demo() {
  const { window } = new JSDOM(html, { url: "https://example.test/", runScripts: "dangerously" });
  return { window, get: (selector) => window.document.querySelector(selector) };
}

describe("public translation preview", () => {
  it("only switches modes when a mode control is used", () => {
    const { get } = demo();
    get('[data-sample="de"]').click();
    const phrase = get(".demo-phrase");
    phrase.click();
    expect(phrase.isConnected).toBe(true);
    expect(get(".demo-tooltip").hidden).toBe(false);
    expect(phrase.getAttribute("aria-expanded")).toBe("true");
    get(".demo-tooltip button").click();
    expect(get(".demo-tooltip").hidden).toBe(true);
    expect(phrase.ownerDocument.activeElement).toBe(phrase);
  });

  it("starts collapsed, then dismisses the selection using Escape", () => {
    const { get, window } = demo();
    const tip = get(".demo-tooltip");
    expect(window.getComputedStyle(tip).display).toBe("none");
    const phrase = get(".demo-phrase");
    phrase.click();
    expect(window.getComputedStyle(tip).display).not.toBe("none");
    phrase.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(tip.hidden).toBe(true);
    expect(phrase.getAttribute("aria-expanded")).toBe("false");
  });

  it("reflects the chosen sample and display mode in the button states", () => {
    const { get } = demo();
    for (const [attribute, choices] of [
      ["sample", ["zh", "ja", "de"]],
      ["mode", ["original", "bilingual", "translation"]],
    ]) {
      for (const choice of choices) {
        const button = get('button[data-' + attribute + '="' + choice + '"]');
        button.click();
        expect(button.getAttribute("aria-pressed")).toBe("true");
        expect(button.parentElement.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1);
      }
    }
    expect(get("#demo-page").dataset.mode).toBe("translation");
    expect(get(".demo-orig").lang).toBe("de");
  });
});

describe("install and privacy guidance", () => {
  it("distinguishes browser compatibility from local translation support", () => {
    const { get } = demo();
    expect(get(".cta-note").textContent).toContain("Chrome 119+");
    expect(get(".cta-note").textContent).toContain("Chrome 138+");
    const url = "https://github.com/timurabi3/bilingual-translate-ai-chrome-extension/releases/download/v1.1.9/bilingual-translate-1.1.9.zip";
    expect(get(".btn-github").href).toBe(url);
    const doc = get("body").ownerDocument;
    const downloads = [...doc.querySelectorAll('a[href$=".zip"]')];
    expect(downloads.map(link => link.href)).toEqual([url, url]);
    expect(doc.querySelector(".pill").textContent).toContain("v1.1.9");
    expect(get("#privacy").textContent).toMatch(/remote fallback/);
    expect(doc.body.textContent).toContain("alpha.github.io");
    expect(get("#privacy").textContent).toContain("inactive");
  });
});

describe("settings backups", () => {
  it("explains the default and what a shared file could contain", () => {
    const { get } = demo();
    expect(get("#privacy").textContent).toMatch(/omit API keys by default/);
    const policy = readFileSync(new URL("../../../../docs/privacy.html", import.meta.url), "utf8");
    const text = new JSDOM(policy).window.document.body.textContent;
    for (const phrase of ["provider URLs", "one export", "plain text", "site list", "replace saved keys", "beta.github.io", "inactive"]) {
      expect(text).toContain(phrase);
    }
  });
});
