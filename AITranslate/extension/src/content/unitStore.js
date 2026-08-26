const trimParts = (value) => ({
  leading: value.match(/^\s*/)?.[0] || "",
  trailing: value.match(/\s*$/)?.[0] || "",
});

export function createUnitStore(document) {
  const records = new Map();
  const byNode = new WeakMap();
  // element -> Map(attributeName -> record). Attributes need their own index:
  // one element can carry several translated attributes at once.
  const byAttribute = new WeakMap();
  let mode = "translation";

  function render(record) {
    if (record.kind === "attribute") {
      // Bilingual has no meaning for an attribute -- there is nowhere to show
      // both without inventing visible text -- so only translation mode swaps
      // it, and every other mode restores the page's own value.
      const value = record.translation && mode === "translation" ? record.translation : record.original;
      record.element.setAttribute(record.attribute, value);
      record.lastRendered = value;
      return;
    }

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
    const original =
      unit.kind === "attribute" ? unit.element.getAttribute(unit.attribute) : unit.node.nodeValue;
    return {
      ...unit,
      original,
      translation: null,
      bilingualNode: null,
      lastRendered: original,
    };
  }

  function index(record, unit) {
    if (record.kind === "attribute") {
      if (!byAttribute.has(record.element)) byAttribute.set(record.element, new Map());
      byAttribute.get(record.element).set(record.attribute, record);
    } else {
      byNode.set(unit.node, record);
    }
  }

  return {
    register(unit) {
      if (!records.has(unit.id)) records.set(unit.id, createRecord(unit));
      const record = records.get(unit.id);
      index(record, unit);
      return record;
    },
    replaceSource(unit) {
      const record = records.get(unit.id);
      if (!record) {
        const created = createRecord(unit);
        records.set(unit.id, created);
        index(created, unit);
        return created;
      }

      // The page rewrote this itself, so its new value becomes the original
      // that Original mode restores -- otherwise reverting would resurrect a
      // stale value the page had already replaced.
      const original =
        unit.kind === "attribute" ? unit.element.getAttribute(unit.attribute) : unit.node.nodeValue;
      record.bilingualNode?.remove();
      Object.assign(record, unit, {
        original,
        translation: null,
        bilingualNode: null,
        lastRendered: original,
      });
      index(record, unit);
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
      if (record.kind === "attribute") {
        if (record.element.isConnected) record.element.setAttribute(record.attribute, record.original);
        byAttribute.get(record.element)?.delete(record.attribute);
        records.delete(id);
        return;
      }
      record.bilingualNode?.remove();
      if (record.node.isConnected) record.node.nodeValue = record.original;
      byNode.delete(record.node);
      records.delete(id);
    },
    get(id) { return records.get(id); },
    // Same self-trigger guard as isInternalTextValue, for attributes: writing
    // alt/title fires an attribute mutation, and without this the observer
    // would feed our own translation back in as fresh source text.
    isInternalAttributeValue(element, attribute) {
      const record = byAttribute.get(element)?.get(attribute);
      return !!record && element.getAttribute(attribute) === record.lastRendered;
    },
    isInternalTextValue(node) {
      const record = byNode.get(node);
      return !!record && node.nodeValue === record.lastRendered;
    },
    values() { return [...records.values()]; },
  };
}
