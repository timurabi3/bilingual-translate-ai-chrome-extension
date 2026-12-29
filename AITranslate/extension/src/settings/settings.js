import { PRESETS } from "../presets.js";
import { MSG } from "../common/messages.js";
import { siteDomain } from "../common/domains.js";
import { el, text, clear } from "../common/dom.js";

// Human labels for the adapter dropdown. The value stays the internal adapter
// id, the label is what a person actually understands.
const ADAPTER_TYPES = [
  { value: "on-device", label: "On-device (Chrome, private)", hint: "Runs locally via Chrome's built-in Translator API. No key, no signup, nothing ever leaves your device." },
  { value: "keyless", label: "Free (Google Translate)", hint: "Google's free endpoint. No key, no signup, works immediately." },
  { value: "openai-compat", label: "OpenAI-compatible (OpenAI, DeepSeek, Groq, Ollama…)", hint: "Any service that speaks the OpenAI /chat/completions API. Pick the model below or type your own." },
  { value: "classic-mt", label: "Classic MT (DeepL / Google Cloud)", hint: "Dedicated translation APIs instead of LLMs. Usually cheaper and faster for whole pages." },
  { value: "anthropic", label: "Anthropic (Claude)", hint: "Claude directly via Anthropic's /v1/messages API." },
  { value: "gemini", label: "Google Gemini", hint: "Gemini directly via Google's native generateContent API." },
];

// Sensible defaults that fill empty fields when you switch adapter type.
const ADAPTER_TEMPLATES = {
  keyless: {},
  "openai-compat": { apiUrl: "https://api.openai.com/v1/chat/completions", model: "gpt-4o-mini" },
  "classic-mt": { apiUrl: "https://api-free.deepl.com/v2/translate", variant: "deepl" },
  anthropic: { apiUrl: "https://api.anthropic.com/v1/messages", model: "claude-haiku-4-5-20251001" },
  gemini: { apiUrl: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-3.5-flash" },
};

// Common model names so you can pick instead of knowing exact IDs.
const MODEL_SUGGESTIONS = {
  "openai-compat": [
    "gpt-4o-mini",
    "gpt-4o",
    "gpt-4.1-mini",
    "gpt-4.1",
    "gpt-5-mini",
    "kimi-k3",
    "kimi-k2.7-code",
    "kimi-k2.7-code-highspeed",
    "kimi-k2.6",
    "MiniMax-M3",
    "MiniMax-M2.7",
    "MiniMax-M2.7-highspeed",
    "glm-5.1",
    "glm-5-turbo",
    "glm-5",
    "glm-4.7-flashx",
    "deepseek-chat",
    "deepseek-reasoner",
    "llama-3.3-70b-versatile",
    "llama-4-scout-17b-16e-instruct",
    "openai/gpt-4o-mini",
    "google/gemini-2.5-flash",
    "anthropic/claude-sonnet-4-5",
    "llama3.1",
    "qwen2.5:7b",
    "mistral",
  ],
  anthropic: [
    "claude-haiku-4-5-20251001",
    "claude-sonnet-4-5-20250929",
    "claude-opus-4-5-20251101",
  ],
  gemini: [
    "gemini-3.5-flash",
  ],
};

let settings = null;
let selectedId = null;

function fallbackIds() {
  return Array.isArray(settings.fallbackProviderIds) ? settings.fallbackProviderIds : [];
}

async function load() {
  const res = await browser.runtime.sendMessage({ type: MSG.GET_SETTINGS });
  settings = res.settings;
}

// Saves are serialized: each one waits for the previous one to finish.
// Before this, rapid typing fired saves out of order and an older snapshot
// could overwrite the newer one — edits silently got lost.
let saveChain = Promise.resolve();
function persist(candidate = settings) {
  const snapshot = JSON.parse(JSON.stringify(candidate));
  saveChain = saveChain.then(async () => {
    const status = document.getElementById("save-status");
    try {
      const result = await browser.runtime.sendMessage({ type: MSG.SAVE_SETTINGS, payload: snapshot });
      if (!result?.ok || !result.settings) throw new Error("Save failed");
      status.hidden = true;
      return result;
    } catch {
      // Keep the draft and the queue usable. Failed imports are reported separately.
      if (candidate === settings) status.hidden = false;
      return { ok: false };
    }
  });
  return saveChain;
}

document.getElementById("retry-save").onclick = () => persist();

function uid() {
  return "p_" + Math.random().toString(36).slice(2, 9);
}

// Replace [data-i18n] text with the localised message; the inline English
// text stays as the fallback if a key is ever missing.
function localise() {
  document.documentElement.lang = browser.i18n.getUILanguage?.() || "en";
  for (const node of document.querySelectorAll("[data-i18n]")) {
    const msg = browser.i18n.getMessage(node.dataset.i18n);
    if (msg) node.textContent = msg;
  }
}

function hint(text) {
  const p = document.createElement("p");
  p.className = "hint";
  p.textContent = text;
  return p;
}

function field(label, value, onInput, type = "text", suggestions = null) {
  const wrap = document.createElement("label");
  wrap.className = "field";
  wrap.appendChild(text("span", label));
  const input = document.createElement("input");
  input.type = type;
  input.value = value || "";
  input.oninput = (e) => onInput(e.target.value);
  if (suggestions && suggestions.length) {
    const dl = document.createElement("datalist");
    dl.id = "dl_" + Math.random().toString(36).slice(2, 8);
    for (const s of suggestions) {
      const o = document.createElement("option");
      o.value = s;
      dl.appendChild(o);
    }
    wrap.appendChild(dl);
    input.setAttribute("list", dl.id);
  }
  wrap.appendChild(input);
  return wrap;
}

function selectField(labelText, options, current, onChange) {
  const wrap = document.createElement("label");
  wrap.className = "field";
  wrap.appendChild(text("span", labelText));
  const sel = document.createElement("select");
  for (const o of options) {
    const opt = document.createElement("option");
    opt.value = o.value;
    opt.textContent = o.label;
    if (current === o.value) opt.selected = true;
    sel.appendChild(opt);
  }
  sel.onchange = (e) => onChange(e.target.value);
  wrap.appendChild(sel);
  return wrap;
}

function modelSuggestionsFor(p) {
  const base = MODEL_SUGGESTIONS[p.adapter] || [];
  const preset = PRESETS.find((pr) => pr.adapter === p.adapter && pr.name === p.name);
  const extra = preset && preset.model ? [preset.model] : [];
  return [...new Set([...extra, ...base])].filter(Boolean);
}

function renderList() {
  const ul = document.getElementById("provider-list");
  clear(ul);
  for (const p of settings.providers) {
    const name = text("button", p.name, { className: "name", type: "button" });
    name.setAttribute("aria-controls", "detail");
    name.setAttribute("aria-pressed", String(p.id === selectedId));
    name.onclick = () => {
      selectedId = p.id;
      renderEditor();
    };

    const badges = el("span", { className: "badges" });
    if (settings.defaultProviderId === p.id) {
      badges.appendChild(text("em", "default", { className: "default" }));
    }

    const box = el("input", {
      type: "checkbox",
      checked: !!p.enabled,
      title: "Enable or disable this provider",
    });
    box.onchange = async (e) => {
      p.enabled = e.target.checked;
      // Disabled providers cannot participate in a fallback chain.
      if (!p.enabled) settings.fallbackProviderIds = fallbackIds().filter((id) => id !== p.id);
      await persist();
      renderList();
    };

    const children = [name, badges, box];
    if (p.enabled && settings.defaultProviderId !== p.id) {
      const order = fallbackIds().indexOf(p.id);
      const fallback = el("input", {
        type: "checkbox",
        checked: order !== -1,
        title: "Use this provider when the default provider cannot translate a unit",
      });
      fallback.onchange = async (e) => {
        const ids = fallbackIds().filter((id) => id !== p.id);
        settings.fallbackProviderIds = e.target.checked ? [...ids, p.id] : ids;
        await persist();
        renderList();
      };
      const fallbackLabel = el("label", { title: "Use as fallback" }, fallback, text("span", "Fallback"));
      children.push(fallbackLabel);

      if (order !== -1) {
        const position = text("span", `#${order + 1}`, { title: `Fallback order ${order + 1}` });
        const up = text("button", "↑", { title: "Move fallback up", disabled: order === 0 });
        const down = text("button", "↓", {
          title: "Move fallback down",
          disabled: order === fallbackIds().length - 1,
        });
        const move = async (direction) => {
          const ids = [...fallbackIds()];
          const from = ids.indexOf(p.id);
          const to = from + direction;
          if (from < 0 || to < 0 || to >= ids.length) return;
          [ids[from], ids[to]] = [ids[to], ids[from]];
          settings.fallbackProviderIds = ids;
          await persist();
          renderList();
        };
        up.onclick = () => move(-1);
        down.onclick = () => move(1);
        children.push(position, up, down);
      }
    }

    ul.appendChild(el("li", { className: p.id === selectedId ? "selected" : "" }, ...children));
  }

  const presetUl = document.getElementById("preset-list");
  clear(presetUl);
  for (const preset of PRESETS) {
    const btn = text("button", `+ ${preset.name}`);
    btn.onclick = async () => {
      const clone = { ...preset, id: uid(), presetId: preset.id, enabled: true };
      settings.providers.push(clone);
      selectedId = clone.id;
      await persist();
      renderEditor();
    };
    presetUl.appendChild(el("li", {}, btn));
  }

  // Auto-translate domains: added via the popup checkbox, removed here.
  const autoUl = document.getElementById("auto-list");
  clear(autoUl);
  const rules = settings.autoTranslateDomains;
  for (const d of Array.isArray(rules) ? rules : []) {
    const site = siteDomain(d);
    const label = site || String(d ?? "");
    const name = el("span", { className: "name" }, text("bdi", label, { dir: "ltr" }));
    if (!site) {
      const hint = browser.i18n.getMessage("settingsSiteInactive") ||
        "Inactive. Open the specific site and enable it in the popup.";
      name.appendChild(text("span", hint, { className: "inactive" }));
    }
    const remove = browser.i18n.getMessage("settingsRemoveSite") || "Remove site";
    const btn = text("button", "✕", { title: remove, type: "button" });
    btn.setAttribute("aria-label", remove + " " + label);
    btn.onclick = async () => {
      settings.autoTranslateDomains = (settings.autoTranslateDomains || []).filter((x) => x !== d);
      await persist();
      renderList();
    };
    autoUl.appendChild(el("li", {}, name, btn));
  }

  renderCoverageOptions();
}

// Text that is not in the document body: attribute text and SVG labels. Each is
// opt-out because a page can carry hundreds of them and every one costs a
// translation request.
const ATTRIBUTE_OPTIONS = [
  ["alt", "Image alt text"],
  ["title", "Tooltips (title)"],
  ["aria-label", "Accessibility labels (aria-label)"],
  ["placeholder", "Input placeholders"],
];

function renderCoverageOptions() {
  const host = document.getElementById("coverage-list");
  if (!host) return;
  clear(host);

  const enabled = Array.isArray(settings.translateAttributes) ? settings.translateAttributes : [];
  for (const [attribute, label] of ATTRIBUTE_OPTIONS) {
    const box = el("input", { type: "checkbox" });
    box.checked = enabled.includes(attribute);
    box.onchange = async () => {
      const current = Array.isArray(settings.translateAttributes) ? settings.translateAttributes : [];
      settings.translateAttributes = box.checked
        ? [...new Set([...current, attribute])]
        : current.filter((item) => item !== attribute);
      await persist();
    };
    host.appendChild(el("li", {}, el("label", {}, box, text("span", label, { className: "name" }))));
  }

  const svgBox = el("input", { type: "checkbox" });
  svgBox.checked = settings.translateSvgText !== false;
  svgBox.onchange = async () => {
    settings.translateSvgText = svgBox.checked;
    await persist();
  };
  host.appendChild(
    el("li", {}, el("label", {}, svgBox, text("span", "SVG text labels", { className: "name" })))
  );
}

function renderDetail() {
  const host = document.getElementById("detail");
  clear(host);
  const p = settings.providers.find((x) => x.id === selectedId);
  host.setAttribute("aria-label", p?.name || browser.i18n.getMessage("settingsProviders") || "Providers");
  if (!p) {
    const msg = browser.i18n.getMessage("settingsSelectProvider") || "Select a provider to edit its settings.";
    host.appendChild(text("p", msg, { className: "empty" }));
    return;
  }

  host.appendChild(text("a", browser.i18n.getMessage("settingsProviders") || "Providers", {
    className: "back-to-list", href: "#providers",
  }));
  host.appendChild(
    field("Name", p.name, (v) => {
      p.name = v;
      persist();
      renderList();
    })
  );

  const adapterMeta = ADAPTER_TYPES.find((t) => t.value === p.adapter) || ADAPTER_TYPES[0];
  host.appendChild(
    selectField("Adapter type", ADAPTER_TYPES, p.adapter, (v) => {
      p.adapter = v;
      const tpl = ADAPTER_TEMPLATES[v] || {};
      if (!p.apiUrl && tpl.apiUrl) p.apiUrl = tpl.apiUrl;
      if (!p.model && tpl.model) p.model = tpl.model;
      if (tpl.variant) p.variant = tpl.variant;
      persist();
      renderDetail();
    })
  );
  host.appendChild(hint(adapterMeta.hint));

  if (p.adapter === "keyless") {
    host.appendChild(hint("No key needed — works immediately as an optional online fallback."));
  } else if (p.adapter === "on-device") {
    host.appendChild(hint("No key, no network — translation runs locally using Chrome's built-in Translator API."));
  } else {
    host.appendChild(
      field("API URL", p.apiUrl, (v) => {
        p.apiUrl = v;
        persist();
      })
    );
    host.appendChild(
      field("API key", p.apiKey, (v) => {
        p.apiKey = v;
        persist();
      }, "password")
    );

    if (p.adapter === "classic-mt") {
      const VARIANT_URLS = {
        deepl: "https://api-free.deepl.com/v2/translate",
        "google-cloud": "https://translation.googleapis.com/language/translate/v2",
      };
      host.appendChild(
        selectField(
          "Service",
          [
            { value: "deepl", label: "DeepL" },
            { value: "google-cloud", label: "Google Cloud Translate" },
          ],
          p.variant || "deepl",
          (v) => {
            p.variant = v;
            // Swap the URL only when it's still one of the known defaults.
            if (!p.apiUrl || Object.values(VARIANT_URLS).includes(p.apiUrl)) p.apiUrl = VARIANT_URLS[v];
            persist();
            renderDetail();
          }
        )
      );
    } else {
      host.appendChild(
        field("Model", p.model, (v) => {
          p.model = v;
          persist();
        }, "text", modelSuggestionsFor(p))
      );
    }
  }

  const actions = document.createElement("div");
  actions.className = "actions";

  const def = document.createElement("button");
  def.textContent = "Set as default";
  def.onclick = async () => {
    settings.defaultProviderId = p.id;
    settings.fallbackProviderIds = fallbackIds().filter((id) => id !== p.id);
    await persist();
    render();
  };
  actions.appendChild(def);

  const test = document.createElement("button");
  test.className = "primary";
  test.textContent = "Test";
  test.onclick = async () => {
    test.disabled = true;
    test.textContent = "Testing…";
    try {
      const res = await browser.runtime.sendMessage({ type: MSG.TEST_PROVIDER, payload: JSON.parse(JSON.stringify(p)) });
      test.textContent = res?.ok ? `OK: ${res.sample}` : `Fail: ${res?.error || "Unknown error"}`;
    } catch (err) {
      test.textContent = `Fail: ${err?.message || err}`;
    } finally {
      test.disabled = false;
      setTimeout(() => { test.textContent = "Test"; }, 4000);
    }
  };
  actions.appendChild(test);

  const del = document.createElement("button");
  del.textContent = "Remove";
  del.className = "danger";
  const isLastProvider = settings.providers.length <= 1;
  del.disabled = isLastProvider;
  if (isLastProvider) del.title = "At least one provider must remain configured.";
  del.onclick = async () => {
    if (settings.providers.length <= 1) return;
    settings.providers = settings.providers.filter((x) => x.id !== p.id);
    settings.fallbackProviderIds = fallbackIds().filter((id) => id !== p.id);
    if (settings.defaultProviderId === p.id) settings.defaultProviderId = settings.providers[0]?.id || "keyless";
    selectedId = null;
    await persist();
    render();
  };
  actions.appendChild(del);

  host.appendChild(actions);
}

function renderEditor() {
  render();
  const host = document.getElementById("detail");
  host.focus({ preventScroll: true });
  host.scrollIntoView?.({ block: "nearest" });
}

function render() {
  renderList();
  renderDetail();
}

document.getElementById("add-custom").onclick = async () => {
  const custom = {
    id: uid(),
    name: "Custom service",
    adapter: "openai-compat",
    apiUrl: ADAPTER_TEMPLATES["openai-compat"].apiUrl,
    apiKey: "",
    model: ADAPTER_TEMPLATES["openai-compat"].model,
    requiresKey: false,
    enabled: true,
  };
  settings.providers.push(custom);
  selectedId = custom.id;
  await persist();
  renderEditor();
};

// Each export excludes API keys unless the user opts in for that file.
document.getElementById("export-config").onclick = () => {
  const data = JSON.parse(JSON.stringify(settings));
  const includeKeys = document.getElementById("export-keys");
  if (!includeKeys.checked) {
    data.providers = data.providers.map(({ apiKey, ...rest }) => ({ ...rest, apiKey: "" }));
  }
  includeKeys.checked = false;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "bilingual-translate-settings.json";
  a.click();
  URL.revokeObjectURL(a.href);
};

function setImportStatus(message, isError = false) {
  const elStatus = document.getElementById("import-status");
  if (!elStatus) return;
  elStatus.textContent = message || "";
  elStatus.className = isError ? "import-status err" : "import-status ok";
  elStatus.hidden = !message;
}

// Validate the full backup before saving. Older exports may omit coverage
// options. In that case keep the user's current coverage choices.
function importCandidate(contents) {
  let imported;
  try {
    imported = JSON.parse(contents);
  } catch {
    // SyntaxError messages can include a fragment of the imported file.
    throw new Error("invalid JSON file");
  }
  if (!Array.isArray(imported?.providers) || !imported.providers.length) {
    throw new Error("no providers array found");
  }

  const isText = (value) => typeof value === "string" && value.trim().length > 0;
  const isList = (value) => Array.isArray(value) && value.every(isText);
  const ids = new Set();
  for (const p of imported.providers) {
    if (!isText(p?.id) || !isText(p.name) || !ADAPTER_TYPES.some((a) => a.value === p.adapter)) {
      throw new Error("invalid provider or unsupported adapter");
    }
    for (const field of ["apiUrl", "apiKey", "model", "variant"]) {
      if (field in p && typeof p[field] !== "string") throw new Error("invalid provider " + field);
    }
    if ("enabled" in p && typeof p.enabled !== "boolean") throw new Error("invalid provider state");
    if (ids.has(p.id)) throw new Error("duplicate provider ID");
    ids.add(p.id);
  }

  const candidate = { ...settings, providers: imported.providers };
  if ("defaultProviderId" in imported) {
    if (!ids.has(imported.defaultProviderId)) throw new Error("default provider not found");
    candidate.defaultProviderId = imported.defaultProviderId;
  } else if (!ids.has(candidate.defaultProviderId)) {
    const first = imported.providers.find((p) => p.enabled) || imported.providers[0];
    candidate.defaultProviderId = first.id;
  }

  const checks = {
    sourceLang: isText,
    targetLang: isText,
    displayMode: (value) => ["translation", "bilingual", "original"].includes(value),
    autoTranslateDomains: isList,
    fallbackProviderIds: isList,
    translateAttributes: (value) => isList(value)
      && value.every((name) => ATTRIBUTE_OPTIONS.some(([attribute]) => name === attribute)),
    translateSvgText: (value) => typeof value === "boolean",
  };
  candidate.fallbackProviderIds = [];
  for (const [field, valid] of Object.entries(checks)) {
    if (!(field in imported)) continue;
    if (!valid(imported[field])) throw new Error("invalid " + field);
    candidate[field] = imported[field];
  }
  return candidate;
}

function replacesKeys(providers) {
  const next = new Map(providers.map(p => [p.id, p]));
  return settings.providers.some(p => {
    if (!p.apiKey) return false;
    const target = next.get(p.id);
    return !target || ["apiKey", "adapter", "apiUrl", "variant"].some(field => target[field] !== p[field]);
  });
}

let importing = false;
document.getElementById("import-config").onchange = async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file || importing || !settings) return;
  const form = document.querySelector("main");
  const retry = document.getElementById("retry-save");
  const restoreFocus = document.activeElement === e.target;
  importing = true;
  form.setAttribute("inert", "");
  retry.disabled = true;
  try {
    let source;
    try {
      source = await file.text();
    } catch {
      throw new Error(browser.i18n.getMessage("settingsFileReadError") || "Unable to read this file.");
    }
    const candidate = importCandidate(source);
    if (replacesKeys(candidate.providers) && !window.confirm(
      browser.i18n.getMessage("settingsReplaceKeys") ||
      "This import will remove or replace saved API keys or change their providers. Replace your current settings?"
    )) {
      setImportStatus(browser.i18n.getMessage("settingsCancelledImport") || "Import cancelled. Your settings are unchanged.");
      return;
    }
    const result = await persist(candidate);
    if (!result.ok) throw new Error(browser.i18n.getMessage("settingsSaveFailed") || "Save failed");
    settings = result.settings;
    selectedId = null;
    render();
    setImportStatus("Configuration imported.");
  } catch (err) {
    setImportStatus(`Import failed: ${err.message}`, true);
  } finally {
    importing = false;
    form.removeAttribute("inert");
    retry.disabled = false;
    e.target.value = "";
    if (restoreFocus) e.target.focus();
  }
};

// settings.js has no init() function — this IIFE is the file's real entry
// point (the point where the page actually loads settings and renders),
// so localise() runs as its first statement, mirroring popup.js's
// `async function init() { localise(); ... }`.
(async () => {
  localise();
  await load();
  render();
})();
