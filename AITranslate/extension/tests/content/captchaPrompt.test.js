// @vitest-environment jsdom
import { expect, it } from "vitest";
import { findCaptchaPrompts, isCaptchaPrompt } from "../../src/content/captchaPrompt.js";

function rect(width, height) {
  return { left: 20, top: 30, right: 20 + width, bottom: 30 + height, width, height };
}

it("finds a noisy wide image prompt inside a translated CAPTCHA dialog", () => {
  document.body.innerHTML = `
    <section role="dialog">
      <p>Bitte wählen Sie alle Bilder aus, die der Beschreibung entsprechen</p>
      <img id="prompt" src="prompt.png">
      <div>${'<img class="tile" src="tile.png">'.repeat(9)}</div>
    </section>`;
  const prompt = document.querySelector("#prompt");
  prompt.getBoundingClientRect = () => rect(640, 86);
  document.querySelectorAll(".tile").forEach((tile) => {
    tile.getBoundingClientRect = () => rect(200, 200);
  });

  expect(isCaptchaPrompt(prompt)).toBe(true);
  expect(findCaptchaPrompts(document)).toEqual([prompt]);
});

it("finds a CAPTCHA prompt rendered as a CSS background", () => {
  document.body.innerHTML = `
    <div class="captcha-shell">
      <p>请选择所有符合描述的图片</p>
      <div id="prompt" style="background-image:url(prompt.png)"></div>
    </div>`;
  const prompt = document.querySelector("#prompt");
  prompt.getBoundingClientRect = () => rect(500, 70);

  expect(findCaptchaPrompts(document)).toContain(prompt);
});

it("does not label an ordinary wide product image or a generic dialog", () => {
  document.body.innerHTML = `
    <img id="product" src="product.png">
    <section role="dialog"><img id="dialog-banner" src="banner.png"></section>`;
  for (const image of document.querySelectorAll("img")) {
    image.getBoundingClientRect = () => rect(600, 80);
  }

  expect(isCaptchaPrompt(document.querySelector("#product"))).toBe(false);
  expect(isCaptchaPrompt(document.querySelector("#dialog-banner"))).toBe(false);
  expect(findCaptchaPrompts(document)).toEqual([]);
});
