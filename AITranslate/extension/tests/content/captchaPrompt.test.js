// @vitest-environment jsdom
import { expect, it } from "vitest";
import {
  captchaPromptLanguageHint,
  findCaptchaPrompts,
  isCaptchaPrompt,
  isCaptchaPromptCandidate,
} from "../../src/content/captchaPrompt.js";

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
  prompt.getBoundingClientRect = () => ({ ...rect(640, 86), top: 80, bottom: 166 });
  document.querySelectorAll(".tile").forEach((tile, index) => {
    const top = 180 + Math.floor(index / 3) * 200;
    tile.getBoundingClientRect = () => ({ left: 20, top, right: 220, bottom: top + 190, width: 200, height: 190 });
  });

  expect(isCaptchaPrompt(prompt)).toBe(true);
  expect(findCaptchaPrompts(document)).toEqual([prompt]);
});

it("finds a CAPTCHA prompt rendered as a CSS background", () => {
  document.body.innerHTML = `
    <div class="captcha-shell">
      <p>请选择所有符合描述的图片</p>
      <div id="prompt" style="background-image:url(prompt.png)"></div>
      ${'<div class="tile" style="background-image:url(tile.png)"></div>'.repeat(9)}
    </div>`;
  const prompt = document.querySelector("#prompt");
  prompt.getBoundingClientRect = () => ({ ...rect(500, 70), top: 80, bottom: 150 });
  document.querySelectorAll(".tile").forEach((tile, index) => {
    const top = 170 + Math.floor(index / 3) * 170;
    tile.getBoundingClientRect = () => ({ left: 20, top, right: 180, bottom: top + 160, width: 160, height: 160 });
  });

  expect(findCaptchaPrompts(document)).toContain(prompt);
});

it("uses the surrounding challenge when the prompt itself has a CAPTCHA marker", () => {
  document.body.innerHTML = `
    <section role="dialog">
      <p>请选择所有符合描述的图片</p>
      <canvas id="captcha-prompt"></canvas>
      <div>${'<canvas class="tile"></canvas>'.repeat(9)}</div>
    </section>`;
  const prompt = document.querySelector("#captcha-prompt");
  prompt.getBoundingClientRect = () => ({ ...rect(640, 86), top: 80, bottom: 166 });
  document.querySelectorAll(".tile").forEach((tile, index) => {
    const top = 180 + Math.floor(index / 3) * 200;
    tile.getBoundingClientRect = () => ({ left: 20, top, right: 220, bottom: top + 190, width: 200, height: 190 });
  });

  expect(isCaptchaPrompt(prompt)).toBe(true);
});

it("walks past a prompt-only CAPTCHA wrapper to the outer image grid", () => {
  document.body.innerHTML = `
    <section role="dialog">
      <p>Bitte wählen Sie alle Bilder aus, die der Beschreibung entsprechen</p>
      <div class="captcha-prompt-wrapper"><img id="prompt" src="prompt.png"></div>
      <div id="grid">${'<img class="tile" src="tile.png">'.repeat(9)}</div>
    </section>`;
  const prompt = document.querySelector("#prompt");
  prompt.getBoundingClientRect = () => ({ ...rect(640, 86), top: 80, bottom: 166 });
  document.querySelectorAll(".tile").forEach((tile, index) => {
    const top = 180 + Math.floor(index / 3) * 200;
    tile.getBoundingClientRect = () => ({
      left: 20,
      top,
      right: 220,
      bottom: top + 190,
      width: 200,
      height: 190,
    });
  });

  expect(isCaptchaPrompt(prompt)).toBe(true);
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

it("does not treat a generic challenge-named card as a CAPTCHA instruction", () => {
  document.body.innerHTML = `<div class="challenge-card"><img id="banner" src="banner.png"></div>`;
  const banner = document.querySelector("#banner");
  banner.getBoundingClientRect = () => rect(640, 86);

  expect(isCaptchaPromptCandidate(banner)).toBe(false);
  expect(isCaptchaPrompt(banner)).toBe(false);
});

it("does not treat an unrelated Chinese choice dialog as an image challenge", () => {
  document.body.innerHTML = `
    <section role="dialog">
      <p>请选择付款方式</p>
      <img id="banner" src="payment-banner.png">
    </section>`;
  const banner = document.querySelector("#banner");
  banner.getBoundingClientRect = () => rect(640, 86);

  expect(isCaptchaPromptCandidate(banner)).toBe(false);
});

it("infers Chinese only from challenge context rather than from CAPTCHA mode alone", () => {
  document.body.innerHTML = `
    <section role="dialog">
      <p>请选择所有符合描述的图片</p>
      <canvas id="prompt"></canvas>
    </section>`;
  const prompt = document.querySelector("#prompt");
  prompt.getBoundingClientRect = () => rect(640, 86);

  expect(isCaptchaPromptCandidate(prompt)).toBe(true);
  expect(captchaPromptLanguageHint(prompt)).toBe("zh-CN");
});

it("does not label a wide QR panel below the CAPTCHA image grid", () => {
  document.body.innerHTML = `
    <main>
      <section role="dialog">
        <p>Bitte wählen Sie alle Bilder aus, die der Beschreibung entsprechen</p>
        <canvas id="prompt"></canvas>
        <div id="grid">${'<img class="tile" src="tile.png">'.repeat(9)}</div>
      </section>
      <section id="qr-panel">
        <img id="qr" src="qr.png">
        <div id="qr-background" style="background-image:url(qr-help.png)"></div>
      </section>
    </main>`;
  const prompt = document.querySelector("#prompt");
  prompt.getBoundingClientRect = () => ({ ...rect(640, 86), top: 80, bottom: 166 });
  document.querySelectorAll(".tile").forEach((tile, index) => {
    const top = 180 + Math.floor(index / 3) * 200;
    tile.getBoundingClientRect = () => ({ left: 20, top, right: 220, bottom: top + 190, width: 200, height: 190 });
  });
  document.querySelector("#qr").getBoundingClientRect = () => ({
    left: 280,
    top: 1000,
    right: 390,
    bottom: 1110,
    width: 110,
    height: 110,
  });
  const qrBackground = document.querySelector("#qr-background");
  qrBackground.getBoundingClientRect = () => ({
    left: 410,
    top: 1000,
    right: 660,
    bottom: 1050,
    width: 250,
    height: 50,
  });

  expect(findCaptchaPrompts(document)).toEqual([prompt]);
});
