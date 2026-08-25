// AITranslate/extension/tests/adapters/onDevice.test.js
import { describe, it, expect, vi } from "vitest";
import { createOnDeviceAdapter } from "../../src/adapters/onDevice.js";

describe("on-device adapter", () => {
  it("forwards blocks to the offscreen document and returns translations", async () => {
    const ask = vi.fn().mockResolvedValue({ ok: true, translations: ["Hallo", "Welt"] });
    const adapter = createOnDeviceAdapter({ askOffscreen: ask });
    const out = await adapter.translate(["Hello", "World"], "en", "de");
    expect(out).toEqual(["Hallo", "Welt"]);
    expect(ask).toHaveBeenCalledWith("OD_TRANSLATE", {
      blocks: ["Hello", "World"],
      sourceLang: "en",
      targetLang: "de",
    });
  });

  it("rejects 'auto' source because the Translator API needs a concrete language", async () => {
    const ask = vi.fn();
    const adapter = createOnDeviceAdapter({ askOffscreen: ask });
    await expect(adapter.translate(["Hi"], "auto", "de")).rejects.toThrow(/source language/i);
    expect(ask).not.toHaveBeenCalled();
  });

  it("surfaces offscreen errors verbatim", async () => {
    const ask = vi.fn().mockRejectedValue(new Error("on-device: Translator API unavailable"));
    const adapter = createOnDeviceAdapter({ askOffscreen: ask });
    await expect(adapter.translate(["Hi"], "en", "de")).rejects.toThrow(/unavailable/);
  });

  it("returns an empty array without calling offscreen when given no blocks", async () => {
    const ask = vi.fn();
    const adapter = createOnDeviceAdapter({ askOffscreen: ask });
    expect(await adapter.translate([], "en", "de")).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
  });
});
