// Runtime coverage audit. "Covered" means the loaded extension reports a
// successful injection, never merely that its segmenter returned an ancestor.
// Independent DOM checks still inspect what a user can see after the run.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(__dirname, "../extension/dist/chrome");
const OUT_DIR = process.env.AUDIT_OUT_DIR || path.join(os.tmpdir(), "aitranslate-coverage-audit");
const PROFILE_DIR = path.join(OUT_DIR, ".profile");
const TARGET_URL = process.argv.find((arg, index) => index > 1 && !arg.startsWith("--")) || "https://www.taobao.com/";
const SELF_TEST = process.argv.includes("--self-test");
const log = (...values) => console.log("[audit]", ...values);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function chromeForTesting() {
  const candidates = ["chromium-1228", "chromium-1217"].map((revision) => path.join(process.env.HOME || "", `Library/Caches/ms-playwright/${revision}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`));
  const binary = candidates.find((candidate) => fs.existsSync(candidate));
  if (!binary) throw new Error("No Chrome for Testing binary found in ~/Library/Caches/ms-playwright");
  return binary;
}
async function workerFor(context) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const worker = context.serviceWorkers().find((item) => item.url().startsWith("chrome-extension://"));
    if (worker) return worker;
    await sleep(250);
  }
  throw new Error("extension service worker did not start");
}
async function visibleDom(page) {
  return page.evaluate(() => {
    const HAN = /\p{Script=Han}/u;
    const hidden = (element) => { for (let current = element; current; current = current.parentElement) { const style = getComputedStyle(current); if (style.display === "none" || style.visibility === "hidden" || current.hidden || current.getAttribute("aria-hidden") === "true") return true; } return false; };
    const visibleHan = []; const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) { const parent = node.parentElement; if (!parent || parent.closest("script,style,noscript,template,[data-xlate-ui]") || hidden(parent)) continue; if (HAN.test(node.nodeValue || "")) visibleHan.push((node.nodeValue || "").trim().slice(0, 120)); }
    const attributes = [];
    for (const element of document.querySelectorAll("[alt],[title],[aria-label],[placeholder]")) { if (hidden(element)) continue; for (const attribute of ["alt", "title", "aria-label", "placeholder"]) { const value = element.getAttribute(attribute); if (value && HAN.test(value)) attributes.push({ tag: element.tagName, attribute, value: value.slice(0, 120) }); } }
    const svg = [...document.querySelectorAll("svg text,svg tspan")].map((element) => element.textContent || "").filter((value) => HAN.test(value)).slice(0, 30);
    return { eligibleVisible: visibleHan.length, visibleHan: visibleHan.slice(0, 30), attributes: attributes.slice(0, 30), svg };
  });
}
function normalize(coverage, dom, mutationCounts, frameCounts, shadowRootCounts) {
  return {
    eligibleVisible: dom.eligibleVisible,
    translated: coverage?.translated || 0,
    injected: coverage?.injected || 0,
    failed: coverage?.failed || 0,
    unsupported: coverage?.unsupported || 0,
    unsupportedByReason: coverage?.byReason || {},
    graphicsEligible: coverage?.graphicsEligible || 0,
    graphicsControls: coverage?.graphicsControls || 0,
    ocrAttempted: coverage?.ocrAttempted || 0,
    ocrSucceeded: coverage?.ocrSucceeded || 0,
    mutationCounts,
    frameCounts,
    shadowRootCounts,
    independentDom: dom,
  };
}

fs.mkdirSync(OUT_DIR, { recursive: true });
assert.ok(fs.existsSync(path.join(EXT, "manifest.json")), `Chrome build missing: ${EXT}`);
fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
const context = await chromium.launchPersistentContext(PROFILE_DIR, { executablePath: chromeForTesting(), headless: false, viewport: { width: 1440, height: 1000 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--window-position=-32000,-32000", "--no-first-run"] });
try {
  const worker = await workerFor(context); const page = await context.newPage();
  await page.goto(TARGET_URL, { waitUntil: "domcontentloaded", timeout: 45000 }); await page.waitForTimeout(2000);
  const tab = await worker.evaluate(async (url) => (await chrome.tabs.query({})).find((item) => item.url === url), page.url());
  assert.ok(tab?.id != null, `could not resolve tab for ${page.url()}`);
  await page.evaluate(() => { window.__auditMutations = { childList: 0, characterData: 0, attributes: 0 }; window.__auditObserver = new MutationObserver((mutations) => mutations.forEach((mutation) => { window.__auditMutations[mutation.type] = (window.__auditMutations[mutation.type] || 0) + 1; })); window.__auditObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true }); });
  const translateResponse = await worker.evaluate(async (tabId) => chrome.runtime.sendMessage({ type: "TRANSLATE_TAB", payload: { tabId } }), tab.id);
  let coverage; const deadline = Date.now() + 45000;
  while (Date.now() < deadline) { coverage = (await worker.evaluate(async (tabId) => chrome.runtime.sendMessage({ type: "COVERAGE_TAB_GET", payload: { tabId } }), tab.id))?.coverage; if (coverage?.eligible && coverage.injected + coverage.failed >= coverage.eligible) break; await sleep(400); }
  const dom = await visibleDom(page);
  const mutationCounts = await page.evaluate(() => { window.__auditObserver.disconnect(); return window.__auditMutations; });
  const frameCounts = await worker.evaluate(async (tabId) => { const frames = await chrome.webNavigation.getAllFrames({ tabId }); return { total: frames.length, reachable: frames.filter((frame) => !frame.errorOccurred).length }; }, tab.id).catch(() => ({ total: 0, reachable: 0 }));
  const shadowRootCounts = await page.evaluate(() => ({ open: [...document.querySelectorAll("*")].filter((element) => element.shadowRoot).length, closed: 0 }));
  const report = { ...normalize(coverage, dom, mutationCounts, frameCounts, shadowRootCounts), generatedAt: new Date().toISOString(), targetUrl: TARGET_URL, finalUrl: page.url(), title: await page.title(), translateResponse };
  fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(report, null, 2)); await page.screenshot({ path: path.join(OUT_DIR, "audit.png"), fullPage: true }).catch(() => {});
  log(JSON.stringify(report));
  if (SELF_TEST) { assert.equal(typeof report.injected, "number"); assert.equal(typeof report.eligibleVisible, "number"); }
} finally { await context.close(); }
