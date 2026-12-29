import { LANGS } from "../common/langs.js";
import { MSG } from "../common/messages.js";
import { hostnameMatches, siteDomain } from "../common/domains.js";
import { resolveProviderLanguagePair } from "../common/providerLanguages.js";
import { PRESETS } from "../presets.js";
import { canSwapLanguages, deferTask, loadPopupContext, resolveShortcutLabels } from "./popupInit.js";

function fillLangs(sel, excludeAuto) {
  for (const l of LANGS) {
    if (excludeAuto && l.code === "auto") continue;
    const o = document.createElement("option");
    o.value = l.code;
    o.textContent = l.name;
    sel.appendChild(o);
  }
}

function selectStoredLang(sel, value) {
  if (value && !Array.from(sel.options).some((option) => option.value === value)) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = `${value} (custom)`;
    sel.appendChild(option);
  }
  sel.value = value;
}

async function getSettings() {
  const res = await browser.runtime.sendMessage({ type: MSG.GET_SETTINGS });
  if (!res?.settings || res.ok === false) throw new Error("Missing settings");
  return res.settings;
}

async function activeTab() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function status(text) {
  const el = document.getElementById("status");
  el.textContent = text || "";
  el.hidden = !text;
}

// Messages that must reach every frame, not just the top document. The worker
// owns the fan-out because only it can enumerate frame ids (webNavigation).
const TAB_FANOUT = {
  [MSG.TRIGGER_TRANSLATE]: MSG.TRANSLATE_TAB,
  [MSG.SET_DISPLAY_MODE]: MSG.SET_TAB_DISPLAY_MODE,
  [MSG.COVERAGE_GET]: MSG.COVERAGE_TAB_GET,
};

async function sendToActiveTab(message) {
  const tab = await activeTab();
  const fanout = TAB_FANOUT[message.type];
  if (!fanout) return browser.tabs.sendMessage(tab.id, message);
  const response = await browser.runtime.sendMessage({
    type: fanout,
    payload: { tabId: tab.id, ...(message.payload || {}) },
  });
  // Every frame failing means the page is genuinely unreachable; the callers
  // turn that into the "can't reach this page" status.
  if (!response?.ok) throw new Error(response?.error || "no frame in this tab could be reached");
  return response;
}

// Replace [data-i18n] text with the localised message; the inline English
// text stays as the fallback if a key is ever missing.
function localise() {
  for (const node of document.querySelectorAll("[data-i18n]")) {
    const msg = browser.i18n.getMessage(node.dataset.i18n);
    if (msg) node.textContent = msg;
  }
}

// The Translator API needs user activation to fetch a language pack, and the
// popup is the only extension context that reliably has it. Packs are
// browser-level, so downloading here unlocks the offscreen document too.
async function refreshPackState(sourceLang, targetLang, currentSettings) {
  const box = document.getElementById("pack");
  const msg = document.getElementById("pack-msg");
  const btn = document.getElementById("pack-btn");
  const bar = document.getElementById("pack-progress");

  const provider = currentSettings.providers.find(
    (item) => item.id === currentSettings.defaultProviderId,
  );
  if (!provider || provider.adapter !== "on-device" || !("Translator" in self)) {
    box.hidden = true;
    return;
  }
  if (!sourceLang || sourceLang === "auto") {
    box.hidden = false;
    btn.hidden = true;
    bar.hidden = true;
    msg.textContent = "On-device translation needs a specific source language — pick one above.";
    return;
  }

  let state;
  const pair = resolveProviderLanguagePair({ adapter: "on-device" }, sourceLang, targetLang);
  try {
    state = await Translator.availability({
      sourceLanguage: pair.sourceLang,
      targetLanguage: pair.targetLang,
    });
  } catch {
    box.hidden = true;
    return;
  }
  if (state === "available") {
    box.hidden = true;
    return;
  }

  box.hidden = false;
  if (state === "unsupported") {
    btn.hidden = true;
    bar.hidden = true;
    msg.textContent = `On-device translation does not support ${sourceLang} → ${targetLang}. Pick another provider in Settings.`;
    return;
  }

  // state === "downloadable"
  btn.hidden = false;
  bar.hidden = true;
  msg.textContent = `Download the ${sourceLang} → ${targetLang} language pack to translate on your device.`;
  btn.onclick = async () => {
    btn.disabled = true;
    bar.hidden = false;
    msg.textContent = "Downloading…";
    try {
      await Translator.create({
        sourceLanguage: pair.sourceLang,
        targetLanguage: pair.targetLang,
        monitor(m) {
          m.addEventListener("downloadprogress", (e) => {
            bar.value = Math.round(e.loaded * 100);
          });
        },
      });
      box.hidden = true;
    } catch (e) {
      msg.textContent = `Download failed: ${e.message || e}`;
      bar.hidden = true;
    } finally {
      btn.disabled = false;
    }
  };
}

async function init() {
  const controls = document.querySelectorAll("select, #auto-site, #swap, #translate, #read-region, .modes button");
  const lockControls = (locked) => {
    for (const control of controls) control.disabled = locked;
  };
  lockControls(true);
  document.getElementById("open-settings").onclick = async (e) => {
    e.preventDefault();
    try {
      await browser.runtime.openOptionsPage();
    } catch {
      status("Could not open Settings. Try again from the extension menu.");
    }
  };
  const contextPromise = loadPopupContext({ getSettings, activeTab: () => activeTab().catch(() => null) });
  localise();
  // Read from the manifest so this can't drift from the shipped version again
  // (it already had, silently, before this fix — manifest and footer disagreed).
  document.querySelector(".version").textContent = `v${browser.runtime.getManifest().version}`;
  const sourceSel = document.getElementById("source");
  const targetSel = document.getElementById("target");
  const swapBtn = document.getElementById("swap");
  const provSel = document.getElementById("provider");

  const syncSwapState = () => {
    swapBtn.disabled = !canSwapLanguages(sourceSel.value);
  };

  deferTask(async () => {
    const labels = await resolveShortcutLabels(
      browser.commands,
      typeof navigator !== "undefined" ? navigator.platform : "",
    );
    const translateKbd = document.querySelector("#translate kbd");
    const regionKbd = document.querySelector("#read-region kbd");
    if (translateKbd && labels["translate-page"]) translateKbd.textContent = labels["translate-page"];
    if (regionKbd && labels["read-image-region"]) regionKbd.textContent = labels["read-image-region"];
  });

  const { settings: s, tab } = await contextPromise;
  let currentSettings = s;
  fillLangs(sourceSel, false);
  fillLangs(targetSel, true);
  selectStoredLang(sourceSel, s.sourceLang);
  selectStoredLang(targetSel, s.targetLang);
  for (const p of s.providers.filter((p) => p.enabled)) {
    const o = document.createElement("option");
    o.value = p.id;
    o.textContent = p.name;
    provSel.appendChild(o);
  }
  const configuredPresetIds = new Set(s.providers.map((provider) => provider.presetId || provider.id));
  const configureGroup = document.createElement("optgroup");
  configureGroup.label = "Configure in Settings";
  for (const preset of PRESETS.filter((item) => !configuredPresetIds.has(item.id))) {
    const option = document.createElement("option");
    option.disabled = true;
    option.textContent = `${preset.name} — add in Settings`;
    configureGroup.appendChild(option);
  }
  if (configureGroup.children.length) provSel.appendChild(configureGroup);
  provSel.value = s.defaultProviderId;

  // Reflect the saved display mode in the segmented control. Falls back to
  // the same default as storage.js's DEFAULT_SETTINGS.displayMode.
  setActiveMode(s.displayMode || "translation");

  // Coverage is a nice-to-have, so it is fetched after the controls are already
  // usable. If no content script answers, the row stays hidden rather than the
  // popup waiting on a page that may not be translatable at all.
  deferTask(async () => {
    if (tab?.id == null) return;
    const response = await browser.runtime.sendMessage({
      type: MSG.COVERAGE_TAB_GET,
      payload: { tabId: tab.id },
    });
    const coverage = response?.coverage;
    if (!coverage?.eligible) return;
    const parts = [`Translated ${coverage.injected}/${coverage.eligible}`];
    if (coverage.failed) parts.push(`${coverage.failed} failed`);
    if (coverage.unsupported) parts.push(`${coverage.unsupported} unsupported`);
    if (coverage.ocrSucceeded) parts.push(`${coverage.ocrSucceeded} images read`);
    const row = document.getElementById("coverage");
    row.textContent = parts.join(" · ");
    row.hidden = false;
  });

  async function persist(extra) {
    const focused = document.activeElement;
    lockControls(true);
    try {
      const response = await browser.runtime.sendMessage({
        type: MSG.SAVE_SETTINGS,
        payload: {
          sourceLang: sourceSel.value,
          targetLang: targetSel.value,
          defaultProviderId: provSel.value,
          ...extra,
        },
      });
      if (!response?.settings || response.ok === false) throw new Error("Save rejected");
      currentSettings = response.settings;
      status("");
      return true;
    } catch {
      selectStoredLang(sourceSel, currentSettings.sourceLang);
      selectStoredLang(targetSel, currentSettings.targetLang);
      provSel.value = currentSettings.defaultProviderId;
      setActiveMode(currentSettings.displayMode || "translation");
      autoBox.checked = siteEnabled();
      status("Could not save your changes. Previous settings restored. Try again.");
      return false;
    } finally {
      enableControls();
      if (document.activeElement === document.body && focused !== document.body) focused?.focus();
    }
  }

  // Show the exact scope that will be saved. Shared suffixes cannot be approved.
  const host = (() => {
    try {
      const url = new URL(tab?.url || "");
      return ["http:", "https:"].includes(url.protocol) ? url.hostname : "";
    } catch {
      return "";
    }
  })();
  const autoBox = document.getElementById("auto-site");
  const autoRow = document.getElementById("auto-row");
  const site = siteDomain(host);
  if (!site) autoRow.classList.add("disabled");
  const scope = document.getElementById("auto-domain");
  if (site) scope.textContent = site;
  else if (host) scope.textContent = browser.i18n.getMessage("popupSiteUnavailable") ||
    "Open an individual site to turn this on.";
  const siteEnabled = () => hostnameMatches(host, currentSettings.autoTranslateDomains);
  autoBox.checked = siteEnabled();
  function enableControls() {
    lockControls(false);
    syncSwapState();
    autoBox.disabled = !site;
  }
  enableControls();
  autoBox.onchange = async () => {
    if (!site) return;
    const saved = currentSettings.autoTranslateDomains;
    const domains = Array.isArray(saved) ? saved.filter((d) => siteDomain(d) !== site) : [];
    if (autoBox.checked) domains.push(site);
    await persist({ autoTranslateDomains: domains });
  };

  swapBtn.onclick = async () => {
    if (!canSwapLanguages(sourceSel.value)) return;
    const src = sourceSel.value;
    const tgt = targetSel.value;
    targetSel.value = src;
    sourceSel.value = tgt;
    syncSwapState();
    await persist();
    queuePackRefresh();
  };

  document.getElementById("translate").onclick = async () => {
    if (!await persist()) return;
    try {
      await sendToActiveTab({
        type: MSG.TRIGGER_TRANSLATE,
        payload: {
          sourceLang: sourceSel.value,
          targetLang: targetSel.value,
          displayMode: currentSettings.displayMode || "translation",
        },
      });
      window.close();
    } catch {
      status("Can't reach this page. Browser pages (chrome://…) and not-yet-loaded tabs can't be translated.");
    }
  };

  document.getElementById("read-region").onclick = async () => {
    if (!await persist()) return;
    try {
      await sendToActiveTab({
        type: MSG.START_REGION_OCR,
        payload: {
          sourceLang: sourceSel.value,
          targetLang: targetSel.value,
          providerId: provSel.value,
        },
      });
      window.close();
    } catch {
      status("Can't reach this page. Browser pages (chrome://…) and not-yet-loaded tabs can't be read.");
    }
  };

  document.querySelectorAll(".modes button").forEach((btn) => {
    btn.onclick = async () => {
      setActiveMode(btn.dataset.mode);
      if (!await persist({ displayMode: btn.dataset.mode })) return;
      try {
        await sendToActiveTab({ type: MSG.SET_DISPLAY_MODE, payload: { mode: btn.dataset.mode } });
        status("");
      } catch {
        status("Can't reach this page — mode is saved and will apply on the next translatable tab.");
      }
    };
  });

  const queuePackRefresh = () => deferTask(
    () => refreshPackState(sourceSel.value, targetSel.value, currentSettings),
    () => { document.getElementById("pack").hidden = true; },
  );

  queuePackRefresh();
  sourceSel.onchange = async () => {
    syncSwapState();
    await persist();
    queuePackRefresh();
  };
  targetSel.onchange = async () => { await persist(); queuePackRefresh(); };
  provSel.onchange = async () => { await persist(); queuePackRefresh(); };
}

function setActiveMode(mode) {
  document.querySelectorAll(".modes button").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === mode);
  });
}

init().catch(() => {
  document.body.classList.add("load-failed");
  for (const select of document.querySelectorAll("select")) select.replaceChildren(new Option("Unavailable", ""));
  setActiveMode(null);
  status("Could not load preferences. Open Settings or reopen the popup to retry.");
});
