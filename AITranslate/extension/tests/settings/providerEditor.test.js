// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

let sendMessage;
const provider = { name: "Fixture", id: "p1", adapter: "openai-compat", enabled: true };

beforeEach(async () => {
  vi.resetModules();
  document.documentElement.innerHTML = readFileSync("src/settings/settings.html", "utf8");
  sendMessage = vi.fn(async ({ payload }) => ({
    ok: true, settings: payload || { providers: [{ ...provider }], defaultProviderId: provider.id },
  }));
  vi.stubGlobal("browser", { runtime: { sendMessage }, i18n: { getMessage: () => "" } });
  await import("../../src/settings/settings.js");
  await vi.waitFor(() => expect(document.querySelector("#provider-list li")).toBeTruthy());
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("provider settings", () => {
  it("uses a native button and moves focus to the selected editor", () => {
    const name = document.querySelector("#provider-list .name");
    expect(name.tagName).toBe("BUTTON");
    name.click();
    expect(document.activeElement.id).toBe("detail");
    expect(document.querySelector("#detail input").value).toBe("Fixture");
    expect(document.querySelector("#provider-list .name").getAttribute("aria-pressed")).toBe("true");
  });

  it("opens the new provider for editing, including custom providers", async () => {
    await document.querySelector("#add-custom").onclick();
    expect(document.activeElement.id).toBe("detail");
    expect(document.querySelector("#detail input").value).toBe("Custom service");
  });

  it("exposes the native file chooser to keyboard users", () => {
    expect(document.querySelector("#import-config").hidden).toBe(false);
    expect(document.querySelector("#import-config").labels.length).toBe(1);
    expect(document.querySelector("nav a").hash).toBe("#providers");
  });

  it("recovers after a failed save without dropping later edits", async () => {
    sendMessage.mockRejectedValueOnce(new Error("storage unavailable"));
    await document.querySelector("#add-custom").onclick();
    const status = document.querySelector("#save-status");
    expect(status.hidden).toBe(false);
    await document.querySelector("#retry-save").onclick();
    expect(status.hidden).toBe(true);
    expect(sendMessage.mock.calls.at(-1)[0].payload.providers.at(-1).name).toBe("Custom service");
  });

  it("keeps the previous provider when a configuration import cannot be saved", async () => {
    const file = { text: async () => JSON.stringify({ providers: [{ ...provider, name: "Replacement" }] }) };
    const target = { files: [file], value: "temporary" };
    sendMessage.mockRejectedValueOnce(new Error("storage unavailable"));
    await document.querySelector("#import-config").onchange({ target });
    expect(document.querySelector("#import-status").textContent).toContain("Import failed");
    expect(document.querySelector("#provider-list .name").textContent).toBe("Fixture");
    await document.querySelector("#add-custom").onclick();
    expect(sendMessage.mock.calls.at(-1)[0].payload.providers[0].name).toBe("Fixture");
    expect(target.value).toBe("");
  });
});
