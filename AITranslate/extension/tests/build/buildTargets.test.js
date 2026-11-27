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
