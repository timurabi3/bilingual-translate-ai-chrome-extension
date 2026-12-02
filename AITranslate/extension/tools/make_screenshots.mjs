#!/usr/bin/env node
// Generates Chrome Web Store 1280x800 (24-bit RGB, no alpha) screenshots directly
// from the built v1.1.4 Chrome extension (`dist/chrome/`) via Chrome for Testing.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT_DIR = path.resolve(__dirname, "../dist/chrome");
const E2E_DIR = path.resolve(__dirname, "../../e2e");
const OUT_DIR = path.resolve(__dirname, "../../../screenshots");

const requireFromE2e = createRequire(path.join(E2E_DIR, "package.json"));
const { chromium } = requireFromE2e("playwright-core");

function chromeForTesting() {
  const defaultBin = chromium.executablePath();
  if (defaultBin && fs.existsSync(defaultBin)) return defaultBin;
  const cacheRoot = path.join(process.env.HOME || "", "Library/Caches/ms-playwright");
  if (fs.existsSync(cacheRoot)) {
    const dirs = fs.readdirSync(cacheRoot).filter((d) => d.startsWith("chromium-")).sort().reverse();
    for (const rev of dirs) {
      const p = path.join(
        cacheRoot,
        rev,
        "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
      );
      if (fs.existsSync(p)) return p;
    }
  }
  throw new Error("No Chrome for Testing binary found — run `npx playwright-core install chromium` in AITranslate/e2e");
}

async function waitForWorker(context) {
  for (let i = 0; i < 40; i++) {
    const sw = context.serviceWorkers().find((w) => w.url().startsWith("chrome-extension://"));
    if (sw) return sw;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Extension service worker did not start");
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aitranslate-shots-"));
const profileDir = path.join(tmpDir, "profile");

let context;
try {
  if (!fs.existsSync(path.join(EXT_DIR, "manifest.json"))) {
    throw new Error(`Missing ${EXT_DIR}/manifest.json — run npm run build:chrome first.`);
  }

  context = await chromium.launchPersistentContext(profileDir, {
    executablePath: chromeForTesting(),
    headless: false,
    colorScheme: "dark",
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    args: [
      `--disable-extensions-except=${EXT_DIR}`,
      `--load-extension=${EXT_DIR}`,
      "--window-position=-32000,-32000",
      "--no-first-run",
    ],
  });

  const worker = await waitForWorker(context);
  const extId = new URL(worker.url()).host;

  // Capture popup at 2x scale so Pillow downscales cleanly onto the 1280x800 gradient card.
  const popupPage = await context.newPage();
  await popupPage.setViewportSize({ width: 360, height: 640 });
  await popupPage.emulateMedia({ colorScheme: "dark" });
  await popupPage.goto(`chrome-extension://${extId}/popup/popup.html`, { waitUntil: "networkidle" });
  await popupPage.waitForFunction(
    () =>
      document.querySelectorAll("#source option").length >= 195 &&
      document.querySelector(".version")?.textContent?.startsWith("v")
  );
  await popupPage.waitForTimeout(150);

  const popupHeight = await popupPage.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height));
  await popupPage.setViewportSize({ width: 360, height: popupHeight });
  const rawPopupPath = path.join(tmpDir, "popup-raw.png");
  await popupPage.screenshot({ path: rawPopupPath });

  const serviceBox = await popupPage.evaluate(() => {
    const el = document.querySelector("#provider");
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
  });
  await popupPage.close();

  // Capture settings at exact 1280x800 with Google Translate selected in detail pane.
  const settingsPage = await context.newPage();
  await settingsPage.setViewportSize({ width: 1280, height: 800 });
  await settingsPage.emulateMedia({ colorScheme: "dark" });
  await settingsPage.goto(`chrome-extension://${extId}/settings/settings.html`, { waitUntil: "networkidle" });
  await settingsPage.waitForFunction(() => document.querySelectorAll("#preset-list button").length >= 15);
  await settingsPage.locator("#provider-list .name", { hasText: "Google Translate" }).click();
  await settingsPage.waitForTimeout(120);
  const rawSettingsPath = path.join(tmpDir, "settings-raw.png");
  await settingsPage.screenshot({ path: rawSettingsPath });
  await settingsPage.close();

  // Compose final 24-bit RGB (no alpha) 1280x800 PNGs via Pillow.
  const pyScript = `
import json, os, sys
from PIL import Image, ImageDraw, ImageFilter

tmp_dir, out_dir, box_json = sys.argv[1], sys.argv[2], sys.argv[3]
sbox = json.loads(box_json)
W, H = 1280, 800
GRAD_TOP = (67, 56, 202)
GRAD_BOT = (124, 58, 237)
MINT = (94, 234, 212)

def gradient(w, h):
    g = Image.new("RGB", (256, 256))
    px = g.load()
    for y in range(256):
        for x in range(256):
            t = (x + y) / 510.0
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(GRAD_TOP, GRAD_BOT))
    return g.resize((w, h), Image.BILINEAR)

popup = Image.open(os.path.join(tmp_dir, "popup-raw.png")).convert("RGBA")
pw, ph = popup.size

# Rounded mask for popup card
mask = Image.new("L", (pw, ph), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, pw - 1, ph - 1), radius=16, fill=255)
card = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
card.paste(popup, (0, 0), mask)

def render_popup_card(highlight_service=False):
    canvas = gradient(W, H).convert("RGBA")
    cx, cy = (W - pw) // 2, (H - ph) // 2
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        (cx - 2, cy + 12, cx + pw + 2, cy + ph + 18), radius=20, fill=(10, 8, 30, 115)
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(18))
    canvas = Image.alpha_composite(canvas, shadow)
    canvas.alpha_composite(card, (cx, cy))
    if highlight_service:
        overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        d = ImageDraw.Draw(overlay)
        rx0 = cx + sbox["x"] - 6
        ry0 = cy + sbox["y"] - 4
        rx1 = cx + sbox["x"] + sbox["w"] + 6
        ry1 = cy + sbox["y"] + sbox["h"] + 4
        d.rounded_rectangle((rx0, ry0, rx1, ry1), radius=10, outline=(*MINT, 255), width=3)
        canvas = Image.alpha_composite(canvas, overlay)
    return canvas.convert("RGB")

os.makedirs(out_dir, exist_ok=True)
render_popup_card(False).save(os.path.join(out_dir, "popup.png"), format="PNG", optimize=True)
render_popup_card(True).save(os.path.join(out_dir, "on-device.png"), format="PNG", optimize=True)

settings_img = Image.open(os.path.join(tmp_dir, "settings-raw.png")).convert("RGB")
if settings_img.size != (W, H):
    settings_img = settings_img.resize((W, H), Image.LANCZOS)
settings_img.save(os.path.join(out_dir, "settings.png"), format="PNG", optimize=True)
print("Saved 24-bit RGB 1280x800 screenshots: popup.png, on-device.png, settings.png")
`;

  execFileSync("python3", ["-c", pyScript, tmpDir, OUT_DIR, JSON.stringify(serviceBox)], {
    stdio: "inherit",
  });
} finally {
  await context?.close().catch(() => {});
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
