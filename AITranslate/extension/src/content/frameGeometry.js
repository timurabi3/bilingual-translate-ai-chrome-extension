function normalizedUrl(value, baseUrl) {
  try {
    const url = new URL(value, baseUrl);
    url.hash = "";
    return url.href;
  } catch {
    return String(value || "").replace(/#.*$/, "");
  }
}

// A child frame's getBoundingClientRect() is relative to its own viewport.
// The parent can identify the corresponding iframe by URL and report where
// that content viewport begins in the parent's coordinate system.
export function findChildFrameRect(document, childFrameUrl) {
  const requested = normalizedUrl(childFrameUrl, document.baseURI);
  const visible = [...document.querySelectorAll("iframe,frame")]
    .map((element) => ({ element, rect: element.getBoundingClientRect() }))
    .filter(({ rect }) => rect.width > 0 && rect.height > 0);
  const exact = visible.filter(({ element }) => {
    const source = element.getAttribute("src") || "about:blank";
    return normalizedUrl(source, document.baseURI) === requested;
  });
  const match = exact[0] || (visible.length === 1 ? visible[0] : null);
  if (!match) return null;

  const { element, rect } = match;
  const scaleX = rect.width / (element.offsetWidth || rect.width || 1);
  const scaleY = rect.height / (element.offsetHeight || rect.height || 1);
  return {
    x: rect.left + (element.clientLeft || 0) * scaleX,
    y: rect.top + (element.clientTop || 0) * scaleY,
    scaleX,
    scaleY,
  };
}
