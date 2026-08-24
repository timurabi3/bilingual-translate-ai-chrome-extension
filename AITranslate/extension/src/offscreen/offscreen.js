// Hosts the Chrome built-in Translator API. The extension service worker cannot
// call it (worker contexts are excluded), so all on-device translation is
// delegated here and answered over runtime messaging.
import { MSG } from "../common/messages.js";

const translators = new Map(); // `${src}|${tgt}` -> Translator

function supported() {
  return "Translator" in self;
}

async function getTranslator(sourceLanguage, targetLanguage) {
  const key = `${sourceLanguage}|${targetLanguage}`;
  const cached = translators.get(key);
  if (cached) return cached;
  const t = await Translator.create({ sourceLanguage, targetLanguage });
  translators.set(key, t);
  return t;
}

async function handleAvailability(payload) {
  if (!supported()) return { ok: true, state: "unsupported" };
  try {
    const state = await Translator.availability({
      sourceLanguage: payload.sourceLang,
      targetLanguage: payload.targetLang,
    });
    return { ok: true, state };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

async function handleTranslate(payload) {
  if (!supported()) {
    return { ok: false, error: "on-device: Translator API unavailable in this browser" };
  }
  try {
    const { blocks, sourceLang, targetLang } = payload;
    const t = await getTranslator(sourceLang, targetLang);
    const translations = [];
    for (const b of blocks) translations.push(await t.translate(b));
    return { ok: true, translations };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

// The registered listener must be synchronous. `runtime.onMessage` treats a
// returned Promise as "I will respond to this" — an async function always
// returns a Promise, even on the branch that means to decline a message. The
// service worker's own listener also receives every message sent from this
// document (`runtime.sendMessage` delivers to every listener in the
// extension), so declining a message this document doesn't own has to be a
// plain, synchronous `undefined`. Otherwise this document's real answer can
// race the worker answering its own message with `undefined`. Only delegate
// to an async helper (and thus return a Promise) for the message types this
// document actually owns. See worker.js for the mirror-image rule.
browser.runtime.onMessage.addListener((msg) => {
  if (msg?.type === MSG.OD_AVAILABILITY) return handleAvailability(msg.payload);
  if (msg?.type === MSG.OD_TRANSLATE) return handleTranslate(msg.payload);
  return undefined; // not ours
});
