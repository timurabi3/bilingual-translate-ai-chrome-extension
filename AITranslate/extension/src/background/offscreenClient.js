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
        "Runs local translation and OCR workers outside the extension service worker.",
    })
    .finally(() => {
      creating = null;
    });
  return creating;
}

export async function sendWhenOffscreenReady(
  sendMessage,
  message,
  {
    attempts = 50,
    delayMs = 100,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {}
) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await sendMessage(message);
    } catch (error) {
      lastError = error;
      if (!/receiving end does not exist/i.test(String(error?.message || error))) throw error;
      if (attempt + 1 < attempts) await sleep(delayMs);
    }
  }
  throw lastError;
}

export async function askOffscreen(type, payload) {
  await ensureOffscreen();
  const res = await sendWhenOffscreenReady(
    (message) => browser.runtime.sendMessage(message),
    { type, payload }
  );
  if (!res) throw new Error("on-device: no response from offscreen document");
  if (!res.ok) throw new Error(res.error || "on-device: unknown error");
  return res;
}
