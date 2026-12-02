// Runtime coverage audit.  Segmenter collection is not coverage: a unit counts
// only after the loaded extension reports successful injection.  The DOM scan is
// deliberately independent and descends into same-origin frames and open roots.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(__dirname, "../extension/dist/chrome");
const OUT_DIR = process.env.AUDIT_OUT_DIR || path.join(os.tmpdir(), "aitranslate-coverage-audit");
const PROFILE_DIR = path.join(OUT_DIR, ".profile");
const SELF_TEST = process.argv.includes("--self-test");
const TARGET_URL = process.argv.find((arg, index) => index > 1 && !arg.startsWith("--")) || "https://www.taobao.com/";
const SELF_PORT = 8742;
const log = (...values) => console.log("[audit]", ...values);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function chromeForTesting() {
  const defaultBin = chromium.executablePath();
  if (defaultBin && fs.existsSync(defaultBin)) return defaultBin;
  const choices = ["chromium-1228", "chromium-1217"].map((revision) => path.join(process.env.HOME || "", `Library/Caches/ms-playwright/${revision}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`));
  const browser = choices.find((candidate) => fs.existsSync(candidate));
  if (!browser) throw new Error("No Chrome for Testing binary found in ~/Library/Caches/ms-playwright");
  return browser;
}
async function workerFor(context) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const worker = context.serviceWorkers().find((item) => item.url().startsWith("chrome-extension://"));
    if (worker) return worker;
    await sleep(250);
  }
  throw new Error("extension service worker did not start");
}
async function fanout(worker, tabId, type, payload = {}) {
  return worker.evaluate(async (input) => {
    const frames = await chrome.webNavigation.getAllFrames({ tabId: input.tabId });
    return Promise.all(frames.map(async ({ frameId }) => {
      try { return { frameId, response: await chrome.tabs.sendMessage(input.tabId, { type: input.type, payload: input.payload }, { frameId }) }; }
      catch (error) { return { frameId, error: String(error?.message || error) }; }
    }));
  }, { tabId, type, payload });
}
async function runtimeCoverage(worker, tabId) {
  const frames = await fanout(worker, tabId, "COVERAGE_GET");
  const total = { eligible: 0, queued: 0, translated: 0, injected: 0, failed: 0, unsupported: 0, graphicsEligible: 0, graphicsControls: 0, ocrAttempted: 0, ocrSucceeded: 0, byReason: {} };
  for (const frame of frames) {
    const coverage = frame.response?.coverage;
    if (!coverage) { total.unsupported += 1; total.byReason["unreachable-frame"] = (total.byReason["unreachable-frame"] || 0) + 1; continue; }
    for (const key of ["eligible", "queued", "translated", "injected", "failed", "unsupported", "graphicsEligible", "graphicsControls", "ocrAttempted", "ocrSucceeded"]) total[key] += Number(coverage[key] || 0);
    for (const [reason, count] of Object.entries(coverage.byReason || {})) total.byReason[reason] = (total.byReason[reason] || 0) + Number(count);
  }
  return total;
}
async function independentDom(page) {
  return page.evaluate(() => {
    const HAN = /\p{Script=Han}/u;
    const result = { eligibleVisible: 0, visibleHan: [], attributes: [], svg: [], sameOriginFrames: 0, inaccessibleFrames: 0, openShadowRoots: 0, closedShadowRoots: 0, injectedOutput: 0 };
    const hidden = (element) => { for (let current = element; current; current = current.parentElement || current.getRootNode?.().host) { const style = current.ownerDocument.defaultView.getComputedStyle(current); if (style.display === "none" || style.visibility === "hidden" || current.hidden || current.getAttribute?.("aria-hidden") === "true") return true; } return false; };
    const scan = (root) => {
      const document = root.nodeType === Node.DOCUMENT_NODE ? root : root.ownerDocument;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!parent || parent.closest("script,style,noscript,template,[data-xlate-ui]",)) continue;
        if (hidden(parent)) continue;
        const text = (node.nodeValue || "").trim();
        if (HAN.test(text)) { result.eligibleVisible += 1; result.visibleHan.push(text.slice(0, 120)); }
        if (text.startsWith("DE:")) result.injectedOutput += 1;
      }
      const elements = root.querySelectorAll ? root.querySelectorAll("*") : [];
      for (const element of elements) {
        if (hidden(element)) continue;
        for (const attr of ["alt", "title", "aria-label", "placeholder"]) { const value = element.getAttribute?.(attr); if (value && HAN.test(value)) result.attributes.push({ tag: element.tagName, attr, value: value.slice(0, 120) }); }
        if (element.matches?.("svg text,svg tspan") && HAN.test(element.textContent || "")) result.svg.push((element.textContent || "").slice(0, 120));
        if (element.shadowRoot) { result.openShadowRoots += 1; scan(element.shadowRoot); }
        if (element.hasAttribute?.("data-audit-closed-root")) result.closedShadowRoots += 1;
        if (element.tagName === "IFRAME") { try { if (!element.contentDocument) throw new Error("inaccessible-frame"); result.sameOriginFrames += 1; scan(element.contentDocument); } catch { result.inaccessibleFrames += 1; } }
      }
    };
    scan(document);
    return result;
  });
}
function reportShape(coverage, dom, mutationCounts, frameCounts) {
  const unsupportedByReason = { ...coverage.byReason };
  let unsupported = coverage.unsupported;
  for (const [reason, observed] of [["closed-shadow-root", dom.closedShadowRoots], ["inaccessible-frame", dom.inaccessibleFrames]]) {
    const recorded = Number(unsupportedByReason[reason] || 0);
    if (observed > recorded) unsupported += observed - recorded;
    if (observed) unsupportedByReason[reason] = Math.max(recorded, observed);
  }
  return { eligibleVisible: dom.eligibleVisible, translated: coverage.translated, injected: coverage.injected, failed: coverage.failed, unsupported, unsupportedByReason, graphicsEligible: coverage.graphicsEligible, graphicsControls: coverage.graphicsControls, ocrAttempted: coverage.ocrAttempted, ocrSucceeded: coverage.ocrSucceeded, mutationCounts, frameCounts, shadowRootCounts: { open: dom.openShadowRoots, closed: dom.closedShadowRoots || coverage.byReason["closed-shadow-root"] || 0 }, independentDom: dom };
}
const SELF_FIXTURE = `<!doctype html><html lang="zh-CN"><body><p id="text">立即领取</p><img alt="领取图片"><svg><text>领券中心</text></svg><div id="open"></div><iframe srcdoc="<button title='框架标题'>框架按钮</button>"></iframe><script>document.querySelector('#open').attachShadow({mode:'open'}).innerHTML='<button aria-label="影子标签">影子树文本</button>';const closed=document.createElement('div');closed.id='closed';closed.setAttribute('data-audit-closed-root','1');document.body.append(closed);closed.attachShadow({mode:'closed'}).innerHTML='<span>封闭影子</span>';</script></body></html>`;
let server; let target = TARGET_URL;
if (SELF_TEST) {
  target = `http://127.0.0.1:${SELF_PORT}/`;
  server = http.createServer((req, res) => {
    if (req.url === "/v1/chat/completions") { const chunks = []; req.on("data", (chunk) => chunks.push(chunk)); req.on("end", () => { const user = JSON.parse(Buffer.concat(chunks).toString()).messages.at(-1).content; const output = user.split("\n").map((line) => line.replace(/^(\d+\.\s*)?(.*)$/u, (_all, prefix = "", text = "") => `${prefix}DE:${text.replace(/\p{Script=Han}/gu, "T")}`)).join("\n"); res.end(JSON.stringify({ choices: [{ message: { content: output } }] })); }); return; }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(SELF_FIXTURE);
  });
  await new Promise((resolve) => server.listen(SELF_PORT, "127.0.0.1", resolve));
}
fs.mkdirSync(OUT_DIR, { recursive: true }); assert.ok(fs.existsSync(path.join(EXT, "manifest.json")), `Chrome build missing: ${EXT}`); fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
let context;
try {
  context = await chromium.launchPersistentContext(PROFILE_DIR, { executablePath: chromeForTesting(), headless: false, viewport: { width: 1440, height: 1000 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--window-position=-32000,-32000", "--no-first-run"] });
  const worker = await workerFor(context);
  if (SELF_TEST) await worker.evaluate(async (apiUrl) => chrome.storage.local.set({ settings: { settingsSchemaVersion: 2, providers: [{ id: "audit-local", name: "Audit Local", adapter: "openai-compat", apiUrl, apiKey: "", model: "audit", requiresKey: false, enabled: true }], defaultProviderId: "audit-local", fallbackProviderIds: [], sourceLang: "zh-CN", targetLang: "de", displayMode: "translation", autoTranslateDomains: [], translateAttributes: ["alt", "title", "aria-label", "placeholder"], translateSvgText: true } }), `http://127.0.0.1:${SELF_PORT}/v1/chat/completions`);
  const page = await context.newPage(); await page.goto(target, { waitUntil: "domcontentloaded", timeout: 45000 }); await page.waitForTimeout(1000);
  const tab = await worker.evaluate(async (url) => (await chrome.tabs.query({})).find((item) => item.url === url), page.url()); assert.ok(tab?.id != null, `could not resolve tab for ${page.url()}`);
  await page.evaluate(() => { window.__auditMutations = { childList: 0, characterData: 0, attributes: 0 }; window.__auditObserver = new MutationObserver((items) => items.forEach((item) => { window.__auditMutations[item.type] = (window.__auditMutations[item.type] || 0) + 1; })); window.__auditObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true }); });
  await fanout(worker, tab.id, "TRIGGER_TRANSLATE", { sourceLang: "zh-CN", targetLang: "de" });
  let coverage; const deadline = Date.now() + 45000;
  while (Date.now() < deadline) { coverage = await runtimeCoverage(worker, tab.id); if (coverage.eligible && coverage.injected + coverage.failed >= coverage.eligible) break; await sleep(200); }
  // Root registration invalidates already-existing open roots asynchronously.
  // Let that work settle before the independent semantic snapshot.
  await page.waitForTimeout(1200);
  coverage = await runtimeCoverage(worker, tab.id);
  await page.waitForTimeout(800);
  const stableCoverage = await runtimeCoverage(worker, tab.id);
  for (const key of ["eligible", "translated", "injected", "failed"]) assert.equal(stableCoverage[key], coverage[key], `runtime coverage did not stabilize for ${key}: before=${JSON.stringify(coverage)} after=${JSON.stringify(stableCoverage)}`);
  coverage = stableCoverage;
  const dom = await independentDom(page); const mutationCounts = await page.evaluate(() => { window.__auditObserver.disconnect(); return window.__auditMutations; });
  const frameCounts = await worker.evaluate(async (tabId) => { const frames = await chrome.webNavigation.getAllFrames({ tabId }); return { total: frames.length, reachable: frames.filter((frame) => !frame.errorOccurred).length }; }, tab.id).catch(() => ({ total: 0, reachable: 0 }));
  const report = { ...reportShape(coverage, dom, mutationCounts, frameCounts), generatedAt: new Date().toISOString(), targetUrl: target, finalUrl: page.url(), title: await page.title() };
  fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(report, null, 2)); await page.screenshot({ path: path.join(OUT_DIR, "audit.png"), fullPage: true }).catch(() => {}); log(JSON.stringify(report));
  if (SELF_TEST) { assert.equal(report.eligibleVisible, 0, JSON.stringify(report.independentDom)); assert.deepEqual(report.independentDom.attributes, [], JSON.stringify(report.independentDom)); assert.deepEqual(report.independentDom.svg, [], JSON.stringify(report.independentDom)); assert.ok(report.injected >= 6, JSON.stringify(report)); assert.equal(report.failed, 0, JSON.stringify(report)); assert.ok(report.frameCounts.total >= 2 && report.independentDom.sameOriginFrames >= 1 && report.independentDom.openShadowRoots >= 1, JSON.stringify(report)); assert.equal(report.unsupported, 1, JSON.stringify(report)); assert.equal(report.unsupportedByReason["closed-shadow-root"], 1, JSON.stringify(report)); }
} finally { await context?.close().catch(() => {}); await new Promise((resolve) => server ? server.close(resolve) : resolve()); }
