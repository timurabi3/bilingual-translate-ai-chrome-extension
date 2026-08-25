// AITranslate/extension/src/adapters/onDevice.js
// Chrome built-in Translator API (on-device, no network, no key).
// The API is unavailable in worker contexts, so the real call happens in the
// offscreen document; this adapter is the service-worker-side proxy.
import { askOffscreen as defaultAsk } from "../background/offscreenClient.js";
import { MSG } from "../common/messages.js";

/** Dependency-injected so it is unit-testable without browser globals. */
export function createOnDeviceAdapter({ askOffscreen }) {
  return {
    id: "on-device",
    async translate(blocks, sourceLang, targetLang) {
      if (!blocks.length) return [];
      // Translator.availability()/create() require concrete BCP 47 codes.
      if (!sourceLang || sourceLang === "auto") {
        throw new Error(
          "On-device translation needs an explicit source language. Pick one in the popup, or switch provider."
        );
      }
      const res = await askOffscreen(MSG.OD_TRANSLATE, { blocks, sourceLang, targetLang });
      return res.translations;
    },
  };
}

export const onDeviceAdapter = createOnDeviceAdapter({ askOffscreen: defaultAsk });
