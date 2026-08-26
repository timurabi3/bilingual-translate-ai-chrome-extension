// Deterministic real-Chrome E2E for the shipped extension bundle. The fixture
// talks only to the local OpenAI-compatible server below.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(__dirname, "../extension/dist/chrome");
const SCREENSHOT_DIR = path.join(__dirname, "screenshots");
const PROFILE_DIR = path.join(__dirname, ".profile-e2e");
const PORT = 8741;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const log = (...values) => console.log("[e2e]", ...values);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The canvas is raster-only deliberately: OCR must read pixels, while its alt
// remains a separate attribute-translation assertion.
const TEST_PAGE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>AITranslate E2E</title>
<style>body{font:18px/1.5 system-ui;margin:32px;min-height:1500px} #ocr-image,#ocr-canvas{display:block;margin:20px 0;border:1px solid #999} #reveal{display:none}</style>
</head><body>
  <h1 id="h1">慕尼黑旅游指南</h1><p id="p1">慕尼黑是德国巴伐利亚州的首府。</p>
  <p id="p2">玛丽亚广场坐落着著名的新市政厅。</p><p id="p3">博物馆和公园欢迎游客。</p>
  <ul><li>宝马博物馆</li><li>德意志博物馆</li><li>英国花园</li></ul>
  <a id="clickable" href="#clicked"><span>立即</span><b>购买</b></a>
  <div id="reveal" title="稍后标题">稍后显示</div><p id="character-data">初始文本</p><div id="lazy-target"></div>
  <iframe id="frame" srcdoc="<!doctype html><html lang='zh-CN'><body><button title='框架标题'>框架按钮</button></body></html>"></iframe>
  <div id="shadow-host"></div><input id="search" placeholder="搜索商品" aria-label="搜索输入">
  <img id="ocr-image" alt="立即领取" title="领取图片" width="320" height="120">
  <canvas id="ocr-canvas" width="1200" height="400" style="width:320px;height:120px"></canvas>
  <svg width="320" height="40" aria-label="优惠图标"><text id="svg-text" x="5" y="26">领券中心</text></svg>
  <script>
    const canvas = document.querySelector('#ocr-canvas'); const drawing = canvas.getContext('2d');
    drawing.fillStyle = '#fff'; drawing.fillRect(0,0,canvas.width,canvas.height); drawing.fillStyle = '#000';
    drawing.font = 'bold 250px "PingFang SC", "Noto Sans CJK SC", sans-serif'; drawing.textBaseline = 'middle'; drawing.fillText('测试',70,220);
    document.querySelector('#ocr-image').src = canvas.toDataURL('image/png');
    const shadow = document.querySelector('#shadow-host').attachShadow({mode:'open'});
    shadow.innerHTML = '<button aria-label="影子标签">影子树文本</button>';
    window.__startE2eDynamics = () => {
      document.querySelector('#reveal').style.display = 'block';
      document.querySelector('#character-data').firstChild.nodeValue = '字符数据更新';
      const lazy = document.createElement('p'); lazy.id = 'lazy-node'; lazy.textContent = '懒加载内容'; document.querySelector('#lazy-target').append(lazy);
      const host = document.createElement('div'); host.id = 'late-shadow-host'; document.body.append(host);
      host.attachShadow({mode:'open'}).innerHTML = '<span>动态影子文本</span>';
    };
  </script>
</body></html>`;

const server = http.createServer((req, res) => {
  if (req.url === "/v1/chat/completions" && req.method === "POST") {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const user = body.messages?.at(-1)?.content || "";
        // Keep the numbered protocol, but use a visibly non-Han deterministic
        // payload. This lets replacement assertions prove the source is gone
        // rather than merely proving a prefix was added to it.
        const translateLine = (line) => line.replace(/^(\d+\.\s*)?(.*)$/u, (_all, marker = "", text = "") => `${marker}DE:${text.replace(/\p{Script=Han}/gu, "T")}`);
        const translated = user.includes("\n") || /^\d+\.\s/.test(user)
          ? user.split("\n").map(translateLine).join("\n")
          : translateLine(user);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { content: translated } }] }));
      } catch (error) { res.writeHead(400); res.end(String(error?.message || error)); }
    });
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(TEST_PAGE);
});

function chromeForTesting() {
  const candidates = ["chromium-1228", "chromium-1217"].map((revision) => path.join(
    process.env.HOME || "", `Library/Caches/ms-playwright/${revision}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`,
  ));
  const binary = candidates.find((candidate) => fs.existsSync(candidate));
  if (!binary) throw new Error("No Chrome for Testing binary found in ~/Library/Caches/ms-playwright");
  return binary;
}
async function extensionWorker(context) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const worker = context.serviceWorkers().find((item) => item.url().startsWith("chrome-extension://"));
    if (worker) return worker;
    await sleep(250);
  }
  throw new Error("extension service worker did not start");
}
async function setSettings(worker, settings) {
  await worker.evaluate(async (next) => chrome.storage.local.set({ settings: next }), settings);
}
async function fanout(worker, tabId, type, payload = {}) {
  return worker.evaluate(async (input) => {
    const frames = await chrome.webNavigation.getAllFrames({ tabId: input.tabId });
    const results = await Promise.all(frames.map(async ({ frameId }) => {
      try {
        return { frameId, ok: true, response: await chrome.tabs.sendMessage(input.tabId, { type: input.type, payload: input.payload }, { frameId }) };
      } catch (error) { return { frameId, ok: false, error: String(error?.message || error) }; }
    }));
    return { ok: results.some((result) => result.ok && result.response?.ok), results };
  }, { tabId, type, payload });
}
async function tabCoverage(worker, tabId) {
  return worker.evaluate(async (id) => {
    const frames = await chrome.webNavigation.getAllFrames({ tabId: id });
    const snapshots = await Promise.all(frames.map(async ({ frameId }) => {
      try { return (await chrome.tabs.sendMessage(id, { type: "COVERAGE_GET" }, { frameId }))?.coverage || null; } catch { return null; }
    }));
    const total = { eligible: 0, queued: 0, translated: 0, injected: 0, failed: 0, unsupported: 0, graphicsEligible: 0, graphicsControls: 0, ocrAttempted: 0, ocrSucceeded: 0, byReason: {} };
    for (const snapshot of snapshots) {
      if (!snapshot) { total.unsupported += 1; total.byReason["unreachable-frame"] = (total.byReason["unreachable-frame"] || 0) + 1; continue; }
      for (const key of ["eligible", "queued", "translated", "injected", "failed", "unsupported", "graphicsEligible", "graphicsControls", "ocrAttempted", "ocrSucceeded"]) total[key] += Number(snapshot[key] || 0);
      for (const [reason, count] of Object.entries(snapshot.byReason || {})) total.byReason[reason] = (total.byReason[reason] || 0) + Number(count);
    }
    return total;
  }, tabId);
}
async function waitFor(page, predicate, description, timeout = 45000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await page.evaluate(predicate)) return;
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function popupReadiness(context, extId, worker) {
  // Three independent cold documents: only three slow runs are a failure.
  await setSettings(worker, {
    settingsSchemaVersion: 2,
    providers: [{ id: "on-device", name: "On-device (Chrome, private)", adapter: "on-device", apiUrl: "", apiKey: "", model: "", requiresKey: false, enabled: true }],
    defaultProviderId: "on-device", fallbackProviderIds: [], sourceLang: "zh-CN", targetLang: "de", displayMode: "translation",
    autoTranslateDomains: [], translateAttributes: ["alt", "title", "aria-label", "placeholder"], translateSvgText: true,
  });
  const timings = []; const capabilities = [];
  for (let run = 0; run < 3; run += 1) {
    const popup = await context.newPage();
    await popup.addInitScript(() => {
      window.__e2eCapability = { started: null, settled: null };
      window.Translator = { availability() { window.__e2eCapability.started = performance.now(); return Promise.resolve("available").then((v) => { window.__e2eCapability.settled = performance.now(); return v; }); } };
    });
    const started = Date.now();
    await popup.goto(`chrome-extension://${extId}/popup/popup.html`);
    await popup.waitForFunction(() => document.querySelectorAll("#source option").length >= 195 && document.querySelectorAll("#target option").length >= 194 && document.querySelector("#translate")?.onclick);
    timings.push(Date.now() - started); await popup.waitForTimeout(30);
    const runInfo = await popup.evaluate(() => ({
      capability: window.__e2eCapability,
      sourceOptionCount: document.querySelectorAll("#source option").length,
      targetOptionCount: document.querySelectorAll("#target option").length,
    }));
    assert.ok(runInfo.sourceOptionCount >= 195, `source languages missing: ${runInfo.sourceOptionCount}`);
    assert.ok(runInfo.targetOptionCount >= 194, `target languages missing: ${runInfo.targetOptionCount}`);
    capabilities.push(runInfo.capability); await popup.close();
  }
  log(`popup controls-ready cold runs: ${timings.join(", ")} ms; capability probe: ${JSON.stringify(capabilities)}`);
  assert.ok(timings.filter((value) => value > 750).length < 3, `controls-ready exceeded 750ms in all cold runs: ${timings.join(", ")}`);
  return { timings, capabilities };
}
async function settingsChecks(context, extId) {
  const settings = await context.newPage(); await settings.goto(`chrome-extension://${extId}/settings/settings.html`);
  await settings.waitForFunction(() => document.querySelectorAll("#preset-list button").length > 0);
  const info = await settings.evaluate(() => ({
    presets: [...document.querySelectorAll("#preset-list button")].map((button) => button.textContent.replace(/^\+\s*/, "").trim()),
    sourceOptionCount: document.querySelectorAll("#source option").length,
    targetOptionCount: document.querySelectorAll("#target option").length,
  }));
  for (const name of ["Google Gemini", "Kimi (Moonshot)", "MiniMax", "Zhipu GLM (Z.ai)", "Custom (OpenAI-compatible)"]) assert.ok(info.presets.includes(name), `missing provider preset: ${name}`);
  await settings.screenshot({ path: path.join(SCREENSHOT_DIR, "settings.png"), fullPage: true }); await settings.close();
  return info;
}
async function ocrChecks(page, worker, tabId) {
  // Keep enough viewport space below the image for the fixed popover. A normal
  // locator auto-scroll can place the source at the bottom edge, which makes a
  // correct popover physically impossible to click in an offscreen Chrome run.
  await page.evaluate(() => { const rect = document.querySelector("#ocr-image").getBoundingClientRect(); scrollTo(0, scrollY + rect.top - 100); });
  await page.waitForTimeout(100);
  await page.locator("#ocr-image").hover(); await page.locator("[data-xlate-ocr-button]").nth(0).click();
  // Distinguish the three possible failures: control discovery/click, an
  // offscreen recognition failure (popover with an empty state), or translation
  // failure (a row whose translated value is an error). Do not hide any under a
  // selector that only waits for the happy-path row.
  try {
    await page.waitForSelector("[data-xlate-ocr-popover]", { timeout: 45000 });
  } catch (error) {
    const snapshot = await tabCoverage(worker, tabId);
    const contexts = await worker.evaluate(async () => chrome.runtime.getContexts ? chrome.runtime.getContexts({}) : []);
    throw new Error(`OCR produced no popover after control click; coverage=${JSON.stringify(snapshot)} contexts=${JSON.stringify(contexts)} cause=${error.message}`);
  }
  const popover = await page.locator("[data-xlate-ocr-popover]").innerText();
  const texts = await page.locator("[data-xlate-ocr-popover] .xlate-ocr-translated").allTextContents();
  assert.ok(texts.some((text) => text.trim().startsWith("DE:") && text.trim().length > 3), `bundled OCR did not produce translated text: ${texts.join(" | ")}`);
  await page.locator("[data-xlate-ocr-overlay-toggle]").click();
  const inside = () => page.evaluate(() => {
    const source = document.querySelector("#ocr-image").getBoundingClientRect();
    return [...document.querySelectorAll("[data-xlate-ocr-label]")].every((label) => { const rect = label.getBoundingClientRect(); return rect.left >= source.left - 1 && rect.top >= source.top - 1 && rect.right <= source.right + 1 && rect.bottom <= source.bottom + 1; });
  });
  assert.ok(await inside(), "OCR overlay is outside its source image");
  await page.evaluate(() => scrollTo(0, 120)); await page.setViewportSize({ width: 1100, height: 700 }); await page.waitForTimeout(200);
  assert.ok(await inside(), "OCR overlay escaped its source image after scroll/resize");
  // The fixed popover can legitimately extend beyond an offscreen window after
  // rows have been added. Closing it is cleanup for the canvas pass, not the
  // interaction under test (the image control and overlay toggle used real
  // pointer clicks above), so dispatch its own handler without moving layout.
  await page.locator("[data-xlate-ocr-close]").evaluate((button) => button.click());
  await page.locator("#ocr-canvas").hover(); await page.locator("[data-xlate-ocr-button]").nth(1).click();
  await page.waitForSelector("[data-xlate-ocr-popover]", { timeout: 240000 });
  const snapshot = await tabCoverage(worker, tabId);
  assert.ok(snapshot?.ocrAttempted >= 2 && snapshot?.ocrSucceeded >= 1, `OCR coverage missing: ${JSON.stringify(snapshot)}`);
  return { texts, snapshot };
}

let context; let serverStarted = false;
try {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true }); await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve)); serverStarted = true;
  assert.ok(fs.existsSync(path.join(EXT, "manifest.json")), `Chrome build missing: ${EXT}`);
  fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
  context = await chromium.launchPersistentContext(PROFILE_DIR, { executablePath: chromeForTesting(), headless: false, viewport: { width: 1200, height: 800 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--window-position=-32000,-32000", "--no-first-run"] });
  const worker = await extensionWorker(context); const extId = new URL(worker.url()).host;
  log("extension id:", extId);
  const popup = await popupReadiness(context, extId, worker);
  const settings = await settingsChecks(context, extId); log(`provider presets: ${settings.presets.length}`);
  await setSettings(worker, {
    settingsSchemaVersion: 2,
    providers: [{ id: "e2e-local", name: "E2E Local", adapter: "openai-compat", apiUrl: `${ORIGIN}/v1/chat/completions`, apiKey: "", model: "e2e", requiresKey: false, enabled: true }],
    defaultProviderId: "e2e-local", fallbackProviderIds: [], sourceLang: "zh-CN", targetLang: "de", displayMode: "translation", autoTranslateDomains: [], translateAttributes: ["alt", "title", "aria-label", "placeholder"], translateSvgText: true,
  });
  const page = await context.newPage(); await page.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded" }); await page.waitForSelector("#frame");
  const fixtureTab = await worker.evaluate(async (url) => (await chrome.tabs.query({})).find((tab) => tab.url === url), `${ORIGIN}/`);
  assert.ok(fixtureTab?.id != null, "could not resolve fixture tab");
  let trigger;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    trigger = await fanout(worker, fixtureTab.id, "TRIGGER_TRANSLATE", { sourceLang: "zh-CN", targetLang: "de" });
    if (trigger.ok) break;
    await sleep(500);
  }
  assert.ok(trigger?.ok, `translation fanout failed: ${JSON.stringify(trigger)}`);
  await waitFor(page, () => document.querySelector("#h1")?.textContent.startsWith("DE:"), "initial in-place translation");
  await page.evaluate(() => window.__startE2eDynamics());
  await waitFor(page, () => {
    const shadow = document.querySelector("#shadow-host")?.shadowRoot?.textContent || "";
    const late = document.querySelector("#late-shadow-host")?.shadowRoot?.textContent || "";
    return document.querySelector("#reveal")?.textContent.startsWith("DE:") && document.querySelector("#character-data")?.textContent.startsWith("DE:") && document.querySelector("#lazy-node")?.textContent.startsWith("DE:") && shadow.startsWith("DE:") && late.startsWith("DE:");
  }, "reveal, characterData, lazy and open-shadow translation");
  const frame = page.frames().find((candidate) => candidate !== page.mainFrame() && candidate.url().startsWith("about:srcdoc")); assert.ok(frame, "fixture iframe missing");
  await frame.waitForFunction(() => document.body.textContent.startsWith("DE:"), null, { timeout: 45000 });
  const replacement = await page.evaluate(() => {
    const visibleHan = (root) => { const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const hits = []; for (let node = walker.nextNode(); node; node = walker.nextNode()) { const parent = node.parentElement; if (!parent || parent.closest("script,style,[data-xlate-ui]")) continue; const style = getComputedStyle(parent); if (style.display !== "none" && style.visibility !== "hidden" && /\p{Script=Han}/u.test(node.nodeValue || "")) hits.push({ text: node.nodeValue.trim(), parent: parent.outerHTML.slice(0, 160) }); } return hits; };
    const link = document.querySelector("#clickable"); link.click();
    return { text: link.textContent, href: link.getAttribute("href"), clicked: location.hash === "#clicked", visibleHan: visibleHan(document.body), attrs: ["alt", "title"].map((name) => document.querySelector("#ocr-image").getAttribute(name)).concat(document.querySelector("#search").getAttribute("placeholder"), document.querySelector("#search").getAttribute("aria-label")), svg: document.querySelector("#svg-text").textContent };
  });
  assert.equal(replacement.href, "#clicked"); assert.ok(replacement.clicked); assert.ok(replacement.text.startsWith("DE:")); assert.equal(replacement.visibleHan.length, 0, `eligible visible Han remains: ${JSON.stringify(replacement.visibleHan)}`);
  replacement.attrs.forEach((value) => assert.ok(value?.startsWith("DE:"), `attribute not translated: ${value}`)); assert.ok(replacement.svg.startsWith("DE:"), `SVG not translated: ${replacement.svg}`);
  const domCoverage = await tabCoverage(worker, fixtureTab.id); assert.ok(domCoverage?.eligible > 0); assert.equal(domCoverage.failed, 0, JSON.stringify(domCoverage)); assert.equal(domCoverage.eligible, domCoverage.injected, JSON.stringify(domCoverage));
  log("runtime DOM coverage:", JSON.stringify(domCoverage));
  const ocr = await ocrChecks(page, worker, fixtureTab.id); log("bundled OCR:", JSON.stringify(ocr.texts));
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "chrome-e2e.png"), fullPage: true });
  log("E2E RESULT: PASS", JSON.stringify({ popup, replacement, coverage: ocr.snapshot }));
} finally {
  await context?.close().catch(() => {}); if (serverStarted) await new Promise((resolve) => server.close(resolve));
}
