const trimParts = (value) => ({
  leading: value.match(/^\s*/)?.[0] || "",
  trailing: value.match(/\s*$/)?.[0] || "",
});

export function createUnitStore(document) {
  const records = new Map();
  const byNode = new WeakMap();
  let mode = "translation";

  function render(record) {
    const { leading, trailing } = trimParts(record.original);
    record.bilingualNode?.remove();
    record.bilingualNode = null;

    if (!record.translation || mode === "original") {
      record.node.nodeValue = record.original;
      record.lastRendered = record.original;
      return;
    }
    if (mode === "translation") {
      record.node.nodeValue = `${leading}${record.translation}${trailing}`;
      record.lastRendered = record.node.nodeValue;
      return;
    }

    record.node.nodeValue = record.original;
    record.lastRendered = record.original;
    const span = document.createElement("span");
    span.dataset.xlate = "1";
    span.className = "xlate-translation xlate-inline";
    span.textContent = record.translation;
    record.node.parentNode?.insertBefore(span, record.node.nextSibling);
    record.bilingualNode = span;
  }

  function createRecord(unit) {
    return {
      ...unit,
      original: unit.node.nodeValue,
      translation: null,
      bilingualNode: null,
      lastRendered: unit.node.nodeValue,
    };
  }

  return {
    register(unit) {
      if (!records.has(unit.id)) records.set(unit.id, createRecord(unit));
      const record = records.get(unit.id);
      byNode.set(unit.node, record);
      return record;
    },
    replaceSource(unit) {
      const record = records.get(unit.id);
      if (!record) {
        const created = createRecord(unit);
        records.set(unit.id, created);
        byNode.set(unit.node, created);
        return created;
      }

      record.bilingualNode?.remove();
      Object.assign(record, unit, {
        original: unit.node.nodeValue,
        translation: null,
        bilingualNode: null,
        lastRendered: unit.node.nodeValue,
      });
      byNode.set(unit.node, record);
      return record;
    },
    setTranslation(id, translation) {
      const record = records.get(id);
      if (!record) throw new Error(`unknown translation unit: ${id}`);
      record.translation = translation;
      render(record);
    },
    setMode(nextMode) {
      mode = nextMode;
      for (const record of records.values()) render(record);
    },
    remove(id) {
      const record = records.get(id);
      if (!record) return;
      record.bilingualNode?.remove();
      if (record.node.isConnected) record.node.nodeValue = record.original;
      byNode.delete(record.node);
      records.delete(id);
    },
    get(id) { return records.get(id); },
    isInternalTextValue(node) {
      const record = byNode.get(node);
      return !!record && node.nodeValue === record.lastRendered;
    },
    values() { return [...records.values()]; },
  };
}
