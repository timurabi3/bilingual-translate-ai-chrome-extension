import { keylessAdapter } from "./keyless.js";
import { openaiCompatAdapter } from "./openaiCompat.js";
import { classicMtAdapter } from "./classicMt.js";
import { anthropicAdapter } from "./anthropic.js";
import { onDeviceAdapter } from "./onDevice.js";

const ADAPTERS = {
  "on-device": onDeviceAdapter,
  keyless: keylessAdapter,
  "openai-compat": openaiCompatAdapter,
  "classic-mt": classicMtAdapter,
  anthropic: anthropicAdapter,
};

export function getAdapter(id) {
  const a = ADAPTERS[id];
  if (!a) throw new Error(`Unknown adapter: ${id}`);
  return a;
}
