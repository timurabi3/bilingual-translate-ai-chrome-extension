import { parse } from "tldts";

// Accept hostnames only. Older settings can contain a leading dot. URL handles
// IDNs and IPv6 the same way as the browser, but must not accept a URL, port,
// user info, or escaped delimiters in place of a saved hostname.
function normalizeHost(value) {
  if (typeof value !== "string") return "";
  const raw = value.trim().replace(/^\.|\.$/g, "");
  if (!raw || /[\s\x00-\x1f\x7f%*/\\?#@]/u.test(raw)) return "";
  const ipv6 = /^\[[0-9a-f:.]+\]$/i.test(raw);
  if (!ipv6 && raw.includes(":")) return "";
  try {
    const host = new URL("http://" + raw).hostname;
    if (ipv6) return host;
    if (host.length > 253 || !host.split(".").every(
      (part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)
    )) return "";
    // Do not turn malformed stored labels like "127.1" into an IP grant.
    if (/^[0-9.]+$/.test(host) && raw !== host) return "";
    return host;
  } catch {
    return "";
  }
}

// Treat independently registered tenants as different sites. The bundled
// suffix list includes private hosting and wildcard exceptions. A bare suffix
// from an older version cannot tell us which tenant the user actually chose.
export function siteDomain(hostname) {
  const host = normalizeHost(hostname);
  if (!host) return "";
  const info = parse(host, { allowPrivateDomains: true, extractHostname: false });
  if (info.isIp || (!info.isIcann && !info.isPrivate) ||
      info.publicSuffix === "home.arpa" || info.publicSuffix === "onion") {
    return host; // IP, local, special or unknown names must match exactly.
  }
  return info.domain || "";
}

export function siteMatches(hostname, savedDomain) {
  const site = siteDomain(hostname);
  return !!site && site === siteDomain(savedDomain);
}

// A literal parent is insufficient when a hosting boundary lies between it
// and the page. Never use a suffix match to bypass the site check.
export function domainMatches(hostname, domain) {
  const host = normalizeHost(hostname);
  const parent = normalizeHost(domain);
  return !!parent && (host === parent || host.endsWith("." + parent)) && siteMatches(host, parent);
}

export function hostnameMatches(hostname, domains) {
  if (!Array.isArray(domains) || !domains.length) return false;
  const site = siteDomain(hostname);
  return !!site && domains.some((d) => site === siteDomain(d));
}
