// Bundles the extension into dist/<target>/ as Safari-compatible IIFE files (no ES
// modules), then copies static assets (HTML, CSS, manifest) and rewrites manifest
// paths. Run with --target=chrome (default) or --target=safari.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXT_ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(EXT_ROOT, "src");

// Entry points that contain JS logic. Each becomes a single self-contained IIFE.
const ENTRIES = {
  "background/worker.js": "src/background/worker.js",
  "content/content.js": "src/content/content.js",
  "content/selection.js": "src/content/selection.js",
  "content/shadowHook.js": "src/content/shadowHook.js",
  "popup/popup.js": "src/popup/popup.js",
  "settings/settings.js": "src/settings/settings.js",
  "offscreen/offscreen.js": "src/offscreen/offscreen.js",
  "onboarding/welcome.js": "src/onboarding/welcome.js",
};

// Static files (HTML + CSS) copied while preserving structure.
const STATIC = [
  "popup/popup.html",
  "popup/popup.css",
  "settings/settings.html",
  "settings/settings.css",
  "content/content.css",
  "offscreen/offscreen.html",
  "onboarding/welcome.html",
  "onboarding/welcome.css",
];

// Chrome has no `browser` global (Firefox/Safari do). Shim it onto `chrome` so the
// same code runs everywhere. Safari keeps its native `browser` object untouched.
const BROWSER_SHIM = "globalThis.browser ??= globalThis.chrome;\n";

// Tesseract's worker, WASM cores and trained data ship inside the extension.
// Loading any of them from a CDN would break the privacy promise, and the
// Manifest V3 CSP forbids remote code from executing at all.
const PADDLE_CACHE = path.join(EXT_ROOT, "node_modules", ".cache", "aitranslate-paddle");
const PADDLE_DOWNLOADS = [
  {
    name: "PP-OCRv6_rec_small.onnx",
    url: "https://huggingface.co/DjB314/RapidOCR/resolve/main/v3.9.2/onnx/PP-OCRv6/rec/PP-OCRv6_rec_small.onnx",
    sha256: "6f327246b50388f3c176ae304bd95767ea6dc0c9ae92153ef8cbe210b3c14884",
  },
  {
    name: "ppocrv6_dict.txt",
    url: "https://huggingface.co/DjB314/RapidOCR/resolve/main/v3.9.2/paddle/PP-OCRv6/rec/PP-OCRv6_rec_small/ppocrv6_dict.txt",
    sha256: "b5f2bfe2bdd9448429e3e82b51c789775d9b42f2403d082b00662eb77e401c5d",
  },
];

const OCR_ASSETS = [
  [path.join(EXT_ROOT, "node_modules/tesseract.js/dist/worker.min.js"), "ocr/worker.min.js"],
  [path.join(EXT_ROOT, "node_modules/tesseract.js-core/tesseract-core.wasm.js"), "ocr/core/tesseract-core.wasm.js"],
  [path.join(EXT_ROOT, "node_modules/tesseract.js-core/tesseract-core-simd.wasm.js"), "ocr/core/tesseract-core-simd.wasm.js"],
  [path.join(EXT_ROOT, "node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js"), "ocr/core/tesseract-core-lstm.wasm.js"],
  [
    path.join(EXT_ROOT, "node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js"),
    "ocr/core/tesseract-core-simd-lstm.wasm.js",
  ],
  [
    path.join(EXT_ROOT, "node_modules/tesseract.js-core/tesseract-core-relaxedsimd.wasm.js"),
    "ocr/core/tesseract-core-relaxedsimd.wasm.js",
  ],
  [
    path.join(EXT_ROOT, "node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js"),
    "ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js",
  ],
  [path.join(EXT_ROOT, "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"), "ocr/lang/eng.traineddata.gz"],
  [
    path.join(EXT_ROOT, "node_modules/@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz"),
    "ocr/lang/chi_sim.traineddata.gz",
  ],
  [
    path.join(EXT_ROOT, "node_modules/@tesseract.js-data/chi_sim_vert/4.0.0_best_int/chi_sim_vert.traineddata.gz"),
    "ocr/lang/chi_sim_vert.traineddata.gz",
  ],
  [
    path.join(EXT_ROOT, "node_modules/@tesseract.js-data/chi_tra/4.0.0_best_int/chi_tra.traineddata.gz"),
    "ocr/lang/chi_tra.traineddata.gz",
  ],
  [
    path.join(EXT_ROOT, "node_modules/@tesseract.js-data/chi_tra_vert/4.0.0_best_int/chi_tra_vert.traineddata.gz"),
    "ocr/lang/chi_tra_vert.traineddata.gz",
  ],
  [
    path.join(EXT_ROOT, "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm"),
    "ocr/paddle/ort-wasm-simd-threaded.wasm",
  ],
  [
    path.join(EXT_ROOT, "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs"),
    "ocr/paddle/ort-wasm-simd-threaded.mjs",
  ],
  [path.join(PADDLE_CACHE, "PP-OCRv6_rec_small.onnx"), "ocr/paddle/PP-OCRv6_rec_small.onnx"],
  [path.join(PADDLE_CACHE, "ppocrv6_dict.txt"), "ocr/paddle/ppocrv6_dict.txt"],
];

// Strips unused CDN script URLs and legacy `Function(...)` fallbacks from
// third-party dependencies (`tesseract.js`, `regenerator-runtime`) so the
// shipped MV3 bundle never triggers Chrome Web Store "Remote Hosted Code" or
// dynamic-eval static review flags.
const cwsVendorHygienePlugin = {
  name: "cws-vendor-hygiene",
  setup(pluginBuild) {
    pluginBuild.onLoad(
      { filter: /[\\/]tesseract\.js[\\/]src[\\/]worker[\\/]browser[\\/]defaultOptions\.js$/ },
      () => ({
        contents: [
          "'use strict';",
          "const defaultOptions = require('../../constants/defaultOptions');",
          "module.exports = { ...defaultOptions, workerPath: '' };",
        ].join("\n"),
        loader: "js",
      })
    );
    pluginBuild.onLoad(
      { filter: /[\\/]regenerator-runtime[\\/]runtime\.js$/ },
      (args) => {
        const source = fs.readFileSync(args.path, "utf8");
        return {
          contents: source.replace(
            'Function("r", "regeneratorRuntime = r")(runtime);',
            "globalThis.regeneratorRuntime = runtime;"
          ),
          loader: "js",
        };
      }
    );
  },
};

function sanitizeTesseractWorker(rawCode) {
  const cleaned = rawCode
    .replace('Function("r","regeneratorRuntime = r")(i)', "(globalThis.regeneratorRuntime=i)")
    .replace('new Function("return this")()', "globalThis")
    .replace(
      '"https://cdn.jsdelivr.net/npm/@tesseract.js-data/".concat(i,m?"/4.0.0_best_int":"/4.0.0")',
      '""'
    )
    .replace(
      '"https://cdn.jsdelivr.net/npm/tesseract.js-core@v".concat(h.substring(1))',
      '""'
    );

  if (/\bFunction\s*\(|cdn\.jsdelivr\.net/.test(cleaned)) {
    throw new Error("Failed to sanitize remote URLs or Function() calls from ocr/worker.min.js");
  }
  return cleaned;
}

function fileSha256(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

async function ensurePaddleAssets() {
  fs.mkdirSync(PADDLE_CACHE, { recursive: true });
  for (const asset of PADDLE_DOWNLOADS) {
    const cached = path.join(PADDLE_CACHE, asset.name);
    if (!fs.existsSync(cached) || fileSha256(cached) !== asset.sha256) {
      console.log(`Downloading verified PaddleOCR asset ${asset.name}...`);
      const response = await fetch(asset.url, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok) throw new Error(`PaddleOCR asset download failed (${response.status}): ${asset.name}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      const digest = createHash("sha256").update(bytes).digest("hex");
      if (digest !== asset.sha256) throw new Error(`PaddleOCR asset checksum mismatch: ${asset.name}`);
      fs.writeFileSync(cached, bytes);
    }
  }
}

export async function buildTarget(target = "chrome", options = {}) {
  if (!["chrome", "safari"].includes(target)) {
    throw new Error(`Unknown --target=${target} (expected chrome|safari)`);
  }

  const outDir = options.outDir
    ? path.resolve(EXT_ROOT, options.outDir)
    : path.join(EXT_ROOT, "dist", target);
  const logLevel = options.logLevel ?? "info";

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  await build({
    entryPoints: Object.entries(ENTRIES).map(([out, inp]) => ({
      in: path.join(EXT_ROOT, inp),
      out: out.replace(/\.js$/, ""),
    })),
    outdir: outDir,
    bundle: true,
    format: "iife",
    target: "safari16",
    banner: { js: BROWSER_SHIM },
    plugins: [cwsVendorHygienePlugin],
    logLevel,
  });

  // Copy static files (HTML + CSS) preserving structure.
  for (const rel of STATIC) {
    const dest = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (rel.endsWith(".html")) {
      // Bundled JS is IIFE, not a module — strip type="module" so Safari loads it.
      const html = fs.readFileSync(path.join(SRC, rel), "utf8").replace(/\s+type="module"/g, "");
      fs.writeFileSync(dest, html);
    } else {
      fs.copyFileSync(path.join(SRC, rel), dest);
    }
  }

  // Include the licenses for the bundled, offline site-boundary data and parser.
  const notices = ["tldts", "tldts-core"].map((name) =>
    name + "\n" + fs.readFileSync(path.join(EXT_ROOT, "node_modules", name, "LICENSE"), "utf8")
  );
  fs.writeFileSync(path.join(outDir, "THIRD_PARTY_NOTICES.txt"), notices.join("\n"));

  // Copy icons (PNG only — the SVG source stays out of the bundle).
  const iconsDir = path.join(EXT_ROOT, "icons");
  fs.mkdirSync(path.join(outDir, "icons"), { recursive: true });
  for (const f of fs.readdirSync(iconsDir)) {
    if (f.endsWith(".png")) fs.copyFileSync(path.join(iconsDir, f), path.join(outDir, "icons", f));
  }

  await ensurePaddleAssets();

  for (const [source, relativeDestination] of OCR_ASSETS) {
    const destination = path.join(outDir, relativeDestination);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    if (relativeDestination === "ocr/worker.min.js") {
      const sanitized = sanitizeTesseractWorker(fs.readFileSync(source, "utf8"));
      fs.writeFileSync(destination, sanitized);
    } else {
      fs.copyFileSync(source, destination);
    }
  }

  // Copy locale catalogs if present.
  const localesDir = path.join(EXT_ROOT, "_locales");
  if (fs.existsSync(localesDir)) {
    fs.cpSync(localesDir, path.join(outDir, "_locales"), { recursive: true });
  }

  // Rewrite manifest: strip "type: module" and point paths at dist-relative files.
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_ROOT, "manifest.json"), "utf8"));
  manifest.background = { service_worker: "background/worker.js" };
  manifest.action.default_popup = "popup/popup.html";
  manifest.options_ui.page = "settings/settings.html";
  // Look the entries up by role instead of by index: the MAIN-world hook is
  // declared first so it patches attachShadow before page scripts run, and a
  // hardcoded [0] would silently rewrite the wrong entry.
  const mainWorldScript = manifest.content_scripts.find((entry) => entry.world === "MAIN");
  const isolatedScript = manifest.content_scripts.find((entry) => entry.world !== "MAIN");
  isolatedScript.js = ["content/content.js", "content/selection.js"];
  isolatedScript.css = ["content/content.css"];
  if (mainWorldScript) mainWorldScript.js = ["content/shadowHook.js"];

  if (target === "safari") {
    // Strip Chrome-specific keys that Safari Web Extensions do not use.
    delete manifest.minimum_chrome_version;
    manifest.permissions = manifest.permissions.filter((p) => p !== "offscreen");
    // Safari does not support world: "MAIN" content scripts. Drop the hook rather
    // than ship an entry it would reject; the registry still scans the document
    // and any open shadow roots that already exist, it just cannot be told about
    // roots attached later.
    manifest.content_scripts = manifest.content_scripts.filter((entry) => entry.world !== "MAIN");
  }

  fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  const displayOut = path.relative(EXT_ROOT, outDir).split(path.sep).join("/") || ".";
  if (logLevel !== "silent") {
    console.log(`\nBuilt to ${displayOut}/ (target: ${target}).`);
  }
  return { target, outDir };
}

const isDirectCli =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectCli) {
  const targetArg = (process.argv.find((a) => a.startsWith("--target=")) || "--target=chrome").split("=")[1];
  await buildTarget(targetArg);
}
