import { describe, it, expect } from "vitest";
import { getAdapter } from "../../src/adapters/registry.js";
import { PRESETS } from "../../src/presets.js";

describe("registry", () => {
  it("resolves each adapter id to an object with translate()", () => {
    for (const id of ["keyless", "openai-compat", "classic-mt", "anthropic", "gemini"]) {
      const a = getAdapter(id);
      expect(typeof a.translate).toBe("function");
    }
  });

  it("throws on unknown adapter id", () => {
    expect(() => getAdapter("nope")).toThrow(/unknown adapter/i);
  });

  it("resolves the on-device adapter", () => {
    expect(getAdapter("on-device").id).toBe("on-device");
  });
});

describe("presets", () => {
  it("every preset references a valid adapter id", () => {
    for (const p of PRESETS) {
      expect(() => getAdapter(p.adapter)).not.toThrow();
      expect(p.name).toBeTruthy();
    }
  });

  it("includes the keyless default and common providers", () => {
    const ids = PRESETS.map((p) => p.id);
    expect(ids).toContain("keyless");
    expect(ids).toContain("openai");
    expect(ids).toContain("deepseek");
    expect(ids).toContain("deepl");
    expect(ids).toContain("anthropic");
    expect(ids).toContain("gemini");
  });

  it("includes every missing OpenAI-compatible family from project 44", () => {
    const byId = Object.fromEntries(PRESETS.map((preset) => [preset.id, preset]));
    expect(Object.keys(byId)).toEqual(expect.arrayContaining([
      "openrouter", "openai", "anthropic", "kimi", "minimax", "glm",
      "deepseek", "custom-openai",
    ]));
    expect(byId.kimi.omitTemperature).toBe(true);
    expect(byId.minimax.requestExtras).toEqual({ thinking: { type: "disabled" } });
    expect(byId.glm.requestExtras).toEqual({ thinking: { type: "disabled" } });
    expect(byId["custom-openai"].requiresKey).toBe(false);
  });

  it("connects the Gemini preset to the Gemini adapter", () => {
    expect(PRESETS.find((item) => item.id === "gemini").adapter).toBe("gemini");
  });
});
