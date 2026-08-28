import { describe, expect, it, vi } from "vitest";
import { aggregateCoverage, resolveTopFrameRect, sendToAllFrames } from "../../src/background/frameMessaging.js";

describe("sendToAllFrames", () => {
  it("delivers the message to every frame id", async () => {
    const getAllFrames = vi.fn(async () => [{ frameId: 0 }, { frameId: 1 }, { frameId: 2 }]);
    const sendMessage = vi.fn(async (tabId, message, { frameId }) => ({ ok: true, frameId }));

    const results = await sendToAllFrames(7, { type: "TRANSLATE" }, { getAllFrames, sendMessage });

    expect(sendMessage).toHaveBeenCalledTimes(3);
    expect(sendMessage.mock.calls.map(([, , options]) => options.frameId)).toEqual([0, 1, 2]);
    expect(sendMessage.mock.calls.every(([tabId]) => tabId === 7)).toBe(true);
    expect(results.every((result) => result.ok)).toBe(true);
  });

  it("records a frame without the content script without failing the others", async () => {
    const getAllFrames = vi.fn(async () => [{ frameId: 0 }, { frameId: 1 }, { frameId: 2 }]);
    const sendMessage = vi.fn(async (tabId, message, { frameId }) => {
      if (frameId === 1) throw new Error("Could not establish connection");
      return { ok: true, frameId };
    });

    const results = await sendToAllFrames(7, { type: "TRANSLATE" }, { getAllFrames, sendMessage });

    expect(results).toHaveLength(3);
    expect(results.filter((result) => result.ok)).toHaveLength(2);
    const failed = results.find((result) => !result.ok);
    expect(failed.frameId).toBe(1);
    expect(failed.error).toContain("Could not establish connection");
  });
});

it("maps a nested frame-local rectangle into top-viewport coordinates", async () => {
  const getFrame = vi.fn(async ({ frameId }) =>
    frameId === 7
      ? { frameId: 7, parentFrameId: 3, url: "https://captcha.example/challenge" }
      : { frameId: 3, parentFrameId: 0, url: "https://embed.example/container" }
  );
  const getChildFrameRect = vi.fn(async ({ childFrameUrl }) =>
    childFrameUrl.includes("captcha")
      ? { x: 100, y: 200, scaleX: 0.5, scaleY: 0.5 }
      : { x: 20, y: 30, scaleX: 2, scaleY: 2 }
  );

  const result = await resolveTopFrameRect(
    { tabId: 41, frameId: 7, rect: { x: 10, y: 20, width: 640, height: 86 } },
    { getFrame, getChildFrameRect }
  );

  expect(result).toEqual({ x: 230, y: 450, width: 640, height: 86 });
});

describe("aggregateCoverage", () => {
  it("sums counters, reasons, and the most recent records across frames", () => {
    const totals = aggregateCoverage([
      {
        frameId: 0,
        ok: true,
        response: {
          ok: true,
          coverage: {
            eligible: 10,
            queued: 2,
            translated: 8,
            injected: 8,
            failed: 1,
            unsupported: 0,
            byReason: { "image-text": 3 },
            recent: [{ id: "a", timestamp: 100 }],
          },
        },
      },
      {
        frameId: 1,
        ok: true,
        response: {
          ok: true,
          coverage: {
            eligible: 5,
            queued: 0,
            translated: 5,
            injected: 5,
            failed: 0,
            unsupported: 2,
            byReason: { "image-text": 1, "closed-shadow-root": 4 },
            recent: [{ id: "b", timestamp: 300 }],
          },
        },
      },
    ]);

    expect(totals.eligible).toBe(15);
    expect(totals.translated).toBe(13);
    expect(totals.injected).toBe(13);
    expect(totals.failed).toBe(1);
    expect(totals.unsupported).toBe(2);
    expect(totals.byReason).toEqual({ "image-text": 4, "closed-shadow-root": 4 });
    expect(totals.recent.map((record) => record.id)).toEqual(["b", "a"]);
    expect(totals.recent[0].frameId).toBe(1);
  });

  it("counts an unreachable frame as unsupported rather than translated", () => {
    const totals = aggregateCoverage([
      {
        frameId: 0,
        ok: true,
        response: {
          ok: true,
          coverage: { eligible: 4, queued: 0, translated: 4, injected: 4, failed: 0, unsupported: 0 },
        },
      },
      { frameId: 1, ok: false, error: "Could not establish connection" },
    ]);

    expect(totals.injected).toBe(4);
    expect(totals.unsupported).toBe(1);
    expect(totals.byReason["unreachable-frame"]).toBe(1);
  });
});

it("sums graphics counters across frames without touching DOM eligibility", () => {
  const frame = (frameId, coverage) => ({ frameId, ok: true, response: { ok: true, coverage } });
  const totals = aggregateCoverage([
    frame(0, {
      eligible: 10,
      injected: 9,
      graphicsEligible: 4,
      graphicsControls: 4,
      ocrAttempted: 2,
      ocrSucceeded: 1,
    }),
    frame(1, {
      eligible: 5,
      injected: 5,
      graphicsEligible: 3,
      graphicsControls: 2,
      ocrAttempted: 1,
      ocrSucceeded: 1,
    }),
  ]);
  expect(totals.eligible).toBe(15);
  expect(totals.injected).toBe(14);
  expect(totals.graphicsEligible).toBe(7);
  expect(totals.graphicsControls).toBe(6);
  expect(totals.ocrAttempted).toBe(3);
  expect(totals.ocrSucceeded).toBe(2);
});
