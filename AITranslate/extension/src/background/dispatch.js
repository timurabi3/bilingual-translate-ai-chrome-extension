import { resolveProviderLanguagePair } from "../common/providerLanguages.js";
import { translateWithIsolation } from "./resilientTranslate.js";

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
 * createDispatcher({ getAdapter, getSettings }) -> { translateBlocks, translateUnits }
 * Dependency-injected so it is unit-testable without browser globals.
 */
export function createDispatcher({ getAdapter, getSettings }) {
  const cache = new Map(); // key: `${providerId}|${sourceLang}|${targetLang}|${text}` -> translated

  function resolveProvider(settings, providerId, { skipKeyCheck = false } = {}) {
    const id = providerId || settings.defaultProviderId;
    const provider = settings.providers.find((item) => item.id === id) || settings.providers[0];
    if (!provider) throw new Error("No translation provider configured.");
    if (!provider.enabled) {
      throw new Error(`Translation provider "${provider.name}" is disabled. Enable it in Settings.`);
    }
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

  async function translateUnits({ units, sourceLang, targetLang, providerId }) {
    const settings = await getSettings();
    const providers = Array.isArray(settings.providers) ? settings.providers : [];
    const source = sourceLang || settings.sourceLang || "auto";
    const target = targetLang || settings.targetLang;
    // Keep the selected default in the candidate list even if it is disabled:
    // only the chain builder below decides whether it may be called. This lets
    // explicit, enabled fallbacks recover without silently promoting another provider.
    const id = providerId || settings.defaultProviderId;
    const primary = providers.find((item) => item.id === id);
    // A caller selecting a specific provider asked for exactly that provider;
    // fallbacks only apply to the saved default-provider path.
    const fallbackIds = providerId ? [] : (settings.fallbackProviderIds || []);
    const seenProviderIds = new Set();
    const chain = [primary, ...fallbackIds
      .map((id) => providers.find((provider) => provider.id === id))]
      .filter((provider) => {
        if (!provider?.enabled || seenProviderIds.has(provider.id)) return false;
        seenProviderIds.add(provider.id);
        return true;
      });
    const ckey = (provider, pair, text) =>
      `${provider.id}|${pair.sourceLang}|${pair.targetLang}|${text}`;
    const results = units.map((unit) => ({ id: unit.id, ok: false, error: "not attempted" }));

    if (chain.length === 0) {
      return units.map((unit) => ({
        id: unit.id,
        ok: false,
        error: "No enabled translation provider configured.",
      }));
    }

    for (const provider of chain) {
      let pair;
      try {
        pair = resolveProviderLanguagePair(provider, source, target);
      } catch (error) {
        results.forEach((result, index) => {
          if (!result.ok) {
            results[index] = {
              id: units[index].id,
              ok: false,
              error: String(error?.message || error),
              providerId: provider.id,
            };
          }
        });
        continue;
      }

      for (let index = 0; index < results.length; index += 1) {
        if (results[index].ok) continue;
        const cached = cache.get(ckey(provider, pair, units[index].text));
        if (cached !== undefined) {
          results[index] = { id: units[index].id, ok: true, text: cached, providerId: provider.id };
        }
      }

      const pending = results.map((result, index) => result.ok ? null : index)
        .filter((index) => index !== null);
      if (pending.length === 0) break;

      if (providerRequiresKey(provider) && !provider.apiKey) {
        results.forEach((result, index) => {
          if (!result.ok) {
            results[index] = {
              id: units[index].id,
              ok: false,
              error: `API key missing for provider "${provider.name}"`,
              providerId: provider.id,
            };
          }
        });
        continue;
      }

      const adapter = getAdapter(provider.adapter);
      const texts = pending.map((index) => units[index].text);
      const isolated = await translateWithIsolation(
        texts,
        (batch) => adapter.translate(batch, pair.sourceLang, pair.targetLang, provider),
      );
      isolated.forEach((item, offset) => {
        const index = pending[offset];
        if (item.ok) {
          cacheSet(cache, ckey(provider, pair, units[index].text), item.text);
          results[index] = { id: units[index].id, ok: true, text: item.text, providerId: provider.id };
        } else {
          results[index] = {
            id: units[index].id,
            ok: false,
            error: item.error,
            providerId: provider.id,
          };
        }
      });
    }

    return results;
  }

  return { translateBlocks, translateUnits };
}
