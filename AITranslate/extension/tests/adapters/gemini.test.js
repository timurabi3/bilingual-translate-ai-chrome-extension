import { afterEach, describe, expect, it, vi } from "vitest";
import { geminiAdapter } from "../../src/adapters/gemini.js";

afterEach(() => vi.restoreAllMocks());

const config = {
  apiUrl: "https://generativelanguage.googleapis.com/v1beta",
  apiKey: "test-key",
  model: "gemini-3.5-flash",
};

function response(text) {
  return {
    ok: true,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
  };
}

describe("gemini adapter", () => {
  it("uses Gemini's native URL, header, and message shape", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response("1. Hallo\n2. Welt"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(geminiAdapter.translate(["Hello", "World"], "en", "de", config))
      .resolves.toEqual(["Hallo", "Welt"]);

    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent",
    );
    expect(fetchMock.mock.calls[0][1].headers["x-goog-api-key"]).toBe("test-key");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.systemInstruction.parts[0].text).toMatch(/translation engine/i);
    expect(body.contents[0]).toMatchObject({ role: "user" });
  });

  it("falls back per block when Gemini returns the wrong count", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response("1. Hallo"))
      .mockResolvedValueOnce(response("Hallo"))
      .mockResolvedValueOnce(response("Welt"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(geminiAdapter.translate(["Hello", "World"], "en", "de", config))
      .resolves.toEqual(["Hallo", "Welt"]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("labels HTTP failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 429 }));
    await expect(geminiAdapter.translate(["x"], "en", "de", config)).rejects.toThrow(/gemini: HTTP 429/);
  });

  it("rejects successful responses with no candidate or translation text", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ candidates: [] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          promptFeedback: { blockReason: "SAFETY" },
          candidates: [{ finishReason: "SAFETY" }],
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    await expect(geminiAdapter.translate(["x"], "en", "de", config))
      .rejects.toThrow(/gemini: response contained no translation text/);
    await expect(geminiAdapter.translate(["x"], "en", "de", config))
      .rejects.toThrow(/gemini: response contained no translation text/);
  });

  it("labels timeouts", async () => {
    const timeout = new Error("request timed out");
    timeout.name = "TimeoutError";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(timeout));

    await expect(geminiAdapter.translate(["x"], "en", "de", config))
      .rejects.toThrow("gemini: timed out after 30s");
  });
});
