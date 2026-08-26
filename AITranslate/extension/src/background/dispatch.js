import { resolveProviderLanguagePair } from "../common/providerLanguages.js";

// Older saved provider entries do not contain requiresKey, so keep their
// established adapter-based behavior until a user changes or recreates them.
const LEGACY_KEY_REQUIRED = new Set(["openai-compat", "anthropic", "classic-mt", "gemini"]);

// Long pages translate in batches; without a cap the in-memory cache would
// grow forever on endless-scroll sites.
const CACHE_MAX = 1000;

function providerRequiresKey(provider) {
  if (typeof provider.requiresKey === "boolean") return provider.requiresKey;
  return LEGACY_KEY_REQUIRED.has(provider.adapter);
}

function cacheSet(map, key, value) {
  map.set(key, value);
  if (map.size > CACHE_MAX) map.delete(map.keys().next().value);
}

/**
 * createDispatcher({ getAdapter, getSettings }) -> { translateBlocks }
 * Dependency-injected so it is unit-testable without browser globals.
 */
export function createDispatcher({ getAdapter, getSettings }) {
  const cache = new Map(); // key: `${providerId}|${sourceLang}|${targetLang}|${text}` -> translated

  function resolveProvider(settings, providerId, { skipKeyCheck = false } = {}) {
    const id = providerId || settings.defaultProviderId;
    const provider = settings.providers.find((item) => item.id === id) || settings.providers[0];
    if (!provider) throw new Error("No translation provider configured.");
    if (!skipKeyCheck && providerRequiresKey(provider) && !provider.apiKey) {
      throw new Error(`API key missing for provider "${provider.name}". Set it in Settings.`);
    }
    return provider;
  }

  async function translateBlocks({ blocks, sourceLang, targetLang, providerId }) {
    const settings = await getSettings();
    // Default languages from settings when caller omits them (e.g. selection popup).
    const tgt = targetLang || settings.targetLang;
    const src = sourceLang || settings.sourceLang || "auto";
    const provider = resolveProvider(settings, providerId);
    const pair = resolveProviderLanguagePair(provider, src, tgt);
    const adapter = getAdapter(provider.adapter);

    const ckey = (text) => `${provider.id}|${pair.sourceLang}|${pair.targetLang}|${text}`;
    const results = new Array(blocks.length);
    const missingIdx = [];
    const missingText = [];

    blocks.forEach((text, i) => {
      const hit = cache.get(ckey(text));
      if (hit !== undefined) results[i] = hit;
      else { missingIdx.push(i); missingText.push(text); }
    });

    if (missingText.length > 0) {
      const translated = await adapter.translate(
        missingText,
        pair.sourceLang,
        pair.targetLang,
        provider,
      );
      translated.forEach((t, j) => {
        const i = missingIdx[j];
        results[i] = t;
        cacheSet(cache, ckey(missingText[j]), t);
      });
    }
    return results;
  }

  return { translateBlocks };
}
