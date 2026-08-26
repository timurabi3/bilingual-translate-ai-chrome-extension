import { describe, expect, it, vi } from "vitest";
import { translateWithIsolation } from "../../src/background/resilientTranslate.js";

describe("translateWithIsolation", () => {
  it("isolates one bad item without losing successful neighbors", async () => {
    const call = vi.fn(async (texts) => {
      if (texts.includes("bad")) throw new Error("HTTP 400");
      return texts.map((text) => `${text}:de`);
    });

    await expect(translateWithIsolation(["one", "bad", "two"], call, { delays: [] }))
      .resolves.toEqual([
        { ok: true, text: "one:de" },
        { ok: false, error: "HTTP 400" },
        { ok: true, text: "two:de" },
      ]);
  });

  it("retries a transient batch before splitting", async () => {
    const call = vi.fn()
      .mockRejectedValueOnce(new Error("HTTP 429"))
      .mockResolvedValueOnce(["ok"]);

    await expect(translateWithIsolation(["x"], call, { delays: [0] }))
      .resolves.toEqual([{ ok: true, text: "ok" }]);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("retries standard browser Failed to fetch errors only up to the configured bound", async () => {
    const call = vi.fn().mockRejectedValue(new Error("Failed to fetch"));

    await expect(translateWithIsolation(["x"], call, { delays: [0, 0] }))
      .resolves.toEqual([{ ok: false, error: "Failed to fetch" }]);
    expect(call).toHaveBeenCalledTimes(3);
  });

  it("keeps retrying the existing fetch failed error form", async () => {
    const call = vi.fn()
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockResolvedValueOnce(["ok"]);

    await expect(translateWithIsolation(["x"], call, { delays: [0] }))
      .resolves.toEqual([{ ok: true, text: "ok" }]);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("splits malformed batch responses until every unit is accounted for", async () => {
    const call = vi.fn(async (texts) => texts.length === 1 ? ["ok"] : ["wrong-count"]);

    await expect(translateWithIsolation(["one", "two"], call, { delays: [] }))
      .resolves.toEqual([{ ok: true, text: "ok" }, { ok: true, text: "ok" }]);
  });
});
