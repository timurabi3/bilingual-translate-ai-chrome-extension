export const MSG = {
  TRANSLATE_BLOCKS: "TRANSLATE_BLOCKS", // content -> background: {blocks, sourceLang, targetLang, providerId}
  TRANSLATE_UNITS: "TRANSLATE_UNITS", // content -> background: {units, sourceLang, targetLang, providerId}
  TRANSLATE_RESULT: "TRANSLATE_RESULT",
  GET_SETTINGS: "GET_SETTINGS",
  SAVE_SETTINGS: "SAVE_SETTINGS",
  TEST_PROVIDER: "TEST_PROVIDER", // settings -> background: {provider}
  TRIGGER_TRANSLATE: "TRIGGER_TRANSLATE", // popup -> content
  SET_DISPLAY_MODE: "SET_DISPLAY_MODE",
  COVERAGE_GET: "COVERAGE_GET", // popup/devtools -> content
  COVERAGE_RESET: "COVERAGE_RESET", // popup/devtools -> content
  COVERAGE_RETRY_FAILED: "COVERAGE_RETRY_FAILED", // popup/devtools -> content
  // Tab-level fan-out. The popup addresses a whole tab and the worker relays to
  // every frame: a frameless sendMessage only ever reaches the top document, so
  // iframe content would silently stay untranslated.
  TRANSLATE_TAB: "TRANSLATE_TAB", // popup -> background: {tabId, ...payload}
  SET_TAB_DISPLAY_MODE: "SET_TAB_DISPLAY_MODE", // popup -> background: {tabId, mode}
  COVERAGE_TAB_GET: "COVERAGE_TAB_GET", // popup -> background: {tabId}
  // Image/canvas OCR. Text baked into a picture is unreachable by any DOM work,
  // so it is recognized locally and then translated like any other text.
  OCR_RECOGNIZE: "OCR_RECOGNIZE", // content -> background: {source, sourceLang, targetLang}
  START_REGION_OCR: "START_REGION_OCR", // popup/command -> top content frame: select visible pixels
  FRAME_ELEMENT_RECT: "FRAME_ELEMENT_RECT", // background -> parent content frame: {childFrameUrl}
  // On-device Translator API (Chrome only, runs in the offscreen document).
  OD_TRANSLATE: "OD_TRANSLATE", // {blocks, sourceLang, targetLang} -> {ok, translations}
  OD_AVAILABILITY: "OD_AVAILABILITY", // {sourceLang, targetLang} -> {ok, state}
  OD_OCR_RECOGNIZE: "OD_OCR_RECOGNIZE", // {image, language, crop} -> {ok, blocks, imageWidth, imageHeight}
};
