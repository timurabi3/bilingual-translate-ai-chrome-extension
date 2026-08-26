import { buildNumberedPrompt, parseNumberedResponse } from "./types.js";

const FETCH_TIMEOUT_MS = 30000;

function systemPrompt(sourceLang, targetLang) {
  const from = sourceLang && sourceLang !== "auto" ? `from ${sourceLang} ` : "";
  return `You are a translation engine. Translate the numbered list ${from}into ${targetLang}. ` +
    "Return ONLY the same numbered list with translations, same count, same order.";
}

async function call(system, user, config) {
  const base = config.apiUrl.replace(/\/$/, "");
  const url = `${base}/models/${encodeURIComponent(config.model)}:generateContent`;
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": config.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature: 0 },
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw new Error(`gemini: timed out after ${FETCH_TIMEOUT_MS / 1000}s`);
    }
    throw error;
  }
  if (!response.ok) throw new Error(`gemini: HTTP ${response.status}`);
  const data = await response.json();
  const candidate = data.candidates?.[0];
  const text = (candidate?.content?.parts || []).map((part) => part.text || "").join("");
  if (!text.trim()) {
    throw new Error("gemini: response contained no translation text");
  }
  return text;
}

export const geminiAdapter = {
  id: "gemini",
  async translate(blocks, sourceLang, targetLang, config) {
    const system = systemPrompt(sourceLang, targetLang);
    const reply = await call(system, buildNumberedPrompt(blocks), config);
    const parsed = parseNumberedResponse(reply, blocks.length);
    if (parsed) return parsed;
    const output = [];
    for (const block of blocks) {
      const single = await call(system, buildNumberedPrompt([block]), config);
      output.push(parseNumberedResponse(single, 1)?.[0] ?? single.trim());
    }
    return output;
  },
};
