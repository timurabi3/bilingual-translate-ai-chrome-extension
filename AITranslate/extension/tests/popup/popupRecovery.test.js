// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const html = readFileSync(resolve("src/popup/popup.html"), "utf8");
const byId = (id) => document.getElementById(id);
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function openPopup({ tab = "https://news.example.org", failLoad = false, save } = {}) {
  vi.resetModules();
  document.documentElement.innerHTML = html;
  const settings = {
    sourceLang: "en", targetLang: "de", displayMode: "translation",
    defaultProviderId: "local", providers: [{ id: "local", name: "Local", enabled: true }],
    autoTranslateDomains: ["example.org"],
  };
  const pageAction = vi.fn(async () => ({ ok: false }));
  const openOptionsPage = vi.fn(async () => {});
  vi.stubGlobal("browser", {
    i18n: { getMessage: () => "" },
    runtime: {
      getManifest: () => ({ version: "fixture" }),
      openOptionsPage,
      sendMessage: async (msg) => {
        if (msg.type === "GET_SETTINGS") {
          if (failLoad) throw new Error("storage offline");
          return { ok: true, settings };
        }
        if (msg.type === "COVERAGE_TAB_GET") return { ok: true };
        if (msg.type === "SAVE_SETTINGS") return save(msg.payload);
        return pageAction();
      },
    },
    tabs: {
      query: async () => {
        if (tab === null) throw new Error("permission denied");
        return [{ id: 8, url: tab }];
      },
      sendMessage: pageAction,
    },
  });
  await import("../../src/popup/popup.js");
  await tick();
  return { pageAction, openOptionsPage };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("popup recovery", () => {
  it.each([null, "chrome://settings/"])("keeps settings reachable without a regular website (%s)", async (tab) => {
    const { openOptionsPage } = await openPopup({ tab });
    expect(byId("source").value).toBe("en");
    expect(byId("auto-site").disabled).toBe(true);
    byId("open-settings").click();
    expect(openOptionsPage).toHaveBeenCalledOnce();
  });

  it("explains a failed load and keeps the settings link usable", async () => {
    const { openOptionsPage } = await openPopup({ failLoad: true });
    expect(byId("status").hidden).toBe(false);
    expect(byId("translate").disabled).toBe(true);
    expect(byId("target").value).toBe("");
    byId("open-settings").click();
    expect(openOptionsPage).toHaveBeenCalledOnce();
  });

  it.each(["false", "reject"])("recovers from a %s response without dispatching a failed save", async (failure) => {
    const save = vi.fn(async () => {
      if (failure === "reject") throw new Error("write failed");
      return { ok: false };
    });
    const { pageAction } = await openPopup({ save });
    byId("auto-site").click();
    await tick();
    expect(byId("auto-site").checked).toBe(true);
    expect(byId("status").hidden).toBe(false);
    document.querySelector('[data-mode="original"]').click();
    await tick();
    expect(document.querySelector(".modes .active").dataset.mode).toBe("translation");
    byId("translate").click();
    await tick();
    byId("read-region").click();
    await tick();
    expect(pageAction).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(4);
  });

  it("prevents duplicate submissions until the settings write completes", async () => {
    let finish;
    const save = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    await openPopup({ save });
    byId("translate").click();
    byId("translate").click();
    const calls = save.mock.calls.length;
    finish({ ok: false });
    await tick();
    expect(calls).toBe(1);
    expect(byId("translate").disabled).toBe(false);
    expect(byId("status").hidden).toBe(false);
  });
});

describe("site approval", () => {
  it("shows and saves the same individual site on shared hosting", async () => {
    const save = vi.fn(async settings => ({ ok: true, settings }));
    await openPopup({ tab: "https://shop.alice.github.io/cart", save });
    expect(byId("auto-row").textContent).toContain("alice.github.io");
    byId("auto-site").click();
    await tick();
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][0].autoTranslateDomains).toEqual(["example.org", "alice.github.io"]);
  });

  it("does not offer broad approval for the hosting suffix itself", async () => {
    const save = vi.fn();
    await openPopup({ tab: "https://github.io/", save });
    expect(byId("auto-site").disabled).toBe(true);
    expect(byId("translate").disabled).toBe(false);
    byId("auto-site").click();
    expect(save).not.toHaveBeenCalled();
  });
});
