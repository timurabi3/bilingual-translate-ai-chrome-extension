const ENDPOINT = "https://translate.googleapis.com/translate_a/single";
const FETCH_TIMEOUT_MS = 30000;

async function translateOne(text, sourceLang, targetLang) {
  const params = new URLSearchParams({
    client: "gtx",
    sl: sourceLang || "auto",
    tl: targetLang,
    dt: "t",
    q: text,
  });
  let res;
  try {
    res = await fetch(`${ENDPOINT}?${params.toString()}`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch (e) {
    if (e && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new Error(`keyless: timed out after ${FETCH_TIMEOUT_MS / 1000}s`);
    }
    throw e;
  }
  if (!res.ok) throw new Error(`keyless: HTTP ${res.status}`);
  const data = await res.json();
  // data[0] is an array of [translatedChunk, originalChunk, ...]
  return (data[0] || []).map((seg) => seg[0]).join("");
}

async function mapConcurrent(items, limit, mapper) {
  const output = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      output[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return output;
}

export const keylessAdapter = {
  id: "keyless",
  translate(blocks, sourceLang, targetLang) {
    return mapConcurrent(blocks, 4, (block) => translateOne(block, sourceLang, targetLang));
  },
};
