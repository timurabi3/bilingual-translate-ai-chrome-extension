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
