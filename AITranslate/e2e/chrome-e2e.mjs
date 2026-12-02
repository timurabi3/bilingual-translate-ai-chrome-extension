// Deterministic real-Chrome E2E for the shipped extension bundle. The fixture
// talks only to the local OpenAI-compatible server below.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(__dirname, "../extension/dist/chrome");
const SCREENSHOT_DIR = path.join(__dirname, "screenshots");
const PROFILE_DIR = path.join(__dirname, ".profile-e2e");
const PORT = 8741;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const FRAME_PORT = 8742;
const FRAME_ORIGIN = `http://127.0.0.1:${FRAME_PORT}`;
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
  <a id="open-next" href="/next" target="_blank">Open next page</a>
  <div id="reveal" title="稍后标题">稍后显示</div><p id="character-data">初始文本</p><div id="lazy-target"></div>
  <iframe id="frame" srcdoc="<!doctype html><html lang='zh-CN'><body><button title='框架标题'>框架按钮</button></body></html>"></iframe>
  <div id="shadow-host"></div><div id="closed-shadow-host"></div><input id="search" placeholder="搜索商品" aria-label="搜索输入">
  <img id="ocr-image" alt="立即领取" title="领取图片" width="320" height="120">
  <canvas id="ocr-canvas" width="1200" height="400" style="width:1000px;height:333px"></canvas>
  <canvas id="chinese-ocr-raster" width="1200" height="400" hidden></canvas>
  <svg width="320" height="40" aria-label="优惠图标"><text id="svg-text" x="5" y="26">领券中心</text></svg>
  <script>
    // The fixture retains a large Chinese raster, while the two exercised
    // graphics use distinct English text: the bundled English traineddata
    // deterministically exceeds the production .75 confidence floor in a
    // fresh Chrome profile, and the second result cannot be mistaken for a
    // stale first-image popover.
    const chinese = document.querySelector('#chinese-ocr-raster').getContext('2d'); chinese.fillStyle = '#fff'; chinese.fillRect(0,0,1200,400); chinese.fillStyle = '#000'; chinese.font = 'bold 250px "PingFang SC", "Noto Sans CJK SC", sans-serif'; chinese.textBaseline = 'middle'; chinese.fillText('立即领取',70,220);
    const imageCanvas = document.createElement('canvas'); imageCanvas.width = 1200; imageCanvas.height = 400; const imageDrawing = imageCanvas.getContext('2d'); imageDrawing.fillStyle = '#fff'; imageDrawing.fillRect(0,0,1200,400); imageDrawing.fillStyle = '#000'; imageDrawing.font = 'bold 220px Arial, sans-serif'; imageDrawing.textBaseline = 'middle'; imageDrawing.fillText('GET NOW',70,220);
    const canvas = document.querySelector('#ocr-canvas'); const drawing = canvas.getContext('2d');
    drawing.fillStyle = '#fff'; drawing.fillRect(0,0,canvas.width,canvas.height); drawing.fillStyle = '#000';
    drawing.font = 'bold 210px Arial, sans-serif'; drawing.textBaseline = 'middle'; drawing.fillText('READ THIS',35,220);
    document.querySelector('#ocr-image').src = imageCanvas.toDataURL('image/png');
    const shadow = document.querySelector('#shadow-host').attachShadow({mode:'open'});
    shadow.innerHTML = '<button aria-label="影子标签">影子树文本</button>';
    // This must be made by the page in the MAIN world. The extension can
    // observe the attachShadow hook but cannot inspect a closed root, so it is
    // a real structural unsupported record rather than a hidden DOM unit.
    window.__createClosedShadowForE2e = () => {
      const closedShadow = document.querySelector('#closed-shadow-host').attachShadow({mode:'closed'});
      closedShadow.innerHTML = '<span>封闭影子文本</span>';
    };
    window.__startE2eDynamics = () => {
      document.querySelector('#reveal').style.display = 'block';
      document.querySelector('#character-data').firstChild.nodeValue = '字符数据更新';
      const lazy = document.createElement('p'); lazy.id = 'lazy-node'; lazy.textContent = '懒加载内容'; document.querySelector('#lazy-target').append(lazy);
      const host = document.createElement('div'); host.id = 'late-shadow-host'; document.body.append(host);
      host.attachShadow({mode:'open'}).innerHTML = '<span>动态影子文本</span>';
    };
  </script>
</body></html>`;

const NEXT_PAGE = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Next page</title></head>
<body><h1 id="next-heading">下一页内容</h1><p id="next-copy">这个新窗口也应该自动翻译。</p></body></html>`;

const CAPTCHA_INNER_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>CAPTCHA reader frame</title>
<style>
  body{font:18px/1.4 system-ui;margin:40px;background:#181a1b;color:#eee}
  .captcha-shell{width:680px;padding:18px;background:#242728}
  #prompt-raster{display:block;width:640px;height:86px}
  #captcha-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:2px;margin-top:12px}
  #captcha-grid button{height:150px;padding:0} #captcha-grid canvas{display:block;width:100%;height:150px}
  #captcha-submit{width:100%;height:50px;margin-top:14px}
  #qr-panel{display:flex;gap:20px;align-items:start;margin-top:16px}#qr{width:110px;height:110px}#qr-help{width:250px;height:50px;background-image:linear-gradient(#ddd,#bbb)}
</style></head><body>
  <main>
    <section class="captcha-shell" role="dialog" aria-modal="true" aria-label="Select all images that match the description" lang="zh-CN">
      <p>请选择所有符合描述的图片</p>
      <div class="captcha-prompt-wrapper"><canvas id="prompt-raster" width="1280" height="172"></canvas></div>
      <div id="captcha-grid">${Array.from({ length: 9 }, (_, index) => `<button type="button"><canvas class="tile" width="400" height="300" aria-label="图片 ${index + 1}"></canvas></button>`).join("")}</div>
      <button id="captcha-submit" type="button">提交</button>
    </section>
    <section id="qr-panel"><canvas id="qr" width="220" height="220"></canvas><div id="qr-help"></div></section>
  </main>
  <script>
    window.__captchaActions = { tileClicks: 0, submitClicks: 0 };
    document.querySelectorAll('#captcha-grid button').forEach((button) => button.onclick = () => window.__captchaActions.tileClicks++);
    document.querySelector('#captcha-submit').onclick = () => window.__captchaActions.submitClicks++;
    document.querySelectorAll('.tile').forEach((tile,index)=>{const tileDrawing=tile.getContext('2d');tileDrawing.fillStyle=index%2?'#ddd':'#9cba85';tileDrawing.fillRect(0,0,tile.width,tile.height)});
    const canvas = document.querySelector('#prompt-raster'); const drawing = canvas.getContext('2d');
    drawing.fillStyle='#d6eee1'; drawing.fillRect(0,0,canvas.width,canvas.height);
    let seed=7331; const random=()=>((seed=(seed*48271)%2147483647)/2147483647);
    for(let i=0;i<24000;i++){const shade=145+Math.floor(random()*90);drawing.fillStyle='rgb('+shade+','+Math.min(255,shade+18)+','+shade+')';drawing.fillRect(Math.floor(random()*1280),Math.floor(random()*172),2,2)}
    drawing.fillStyle='#48695a'; drawing.font='600 64px "PingFang SC", "Noto Sans CJK SC", sans-serif'; drawing.textBaseline='middle';
    drawing.fillText('请选择3个自动售货机',100,92);
  </script>
</body></html>`;

const CAPTCHA_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>CAPTCHA host</title>
<style>body{margin:20px;background:#111}iframe{display:block;width:720px;height:1160px;border:6px solid #555;transform:scale(.9);transform-origin:top left}</style>
</head><body><iframe id="captcha-frame" src="${FRAME_ORIGIN}/captcha-inner"></iframe></body></html>`;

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
  if (req.url === "/next") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(NEXT_PAGE); return;
  }
  if (req.url === "/captcha") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(CAPTCHA_PAGE); return;
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(TEST_PAGE);
});
const frameServer = http.createServer((req, res) => {
  if (req.url === "/captcha-inner") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(CAPTCHA_INNER_PAGE);
    return;
  }
  res.writeHead(404);
  res.end("not found");
});

function chromeForTesting() {
  const defaultBin = chromium.executablePath();
  if (defaultBin && fs.existsSync(defaultBin)) return defaultBin;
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
      try { return { frameId, coverage: (await chrome.tabs.sendMessage(id, { type: "COVERAGE_GET" }, { frameId }))?.coverage || null }; } catch { return { frameId, coverage: null }; }
    }));
    // Recent entries are diagnostic evidence, not page payloads. Keep their
    // frame identity while bounding them and removing any accidental data URL
    // or key-looking value before an assertion ever logs the aggregate.
    const safe = (value) => String(value ?? "")
      .replace(/data:[^,\s]*,[^\s]*/giu, "[redacted-data-url]")
      .replace(/api[_ -]?key\s*[:=]\s*\S+/giu, "[redacted-api-key]");
    const total = { eligible: 0, queued: 0, translated: 0, injected: 0, failed: 0, unsupported: 0, graphicsEligible: 0, graphicsControls: 0, ocrAttempted: 0, ocrSucceeded: 0, byReason: {}, recent: [] };
    for (const { frameId, coverage: snapshot } of snapshots) {
      if (!snapshot) { total.unsupported += 1; total.byReason["unreachable-frame"] = (total.byReason["unreachable-frame"] || 0) + 1; continue; }
      for (const key of ["eligible", "queued", "translated", "injected", "failed", "unsupported", "graphicsEligible", "graphicsControls", "ocrAttempted", "ocrSucceeded"]) total[key] += Number(snapshot[key] || 0);
      for (const [reason, count] of Object.entries(snapshot.byReason || {})) total.byReason[reason] = (total.byReason[reason] || 0) + Number(count);
      for (const entry of Array.isArray(snapshot.recent) ? snapshot.recent : []) total.recent.push({ frameId, type: safe(entry?.type || "unknown"), unitId: safe(entry?.unitId), preview: safe(entry?.preview), timestamp: Number(entry?.timestamp || 0) });
    }
    total.recent.sort((a, b) => b.timestamp - a.timestamp); total.recent.splice(50);
    return total;
  }, tabId);
}
async function waitForCoverage(worker, tabId, predicate, description, timeout = 45000) {
  const end = Date.now() + timeout;
  let coverage;
  while (Date.now() < end) {
    coverage = await tabCoverage(worker, tabId);
    if (predicate(coverage)) return coverage;
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${description}: ${JSON.stringify(coverage)}`);
}
async function waitFor(page, predicate, description, timeout = 45000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await page.evaluate(predicate)) return;
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

function onDeviceSettings() {
  return {
    settingsSchemaVersion: 2,
    providers: [{ id: "on-device", name: "On-device (Chrome, private)", adapter: "on-device", apiUrl: "", apiKey: "", model: "", requiresKey: false, enabled: true }],
    defaultProviderId: "on-device", fallbackProviderIds: [], sourceLang: "zh-CN", targetLang: "de", displayMode: "translation",
    autoTranslateDomains: [], translateAttributes: ["alt", "title", "aria-label", "placeholder"], translateSvgText: true,
  };
}
async function measurePopupControls(context, extId) {
  const popup = await context.newPage();
  await popup.addInitScript(() => {
    window.__e2eCapability = { started: null, settled: null };
    window.Translator = { availability() { window.__e2eCapability.started = performance.now(); return Promise.resolve("available").then((v) => { window.__e2eCapability.settled = performance.now(); return v; }); } };
  });
  const started = performance.now();
  await popup.goto(`chrome-extension://${extId}/popup/popup.html`);
  await popup.waitForFunction(() => document.querySelectorAll("#source option").length >= 195 && document.querySelectorAll("#target option").length >= 194 && document.querySelector("#translate")?.onclick && document.querySelector("#read-region")?.onclick);
  const controlsReadyMs = performance.now() - started;
  await popup.waitForTimeout(30);
  const result = await popup.evaluate(() => ({ capability: window.__e2eCapability, sourceOptionCount: document.querySelectorAll("#source option").length, targetOptionCount: document.querySelectorAll("#target option").length, regionReaderLabel: document.querySelector("#read-region")?.textContent?.trim() }));
  await popup.close();
  assert.ok(result.sourceOptionCount >= 195, `source languages missing: ${result.sourceOptionCount}`);
  assert.ok(result.targetOptionCount >= 194, `target languages missing: ${result.targetOptionCount}`);
  assert.match(result.regionReaderLabel, /CAPTCHA|image text/i, `manual region OCR control missing: ${JSON.stringify(result)}`);
  return { controlsReadyMs, capability: result.capability };
}
async function mainProfilePopupReadiness(context, extId) {
  // This first popup load belongs to the already-running main profile. Keep it
  // explicitly separate from both the three isolated cold profiles and the
  // later genuine warm reopen, so the output cannot mislabel startup work.
  const startup = await measurePopupControls(context, extId);
  const warm = await measurePopupControls(context, extId);
  return { startup, warm };
}
async function coldPopupReadiness() {
  const runs = [];
  for (let run = 0; run < 3; run += 1) {
    const profile = `${PROFILE_DIR}-cold-${run}`;
    fs.rmSync(profile, { recursive: true, force: true });
    const context = await chromium.launchPersistentContext(profile, { executablePath: chromeForTesting(), headless: false, viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--window-position=-32000,-32000", "--no-first-run"] });
    try {
      const worker = await extensionWorker(context);
      await setSettings(worker, onDeviceSettings());
      runs.push(await measurePopupControls(context, new URL(worker.url()).host));
    } finally {
      await context.close();
      fs.rmSync(profile, { recursive: true, force: true });
    }
  }
  const timings = runs.map((run) => Math.round(run.controlsReadyMs));
  log(`popup controls-ready genuine cold runs: ${timings.join(", ")} ms; capability probes: ${JSON.stringify(runs.map((run) => run.capability))}`);
  assert.ok(timings.filter((value) => value > 750).length < 3, `controls-ready exceeded 750ms in all three fresh browser/profile runs: ${timings.join(", ")}`);
  return { timings, capabilities: runs.map((run) => run.capability) };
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
async function ocrChecks(page, worker, tabId, { retranslateAfterFirstOcr }) {
  async function placeGraphic(selector, reserve = 260) {
    await page.evaluate(({ graphicSelector, bottomReserve }) => {
      const rect = document.querySelector(graphicSelector).getBoundingClientRect();
      scrollTo(0, scrollY + rect.top - Math.max(30, (innerHeight - rect.height - bottomReserve) / 2));
    }, { graphicSelector: selector, bottomReserve: reserve });
    await page.waitForTimeout(120);
  }
  const viewportBoxes = () => page.evaluate(() => {
    const box = (element) => { const rect = element.getBoundingClientRect(); return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }; };
    const source = box(document.querySelector("#ocr-image"));
    const control = box(document.querySelector("[data-xlate-ocr-button]"));
    const popover = box(document.querySelector("[data-xlate-ocr-popover]"));
    const action = box(document.querySelector("[data-xlate-ocr-overlay-toggle]"));
    const inside = (rect) => rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
    return { viewport: { width: innerWidth, height: innerHeight }, source, control, popover, action, sourceVisible: inside(source), controlVisible: inside(control), popoverVisible: inside(popover), actionVisible: inside(action) };
  });
  const popoverRows = () => page.locator("[data-xlate-ocr-popover] .xlate-ocr-row").evaluateAll((rows) => rows.map((row) => ({
    original: row.querySelector(".xlate-ocr-original")?.textContent?.replace(/\s+/g, " ").trim() || "",
    translated: row.querySelector(".xlate-ocr-translated")?.textContent?.replace(/\s+/g, " ").trim() || "",
    confidence: Number.parseInt(row.querySelector(".xlate-ocr-confidence")?.textContent || "0", 10) / 100,
  })));
  async function waitForOcrCount(attempted, succeeded, description, timeout = 240000) {
    const deadline = Date.now() + timeout;
    let snapshot; let frameDetails;
    while (Date.now() < deadline) {
      snapshot = await tabCoverage(worker, tabId);
      if (snapshot.ocrAttempted >= attempted && snapshot.ocrSucceeded >= succeeded) break;
      if (snapshot.ocrAttempted >= attempted) {
        frameDetails = await worker.evaluate(async (id) => {
          const frames = await chrome.webNavigation.getAllFrames({ tabId: id });
          return Promise.all(frames.map(async ({ frameId }) => {
            try { return { frameId, coverage: (await chrome.tabs.sendMessage(id, { type: "COVERAGE_GET" }, { frameId }))?.coverage || null }; }
            catch (error) { return { frameId, error: String(error?.message || error) }; }
          }));
        }, tabId);
        if (frameDetails.some((frame) => frame.coverage?.recent?.some((entry) => entry.type === "ocr-failure"))) break;
      }
      await sleep(200);
    }
    assert.equal(snapshot?.ocrAttempted, attempted, `${description} attempt counter is stale or inflated: ${JSON.stringify(snapshot)}`);
    if (snapshot?.ocrSucceeded !== succeeded) {
      const capture = await worker.evaluate(async () => {
        const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
        return { active: active ? { id: active.id, url: active.url } : null, dataUrl: await chrome.tabs.captureVisibleTab(active?.windowId, { format: "png" }) };
      });
      const diagnosticPath = path.join(os.tmpdir(), "aitranslate-e2e-ocr-failure.png");
      fs.writeFileSync(diagnosticPath, Buffer.from(capture.dataUrl.split(",")[1], "base64"));
      const geometry = await page.evaluate(() => { const rect = document.querySelector("#ocr-canvas").getBoundingClientRect(); return { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, devicePixelRatio, visibilityState: document.visibilityState }; });
      throw new Error(`${description} success counter is stale or incomplete: snapshot=${JSON.stringify(snapshot)} frames=${JSON.stringify(frameDetails)} active=${JSON.stringify(capture.active)} geometry=${JSON.stringify(geometry)} capture=${diagnosticPath}`);
    }
    return snapshot;
  }
  function assertRasterRow(rows, expected) {
    const normalized = expected.toUpperCase();
    const match = rows.find((row) => row.original.toUpperCase() === normalized);
    assert.ok(match, `OCR popover does not belong to raster ${expected}: ${JSON.stringify(rows)}`);
    assert.ok(match.translated.toUpperCase().includes(normalized) && match.translated.startsWith("DE:"), `OCR translation does not correspond to ${expected}: ${JSON.stringify(match)}`);
    assert.ok(match.confidence >= 0.75, `OCR confidence fell below the production .75 floor for ${expected}: ${JSON.stringify(match)}`);
    return match;
  }
  const initial = await tabCoverage(worker, tabId);
  assert.equal(initial.ocrAttempted, 0, `OCR attempts must start fresh: ${JSON.stringify(initial)}`);
  assert.equal(initial.ocrSucceeded, 0, `OCR successes must start fresh: ${JSON.stringify(initial)}`);
  await placeGraphic("#ocr-image");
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
  const imageSnapshot = await waitForOcrCount(1, 1, "first image OCR");
  const imageRows = await popoverRows();
  const imageMatch = assertRasterRow(imageRows, "GET NOW");
  const firstImageOcrHistory = imageSnapshot.recent.filter((entry) => entry.type === "ocr" && entry.preview.includes("GET NOW"));
  assert.ok(firstImageOcrHistory.length > 0, `first GET NOW OCR has no retained recent-history evidence: ${JSON.stringify(imageSnapshot)}`);
  const boxesBeforeToggle = await viewportBoxes();
  assert.ok(boxesBeforeToggle.sourceVisible && boxesBeforeToggle.controlVisible && boxesBeforeToggle.popoverVisible && boxesBeforeToggle.actionVisible, `OCR controls are not interactable in viewport: ${JSON.stringify(boxesBeforeToggle)}`);
  await page.locator("[data-xlate-ocr-overlay-toggle]").click();
  const geometry = () => page.evaluate(() => {
    const source = document.querySelector("#ocr-image").getBoundingClientRect();
    const labels = [...document.querySelectorAll("[data-xlate-ocr-label]")].map((label) => label.getBoundingClientRect());
    const control = document.querySelector("[data-xlate-ocr-button]").getBoundingClientRect();
    const popover = document.querySelector("[data-xlate-ocr-popover]").getBoundingClientRect();
    const labelsInside = labels.every((rect) => rect.width > 0 && rect.height > 0 && rect.left >= source.left - 1 && rect.top >= source.top - 1 && rect.right <= source.right + 1 && rect.bottom <= source.bottom + 1);
    const controlInside = control.left >= source.left - 2 && control.top >= source.top - 2 && control.right <= source.right + 2 && control.bottom <= source.bottom + 2;
    const popoverAttached = popover.width > 0 && popover.height > 0 && Math.abs(popover.left - Math.max(8, source.left)) <= 2 && Math.abs(popover.top - (source.bottom + 8)) <= 2;
    return { labels: labels.length, labelsInside, control: { width: control.width, height: control.height }, controlInside, popover: { width: popover.width, height: popover.height }, popoverAttached, overlayAction: document.querySelector("[data-xlate-ocr-overlay-toggle]")?.textContent };
  });
  const beforeScroll = await geometry();
  assert.ok(beforeScroll.labels >= 1 && beforeScroll.labelsInside && beforeScroll.control.width > 0 && beforeScroll.control.height > 0 && beforeScroll.controlInside && beforeScroll.popover.width > 0 && beforeScroll.popover.height > 0 && beforeScroll.popoverAttached && beforeScroll.overlayAction === "Hide overlay", `OCR overlay/control/popover geometry is invalid: ${JSON.stringify(beforeScroll)}`);
  await page.evaluate(() => scrollBy(0, 80)); await page.setViewportSize({ width: 1100, height: 700 }); await page.waitForTimeout(200);
  const afterScroll = await geometry();
  assert.ok(afterScroll.labels >= 1 && afterScroll.labelsInside && afterScroll.control.width > 0 && afterScroll.control.height > 0 && afterScroll.controlInside && afterScroll.popover.width > 0 && afterScroll.popover.height > 0 && afterScroll.popoverAttached && afterScroll.overlayAction === "Hide overlay", `OCR geometry failed after scroll/resize: ${JSON.stringify(afterScroll)}`);
  const retranslationSnapshot = await retranslateAfterFirstOcr(imageSnapshot, firstImageOcrHistory);

  // The first OCR UI must be physically gone before the screenshot-backed
  // canvas read. Otherwise captureVisibleTab can OCR GET NOW and the popover's
  // own Hide overlay / Retry / Close controls instead of the canvas pixels.
  await placeGraphic("#ocr-image");
  await page.locator("[data-xlate-ocr-overlay-toggle]").click();
  await page.waitForFunction(() => document.querySelectorAll("[data-xlate-ocr-label]").length === 0 && document.querySelector("[data-xlate-ocr-overlay-toggle]")?.textContent === "Overlay on image");
  await page.locator("[data-xlate-ocr-close]").click();
  await page.waitForFunction(() => !document.querySelector("[data-xlate-ocr-popover]") && !document.querySelector("[data-xlate-ocr-label]"));

  await placeGraphic("#ocr-canvas", 220);
  const canvasClear = await page.evaluate(() => {
    const source = document.querySelector("#ocr-canvas").getBoundingClientRect();
    const targetControl = document.querySelectorAll("[data-xlate-ocr-button]")[1];
    const overlaps = (a, b) => a.width > 0 && a.height > 0 && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const visibleOcrUi = [...document.querySelectorAll("[data-xlate-ocr-popover],[data-xlate-ocr-label],[data-xlate-ocr-button]")].filter((element) => {
      if (element === targetControl) return false;
      const style = getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0 && overlaps(element.getBoundingClientRect(), source);
    });
    const ownControl = targetControl.getBoundingClientRect();
    return { popovers: document.querySelectorAll("[data-xlate-ocr-popover]").length, labels: document.querySelectorAll("[data-xlate-ocr-label]").length, targetControlInside: ownControl.width > 0 && ownControl.height > 0 && ownControl.left >= source.left - 2 && ownControl.top >= source.top - 2 && ownControl.right <= source.right + 2 && ownControl.bottom <= source.bottom + 2, overlappingStaleOcrUi: visibleOcrUi.map((element) => element.outerHTML.slice(0, 120)) };
  });
  assert.deepEqual(canvasClear, { popovers: 0, labels: 0, targetControlInside: true, overlappingStaleOcrUi: [] }, `first-image OCR UI overlaps the second raster: ${JSON.stringify(canvasClear)}`);
  await page.locator("#ocr-canvas").hover(); await page.locator("[data-xlate-ocr-button]").nth(1).click();
  await page.locator("[data-xlate-ocr-button]").nth(1).blur();
  const canvasBox = await page.locator("#ocr-canvas").boundingBox();
  assert.ok(canvasBox, "second canvas has no clickable geometry");
  // Re-enter the source away from its control, then leave it. The controller's
  // pointerleave handler can now clear data-visible because the button itself
  // is no longer hovered, keeping the screenshot crop free of extension UI.
  await page.mouse.move(canvasBox.x + 20, canvasBox.y + 20);
  await page.mouse.move(4, 4);
  await page.waitForFunction(() => [...document.querySelectorAll("[data-xlate-ocr-button]")].every((button) => Number(getComputedStyle(button).opacity) === 0));
  const canvasSnapshot = await waitForOcrCount(2, 2, "second canvas OCR");
  await page.waitForSelector("[data-xlate-ocr-popover] .xlate-ocr-row", { timeout: 240000 });
  const canvasRows = await popoverRows();
  const canvasMatch = assertRasterRow(canvasRows, "READ THIS");
  assert.ok(canvasRows.every((row) => row.original.toUpperCase() !== "GET NOW"), `second popover reused the first raster: ${JSON.stringify(canvasRows)}`);
  return { imageRows, imageMatch, imageSnapshot, firstImageOcrHistory, retranslationSnapshot, canvasRows, canvasMatch, snapshot: canvasSnapshot };
}

async function captchaReaderChecks(context, worker) {
  const page = await context.newPage();
  await page.goto(`${ORIGIN}/captcha`, { waitUntil: "domcontentloaded" });
  let challengeFrame;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    challengeFrame = page.frames().find((candidate) => candidate.url() === `${FRAME_ORIGIN}/captcha-inner`);
    if (challengeFrame) break;
    await sleep(100);
  }
  assert.ok(challengeFrame, "cross-origin CAPTCHA frame missing");
  await challengeFrame.waitForLoadState("domcontentloaded");
  const tab = await worker.evaluate(async (url) => (await chrome.tabs.query({})).find((candidate) => candidate.url === url), `${ORIGIN}/captcha`);
  assert.ok(tab?.id != null, "could not resolve CAPTCHA fixture tab");
  const trigger = await fanout(worker, tab.id, "TRIGGER_TRANSLATE", {
    sourceLang: "auto",
    targetLang: "de",
    displayMode: "translation",
  });
  assert.ok(trigger.ok, `CAPTCHA fixture translation fanout failed: ${JSON.stringify(trigger)}`);
  await challengeFrame.waitForSelector("[data-xlate-captcha-reader]", { state: "visible" });
  const before = await challengeFrame.evaluate(() => ({
    label: document.querySelector("[data-xlate-captcha-reader]")?.textContent,
    readerCount: document.querySelectorAll("[data-xlate-captcha-reader]").length,
    actions: window.__captchaActions,
  }));
  assert.equal(before.label, "CAPTCHA lesen");
  assert.equal(before.readerCount, 1, `CAPTCHA fixture exposed duplicate reader controls: ${JSON.stringify(before)}`);
  assert.deepEqual(before.actions, { tileClicks: 0, submitClicks: 0 });

  await challengeFrame.locator("[data-xlate-captcha-reader]").click();
  await challengeFrame.waitForSelector("[data-xlate-ocr-popover]", { timeout: 240000 });
  const result = await challengeFrame.evaluate(() => ({
    original: document.querySelector(".xlate-ocr-original")?.textContent || "",
    translated: document.querySelector(".xlate-ocr-translated")?.textContent || "",
    confidence: document.querySelector(".xlate-ocr-confidence")?.textContent || "",
    empty: document.querySelector(".xlate-ocr-empty")?.textContent || "",
    actions: window.__captchaActions,
  }));
  const coverage = await tabCoverage(worker, tab.id);
  assert.equal(result.original.replace(/\s+/gu, ""), "请选择3个自动售货机", `CAPTCHA OCR returned the wrong text: ${JSON.stringify(result)}`);
  assert.ok(result.translated.startsWith("DE:"), `CAPTCHA OCR result was not translated: ${JSON.stringify(result)}`);
  assert.deepEqual(result.actions, { tileClicks: 0, submitClicks: 0 }, `CAPTCHA reader interacted with challenge controls: ${JSON.stringify(result)}`);

  await challengeFrame.locator("[data-xlate-ocr-close]").click();
  const manualStart = await worker.evaluate(async ({ tabId }) => {
    return chrome.tabs.sendMessage(tabId, {
      type: "START_REGION_OCR",
      payload: { sourceLang: "auto", targetLang: "de", providerId: "e2e-local" },
    }, { frameId: 0 });
  }, { tabId: tab.id });
  assert.ok(manualStart?.ok, `manual region OCR did not start: ${JSON.stringify(manualStart)}`);
  await page.waitForSelector("[data-xlate-region-layer]", { state: "visible" });
  const promptBox = await challengeFrame.locator("#prompt-raster").boundingBox();
  assert.ok(promptBox?.width > 200 && promptBox?.height > 20, `CAPTCHA prompt box unavailable: ${JSON.stringify(promptBox)}`);
  await page.mouse.move(promptBox.x + 3, promptBox.y + 3);
  await page.mouse.down();
  await page.mouse.move(promptBox.x + promptBox.width - 3, promptBox.y + promptBox.height - 3, { steps: 4 });
  await page.mouse.up();
  await page.waitForSelector("[data-xlate-ocr-popover]", { timeout: 240000 });
  const manual = await page.evaluate(() => ({
    original: document.querySelector(".xlate-ocr-original")?.textContent || "",
    translated: document.querySelector(".xlate-ocr-translated")?.textContent || "",
    selectionStillVisible: Boolean(document.querySelector("[data-xlate-region-layer]")),
  }));
  manual.actions = await challengeFrame.evaluate(() => window.__captchaActions);
  assert.equal(manual.original.replace(/\s+/gu, ""), "请选择3个自动售货机", `manual region OCR returned the wrong text: ${JSON.stringify(manual)}`);
  assert.ok(manual.translated.startsWith("DE:"), `manual region OCR was not translated: ${JSON.stringify(manual)}`);
  assert.equal(manual.selectionStillVisible, false, `manual selection was baked into the screenshot: ${JSON.stringify(manual)}`);
  assert.deepEqual(manual.actions, { tileClicks: 0, submitClicks: 0 }, `manual region OCR interacted with challenge controls: ${JSON.stringify(manual)}`);
  await page.close();
  return { automatic: result, manual, coverage };
}

let context; let serverStarted = false; let frameServerStarted = false;
try {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve)); serverStarted = true;
  await new Promise((resolve) => frameServer.listen(FRAME_PORT, "127.0.0.1", resolve)); frameServerStarted = true;
  assert.ok(fs.existsSync(path.join(EXT, "manifest.json")), `Chrome build missing: ${EXT}`);
  const coldPopup = await coldPopupReadiness();
  fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
  context = await chromium.launchPersistentContext(PROFILE_DIR, { executablePath: chromeForTesting(), headless: false, viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--window-position=-32000,-32000", "--no-first-run"] });
  const worker = await extensionWorker(context); const extId = new URL(worker.url()).host;
  log("extension id:", extId);
  await setSettings(worker, onDeviceSettings());
  const mainProfilePopup = await mainProfilePopupReadiness(context, extId);
  const startupPopup = mainProfilePopup.startup;
  const warmPopup = mainProfilePopup.warm;
  log(`popup controls-ready main-profile startup (first popup load): ${Math.round(startupPopup.controlsReadyMs)} ms; capability probe: ${JSON.stringify(startupPopup.capability)}`);
  log(`popup controls-ready genuine warm reopen (same main context/profile): ${Math.round(warmPopup.controlsReadyMs)} ms; capability probe: ${JSON.stringify(warmPopup.capability)}`);
  const settings = await settingsChecks(context, extId); log(`provider presets: ${settings.presets.length}`);
  const e2eSettings = {
    settingsSchemaVersion: 2,
    providers: [{ id: "e2e-local", name: "E2E Local", adapter: "openai-compat", apiUrl: `${ORIGIN}/v1/chat/completions`, apiKey: "", model: "e2e", requiresKey: false, enabled: true }],
    defaultProviderId: "e2e-local", fallbackProviderIds: [], sourceLang: "zh-CN", targetLang: "de", displayMode: "bilingual", autoTranslateDomains: [], translateAttributes: ["alt", "title", "aria-label", "placeholder"], translateSvgText: true,
  };
  // Deliberately let this document bootstrap in bilingual mode, then make the
  // explicit trigger override it. This reproduces the popup/content race that
  // used to show bilingual output despite Translation being selected.
  await setSettings(worker, e2eSettings);
  const page = await context.newPage(); await page.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded" }); await page.waitForSelector("#frame");
  await page.waitForTimeout(100);
  await setSettings(worker, { ...e2eSettings, displayMode: "translation" });
  const fixtureTab = await worker.evaluate(async (url) => (await chrome.tabs.query({})).find((tab) => tab.url === url), `${ORIGIN}/`);
  assert.ok(fixtureTab?.id != null, "could not resolve fixture tab");
  let trigger;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    trigger = await fanout(worker, fixtureTab.id, "TRIGGER_TRANSLATE", { sourceLang: "zh-CN", targetLang: "de", displayMode: "translation" });
    if (trigger.ok) break;
    await sleep(500);
  }
  assert.ok(trigger?.ok, `translation fanout failed: ${JSON.stringify(trigger)}`);
  // The MAIN-world hook is present from document_start, while rootRegistry
  // subscribes to its event only after the first run calls observeDocument().
  // Create the deliberately closed root immediately after that real run so
  // this verifies the product's event path without a page-parse race.
  await page.evaluate(() => window.__createClosedShadowForE2e());
  await waitForCoverage(worker, fixtureTab.id, (coverage) => coverage.unsupported > 0 && Number(coverage.byReason["closed-shadow-root"] || 0) > 0, "closed-shadow hook coverage registration");
  await waitFor(page, () => document.querySelector("#h1")?.textContent.startsWith("DE:"), "initial in-place translation");
  await page.evaluate(() => window.__startE2eDynamics());
  await waitFor(page, () => {
    const shadow = document.querySelector("#shadow-host")?.shadowRoot?.textContent || "";
    const late = document.querySelector("#late-shadow-host")?.shadowRoot?.textContent || "";
    return document.querySelector("#reveal")?.textContent.startsWith("DE:") && document.querySelector("#character-data")?.textContent.startsWith("DE:") && document.querySelector("#lazy-node")?.textContent.startsWith("DE:") && shadow.startsWith("DE:") && late.startsWith("DE:");
  }, "reveal, characterData, lazy and open-shadow translation");
  const frame = page.frames().find((candidate) => candidate !== page.mainFrame() && candidate.url().startsWith("about:srcdoc")); assert.ok(frame, "fixture iframe missing");
  await frame.waitForFunction(() => document.body.textContent.startsWith("DE:"), null, { timeout: 45000 });
  const frameProof = await frame.evaluate(() => ({
    text: document.querySelector("button")?.textContent,
    title: document.querySelector("button")?.getAttribute("title"),
  }));
  assert.ok(frameProof.text?.startsWith("DE:") && frameProof.title?.startsWith("DE:"), `iframe unit/attribute not translated: ${JSON.stringify(frameProof)}`);
  const replacement = await page.evaluate(() => {
    const visibleHan = (root) => { const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const hits = []; for (let node = walker.nextNode(); node; node = walker.nextNode()) { const parent = node.parentElement; if (!parent || parent.closest("script,style,[data-xlate-ui]")) continue; const style = getComputedStyle(parent); if (style.display !== "none" && style.visibility !== "hidden" && /\p{Script=Han}/u.test(node.nodeValue || "")) hits.push({ text: node.nodeValue.trim(), parent: parent.outerHTML.slice(0, 160) }); } return hits; };
    const link = document.querySelector("#clickable"); link.click();
    const shadowButton = document.querySelector("#shadow-host").shadowRoot.querySelector("button");
    return { text: link.textContent, href: link.getAttribute("href"), clicked: location.hash === "#clicked", visibleHan: visibleHan(document.body), attrs: ["alt", "title"].map((name) => document.querySelector("#ocr-image").getAttribute(name)).concat(document.querySelector("#search").getAttribute("placeholder"), document.querySelector("#search").getAttribute("aria-label")), svg: document.querySelector("#svg-text").textContent, svgAria: document.querySelector("svg").getAttribute("aria-label"), revealTitle: document.querySelector("#reveal").getAttribute("title"), shadowText: shadowButton.textContent, shadowAria: shadowButton.getAttribute("aria-label") };
  });
  assert.equal(replacement.href, "#clicked"); assert.ok(replacement.clicked); assert.ok(replacement.text.startsWith("DE:")); assert.equal(replacement.visibleHan.length, 0, `eligible visible Han remains: ${JSON.stringify(replacement.visibleHan)}`);
  replacement.attrs.forEach((value) => assert.ok(value?.startsWith("DE:"), `attribute not translated: ${value}`));
  for (const [name, value] of Object.entries({ svgText: replacement.svg, svgAria: replacement.svgAria, revealTitle: replacement.revealTitle, shadowText: replacement.shadowText, shadowAria: replacement.shadowAria })) assert.ok(value?.startsWith("DE:"), `${name} not translated: ${value}`);
  const domCoverage = await waitForCoverage(worker, fixtureTab.id, (coverage) => coverage.eligible > 0 && coverage.eligible === coverage.injected && coverage.queued === 0 && coverage.failed === 0 && coverage.unsupported > 0 && Number(coverage.byReason["closed-shadow-root"] || 0) > 0, "initial complete DOM and closed-shadow coverage");
  assert.equal(domCoverage.eligible, 25, `fixture DOM coverage changed after initial translation: ${JSON.stringify(domCoverage)}`);
  assert.equal(domCoverage.injected, 25, `fixture DOM injection changed after initial translation: ${JSON.stringify(domCoverage)}`);
  const expectedDomUnits = domCoverage.eligible;
  const structuralUnsupported = { count: domCoverage.unsupported, byReason: { ...domCoverage.byReason } };
  log("runtime DOM coverage:", JSON.stringify(domCoverage));
  // Select the locally bundled English OCR model for the two high-confidence
  // raster reads. This is a real retranslation through the same deterministic
  // provider, not a test-only OCR stub.
  const ocrLanguageRun = await fanout(worker, fixtureTab.id, "TRIGGER_TRANSLATE", { sourceLang: "en", targetLang: "de" });
  assert.ok(ocrLanguageRun.ok, `could not select English OCR source language: ${JSON.stringify(ocrLanguageRun)}`);
  await waitFor(page, () => document.querySelector("#h1")?.textContent.startsWith("DE:"), "English OCR source retranslation");
  const ocrBaseCoverage = await waitForCoverage(worker, fixtureTab.id, (coverage) => coverage.eligible === expectedDomUnits && coverage.injected === expectedDomUnits && coverage.queued === 0 && coverage.failed === 0 && coverage.unsupported === structuralUnsupported.count && JSON.stringify(coverage.byReason) === JSON.stringify(structuralUnsupported.byReason), "English OCR source retranslation coverage");
  assert.equal(ocrBaseCoverage.failed, 0, `OCR base translation failed: ${JSON.stringify(ocrBaseCoverage)}`);
  assert.equal(ocrBaseCoverage.queued, 0, `OCR base translation did not settle: ${JSON.stringify(ocrBaseCoverage)}`);
  assert.equal(ocrBaseCoverage.eligible, ocrBaseCoverage.injected, `OCR base translation is incomplete: ${JSON.stringify(ocrBaseCoverage)}`);
  assert.equal(ocrBaseCoverage.eligible, expectedDomUnits, `fixture DOM coverage changed before OCR: ${JSON.stringify(ocrBaseCoverage)}`);
  assert.equal(ocrBaseCoverage.injected, expectedDomUnits, `fixture DOM injection changed before OCR: ${JSON.stringify(ocrBaseCoverage)}`);
  const retranslateAfterFirstOcr = async (before, firstImageOcrHistory) => {
    assert.equal(before.ocrAttempted, 1, `first OCR attempt was not recorded before retranslation: ${JSON.stringify(before)}`);
    assert.equal(before.ocrSucceeded, 1, `first OCR success was not recorded before retranslation: ${JSON.stringify(before)}`);
    assert.ok(firstImageOcrHistory.length > 0, `first OCR recent-history evidence is unexpectedly empty: ${JSON.stringify(before)}`);
    assert.equal(before.unsupported, structuralUnsupported.count, `structural unsupported count was wrong before OCR retranslation: ${JSON.stringify(before)}`);
    assert.deepEqual(before.byReason, structuralUnsupported.byReason, `structural unsupported reasons were wrong before OCR retranslation: ${JSON.stringify(before)}`);
    log("coverage before first-OCR retranslation:", JSON.stringify(before));
    const rerun = await fanout(worker, fixtureTab.id, "TRIGGER_TRANSLATE", { sourceLang: "en", targetLang: "de" });
    assert.ok(rerun.ok, `first-OCR retranslation fanout failed: ${JSON.stringify(rerun)}`);
    const after = await waitForCoverage(worker, fixtureTab.id, (coverage) => coverage.eligible === expectedDomUnits && coverage.injected === expectedDomUnits && coverage.queued === 0 && coverage.failed === 0 && coverage.graphicsEligible === 2 && coverage.graphicsControls === 2 && coverage.ocrAttempted === 1 && coverage.ocrSucceeded === 1 && coverage.unsupported === structuralUnsupported.count && JSON.stringify(coverage.byReason) === JSON.stringify(structuralUnsupported.byReason), "first-OCR retranslation to preserve structural and OCR coverage");
    for (const evidence of firstImageOcrHistory) {
      assert.ok(after.recent.some((entry) => entry.frameId === evidence.frameId && entry.type === evidence.type && entry.unitId === evidence.unitId && entry.preview === evidence.preview && entry.timestamp === evidence.timestamp), `first OCR history record was not preserved across retranslation: before=${JSON.stringify(evidence)} after=${JSON.stringify(after.recent)}`);
    }
    log("coverage after first-OCR retranslation:", JSON.stringify(after));
    return after;
  };
  const ocr = await ocrChecks(page, worker, fixtureTab.id, { retranslateAfterFirstOcr }); log("bundled OCR:", JSON.stringify({ image: ocr.imageRows, canvas: ocr.canvasRows }));
  await sleep(1000);
  const stableCoverage = await tabCoverage(worker, fixtureTab.id);
  await sleep(1000);
  const finalCoverage = await tabCoverage(worker, fixtureTab.id);
  for (const key of ["eligible", "queued", "translated", "injected", "failed", "unsupported"]) {
    assert.equal(ocr.snapshot[key], ocrBaseCoverage[key], `extension UI inflated ${key} coverage: before=${JSON.stringify(ocrBaseCoverage)} after=${JSON.stringify(ocr.snapshot)}`);
    assert.equal(stableCoverage[key], ocrBaseCoverage[key], `deferred OCR UI inflated ${key} coverage: before=${JSON.stringify(ocrBaseCoverage)} stable=${JSON.stringify(stableCoverage)}`);
    assert.equal(finalCoverage[key], stableCoverage[key], `final DOM coverage did not stabilize for ${key}: stable=${JSON.stringify(stableCoverage)} final=${JSON.stringify(finalCoverage)}`);
  }
  for (const [label, coverage] of [["after image-OCR retranslation", ocr.retranslationSnapshot], ["after OCR", ocr.snapshot], ["stable", stableCoverage], ["final", finalCoverage]]) {
    assert.equal(coverage.eligible, expectedDomUnits, `${label} DOM eligible coverage must remain ${expectedDomUnits}/${expectedDomUnits}: ${JSON.stringify(coverage)}`);
    assert.equal(coverage.injected, expectedDomUnits, `${label} DOM injected coverage must remain ${expectedDomUnits}/${expectedDomUnits}: ${JSON.stringify(coverage)}`);
    assert.equal(coverage.graphicsEligible, 2, `${label} must retain both fixture graphics after retranslation/OCR: ${JSON.stringify(coverage)}`);
    assert.equal(coverage.graphicsControls, 2, `${label} must retain both fixture graphic controls after retranslation/OCR: ${JSON.stringify(coverage)}`);
    assert.equal(coverage.unsupported, structuralUnsupported.count, `${label} structural unsupported count changed after retranslation/OCR: before=${JSON.stringify(structuralUnsupported)} after=${JSON.stringify(coverage)}`);
    assert.deepEqual(coverage.byReason, structuralUnsupported.byReason, `${label} structural unsupported reasons changed after retranslation/OCR: before=${JSON.stringify(structuralUnsupported)} after=${JSON.stringify(coverage)}`);
  }
  assert.equal(finalCoverage.ocrAttempted, 2, `final OCR attempts changed after settling: ${JSON.stringify(finalCoverage)}`);
  assert.equal(finalCoverage.ocrSucceeded, 2, `final OCR successes changed after settling: ${JSON.stringify(finalCoverage)}`);
  assert.equal(finalCoverage.queued, 0, `final runtime coverage still has queued units: ${JSON.stringify(finalCoverage)}`);
  assert.equal(finalCoverage.failed, 0, `final runtime coverage has failures: ${JSON.stringify(finalCoverage)}`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "chrome-e2e.png"), fullPage: true });
  const captchaReader = await captchaReaderChecks(context, worker);
  log("CAPTCHA prompt reader:", JSON.stringify(captchaReader));
  // A same-site link that opens a new tab is a fresh document and content
  // script. The saved site rule must translate it without another popup click.
  await setSettings(worker, { ...e2eSettings, displayMode: "translation", autoTranslateDomains: ["127.0.0.1"] });
  const nextPagePromise = context.waitForEvent("page");
  await page.click("#open-next");
  const nextPage = await nextPagePromise;
  await nextPage.waitForLoadState("domcontentloaded");
  await nextPage.waitForFunction(() => document.querySelector("#next-heading")?.textContent.startsWith("DE:"));
  const nextPageProof = await nextPage.evaluate(() => ({
    url: location.href,
    heading: document.querySelector("#next-heading")?.textContent,
    copy: document.querySelector("#next-copy")?.textContent,
    visibleHan: /\p{Script=Han}/u.test(document.body.innerText),
  }));
  assert.equal(nextPageProof.visibleHan, false, `new-tab translation fell back to bilingual/original: ${JSON.stringify(nextPageProof)}`);
  await nextPage.close();
  log("E2E RESULT: PASS", JSON.stringify({ coldPopup, startupPopup, warmPopup, replacement, captchaReader, nextPageProof, coverage: finalCoverage }));
} finally {
  await context?.close().catch(() => {}); if (serverStarted) await new Promise((resolve) => server.close(resolve));
  if (frameServerStarted) await new Promise((resolve) => frameServer.close(resolve));
  for (let run = 0; run < 3; run += 1) fs.rmSync(`${PROFILE_DIR}-cold-${run}`, { recursive: true, force: true });
}
