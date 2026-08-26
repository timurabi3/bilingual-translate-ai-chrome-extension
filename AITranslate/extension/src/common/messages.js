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
  // On-device Translator API (Chrome only, runs in the offscreen document).
  OD_TRANSLATE: "OD_TRANSLATE", // {blocks, sourceLang, targetLang} -> {ok, translations}
  OD_AVAILABILITY: "OD_AVAILABILITY", // {sourceLang, targetLang} -> {ok, state}
};
