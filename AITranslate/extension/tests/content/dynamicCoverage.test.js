// @vitest-environment jsdom
import { afterAll, beforeAll, expect, it } from "vitest";
import { MSG } from "../../src/common/messages.js";

let onMessage;
let translationRequests = 0;

beforeAll(async () => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.browser = {
    runtime: {
      onMessage: {
        addListener(listener) {
          onMessage = listener;
        },
      },
      async sendMessage(message) {
        if (message.type === MSG.GET_SETTINGS) return { settings: {} };
        if (message.type === MSG.TRANSLATE_UNITS) {
          translationRequests += 1;
          return {
            ok: true,
            results: message.payload.units.map((unit) => ({
              id: unit.id,
              ok: true,
              text: `translated:${unit.text}`,
              providerId: "fixture",
            })),
          };
        }
        throw new Error(`unexpected message: ${message.type}`);
      },
    },
  };
  await import("../../src/content/content.js");
});

const settleMutations = () => new Promise((resolve) => setTimeout(resolve, 250));

afterAll(async () => {
  // Let the content script consume cleanup mutations while jsdom's window
  // globals still exist; otherwise jsdom can deliver them during teardown.
  document.documentElement.innerHTML = "<head></head><body></body>";
  await settleMutations();
});

async function translatePage() {
  await onMessage({
    type: MSG.TRIGGER_TRANSLATE,
    payload: { sourceLang: "zh-CN", targetLang: "de", providerId: "fixture" },
  });
}

async function coverage() {
  return (await onMessage({ type: MSG.COVERAGE_GET })).coverage;
}

it("retires a translated unit after the page removes it from the DOM", async () => {
  document.body.innerHTML = `<p id="dynamic">动态商品</p>`;
  await translatePage();

  expect(await coverage()).toMatchObject({ eligible: 1, translated: 1, injected: 1 });
  document.querySelector("#dynamic").remove();

  // This is the live Task 15 mismatch in miniature: the old implementation's
  // current snapshot keeps counting the no-longer-current translated unit.
  await settleMutations();
  expect(await coverage()).toMatchObject({
    eligible: 0,
    queued: 0,
    translated: 0,
    injected: 0,
    failed: 0,
  });
});

it("deactivates a translated unit hidden by an ancestor class and reuses it on reveal", async () => {
  document.head.innerHTML = `<style>.collapsed { display: none; }</style>`;
  document.body.innerHTML = `<section id="carousel"><span>轮播标签</span></section>`;
  await translatePage();
  const requestsAfterInitialTranslation = translationRequests;

  expect(await coverage()).toMatchObject({ eligible: 1, translated: 1, injected: 1 });
  document.querySelector("#carousel").classList.add("collapsed");
  await settleMutations();
  expect(await coverage()).toMatchObject({
    eligible: 0,
    queued: 0,
    translated: 0,
    injected: 0,
    failed: 0,
  });

  document.querySelector("#carousel").classList.remove("collapsed");
  await settleMutations();
  expect(await coverage()).toMatchObject({ eligible: 1, translated: 1, injected: 1, failed: 0 });
  expect(translationRequests).toBe(requestsAfterInitialTranslation);
});

it("applies the same current visibility semantics to text and attributes in an open shadow root", async () => {
  document.head.innerHTML = `<style>.collapsed { visibility: hidden; }</style>`;
  document.body.innerHTML = `<div id="host"></div>`;
  const host = document.querySelector("#host");
  host.attachShadow({ mode: "open" }).innerHTML = `<button aria-label="影子操作">影子文本</button>`;

  await translatePage();
  await settleMutations();
  const requestsAfterInitialTranslation = translationRequests;
  expect(await coverage()).toMatchObject({ eligible: 2, translated: 2, injected: 2 });

  host.classList.add("collapsed");
  await settleMutations();
  expect(await coverage()).toMatchObject({
    eligible: 0,
    queued: 0,
    translated: 0,
    injected: 0,
    failed: 0,
  });

  host.classList.remove("collapsed");
  await settleMutations();
  expect(await coverage()).toMatchObject({ eligible: 2, translated: 2, injected: 2, failed: 0 });
  expect(translationRequests).toBe(requestsAfterInitialTranslation);
});
