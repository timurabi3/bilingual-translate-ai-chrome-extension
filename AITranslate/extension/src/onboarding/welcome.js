import { LANGS } from "../common/langs.js";
import { MSG } from "../common/messages.js";
import { resolveProviderLanguagePair } from "../common/providerLanguages.js";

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
  return res.settings;
}

// Replace [data-i18n] text with the localised message; the inline English
// text stays as the fallback if a key is ever missing (same pattern as
// popup.js / settings.js).
function localise() {
  for (const node of document.querySelectorAll("[data-i18n]")) {
    const msg = browser.i18n.getMessage(node.dataset.i18n);
    if (msg) node.textContent = msg;
  }
}

const STEPS = ["step-0", "step-1", "step-2"];
let current = 0;

function showStep(i) {
  current = i;
  STEPS.forEach((id, idx) => {
    document.getElementById(id).hidden = idx !== i;
  });
  document.querySelectorAll(".progress .dot").forEach((d, idx) => {
    d.classList.toggle("active", idx <= i);
  });
  document.getElementById("back").hidden = i === 0;
  document.getElementById("next").hidden = i === STEPS.length - 1;
  document.getElementById("finish").hidden = i !== STEPS.length - 1;
}

// The Translator API needs user activation to fetch a language pack, and a
// click on this page's own Download button provides that — same reasoning
// as the popup (see popup.js's refreshPackState, which this mirrors).
// Packs are browser-level, so downloading here unlocks the offscreen
// document too. Beyond the popup's version, this also toggles a couple of
// onboarding-only notes (`#pack-ready` / `#pack-skip`) so step 2 never looks
// like a blank, broken step when there's nothing to download.
async function refreshPackState(sourceLang, targetLang) {
  const box = document.getElementById("pack");
  const msg = document.getElementById("pack-msg");
  const btn = document.getElementById("pack-btn");
  const bar = document.getElementById("pack-progress");
  const ready = document.getElementById("pack-ready");
  const skip = document.getElementById("pack-skip");

  function show(state) {
    box.hidden = state !== "downloadable" && state !== "downloading" && state !== "unsupported" && state !== "no-lang";
    ready.hidden = state !== "ready";
    skip.hidden = state !== "not-on-device";
  }

  const settings = await getSettings();
  const provider = settings.providers.find((p) => p.id === settings.defaultProviderId);
  if (!provider || provider.adapter !== "on-device" || !("Translator" in self)) {
    show("not-on-device");
    return;
  }
  if (!sourceLang || sourceLang === "auto") {
    btn.hidden = true;
    bar.hidden = true;
    msg.textContent = "On-device translation needs a specific source language — pick one above.";
    show("no-lang");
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
    show("not-on-device");
    return;
  }
  if (state === "available") {
    show("ready");
    return;
  }
  if (state === "unsupported") {
    btn.hidden = true;
    bar.hidden = true;
    msg.textContent = `On-device translation does not support ${sourceLang} → ${targetLang}. Pick another provider in Settings — the free online fallback works meanwhile.`;
    show("unsupported");
    return;
  }

  // state === "downloadable"
  btn.hidden = false;
  bar.hidden = true;
  msg.textContent = `Download the ${sourceLang} → ${targetLang} language pack to translate on your device.`;
  show("downloadable");
  btn.onclick = async () => {
    btn.disabled = true;
    bar.hidden = false;
    show("downloading");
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
      show("ready");
    } catch (e) {
      msg.textContent = `Download failed: ${e.message || e}`;
      bar.hidden = true;
      show("downloadable");
    } finally {
      btn.disabled = false;
    }
  };
}

async function init() {
  localise();
  const sourceSel = document.getElementById("source");
  const targetSel = document.getElementById("target");
  const swapBtn = document.getElementById("swap");
  fillLangs(sourceSel, false);
  fillLangs(targetSel, true);

  const syncSwapState = () => {
    swapBtn.disabled = !sourceSel.value || sourceSel.value === "auto";
  };

  const s = await getSettings();
  selectStoredLang(sourceSel, s.sourceLang);
  selectStoredLang(targetSel, s.targetLang);
  syncSwapState();

  async function persist() {
    await browser.runtime.sendMessage({
      type: MSG.SAVE_SETTINGS,
      payload: { sourceLang: sourceSel.value, targetLang: targetSel.value },
    });
  }

  sourceSel.onchange = async () => {
    syncSwapState();
    await persist();
    await refreshPackState(sourceSel.value, targetSel.value);
  };
  targetSel.onchange = async () => {
    await persist();
    await refreshPackState(sourceSel.value, targetSel.value);
  };

  swapBtn.onclick = async () => {
    if (!sourceSel.value || sourceSel.value === "auto") return;
    const src = sourceSel.value;
    const tgt = targetSel.value;
    targetSel.value = src;
    sourceSel.value = tgt;
    syncSwapState();
    await persist();
    await refreshPackState(sourceSel.value, targetSel.value);
  };

  document.getElementById("open-settings").onclick = (e) => {
    e.preventDefault();
    browser.runtime.openOptionsPage();
  };

  document.getElementById("back").onclick = () => showStep(Math.max(0, current - 1));
  document.getElementById("next").onclick = async () => {
    if (current === 0) await persist();
    if (current === 0) await refreshPackState(sourceSel.value, targetSel.value);
    showStep(Math.min(STEPS.length - 1, current + 1));
  };
  document.getElementById("finish").onclick = async () => {
    await persist();
    try {
      window.close();
    } catch {
      // Some browsers refuse to script-close a tab; nothing more to do —
      // the user can just switch away or close it themselves.
    }
  };

  showStep(0);
  await refreshPackState(sourceSel.value, targetSel.value);
}

init();
