// Domain matching for the auto-translate list. Exact host or any subdomain:
// "taobao.com" matches "taobao.com" and "world.taobao.com", but never
// "nottaobao.com" or "taobao.com.evil.io".
export function domainMatches(hostname, domain) {
  const h = String(hostname || "").toLowerCase();
  const d = String(domain || "").toLowerCase().replace(/^\.+/, "").trim();
  if (!d) return false;
  return h === d || h.endsWith("." + d);
}

// "Always translate this site" is site-scoped rather than host-scoped. Large
// storefronts commonly navigate from www.example.com to item.example.com or
// open checkout.example.com in a new tab. Saving the literal first hostname
// made translation disappear at exactly that boundary.
//
// Browsers do not expose their public-suffix database to extensions. Cover the
// common country-code second-level suffixes explicitly and otherwise use the
// final two labels. IP addresses and localhost-like names stay exact.
const SECOND_LEVEL_PUBLIC_SUFFIXES = new Set([
  "ac.uk", "co.uk", "gov.uk", "ltd.uk", "me.uk", "net.uk", "org.uk", "plc.uk",
  "asn.au", "com.au", "edu.au", "gov.au", "id.au", "net.au", "org.au",
  "ac.jp", "co.jp", "go.jp", "ne.jp", "or.jp",
  "ac.nz", "co.nz", "govt.nz", "net.nz", "org.nz",
  "ac.cn", "com.cn", "gov.cn", "net.cn", "org.cn",
  "co.in", "firm.in", "gen.in", "ind.in", "net.in", "org.in",
  "co.kr", "go.kr", "ne.kr", "or.kr",
  "com.br", "com.mx", "com.sg", "com.tr", "com.tw", "com.hk",
]);

export function siteDomain(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\.+|\.+$/g, "").trim();
  if (!host || host === "localhost" || host.includes(":") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    return host;
  }
  const labels = host.split(".").filter(Boolean);
  if (labels.length <= 2) return host;
  const suffix = labels.slice(-2).join(".");
  return labels.slice(SECOND_LEVEL_PUBLIC_SUFFIXES.has(suffix) ? -3 : -2).join(".");
}

export function siteMatches(hostname, savedDomain) {
  if (domainMatches(hostname, savedDomain)) return true;
  const currentSite = siteDomain(hostname);
  const savedSite = siteDomain(savedDomain);
  return !!currentSite && currentSite === savedSite;
}

export function hostnameMatches(hostname, domains) {
  return Array.isArray(domains) && domains.some((d) => siteMatches(hostname, d));
}
