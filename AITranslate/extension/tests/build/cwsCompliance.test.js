import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildTarget } from "../../build.js";
import { packageChromeDist, validateChromeDist } from "../../scripts/package.mjs";

const EXT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const REPO_ROOT = path.resolve(EXT_ROOT, "../..");

function walkFiles(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(fullPath, results);
    else if (entry.isFile()) results.push(fullPath);
  }
  return results;
}

function readPngHeader(filePath) {
  const buf = fs.readFileSync(filePath);
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(buf.subarray(0, 8).equals(pngSig)).toBe(true);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf.readUInt8(24),
    colorType: buf.readUInt8(25),
  };
}

describe("Chrome Web Store compliance & package gate", () => {
  let tmpRoot;
  let chromeOut;
  let safariOut;

  beforeAll(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "aitranslate-cws-gate-"));
    chromeOut = path.join(tmpRoot, "chrome");
    safariOut = path.join(tmpRoot, "safari");
    await buildTarget("chrome", { outDir: chromeOut, logLevel: "silent" });
    await buildTarget("safari", { outDir: safariOut, logLevel: "silent" });
  }, 60000);

  afterAll(() => {
    if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("declares valid MV3 metadata, CSP, minimum_chrome_version, and strips Chrome-only fields on Safari", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(EXT_ROOT, "package.json"), "utf8"));
    const chromeManifest = JSON.parse(fs.readFileSync(path.join(chromeOut, "manifest.json"), "utf8"));
    const safariManifest = JSON.parse(fs.readFileSync(path.join(safariOut, "manifest.json"), "utf8"));

    expect(chromeManifest.manifest_version).toBe(3);
    expect(chromeManifest.version).toBe(pkg.version);
    expect(chromeManifest.minimum_chrome_version).toBe("119");
    expect(chromeManifest.homepage_url).toBe("https://timurabi3.github.io/bilingual-translate-ai-chrome-extension/");
    expect(chromeManifest.content_security_policy?.extension_pages).toBe(
      "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'"
    );
    expect(chromeManifest.content_security_policy?.extension_pages).not.toMatch(
      /(?<!wasm-)unsafe-eval|unsafe-inline|https?:/
    );

    expect(safariManifest.minimum_chrome_version).toBeUndefined();
  });

  it("keeps all 6 locale catalogs within CWS 75/132-char limits and covers every UI/manifest i18n key", () => {
    const usedKeys = new Set();
    for (const file of walkFiles(path.join(EXT_ROOT, "src"))) {
      const txt = fs.readFileSync(file, "utf8");
      for (const match of txt.matchAll(/data-i18n="([^"]+)"/g)) usedKeys.add(match[1]);
      for (const match of txt.matchAll(/getMessage\(\s*["']([^"']+)["']/g)) usedKeys.add(match[1]);
    }
    const manifestTxt = fs.readFileSync(path.join(EXT_ROOT, "manifest.json"), "utf8");
    for (const match of manifestTxt.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) usedKeys.add(match[1]);

    const localesDir = path.join(chromeOut, "_locales");
    const locales = fs.readdirSync(localesDir).sort();
    expect(locales).toEqual(["de", "en", "es", "fr", "ja", "zh_CN"]);

    let referenceKeys = null;
    for (const locale of locales) {
      const catalog = JSON.parse(fs.readFileSync(path.join(localesDir, locale, "messages.json"), "utf8"));
      const keys = Object.keys(catalog).sort();
      if (!referenceKeys) referenceKeys = keys;
      else expect(keys, `key mismatch in locale ${locale}`).toEqual(referenceKeys);

      const extName = catalog.extName?.message || "";
      const extDesc = catalog.extDescription?.message || "";
      expect(extName.length, `${locale} extName length`).toBeGreaterThan(0);
      expect(extName.length, `${locale} extName length`).toBeLessThanOrEqual(75);
      expect(extDesc.length, `${locale} extDescription length (${extDesc})`).toBeGreaterThan(0);
      expect(extDesc.length, `${locale} extDescription length (${extDesc})`).toBeLessThanOrEqual(132);

      for (const key of usedKeys) {
        expect(catalog[key]?.message, `missing i18n key "${key}" in locale ${locale}`).toBeTruthy();
      }
    }
  });

  it("ships zero eval/Function(), zero remote CDN URLs, and zero inline scripts/handlers in dist/chrome", () => {
    for (const file of walkFiles(chromeOut)) {
      const rel = path.relative(chromeOut, file).split(path.sep).join("/");
      expect(path.basename(file).startsWith(".")).toBe(false);
      expect(rel.endsWith(".map")).toBe(false);

      if (rel.endsWith(".html")) {
        const html = fs.readFileSync(file, "utf8");
        expect(html, `inline event handler in ${rel}`).not.toMatch(/\son[a-z]+\s*=/i);
        expect(html, `inline script body in ${rel}`).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
        expect(html, `missing <title> in ${rel}`).toMatch(/<title[^>]*>[^<]+<\/title>/i);
      }

      if ((rel.endsWith(".js") || rel.endsWith(".mjs")) && !rel.endsWith(".wasm.js")) {
        const js = fs.readFileSync(file, "utf8");
        expect(js, `eval/Function() in ${rel}`).not.toMatch(/\beval\s*\(|\bFunction\s*\(/);
        expect(js, `remote CDN reference in ${rel}`).not.toMatch(
          /cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|localhost:3000/i
        );
      }
    }
  });

  it("validates and packages a PKZIP archive with manifest.json at root", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(EXT_ROOT, "package.json"), "utf8"));
    const validation = validateChromeDist(chromeOut, pkg.version);
    expect(validation.fileCount).toBeGreaterThanOrEqual(45);

    const testZip = path.join(tmpRoot, `${pkg.name}-${pkg.version}.zip`);
    const { outZip, fileCount } = packageChromeDist({
      srcDir: chromeOut,
      outZip: testZip,
      compressionLevel: 0,
    });
    expect(fs.existsSync(outZip)).toBe(true);
    expect(fileCount).toBe(validation.fileCount);

    const zipBytes = fs.readFileSync(outZip);
    // PK\x03\x04 local file header at offset 0 and PK\x05\x06 EOCD at end of archive.
    expect(zipBytes.readUInt32LE(0)).toBe(0x04034b50);
    expect(zipBytes.readUInt32LE(zipBytes.length - 22)).toBe(0x06054b50);
    expect(zipBytes.includes(Buffer.from("manifest.json", "utf8"))).toBe(true);
  });

  it("verifies Store Listing screenshots (1280x800) and small promo tile (440x280) are 24-bit RGB PNGs", () => {
    const screenshotsDir = path.join(REPO_ROOT, "screenshots");
    for (const shot of ["popup.png", "on-device.png", "settings.png", "translation.png"]) {
      const info = readPngHeader(path.join(screenshotsDir, shot));
      expect(info, shot).toEqual({ width: 1280, height: 800, bitDepth: 8, colorType: 2 });
    }
    const promo = readPngHeader(path.join(screenshotsDir, "promo-440x280.png"));
    expect(promo).toEqual({ width: 440, height: 280, bitDepth: 8, colorType: 2 });
  });
});
