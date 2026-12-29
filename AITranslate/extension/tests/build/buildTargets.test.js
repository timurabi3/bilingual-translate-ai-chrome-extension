import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { buildTarget } from "../../build.js";

const EXT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function createExtensionApiMock(capture = {}) {
  return {
    runtime: {
      onMessage: { addListener: (fn) => { capture.onMessage = fn; } },
      onInstalled: { addListener: (fn) => { capture.onInstalled = fn; } },
      getURL: (p) => `chrome-extension://test/${p}`,
    },
    commands: {
      onCommand: { addListener: (fn) => { capture.onCommand = fn; } },
    },
    storage: {
      local: {
        get: async () => ({}),
        set: async () => {},
      },
    },
    tabs: {
      query: async () => [],
      create: async () => ({}),
      sendMessage: async () => ({}),
    },
    webNavigation: {
      getAllFrames: async () => [{ frameId: 0 }],
      getFrame: async () => null,
    },
  };
}

describe("safari build target (dist/safari)", () => {
  const OUT = path.join(EXT_ROOT, "dist", "safari");

  beforeAll(async () => {
    await buildTarget("safari", { logLevel: "silent" });
  }, 60000);

  it("rewrites manifest paths and strips Chrome-only offscreen and MAIN-world entries", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(OUT, "manifest.json"), "utf8"));
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.background).toEqual({ service_worker: "background/worker.js" });
    expect(manifest.action.default_popup).toBe("popup/popup.html");
    expect(manifest.options_ui.page).toBe("settings/settings.html");
    expect(manifest.permissions).not.toContain("offscreen");
    expect(manifest.permissions).toContain("storage");
    expect(manifest.permissions).toContain("webNavigation");
    expect(manifest.content_scripts).toHaveLength(1);
    expect(manifest.content_scripts[0].world).toBeUndefined();
    expect(manifest.content_scripts[0].js).toEqual(["content/content.js", "content/selection.js"]);
    expect(manifest.content_scripts[0].css).toEqual(["content/content.css"]);
  });

  it("bundles background/worker.js as an IIFE with no bare import/export statements", () => {
    const src = fs.readFileSync(path.join(OUT, "background", "worker.js"), "utf8");
    expect(src).not.toMatch(/^import /m);
    expect(src).not.toMatch(/^export /m);
    expect(src).not.toMatch(/webextension-polyfill/);
  });

  it("keeps native Safari `browser` global untouched when already defined", () => {
    const src = fs.readFileSync(path.join(OUT, "background", "worker.js"), "utf8");
    const capture = {};
    const nativeBrowser = createExtensionApiMock(capture);
    const sandbox = { browser: nativeBrowser, console };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    expect(() => vm.runInContext(src, sandbox)).not.toThrow();
    expect(sandbox.browser).toBe(nativeBrowser);
    expect(capture.onMessage).toBeTypeOf("function");
    expect(capture.onInstalled).toBeTypeOf("function");
  });

  it("strips type=\"module\" from HTML entrypoints", () => {
    for (const rel of ["popup/popup.html", "settings/settings.html", "offscreen/offscreen.html", "onboarding/welcome.html"]) {
      const html = fs.readFileSync(path.join(OUT, rel), "utf8");
      expect(html).not.toMatch(/type="module"/);
    }
  });
});

describe("chrome build target (dist/chrome)", () => {
  const OUT = path.join(EXT_ROOT, "dist", "chrome");

  beforeAll(async () => {
    await buildTarget("chrome", { logLevel: "silent" });
  }, 60000);

  it("rewrites manifest paths and retains offscreen and MAIN-world shadowHook entry", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(OUT, "manifest.json"), "utf8"));
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.background).toEqual({ service_worker: "background/worker.js" });
    expect(manifest.action.default_popup).toBe("popup/popup.html");
    expect(manifest.options_ui.page).toBe("settings/settings.html");
    expect(manifest.permissions).toEqual(expect.arrayContaining(["storage", "offscreen", "webNavigation"]));
    expect(manifest.commands).toHaveProperty("translate-page");
    expect(manifest.commands).toHaveProperty("read-image-region");

    const mainWorld = manifest.content_scripts.find((entry) => entry.world === "MAIN");
    const isolated = manifest.content_scripts.find((entry) => entry.world !== "MAIN");
    expect(mainWorld?.js).toEqual(["content/shadowHook.js"]);
    expect(isolated?.js).toEqual(["content/content.js", "content/selection.js"]);
    expect(isolated?.css).toEqual(["content/content.css"]);
  });

  it("bundles background/worker.js with no bare import/export statements", () => {
    const src = fs.readFileSync(path.join(OUT, "background", "worker.js"), "utf8");
    expect(src).not.toMatch(/^import /m);
    expect(src).not.toMatch(/^export /m);
  });

  it("shims `browser` onto `chrome` inside a chrome-only sandbox", () => {
    const src = fs.readFileSync(path.join(OUT, "background", "worker.js"), "utf8");
    const capture = {};
    const chromeMock = createExtensionApiMock(capture);
    const sandbox = { chrome: chromeMock, console };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    // No `browser` global exists in this sandbox — only `chrome`, like a real
    // Chrome extension context. If the shim isn't wired in, this throws
    // "browser is not defined".
    expect(() => vm.runInContext(src, sandbox)).not.toThrow();
    expect(sandbox.browser).toBe(chromeMock);
    expect(capture.onMessage).toBeTypeOf("function");
    expect(capture.onInstalled).toBeTypeOf("function");
    expect(capture.onCommand).toBeTypeOf("function");
  });

  it("bundles local OCR assets, PNG icons, and locale catalogs", () => {
    expect(fs.existsSync(path.join(OUT, "ocr", "worker.min.js"))).toBe(true);
    expect(fs.existsSync(path.join(OUT, "ocr", "lang", "chi_sim.traineddata.gz"))).toBe(true);
    expect(fs.existsSync(path.join(OUT, "ocr", "paddle", "PP-OCRv6_rec_small.onnx"))).toBe(true);
    expect(fs.existsSync(path.join(OUT, "ocr", "paddle", "ppocrv6_dict.txt"))).toBe(true);
    expect(fs.existsSync(path.join(OUT, "icons", "icon-128.png"))).toBe(true);
    expect(fs.existsSync(path.join(OUT, "_locales", "en", "messages.json"))).toBe(true);
  });
});

describe.each(["chrome", "safari"])("document settings in the %s worker", (target) => {
  const scheme = target === "chrome" ? "chrome-extension:" : "safari-web-extension:";
  const root = scheme + "//fixture/";
  const capture = {};
  const access = [];
  let writes = 0;
  beforeAll(async () => {
    await buildTarget(target, { logLevel: "silent" });
    const api = createExtensionApiMock(capture);
    api.runtime.getURL = (p) => root + p;
    api.storage.local.get = async () => ({ settings: {
      settingsSchemaVersion: 2,
      sourceLang: "en", targetLang: "ja", displayMode: "bilingual",
      translateAttributes: ["title"], translateSvgText: false,
      providers: [{ id: "local", adapter: "on-device", enabled: true },
        { id: "test", apiKey: "fixture-only", enabled: true }],
      autoTranslateDomains: ["alpha.github.io", "pages.dev"],
    } });
    api.storage.local.set = async () => { writes++; };
    if (target === "chrome") api.storage.local.setAccessLevel = async (value) => { access.push(value); };
    const source = fs.readFileSync(path.join(EXT_ROOT, "dist", target, "background/worker.js"), "utf8");
    vm.runInNewContext(source, { URL, browser: api, console });
  }, 60000);

  it("limits direct storage access where the browser supports it", () => {
    expect(access).toEqual(target === "chrome" ? [{ accessLevel: "TRUSTED_CONTEXTS" }] : []);
  });

  it.each(["popup/popup.html", "settings/settings.html", "onboarding/welcome.html"])(
    "keeps %s functional in the extension", async (page) => {
      const result = await capture.onMessage({ type: "GET_SETTINGS" }, { url: root + page + "?source=test#form" });
      expect(result.settings.providers[1].apiKey).toBe("fixture-only");
      expect(result.settings.autoTranslateDomains).toEqual(["alpha.github.io", "pages.dev"]);
    }
  );

  it.each([
    ["https://shop.alpha.github.io/cart", true],
    ["http://alpha.github.io/", true],
    ["https://beta.github.io/", false],
    ["https://beta.pages.dev/", false],
    ["about:blank", false],
    ["file://alpha.github.io/test", false],
    [undefined, false],
  ])("returns only display settings and a frame-specific decision to %s", async (url, approved) => {
    const sender = { url, tab: { url: "https://alpha.github.io/" } };
    const result = await capture.onMessage({ type: "GET_SETTINGS", url: sender.tab.url }, sender);
    expect(result).toEqual({ ok: true, settings: {
      sourceLang: "en", targetLang: "ja", displayMode: "bilingual",
      translateAttributes: ["title"], translateSvgText: false, autoTranslate: approved,
    } });
  });

  it("rejects preference changes or provider tests from a document", async () => {
    const before = writes;
    for (const type of ["SAVE_SETTINGS", "TEST_PROVIDER"]) {
      const result = await capture.onMessage({ type, payload: {} }, { url: "https://alpha.github.io/" });
      expect(result.ok).toBe(false);
      expect(result.settings).toBeUndefined();
    }
    expect(writes).toBe(before);
  });
});
