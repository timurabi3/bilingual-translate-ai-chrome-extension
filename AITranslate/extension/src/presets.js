// Built-in provider presets. Data only — adding a provider in settings clones one of
// these (or a blank custom object) and fills in the API key.
export const PRESETS = [
  { id: "on-device", name: "On-device (Chrome, private)", adapter: "on-device", apiUrl: "", apiKey: "", model: "", requiresKey: false },
  { id: "keyless", name: "Google Translate (free, unofficial endpoint)", adapter: "keyless", apiUrl: "", apiKey: "", model: "", requiresKey: false },
  { id: "openai", name: "OpenAI", adapter: "openai-compat", apiUrl: "https://api.openai.com/v1/chat/completions", apiKey: "", model: "gpt-4o-mini", requiresKey: true },
  { id: "deepseek", name: "DeepSeek", adapter: "openai-compat", apiUrl: "https://api.deepseek.com/chat/completions", apiKey: "", model: "deepseek-chat", requiresKey: true },
  { id: "groq", name: "Groq", adapter: "openai-compat", apiUrl: "https://api.groq.com/openai/v1/chat/completions", apiKey: "", model: "llama-3.3-70b-versatile", requiresKey: true },
  { id: "openrouter", name: "OpenRouter", adapter: "openai-compat", apiUrl: "https://openrouter.ai/api/v1/chat/completions", apiKey: "", model: "openai/gpt-4o-mini", requiresKey: true },
  { id: "ollama", name: "Ollama (local)", adapter: "openai-compat", apiUrl: "http://localhost:11434/v1/chat/completions", apiKey: "ollama", model: "llama3.1", requiresKey: false },
  { id: "deepl", name: "DeepL", adapter: "classic-mt", apiUrl: "https://api-free.deepl.com/v2/translate", apiKey: "", model: "", variant: "deepl", requiresKey: true },
  { id: "google-cloud", name: "Google Cloud Translate", adapter: "classic-mt", apiUrl: "https://translation.googleapis.com/language/translate/v2", apiKey: "", model: "", variant: "google-cloud", requiresKey: true },
  { id: "anthropic", name: "Anthropic (Claude)", adapter: "anthropic", apiUrl: "https://api.anthropic.com/v1/messages", apiKey: "", model: "claude-haiku-4-5-20251001", requiresKey: true },
  { id: "gemini", name: "Google Gemini", adapter: "gemini", apiUrl: "https://generativelanguage.googleapis.com/v1beta", apiKey: "", model: "gemini-3.5-flash", requiresKey: true },
  { id: "kimi", name: "Kimi (Moonshot)", adapter: "openai-compat", apiUrl: "https://api.moonshot.ai/v1/chat/completions", apiKey: "", model: "kimi-k3", omitTemperature: true, requiresKey: true },
  { id: "minimax", name: "MiniMax", adapter: "openai-compat", apiUrl: "https://api.minimax.io/v1/chat/completions", apiKey: "", model: "MiniMax-M3", requestExtras: { thinking: { type: "disabled" } }, requiresKey: true },
  { id: "glm", name: "Zhipu GLM (Z.ai)", adapter: "openai-compat", apiUrl: "https://api.z.ai/api/paas/v4/chat/completions", apiKey: "", model: "glm-5.1", requestExtras: { thinking: { type: "disabled" } }, requiresKey: true },
  { id: "custom-openai", name: "Custom (OpenAI-compatible)", adapter: "openai-compat", apiUrl: "http://localhost:11434/v1/chat/completions", apiKey: "", model: "llama3.1", requiresKey: false },
];
