import { describe, expect, it, vi } from "vitest";
import { loadPopupContext, deferTask } from "../../src/popup/popupInit.js";

describe("popup bootstrap", () => {
  it("starts settings and active-tab reads concurrently", async () => {
    const events = [];
    let releaseSettings;
    const settings = vi.fn(() => {
      events.push("settings:start");
      return new Promise((resolve) => { releaseSettings = () => resolve({ targetLang: "de" }); });
    });
    const tab = vi.fn(async () => {
      events.push("tab:start");
      return { id: 7, url: "https://www.taobao.com/" };
    });

    const pending = loadPopupContext({ getSettings: settings, activeTab: tab });
    await Promise.resolve();
    expect(events).toEqual(["settings:start", "tab:start"]);
    releaseSettings();
    await expect(pending).resolves.toEqual({
      settings: { targetLang: "de" },
      tab: { id: 7, url: "https://www.taobao.com/" },
    });
  });

  it("runs deferred work without rejecting popup initialization", async () => {
    const onError = vi.fn();
    deferTask(async () => { throw new Error("capability probe failed"); }, onError);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onError).toHaveBeenCalledWith(expect.any(Error));
  });
});
