const transient = (error) => /HTTP (408|425|429|5\d\d)|timed out|network|failed to fetch|fetch failed/i
  .test(String(error?.message || error));

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function callWithRetry(texts, call, delays) {
  let lastError;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    try {
      return await call(texts);
    } catch (error) {
      lastError = error;
      if (!transient(error) || attempt === delays.length) throw error;
      await wait(delays[attempt]);
    }
  }
  throw lastError;
}

/**
 * Translate a batch without letting one malformed input discard its neighbors.
 * Transient failures are retried a bounded number of times per original batch; split descendants
 * intentionally receive no more retries so a rate-limited provider is not flooded.
 */
export async function translateWithIsolation(texts, call, { delays = [250, 750] } = {}) {
  if (texts.length === 0) return [];
  try {
    const translated = await callWithRetry(texts, call, delays);
    if (!Array.isArray(translated) || translated.length !== texts.length) {
      throw new Error(`translation count mismatch: expected ${texts.length}`);
    }
    return translated.map((text) => ({ ok: true, text }));
  } catch (error) {
    if (texts.length === 1) return [{ ok: false, error: String(error?.message || error) }];
    const middle = Math.ceil(texts.length / 2);
    const [left, right] = await Promise.all([
      translateWithIsolation(texts.slice(0, middle), call, { delays: [] }),
      translateWithIsolation(texts.slice(middle), call, { delays: [] }),
    ]);
    return [...left, ...right];
  }
}
