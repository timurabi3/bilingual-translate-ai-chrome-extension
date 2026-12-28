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

describe("configuration backups", () => {
  async function restore(data) {
    const file = { text: async () => typeof data === "string" ? data : JSON.stringify(data) };
    const target = { files: [file], value: "temporary" };
    await document.querySelector("#import-config").onchange({ target });
    expect(target.value).toBe("");
    return document.querySelector("#import-status");
  }

  it("restores selected coverage options and keeps them when an older file omits them", async () => {
    const options = { translateAttributes: ["title"], translateSvgText: false };
    const status = await restore({ providers: [provider], ...options });
    expect(status.classList.contains("ok")).toBe(true);
    expect(sendMessage.mock.calls.at(-1)[0].payload).toMatchObject(options);
    const boxes = [...document.querySelectorAll("#coverage-list input")];
    expect(boxes.map((box) => box.checked)).toEqual([false, true, false, false, false]);
    await restore({ providers: [provider] });
    expect(sendMessage.mock.calls.at(-1)[0].payload).toMatchObject(options);
  });

  it("excludes keys unless the user opts in to one export", async () => {
    const sample = { ...provider, apiKey: "fixture" };
    await restore({ providers: [sample] });
    const data = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    vi.stubGlobal("URL", {
      createObjectURL(blob) { data.push(blob); return "blob:local"; },
      revokeObjectURL() {},
    });
    try {
      const checkbox = document.querySelector("#export-keys");
      const button = document.querySelector("#export-config");
      expect(checkbox.checked).toBe(false);
      button.click();
      checkbox.checked = true;
      button.click();
      expect(checkbox.checked).toBe(false);
      button.click();
      const decode = (blob) => new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(JSON.parse(reader.result).providers[0].apiKey);
        reader.readAsText(blob);
      });
      expect(await Promise.all(data.map(decode))).toEqual(["", "fixture", ""]);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("chooses a matching provider for backups saved without a default", async () => {
    await restore({ providers: [{ ...provider, id: "p2" }] });
    expect(sendMessage.mock.calls.at(-1)[0].payload.defaultProviderId).toBe("p2");
  });

  it("keeps local keys until the user approves an import that removes or replaces them", async () => {
    const original = { ...provider, apiUrl: "https://one.invalid/v1", apiKey: "fixture" };
    await restore({ providers: [original] });
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    const saved = sendMessage.mock.calls.length;
    for (const replacement of [
      { ...original, apiKey: "" },
      { ...original, apiKey: "replacement" },
      { ...original, apiUrl: "https://two.invalid/v1" },
      { ...provider, id: "another" },
    ]) {
      const status = await restore({ providers: [replacement] });
      expect(status.textContent).toContain("cancelled");
      expect(sendMessage.mock.calls).toHaveLength(saved);
    }
    expect(confirm).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(confirm.mock.calls)).not.toContain("fixture");
    await restore({ providers: [{ ...original, name: "Renamed" }] });
    expect(confirm).toHaveBeenCalledTimes(4);
    confirm.mockReturnValue(true);
    await restore({ providers: [{ ...original, apiKey: "" }] });
    expect(confirm).toHaveBeenCalledTimes(5);
    expect(sendMessage.mock.calls.at(-1)[0].payload.providers[0].apiKey).toBe("");
  });

  it("keeps editing available after a read failure without showing the private filename", async () => {
    const target = { files: [{ text: () => Promise.reject(new Error("sample-private-name.json")) }], value: "temporary" };
    await document.querySelector("#import-config").onchange({ target });
    expect(target.value).toBe("");
    expect(document.querySelector("#import-status").textContent).not.toContain("sample-private-name");
    expect(document.querySelector("main").hasAttribute("inert")).toBe(false);
  });

  it.each([
    { providers: [provider, provider] },
    { providers: [{ ...provider, apiKey: 123 }] },
    { providers: [{ ...provider, model: [] }] },
    { providers: [{ ...provider, apiUrl: false }] },
    { providers: [{ ...provider, enabled: "yes" }] },
    { providers: [{ ...provider, adapter: "unknown" }] },
    { defaultProviderId: "missing" },
    { displayMode: "unsupported" },
    { targetLang: 4 },
    { translateAttributes: [7] },
    { translateSvgText: "false" },
    { autoTranslateDomains: [false] },
    { fallbackProviderIds: "invalid" },
  ])("rejects malformed configuration %# before writing storage", async (changes) => {
    const original = sendMessage.mock.calls.length;
    const status = await restore({ providers: [provider], ...changes });
    expect(status.classList.contains("err")).toBe(true);
    expect(sendMessage.mock.calls.length).toBe(original);
    expect(document.querySelector("#provider-list .name").textContent).toBe("Fixture");
  });

  it("does not display any imported file content on a parse error", async () => {
    const status = await restore("example content only]");
    expect(status.classList.contains("err")).toBe(true);
    expect(status.textContent).not.toContain("example");
  });
});
