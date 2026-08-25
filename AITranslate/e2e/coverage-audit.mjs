// Coverage audit harness (DIAGNOSTIC ONLY — makes no changes to the extension).
//
// Measures how much visible CJK text on a target page is captured by the
// extension's own segmenter.collectBlocks(), and classifies every miss.
//
// Deliberately does NOT load the built extension bundle: dist/chrome depends
// on src/content/content.js, inject.js, content.css and src/background/storage.js,
// which may be under active edit elsewhere while this runs. src/segment/segmenter.js
// and src/segment/skipRules.js are not touched by that work and collectBlocks() is a
// pure DOM function, so this harness reads their REAL, CURRENT source text at run
// time and evaluates it in-page — the exact same code path the shipped extension
// runs — with zero dependency on a rebuild or on the translation backend.
//
// Two independent measurements:
//   1. LIVE: navigates to a real URL (taobao.com by default) and audits it.
//   2. FIXTURE: a synthetic page with known, labelled DOM patterns (hidden carousel
//      slides that reveal later, text swapped via characterData, lazily-inserted
//      nodes, shadow DOM, img alt-only text, generated content) — a clean-room control
//      that proves or disproves each suspected mechanism regardless of what the live
//      site happens to do during the run. Also serves as the task's required fallback
//      fixture if the live site is unreachable/blocked.
//
// Run:  node coverage-audit.mjs [url]
// Needs: playwright-core (already a dependency of this e2e package's node_modules).
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT_ROOT = path.resolve(__dirname, "../extension");
const SEGMENT_DIR = path.join(EXT_ROOT, "src/segment");
const CONTENT_JS_PATH = path.join(EXT_ROOT, "src/content/content.js");
const OUT_DIR =
  process.env.AUDIT_OUT_DIR ||
  path.join(os.tmpdir(), "aitranslate-coverage-audit");
const PROFILE_DIR = path.join(OUT_DIR, ".profile-coverage-audit");
const TARGET_URL = process.argv[2] || "https://www.taobao.com/";
const SELF_TEST = process.argv.includes("--self-test");

fs.mkdirSync(OUT_DIR, { recursive: true });
const log = (...a) => console.log("[audit]", ...a);

// The 24 example strings from the bug report — used to cross-reference specific
// named failures/successes against what the DOM audit actually finds, rather than
// relying on the aggregate numbers alone.
const KNOWN_MISSING = [
  "下午好", "立即登录", "已买到", "收藏夹", "买过的店", "足迹", "注册", "开店",
  "淘宝直播", "淘工厂", "运动户外", "馋嘴零食", "潮电数码", "服饰时尚",
  "家装建材", "办公文具", "健康保健", "立即领取",
];
const KNOWN_WORKING = ["电脑", "配件", "电脑/配件", "领券中心", "司法拍卖", "天猫超市", "国家补贴", "猜你喜欢"];

// ---------------------------------------------------------------------------
// 1. Build an in-page harness from the REAL, current segmenter/skipRules source.
// ---------------------------------------------------------------------------
function readModuleStrippedOfEsm(file) {
  let src = fs.readFileSync(file, "utf8");
  src = src.replace(/^import\s*\{[^}]*\}\s*from\s*["'][^"']+["'];?\s*$/m, "");
  src = src.replace(/^export\s+function/gm, "function");
  src = src.replace(/^export\s+const/gm, "const");
  return src;
}
const skipRulesSrc = readModuleStrippedOfEsm(path.join(SEGMENT_DIR, "skipRules.js"));
const segmenterSrc = readModuleStrippedOfEsm(path.join(SEGMENT_DIR, "segmenter.js"));
// auditPage() takes several snapshots of the same page. Keep the source in an IIFE
// so each classic-script injection has its own lexical scope; only __audit crosses
// the boundary into the page and it is intentionally refreshed on every snapshot.
const HARNESS_SRC = `(() => {\n${skipRulesSrc}\n${segmenterSrc}\nwindow.__audit = { collectBlocks, shouldSkip, isPriceOrSymbolOnly };\n})();\n`;
fs.writeFileSync(path.join(OUT_DIR, "_harness.generated.js"), HARNESS_SRC);
log("harness built from live source:");
log("  -", path.join(SEGMENT_DIR, "skipRules.js"));
log("  -", path.join(SEGMENT_DIR, "segmenter.js"));

// Parse the observer options directly from content.js and use that one executable
// object for every audit experiment. If production stops using an inline literal,
// fail rather than silently fall back to a stale, hand-maintained configuration.
function readObserverOptionsFromProduction() {
  const contentSrc = fs.readFileSync(CONTENT_JS_PATH, "utf8");
  const match = contentSrc.match(/observer\.observe\(\s*document\.body\s*,\s*(\{[\s\S]*?\})\s*\)/);
  if (!match) throw new Error("Could not derive MutationObserver options from content.js");

  const options = Function(`"use strict"; return (${match[1]});`)();
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new Error("content.js MutationObserver options must evaluate to an object literal");
  }
  return { options: Object.freeze(options), source: match[1].replace(/\s+/g, " ") };
}
const { options: OBSERVER_OPTIONS, source: observedMutationConfig } = readObserverOptionsFromProduction();
log("content.js observer.observe(document.body, ...) options right now:", observedMutationConfig);

// ---------------------------------------------------------------------------
// 2. Launch Chrome for Testing (same browser family/recipe as chrome-e2e.mjs).
//    No --load-extension: this harness injects segmenter/skipRules directly, so it
//    has no dependency on dist/chrome or on files under concurrent edit.
// ---------------------------------------------------------------------------
const CFG_CANDIDATES = [
  path.join(
    process.env.HOME || "",
    "Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  ),
  path.join(
    process.env.HOME || "",
    "Library/Caches/ms-playwright/chromium-1217/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  ),
];
const cftBin = CFG_CANDIDATES.find((p) => fs.existsSync(p));
if (!cftBin) throw new Error("No Chrome-for-Testing binary found. Run: npx playwright install chromium");
log("using browser:", cftBin);

fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
  executablePath: cftBin,
  headless: false,
  args: ["--window-position=-32000,-32000", "--no-first-run", "--lang=zh-CN"],
  locale: "zh-CN",
  timezoneId: "Asia/Shanghai",
  viewport: { width: 1440, height: 1000 },
});
log("chrome launched");

// Focused regression checks. Kept in this executable so they exercise the exact
// source-derived browser harness rather than a copy of it in a separate test file.
if (SELF_TEST) {
  const testPage = await ctx.newPage();
  await testPage.setContent("<main><p>多次注入</p></main>");
  const scriptErrors = [];
  testPage.on("pageerror", (error) => scriptErrors.push(error));
  let repeatInjectionError = null;
  try {
    await testPage.addScriptTag({ content: HARNESS_SRC });
    await testPage.addScriptTag({ content: HARNESS_SRC });
    await testPage.waitForTimeout(0);
  } catch (e) {
    repeatInjectionError = e;
  }

  const source = fs.readFileSync(fileURLToPath(import.meta.url), "utf8");
  const configuredObserverExperiments = (source.match(/\}, OBSERVER_OPTIONS\);/g) || []).length;

  try {
    assert.equal(repeatInjectionError, null, `repeated harness injection failed: ${repeatInjectionError?.message || repeatInjectionError}`);
    assert.deepEqual(scriptErrors, [], `repeated harness injection emitted page errors: ${scriptErrors.map((error) => error.message).join("; ")}`);
    assert.equal(await testPage.evaluate(() => window.__audit.collectBlocks(document.body).length), 1);
    assert.equal(configuredObserverExperiments, 4, "all live, fixture, and micro-proof observer experiments must use production-derived OBSERVER_OPTIONS");
  } finally {
    await testPage.close();
    await ctx.close();
  }
  log("self-test passed: repeated harness injection and observer-options contract");
  process.exit(0);
}

// ---------------------------------------------------------------------------
// In-page audit function, shared by both the live and fixture runs. Returns a
// serializable summary: coverage numbers + a per-miss record with enough context
// to classify a cause (dom path, ancestor chain, computed display, hidden reason,
// shadow-DOM/SVG-text/generated-content/attribute-only cross checks).
// ---------------------------------------------------------------------------
async function auditPage(page, label, exampleStrings) {
  await page.addScriptTag({ content: HARNESS_SRC });

  const snapshot = await page.evaluate(() => {
    const HAN = /\p{Script=Han}/u;
    // Persist the counter on `window` (not a local variable) so ids stay stable and
    // collision-free across repeated page.evaluate() calls in the same page lifetime
    // (T0/T1/T2/... snapshots each invoke this function fresh) — a fresh local counter
    // per call would hand out "1", "2", ... again and collide with ids already
    // assigned to different, older elements on a prior snapshot.
    window.__auditIdCounter = window.__auditIdCounter || 1;

    function ensureId(el) {
      if (!el.hasAttribute("data-audit-id")) el.setAttribute("data-audit-id", String(window.__auditIdCounter++));
      return el.getAttribute("data-audit-id");
    }

    function cssPath(el) {
      const parts = [];
      let node = el;
      while (node && node.nodeType === 1 && parts.length < 8) {
        let part = node.tagName.toLowerCase();
        if (node.id) {
          part += `#${node.id}`;
          parts.unshift(part);
          break;
        }
        if (typeof node.className === "string" && node.className.trim()) {
          part += "." + node.className.trim().split(/\s+/).slice(0, 2).join(".");
        }
        const parent = node.parentElement;
        if (parent) part += `:nth-child(${Array.from(parent.children).indexOf(node) + 1})`;
        parts.unshift(part);
        node = node.parentElement;
      }
      return parts.join(" > ");
    }

    function ancestorChainTags(el) {
      const tags = [];
      let node = el;
      while (node && node.nodeType === 1 && tags.length < 10) {
        tags.push(node.tagName);
        node = node.parentElement;
      }
      return tags.join(">");
    }

    function isHiddenChain(el) {
      let node = el;
      while (node && node.nodeType === 1) {
        const cs = getComputedStyle(node);
        if (cs.display === "none" || cs.visibility === "hidden") {
          return { hidden: true, display: cs.display, visibility: cs.visibility, at: cssPath(node) };
        }
        node = node.parentElement;
      }
      return { hidden: false, display: getComputedStyle(el).display, visibility: getComputedStyle(el).visibility };
    }

    // Mark every element collectBlocks() actually returned, so text-node coverage
    // can be tested by walking up the ancestor chain for a marker.
    const blocks = window.__audit.collectBlocks(document.body);
    const COVERED = "data-audit-covered";
    blocks.forEach((b) => b.el.setAttribute(COVERED, "1"));

    function isCoveredChain(el) {
      let node = el;
      while (node && node.nodeType === 1) {
        if (node.hasAttribute(COVERED)) return true;
        node = node.parentElement;
      }
      return false;
    }

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    const records = [];
    let n;
    while ((n = walker.nextNode())) {
      const text = n.nodeValue.trim();
      if (!text || !HAN.test(text)) continue;
      const parentEl = n.parentElement;
      if (!parentEl) continue;
      if (["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"].includes(parentEl.tagName)) continue;
      const h = isHiddenChain(parentEl);
      records.push({
        auditId: ensureId(parentEl),
        text: text.slice(0, 160),
        tag: parentEl.tagName,
        path: cssPath(parentEl),
        chain: ancestorChainTags(parentEl),
        hidden: h.hidden,
        hiddenAt: h.hidden ? h.at : null,
        display: h.display,
        visibility: h.visibility,
        covered: isCoveredChain(parentEl),
        outerHTMLSnippet: parentEl.outerHTML.slice(0, 260),
        parentOuterHTMLSnippet: parentEl.parentElement ? parentEl.parentElement.outerHTML.slice(0, 400) : null,
      });
    }

    // Structural cross-checks, independent of the text-node walk above -----------

    // Shadow DOM census: collectBlocks() (node.children) never pierces shadow roots.
    let shadowHostCount = 0;
    const shadowHostsWithHan = [];
    (function walkShadow(root) {
      const all = root.querySelectorAll("*");
      for (const el of all) {
        if (el.shadowRoot) {
          shadowHostCount++;
          const txt = el.shadowRoot.textContent || "";
          if (HAN.test(txt)) {
            shadowHostsWithHan.push({ host: el.tagName + (el.id ? "#" + el.id : ""), sample: txt.trim().slice(0, 60) });
          }
          walkShadow(el.shadowRoot);
        }
      }
    })(document);

    // SVG <text>/<tspan>: shouldSkip() blanket-skips the SVG tag itself.
    const svgTextSamples = [...document.querySelectorAll("svg text, svg tspan")]
      .map((el) => el.textContent.trim())
      .filter((t) => t && HAN.test(t));

    // ::before/::after generated content containing CJK — invisible to any DOM text
    // walk, same class of problem as raster image text.
    const generatedContentSamples = [];
    let scanned = 0;
    outer: for (const el of document.body.querySelectorAll("*")) {
      if (scanned++ > 20000) break;
      for (const pseudo of ["::before", "::after"]) {
        const c = getComputedStyle(el, pseudo).content;
        if (c && c !== "none" && c !== "normal" && HAN.test(c)) {
          generatedContentSamples.push({ tag: el.tagName, cls: el.className, pseudo, content: c.slice(0, 60) });
          if (generatedContentSamples.length >= 20) break outer;
        }
      }
    }

    // Attribute-only CJK text (title/aria-label/alt/placeholder) not duplicated in
    // the element's own rendered textContent.
    const attrOnlySamples = [];
    let scanned2 = 0;
    outer2: for (const el of document.body.querySelectorAll("*")) {
      if (scanned2++ > 20000) break;
      for (const attr of ["title", "aria-label", "alt", "placeholder"]) {
        const v = el.getAttribute && el.getAttribute(attr);
        if (v && HAN.test(v) && !(el.textContent || "").includes(v.trim())) {
          attrOnlySamples.push({ tag: el.tagName, attr, value: v.slice(0, 60) });
          if (attrOnlySamples.length >= 30) break outer2;
        }
      }
    }

    blocks.forEach((b) => b.el.removeAttribute(COVERED));

    return {
      totalBlocksReturned: blocks.length,
      records,
      shadowHostCount,
      shadowHostsWithHan,
      svgTextCount: svgTextSamples.length,
      svgTextSamples: svgTextSamples.slice(0, 20),
      generatedContentSamples,
      attrOnlySamples,
      attrOnlyCount: attrOnlySamples.length,
    };
  });

  // Example-string cross reference (light DOM + shadow-piercing deep search).
  const exampleStatus = await page.evaluate((examples) => {
    const bodyText = document.body.textContent || "";
    function deepIncludes(root, needle) {
      if ((root.textContent || "").includes(needle)) return true;
      const kids = root.querySelectorAll ? root.querySelectorAll("*") : [];
      for (const e of kids) if (e.shadowRoot && deepIncludes(e.shadowRoot, needle)) return true;
      return false;
    }
    return examples.map((s) => ({
      text: s,
      inLightDom: bodyText.includes(s),
      inShadowDomOnly: !bodyText.includes(s) && deepIncludes(document.body, s),
    }));
  }, exampleStrings);

  for (const ex of exampleStatus) {
    if (ex.inLightDom) {
      const hit = snapshot.records.find((r) => r.text.includes(ex.text));
      ex.foundAsTextNode = !!hit;
      ex.covered = hit ? hit.covered : null;
      ex.hidden = hit ? hit.hidden : null;
    }
  }

  const visible = snapshot.records.filter((r) => !r.hidden);
  const hidden = snapshot.records.filter((r) => r.hidden);
  const visibleCovered = visible.filter((r) => r.covered);
  const visibleMissed = visible.filter((r) => !r.covered);

  log(`[${label}] total CJK text nodes: ${snapshot.records.length}`);
  log(`[${label}]   visible: ${visible.length} (covered ${visibleCovered.length} / missed ${visibleMissed.length})`);
  log(`[${label}]   hidden at scan time (display:none/visibility:hidden in ancestor chain): ${hidden.length}`);
  log(`[${label}]   collectBlocks() returned ${snapshot.totalBlocksReturned} blocks total`);
  log(`[${label}]   shadow hosts: ${snapshot.shadowHostCount} (with Han text: ${snapshot.shadowHostsWithHan.length})`);
  log(`[${label}]   svg text/tspan with Han: ${snapshot.svgTextCount}`);
  log(`[${label}]   ::before/::after generated Han content samples: ${snapshot.generatedContentSamples.length}`);
  log(`[${label}]   attribute-only (title/aria-label/alt/placeholder) Han samples: ${snapshot.attrOnlyCount}`);

  return { label, snapshot, exampleStatus, visible, hidden, visibleCovered, visibleMissed };
}

// ---------------------------------------------------------------------------
// 3. LIVE run against the real target URL.
// ---------------------------------------------------------------------------
let liveResult = null;
let liveMutationLog = null;
try {
  const page = await ctx.newPage();
  let navError = null;
  try {
    await page.goto(TARGET_URL, { waitUntil: "domcontentloaded", timeout: 45000 });
  } catch (e) {
    navError = String(e.message || e);
  }
  await page.waitForTimeout(2500); // approximate document_idle settle
  const finalUrl = page.url();
  const title = await page.title();
  log("navigated to:", TARGET_URL, navError ? `(nav error: ${navError})` : "(OK)");
  log("final URL:", finalUrl);
  log("title:", title);

  const blockedIndicators = await page.evaluate(() => {
    const html = document.documentElement.outerHTML;
    return {
      hasSliderCaptcha: /nc_1_wrapper|nocaptcha|punish|验证码|拖动滑块/.test(html),
      bodyTextLength: (document.body.innerText || "").length,
      titleText: document.title,
    };
  });
  log("bot-block heuristic:", JSON.stringify(blockedIndicators));

  fs.writeFileSync(path.join(OUT_DIR, "live-final-url.txt"), `${TARGET_URL}\n-> ${finalUrl}\ntitle: ${title}\n${JSON.stringify(blockedIndicators)}\n`);
  await page.screenshot({ path: path.join(OUT_DIR, "live-01-viewport.png") }).catch(() => {});
  try {
    await page.screenshot({ path: path.join(OUT_DIR, "live-02-fullpage.png"), fullPage: true, timeout: 20000 });
  } catch (e) {
    log("full-page screenshot skipped:", e.message);
  }

  const html = await page.content();
  fs.writeFileSync(path.join(OUT_DIR, "live-snapshot.html"), html);
  log("saved DOM snapshot:", path.join(OUT_DIR, "live-snapshot.html"), `(${(html.length / 1024).toFixed(0)} KB)`);

  const looksUsable = !navError && blockedIndicators.bodyTextLength > 500 && !blockedIndicators.hasSliderCaptcha;
  if (!looksUsable) {
    log("LIVE TARGET LOOKS UNUSABLE (nav error, captcha wall, or empty body) — see report for fallback notes.");
  }

  liveResult = await auditPage(page, "live:" + new URL(finalUrl).hostname, [...KNOWN_MISSING, ...KNOWN_WORKING]);
  liveResult.finalUrl = finalUrl;
  liveResult.navError = navError;
  liveResult.blockedIndicators = blockedIndicators;
  liveResult.looksUsable = looksUsable;

  // ---- Live mutation log over a settle window: what actually happens to CJK-
  // bearing subtrees between T0 and T1 on the real page, and would content.js's
  // ACTUAL observer config (read from source above) see it? ------------------
  await page.evaluate((observerOptions) => {
    window.__auditMutations = [];
    window.__auditObserver = new MutationObserver((muts) => {
      for (const m of muts) {
        const targetText = (m.target.textContent || "").slice(0, 40);
        window.__auditMutations.push({
          type: m.type,
          targetTag: m.target.nodeType === 1 ? m.target.tagName : "#text",
          targetSnippet: targetText,
          attributeName: m.attributeName || null,
          addedNodes: m.addedNodes.length,
          removedNodes: m.removedNodes.length,
          oldValue: m.oldValue ? m.oldValue.slice(0, 40) : null,
        });
      }
    });
    window.__auditObserver.observe(document.body, observerOptions);
  }, OBSERVER_OPTIONS);
  const SETTLE_MS = 10000;
  log(`watching live DOM for ${SETTLE_MS}ms to see what actually mutates (carousels, lazy widgets)...`);
  await page.waitForTimeout(SETTLE_MS);
  const rawMutations = await page.evaluate(() => {
    window.__auditObserver.disconnect();
    return window.__auditMutations;
  });
  const HAN_RE = /[㐀-鿿]/;
  const byType = { childList: 0, characterData: 0, attributes: 0 };
  const hanRelevant = [];
  for (const m of rawMutations) {
    byType[m.type] = (byType[m.type] || 0) + 1;
    const hanHit = HAN_RE.test(m.targetSnippet || "") || HAN_RE.test(m.oldValue || "");
    if (hanHit) hanRelevant.push(m);
  }
  liveMutationLog = { windowMs: SETTLE_MS, total: rawMutations.length, byType, hanRelevantCount: hanRelevant.length, hanRelevantSamples: hanRelevant.slice(0, 15) };
  log(`[live] mutations in ${SETTLE_MS}ms window: ${rawMutations.length} (childList ${byType.childList || 0}, characterData ${byType.characterData || 0}, attributes ${byType.attributes || 0}); Han-relevant: ${hanRelevant.length}`);

  // T1 re-audit: did anything that was hidden-and-missed at T0 become visible by T1?
  const t1 = await auditPage(page, "live-T1", []);
  const t0ById = new Map(liveResult.snapshot.records.map((r) => [r.auditId, r]));
  const revealed = [];
  for (const r1 of t1.snapshot.records) {
    const r0 = t0ById.get(r1.auditId);
    if (r0 && r0.hidden && !r1.hidden) revealed.push({ auditId: r1.auditId, text: r1.text, path: r1.path });
  }
  liveResult.revealedBetweenT0T1 = revealed;
  log(`[live] elements hidden at T0 that became visible by T1 (no rescan happened in this harness, matching content.js which never rescans on style change): ${revealed.length}`);

  // ---- T2: scroll-triggered lazy load. T0/T1 never scrolled, so any infinite-feed
  // content gated behind scroll position (very visible as gray skeleton placeholders
  // in the T0 screenshot) never had a chance to load. Scroll like a real user, watch
  // whether new CJK nodes arrive as genuine childList insertions (which content.js's
  // real observer DOES catch) vs something else. -----------------------------------
  await page.evaluate((observerOptions) => {
    window.__auditMutations2 = [];
    window.__auditObserver2 = new MutationObserver((muts) => {
      for (const m of muts) window.__auditMutations2.push({ type: m.type, targetTag: m.target.nodeType === 1 ? m.target.tagName : "#text" });
    });
    window.__auditObserver2.observe(document.body, observerOptions);
  }, OBSERVER_OPTIONS);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 1800);
    await page.waitForTimeout(1200);
  }
  await page.waitForTimeout(2000);
  const scrollMutations = await page.evaluate(() => {
    window.__auditObserver2.disconnect();
    return window.__auditMutations2;
  });
  const scrollByType = { childList: 0, characterData: 0 };
  for (const m of scrollMutations) scrollByType[m.type] = (scrollByType[m.type] || 0) + 1;
  log(`[live] after scrolling: ${scrollMutations.length} mutations (childList ${scrollByType.childList || 0}, characterData ${scrollByType.characterData || 0})`);

  const t2 = await auditPage(page, "live-T2-after-scroll", []);
  const t1ById = new Map(t1.snapshot.records.map((r) => [r.auditId, r]));
  const newSinceT1 = t2.snapshot.records.filter((r) => !t1ById.has(r.auditId));
  const newVisible = newSinceT1.filter((r) => !r.hidden);
  const newVisibleCovered = newVisible.filter((r) => r.covered);
  liveResult.afterScroll = {
    scrollMutationsByType: scrollByType,
    newCjkNodesSinceT1: newSinceT1.length,
    newVisibleSinceT1: newVisible.length,
    newVisibleCoveredSinceT1: newVisibleCovered.length,
    sample: newVisible.slice(0, 8).map((r) => ({ text: r.text, path: r.path, covered: r.covered })),
  };
  log(`[live] new CJK text nodes that appeared after scrolling: ${newSinceT1.length} (visible: ${newVisible.length}, of which covered: ${newVisibleCovered.length})`);
  await page.screenshot({ path: path.join(OUT_DIR, "live-03-after-scroll.png") }).catch(() => {});

  // ---- T3: actively trigger the hover flyout that owns "我的足迹" (site nav "My
  // Taobao" menu) and the category-rail flyout that owns "运动户外爆款8.8折起", to
  // confirm with a real user gesture (not just passive waiting) that these specific
  // known-missing strings really do sit behind display:none-until-hover panels. -----
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(500);
  const hoverCheck = await page.evaluate(() => {
    function stateOf(text) {
      const all = [...document.querySelectorAll("a,li,div")];
      const el = all.find((e) => e.childElementCount === 0 && e.textContent.trim() === text);
      if (!el) return { found: false };
      const cs = getComputedStyle(el);
      return { found: true, display: cs.display, visibility: cs.visibility };
    }
    return { before: { myFootprint: stateOf("我的足迹"), sportsFlyout: stateOf("运动户外爆款8.8折起") } };
  });
  try {
    await page.hover("#J_SiteNavMytaobao", { timeout: 3000 });
    await page.waitForTimeout(600);
  } catch (e) {
    log("[live] hover on #J_SiteNavMytaobao failed:", e.message);
  }
  const afterHover1 = await page.evaluate(() => {
    const el = [...document.querySelectorAll("a")].find((e) => e.textContent.trim() === "我的足迹");
    if (!el) return { found: false };
    const cs = getComputedStyle(el);
    return { found: true, display: cs.display, visibility: cs.visibility };
  });
  try {
    await page.hover("li.J_Cat.cate--EZsNFK5T", { timeout: 3000 });
    await page.waitForTimeout(600);
  } catch (e) {
    log("[live] hover on li.J_Cat failed:", e.message);
  }
  const afterHover2 = await page.evaluate(() => {
    const el = [...document.querySelectorAll("a")].find((e) => e.textContent.trim() === "运动户外爆款8.8折起");
    if (!el) return { found: false };
    const cs = getComputedStyle(el);
    return { found: true, display: cs.display, visibility: cs.visibility };
  });
  liveResult.hoverProof = { before: hoverCheck.before, afterHoverMyTaobao: afterHover1, afterHoverCategoryRail: afterHover2 };
  log("[live] hover proof — before:", JSON.stringify(hoverCheck.before));
  log("[live] hover proof — after hovering #J_SiteNavMytaobao, 我的足迹:", JSON.stringify(afterHover1));
  log("[live] hover proof — after hovering li.J_Cat (category rail), 运动户外爆款8.8折起:", JSON.stringify(afterHover2));
} catch (e) {
  log("LIVE RUN FAILED:", e.stack || e.message);
  liveResult = { error: String(e.message || e) };
}

// ---------------------------------------------------------------------------
// 4. FIXTURE run: a synthetic page with labelled, controlled DOM patterns.
//    Serves both as the task's required fallback AND as a clean-room mechanism
//    proof that does not depend on what the live site happens to do.
// ---------------------------------------------------------------------------
const FIXTURE_HTML = `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><title>Coverage fixture</title>
<style>
  .grid { display: flex; gap: 12px; }
  .cell { display: flex; flex-direction: column; align-items: center; }
  .hidden-slide { display: none; }
  .tag::before { content: "\\6807\\7b7e"; } /* generated content: "标签" */
</style>
</head>
<body>
  <h2>nav-row (plain anchors, control group — expected to translate)</h2>
  <nav id="nav-row">
    <a href="#">电脑</a>
    <a href="#">配件</a>
    <a href="#">领券中心</a>
  </nav>

  <h2>icon+label grid, flex parent (label as sibling anchor)</h2>
  <div class="grid" id="icon-grid-a">
    <div class="cell"><a class="icon"><img src="i.png" alt=""/></a><a class="label" href="#">运动户外</a></div>
    <div class="cell"><a class="icon"><img src="i.png" alt=""/></a><a class="label" href="#">馋嘴零食</a></div>
  </div>

  <h2>icon+label grid, label as nested span (formatting-only wrapper)</h2>
  <div class="grid" id="icon-grid-b">
    <div class="cell"><span class="icon">\u{1F3C3}</span><span class="label"><span>潮电</span><span>数码</span></span></div>
  </div>

  <h2>carousel: slide 1 visible, slides 2-3 display:none at load, revealed later by the fixture's own timer</h2>
  <div id="carousel">
    <div class="slide" style="display:block">已买到</div>
    <div class="slide hidden-slide">收藏夹</div>
    <div class="slide hidden-slide">足迹</div>
  </div>

  <h2>text swapped into an EXISTING node's characterData after a delay (no new element)</h2>
  <p id="char-data-target">初始文本</p>

  <h2>a brand-new node appended later (childList — should be caught by content.js's real observer)</h2>
  <div id="lazy-append-target"></div>

  <h2>text inside &lt;img alt&gt; only (never a DOM text node)</h2>
  <img src="banner.png" alt="立即领取" id="alt-only-img"/>

  <h2>text inside shadow DOM</h2>
  <div id="shadow-host"></div>

  <h2>generated content via ::before (no text node at all)</h2>
  <span class="tag"></span>

  <script>
    // Reveal two carousel slides after a delay, simulating autoplay — pure style
    // mutation on EXISTING elements, no nodes added/removed.
    setTimeout(() => {
      document.querySelectorAll('#carousel .hidden-slide').forEach(el => el.style.display = 'block');
    }, 3000);

    // Mutate an existing text node's data directly (characterData), simulating a
    // framework that patches text in place instead of replacing the element.
    setTimeout(() => {
      document.querySelector('#char-data-target').firstChild.data = '后来换上的文本';
    }, 3000);

    // Append a brand-new element with text, simulating lazy-loaded content that
    // arrives via normal DOM insertion.
    setTimeout(() => {
      const p = document.createElement('p');
      p.textContent = '懒加载内容';
      document.querySelector('#lazy-append-target').appendChild(p);
    }, 3000);

    // Shadow DOM widget with CJK text — collectBlocks() walks node.children, which
    // never crosses a shadow boundary.
    const host = document.querySelector('#shadow-host');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<span>影子树文本</span>';
  </script>
</body></html>`;

fs.writeFileSync(path.join(OUT_DIR, "fixture.html"), FIXTURE_HTML);

let fixtureT0 = null;
let fixtureT1 = null;
try {
  const fpage = await ctx.newPage();
  await fpage.goto("data:text/html;base64," + Buffer.from(FIXTURE_HTML).toString("base64"));
  await fpage.waitForTimeout(300);
  fixtureT0 = await auditPage(fpage, "fixture-T0", ["运动户外", "馋嘴零食", "潮电数码", "已买到", "收藏夹", "足迹", "立即领取", "标签", "影子树文本", "懒加载内容", "初始文本"]);

  await fpage.evaluate((observerOptions) => {
    window.__fxMutations = [];
    window.__fxObserver = new MutationObserver((muts) => {
      for (const m of muts) window.__fxMutations.push({ type: m.type, targetTag: m.target.nodeType === 1 ? m.target.tagName : "#text" });
    });
    // Mirror content.js's ACTUAL current config exactly (read from source above),
    // so this experiment tests the real shipped behavior, not an assumption.
    window.__fxObserver.observe(document.body, observerOptions);
  }, OBSERVER_OPTIONS);
  await fpage.waitForTimeout(4000); // let the fixture's own setTimeout(...,3000) fire
  const fxMutations = await fpage.evaluate(() => {
    window.__fxObserver.disconnect();
    return window.__fxMutations;
  });
  log("[fixture] mutations seen by content.js's CURRENT observer config during reveal/char-data/lazy-append window:", JSON.stringify(fxMutations));

  fixtureT1 = await auditPage(fpage, "fixture-T1", []);
  await fpage.screenshot({ path: path.join(OUT_DIR, "fixture.png"), fullPage: true }).catch(() => {});
  fixtureT0.observerMutationsDuringWindow = fxMutations;
} catch (e) {
  log("FIXTURE RUN FAILED:", e.stack || e.message);
  fixtureT0 = { error: String(e.message || e) };
}

// ---------------------------------------------------------------------------
// 5. Clean-room micro-proof: does content.js's EXACT current observer config
//    fire for (a) a display:none -> visible style flip and (b) a direct
//    characterData mutation on an existing text node? Isolated from any page
//    content so the verdict is unambiguous.
// ---------------------------------------------------------------------------
const microPage = await ctx.newPage();
await microPage.goto("data:text/html,<div id=root><p id=a style=\"display:none\">x</p><p id=b>y</p></div>");
const microResult = await microPage.evaluate((observeOpts) => {
  const log = [];
  const obs = new MutationObserver((muts) => muts.forEach((m) => log.push(m.type)));
  obs.observe(document.getElementById("root"), observeOpts);
  document.getElementById("a").style.display = "block"; // style/attribute flip, no node add/remove
  document.getElementById("b").firstChild.data = "z"; // characterData on existing text node
  const p = document.createElement("p");
  p.textContent = "new node";
  document.getElementById("root").appendChild(p); // genuine childList addition
  // MutationObserver callbacks are microtasks/macrotask-ish; flush via a rAF+timeout.
  return new Promise((resolve) => {
    setTimeout(() => {
      obs.disconnect();
      resolve(log);
    }, 50);
  });
}, OBSERVER_OPTIONS);
log("[micro-proof] content.js's exact current config", JSON.stringify(OBSERVER_OPTIONS), "observed these mutation types for [display:none->block, characterData edit, new node appended]:", JSON.stringify(microResult));

const OBSERVER_OPTIONS_WITH_CHARACTER_DATA_AND_ATTRIBUTES = {
  ...OBSERVER_OPTIONS,
  characterData: true,
  attributes: true,
};
const microResultWithCharData = await (async () => {
  const p2 = await ctx.newPage();
  await p2.goto("data:text/html,<div id=root><p id=a style=\"display:none\">x</p><p id=b>y</p></div>");
  const r = await p2.evaluate((observerOptions) => {
    const log = [];
    const obs = new MutationObserver((muts) => muts.forEach((m) => log.push(m.type)));
    obs.observe(document.getElementById("root"), observerOptions);
    document.getElementById("a").style.display = "block";
    document.getElementById("b").firstChild.data = "z";
    return new Promise((resolve) => setTimeout(() => { obs.disconnect(); resolve(log); }, 50));
  }, OBSERVER_OPTIONS_WITH_CHARACTER_DATA_AND_ATTRIBUTES);
  await p2.close();
  return r;
})();
log("[micro-proof] SAME two mutations, but WITH characterData+attributes added to the observe() options:", JSON.stringify(microResultWithCharData));

// ---------------------------------------------------------------------------
// 6. Write final JSON report and exit.
// ---------------------------------------------------------------------------
const finalReport = {
  generatedAt: new Date().toISOString(),
  contentJsObserverConfigAtRunTime: observedMutationConfig,
  targetUrl: TARGET_URL,
  live: liveResult,
  liveMutationLog,
  fixtureT0,
  fixtureT1,
  microProof: {
    currentConfig_childList_subtree_only: microResult,
    ifCharacterDataAndAttributesAdded: microResultWithCharData,
  },
};
fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(finalReport, null, 2));
log("wrote full JSON report:", path.join(OUT_DIR, "report.json"));

await ctx.close();
log("done.");
