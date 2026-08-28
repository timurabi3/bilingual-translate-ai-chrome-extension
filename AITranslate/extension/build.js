// Bundles the extension into dist/<target>/ as Safari-compatible IIFE files (no ES
// modules), then copies static assets (HTML, CSS, manifest) and rewrites manifest
// paths. Run with --target=chrome (default) or --target=safari.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";

const SRC = "src";
const TARGET = (process.argv.find((a) => a.startsWith("--target=")) || "--target=chrome").split("=")[1];
if (!["chrome", "safari"].includes(TARGET)) {
  throw new Error(`Unknown --target=${TARGET} (expected chrome|safari)`);
}
const OUT = `dist/${TARGET}`;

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

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// Chrome has no `browser` global (Firefox/Safari do). Shim it onto `chrome` so the
// same code runs everywhere. Safari keeps its native `browser` object untouched.
const BROWSER_SHIM = "globalThis.browser ??= globalThis.chrome;\n";

await build({
  entryPoints: Object.entries(ENTRIES).map(([out, inp]) => ({ in: inp, out: out.replace(/\.js$/, "") })),
  outdir: OUT,
  bundle: true,
  format: "iife",
  target: "safari16",
  banner: { js: BROWSER_SHIM },
  logLevel: "info",
});

// Copy static files (HTML + CSS) preserving structure.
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
for (const rel of STATIC) {
  const dest = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (rel.endsWith(".html")) {
    // Bundled JS is IIFE, not a module — strip type="module" so Safari loads it.
    const html = fs.readFileSync(path.join(SRC, rel), "utf8").replace(/\s+type="module"/g, "");
    fs.writeFileSync(dest, html);
  } else {
    fs.copyFileSync(path.join(SRC, rel), dest);
  }
}

// Copy icons (PNG only — the SVG source stays out of the bundle).
fs.mkdirSync(path.join(OUT, "icons"), { recursive: true });
for (const f of fs.readdirSync("icons")) {
  if (f.endsWith(".png")) fs.copyFileSync(path.join("icons", f), path.join(OUT, "icons", f));
}

// Tesseract's worker, WASM cores and trained data ship inside the extension.
// Loading any of them from a CDN would break the privacy promise, and the
// Manifest V3 CSP forbids remote code from executing at all.
const OCR_ASSETS = [
  ["node_modules/tesseract.js/dist/worker.min.js", "ocr/worker.min.js"],
  ["node_modules/tesseract.js-core/tesseract-core.wasm.js", "ocr/core/tesseract-core.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-simd.wasm.js", "ocr/core/tesseract-core-simd.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js", "ocr/core/tesseract-core-lstm.wasm.js"],
  [
    "node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
    "ocr/core/tesseract-core-simd-lstm.wasm.js",
  ],
  [
    "node_modules/tesseract.js-core/tesseract-core-relaxedsimd.wasm.js",
    "ocr/core/tesseract-core-relaxedsimd.wasm.js",
  ],
  [
    "node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js",
    "ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js",
  ],
  ["node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "ocr/lang/eng.traineddata.gz"],
  [
    "node_modules/@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz",
    "ocr/lang/chi_sim.traineddata.gz",
  ],
  [
    "node_modules/@tesseract.js-data/chi_sim_vert/4.0.0_best_int/chi_sim_vert.traineddata.gz",
    "ocr/lang/chi_sim_vert.traineddata.gz",
  ],
  [
    "node_modules/@tesseract.js-data/chi_tra/4.0.0_best_int/chi_tra.traineddata.gz",
    "ocr/lang/chi_tra.traineddata.gz",
  ],
  [
    "node_modules/@tesseract.js-data/chi_tra_vert/4.0.0_best_int/chi_tra_vert.traineddata.gz",
    "ocr/lang/chi_tra_vert.traineddata.gz",
  ],
];

for (const [source, relativeDestination] of OCR_ASSETS) {
  const destination = path.join(OUT, relativeDestination);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}

// Copy locale catalogs if present.
if (fs.existsSync("_locales")) {
  fs.cpSync("_locales", path.join(OUT, "_locales"), { recursive: true });
}

// Rewrite manifest: strip "type: module" and point paths at dist-relative files.
const manifest = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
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

if (TARGET === "safari") {
  // Safari has no chrome.offscreen; declaring the permission would be a dead entry.
  manifest.permissions = manifest.permissions.filter((p) => p !== "offscreen");
  // Safari does not support world: "MAIN" content scripts. Drop the hook rather
  // than ship an entry it would reject; the registry still scans the document
  // and any open shadow roots that already exist, it just cannot be told about
  // roots attached later.
  manifest.content_scripts = manifest.content_scripts.filter((entry) => entry.world !== "MAIN");
}

fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`\nBuilt to ${OUT}/ (target: ${TARGET}).`);
