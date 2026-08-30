// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { createGraphicsController } from "../../src/content/graphicsController.js";
import { createCoverageStore } from "../../src/content/coverageStore.js";

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
  document.body.innerHTML = "";
  document.querySelectorAll("[data-xlate-ui]").forEach((node) => node.remove());
});

it("shows one quiet control for an eligible hovered image and preserves image clicks", () => {
  document.body.innerHTML = `<a id="product" href="/p"><img id="banner" src="x.png"></a>`;
  const image = document.querySelector("#banner");
  image.getBoundingClientRect = () => ({ left: 20, top: 30, right: 220, bottom: 130, width: 200, height: 100 });
  const recognize = vi.fn();
  const controller = createGraphicsController({ document, recognize, minWidth: 80, minHeight: 40 });
  controller.register(image);
  image.dispatchEvent(new MouseEvent("pointerenter", { bubbles: true }));
  const button = document.querySelector("[data-xlate-ocr-button]");
  expect(button.dataset.visible).toBe("1");
  expect(document.querySelector("#product").getAttribute("href")).toBe("/p");
  button.click();
  expect(recognize).toHaveBeenCalledWith(image, "graphic-1");
  controller.dispose();
});

it("does not offer a control for a graphic below the size floor", () => {
  document.body.innerHTML = `<img id="icon" src="i.png">`;
  const icon = document.querySelector("#icon");
  icon.getBoundingClientRect = () => ({ left: 0, top: 0, right: 16, bottom: 16, width: 16, height: 16 });
  const controller = createGraphicsController({ document, recognize: vi.fn(), minWidth: 80, minHeight: 40 });
  controller.register(icon);
  const button = document.querySelector("[data-xlate-ocr-button]");
  expect(button.disabled).toBe(true);
  expect(button.dataset.eligible).toBeUndefined();
  controller.dispose();
});

it("never starts recognition during registration", () => {
  document.body.innerHTML = `<img id="banner" src="x.png">`;
  const image = document.querySelector("#banner");
  image.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 });
  const recognize = vi.fn();
  const controller = createGraphicsController({ document, recognize });
  controller.register(image);
  controller.scan(document);
  expect(recognize).not.toHaveBeenCalled();
  controller.dispose();
});

it("shows a persistent read-only control for a CAPTCHA prompt and marks its OCR mode", async () => {
  document.body.innerHTML = `
    <section role="dialog">
      <p>请选择所有符合描述的图片</p>
      <canvas id="prompt"></canvas>
      <div>${'<canvas class="tile"></canvas>'.repeat(9)}</div>
    </section>`;
  const prompt = document.querySelector("#prompt");
  prompt.getBoundingClientRect = () => ({
    left: 20,
    top: 30,
    right: 660,
    bottom: 116,
    width: 640,
    height: 86,
  });
  document.querySelectorAll(".tile").forEach((tile, index) => {
    const top = 130 + Math.floor(index / 3) * 160;
    tile.getBoundingClientRect = () => ({
      left: 20,
      top,
      right: 170,
      bottom: top + 150,
      width: 150,
      height: 150,
    });
  });
  const recognize = vi.fn();
  const controller = createGraphicsController({ document, recognize });
  controller.scan(document);

  const button = document.querySelector("[data-xlate-captcha-reader]");
  expect(button.textContent).toBe("CAPTCHA lesen");
  expect(button.dataset.visible).toBe("1");
  // The page translation can replace the accessible instruction before the
  // person clicks; the source-script hint captured during discovery must stay.
  document.querySelector("section > p").textContent = "Bitte wählen Sie alle Bilder aus";
  button.click();
  await vi.waitFor(() => expect(recognize).toHaveBeenCalled());
  expect(recognize).toHaveBeenCalledWith(prompt, "graphic-1", {
    mode: "captchaPrompt",
    ocrLanguageHint: "zh-CN",
  });
  controller.dispose();
});

it("routes a wide challenge description through noisy-line OCR even when its grid is opaque", async () => {
  document.body.innerHTML = `
    <section role="dialog">
      <p>Bitte wählen Sie alle Bilder aus, die der Beschreibung entsprechen</p>
      <img id="prompt" src="prompt.png">
    </section>`;
  const prompt = document.querySelector("#prompt");
  prompt.getBoundingClientRect = () => ({
    left: 20,
    top: 30,
    right: 660,
    bottom: 116,
    width: 640,
    height: 86,
  });
  const recognize = vi.fn();
  const controller = createGraphicsController({ document, recognize });
  controller.register(prompt);

  const button = document.querySelector("[data-xlate-ocr-button]");
  expect(button.textContent).toBe("译");
  button.click();
  await vi.waitFor(() => expect(recognize).toHaveBeenCalled());
  expect(recognize).toHaveBeenCalledWith(prompt, "graphic-1", { mode: "captchaPrompt" });
  controller.dispose();
});

it("counts an eligible graphic and its control in coverage", () => {
  document.body.innerHTML = `<img id="banner" src="x.png">`;
  const image = document.querySelector("#banner");
  image.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 });
  const coverage = { graphicEligible: vi.fn(), graphicControl: vi.fn() };
  const controller = createGraphicsController({ document, recognize: vi.fn(), coverage });
  controller.register(image);
  expect(coverage.graphicEligible).toHaveBeenCalledWith("graphic-1");
  expect(coverage.graphicControl).toHaveBeenCalledWith("graphic-1");
  controller.dispose();
});

it("prunes coverage for a graphic removed before a later translation scan", () => {
  document.body.innerHTML = `<img id="kept" src="kept.png"><img id="removed" src="removed.png">`;
  for (const image of document.querySelectorAll("img")) {
    image.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 });
  }
  const coverage = createCoverageStore();
  const controller = createGraphicsController({ document, recognize: vi.fn(), coverage });
  controller.scan(document);
  expect(coverage.snapshot()).toMatchObject({ graphicsEligible: 2, graphicsControls: 2 });

  document.querySelector("#removed").remove();
  controller.scan(document);

  expect(coverage.snapshot()).toMatchObject({ graphicsEligible: 1, graphicsControls: 1 });
  controller.dispose();
});
