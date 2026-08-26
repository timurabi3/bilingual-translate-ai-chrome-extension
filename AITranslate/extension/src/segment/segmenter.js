import { collectTranslationUnits } from "./translationUnits.js";

// Temporary compatibility facade for the existing element-based scheduler.
// Task 9 consumes the `unit` itself and removes this adapter. Keeping the
// anchor alongside the exact text node avoids a behavioural break meanwhile.
export function collectBlocks(rootEl) {
  return collectTranslationUnits(rootEl).map((unit) => ({
    el: unit.anchor,
    text: unit.text,
    unit,
  }));
}
