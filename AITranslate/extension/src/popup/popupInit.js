export async function loadPopupContext({ getSettings, activeTab }) {
  const settingsPromise = getSettings();
  const tabPromise = activeTab();
  const [settings, tab] = await Promise.all([settingsPromise, tabPromise]);
  return { settings, tab };
}

export function deferTask(task, onError = () => {}) {
  queueMicrotask(() => {
    Promise.resolve()
      .then(task)
      .catch(onError);
  });
}

export function canSwapLanguages(sourceLang) {
  return Boolean(sourceLang && sourceLang !== "auto");
}

export function defaultShortcutLabels(platform = "") {
  const isMac = /mac/i.test(platform);
  return {
    "translate-page": isMac ? "⌥A" : "Alt+A",
    "read-image-region": isMac ? "⌥⇧A" : "Alt+Shift+A",
  };
}

export async function resolveShortcutLabels(commandsApi, platform = "") {
  const labels = defaultShortcutLabels(platform);
  if (typeof commandsApi?.getAll !== "function") return labels;
  try {
    const commands = await commandsApi.getAll();
    if (!Array.isArray(commands)) return labels;
    for (const cmd of commands) {
      if (cmd?.name && cmd.shortcut && Object.prototype.hasOwnProperty.call(labels, cmd.name)) {
        labels[cmd.name] = cmd.shortcut;
      }
    }
  } catch {
    // Keep platform fallback labels if commands API is unavailable.
  }
  return labels;
}
