// Safe DOM builders. Nothing here ever parses a string as HTML, so
// user-supplied values (provider names, imported configs, hostnames)
// cannot inject markup.

/** el("li", {className, title, type, checked, onclick}, ...children) */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    node[k] = v; // property assignment, never setAttribute with raw strings
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

/** text("span", value) — value is always rendered literally. */
export function text(tag, value, props = {}) {
  const node = el(tag, props);
  node.textContent = String(value ?? "");
  return node;
}

/** Remove all children without parsing or replacing markup. */
export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}
