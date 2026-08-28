// @vitest-environment jsdom
import { expect, it } from "vitest";
import { findChildFrameRect } from "../../src/content/frameGeometry.js";

it("returns the child viewport origin and CSS transform scale for the matching iframe", () => {
  document.body.innerHTML = `
    <iframe id="other" src="https://example.test/other"></iframe>
    <iframe id="captcha" src="https://captcha.example/challenge"></iframe>`;
  const frame = document.querySelector("#captcha");
  frame.getBoundingClientRect = () => ({ left: 100, top: 200, right: 750, bottom: 530, width: 650, height: 330 });
  Object.defineProperties(frame, {
    offsetWidth: { value: 1300 },
    offsetHeight: { value: 660 },
    clientLeft: { value: 4 },
    clientTop: { value: 6 },
  });

  expect(findChildFrameRect(document, "https://captcha.example/challenge")).toEqual({
    x: 102,
    y: 203,
    scaleX: 0.5,
    scaleY: 0.5,
  });
});
