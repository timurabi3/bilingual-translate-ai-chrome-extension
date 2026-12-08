import { describe, expect, it, vi } from "vitest";
import {
  canSwapLanguages,
  defaultShortcutLabels,
  deferTask,
  loadPopupContext,
  resolveShortcutLabels,
} from "../../src/popup/popupInit.js";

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

  it("disallows swapping when source language is auto or empty", () => {
    expect(canSwapLanguages("auto")).toBe(false);
    expect(canSwapLanguages("")).toBe(false);
    expect(canSwapLanguages("zh-CN")).toBe(true);
  });

  it("resolves shortcut badges from commands API with platform fallbacks", async () => {
    expect(defaultShortcutLabels("MacIntel")).toEqual({
      "translate-page": "⌥A",
      "read-image-region": "⌥⇧A",
    });
    expect(defaultShortcutLabels("Win32")).toEqual({
      "translate-page": "Alt+A",
      "read-image-region": "Alt+Shift+A",
    });

    const custom = await resolveShortcutLabels(
      {
        getAll: async () => [
          { name: "translate-page", shortcut: "Ctrl+Shift+T" },
          { name: "read-image-region", shortcut: "" },
        ],
      },
      "Win32",
    );
    expect(custom).toEqual({
      "translate-page": "Ctrl+Shift+T",
      "read-image-region": "Alt+Shift+A",
    });

    const failing = await resolveShortcutLabels(
      { getAll: async () => { throw new Error("unsupported"); } },
      "MacIntel",
    );
    expect(failing).toEqual({
      "translate-page": "⌥A",
      "read-image-region": "⌥⇧A",
    });
  });
});
