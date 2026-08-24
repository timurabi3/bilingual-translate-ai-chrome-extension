// Creates the offscreen document on demand and round-trips messages to it.
// Chrome-only: browser.offscreen does not exist in Safari.

const OFFSCREEN_URL = "offscreen/offscreen.html";
let creating = null; // de-dupes concurrent creation

export function offscreenSupported() {
  return typeof browser !== "undefined" && !!browser.offscreen;
}

async function hasDocument() {
  if (!browser.runtime.getContexts) return false;
  const contexts = await browser.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
  });
  return contexts.length > 0;
}

export async function ensureOffscreen() {
  if (!offscreenSupported()) throw new Error("on-device: offscreen documents unsupported");
  if (await hasDocument()) return;
  if (creating) return creating;
  creating = browser.offscreen
    .createDocument({
      url: OFFSCREEN_URL,
      reasons: ["WORKERS"],
      justification:
        "Runs the Chrome built-in Translator API, which is unavailable in extension service workers.",
    })
    .finally(() => {
      creating = null;
    });
  return creating;
}

export async function askOffscreen(type, payload) {
  await ensureOffscreen();
  const res = await browser.runtime.sendMessage({ type, payload });
  if (!res) throw new Error("on-device: no response from offscreen document");
  if (!res.ok) throw new Error(res.error || "on-device: unknown error");
  return res;
}
