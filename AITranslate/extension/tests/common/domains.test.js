import { describe, it, expect } from "vitest";
import { domainMatches, hostnameMatches, siteDomain, siteMatches } from "../../src/common/domains.js";

describe("domainMatches", () => {
  it("matches the exact host", () => {
    expect(domainMatches("taobao.com", "taobao.com")).toBe(true);
  });

  it("matches subdomains", () => {
    expect(domainMatches("world.taobao.com", "taobao.com")).toBe(true);
    expect(domainMatches("a.b.taobao.com", "taobao.com")).toBe(true);
  });

  it("does not match lookalike suffixes", () => {
    expect(domainMatches("nottaobao.com", "taobao.com")).toBe(false);
    expect(domainMatches("taobao.com.evil.io", "taobao.com")).toBe(false);
  });

  it("is case-insensitive and tolerates whitespace or a leading dot", () => {
    expect(domainMatches("TAOBAO.COM", "taobao.com")).toBe(true);
    expect(domainMatches("taobao.com", ".taobao.com")).toBe(true);
    expect(domainMatches("taobao.com", " taobao.com ")).toBe(true);
  });

  it("rejects empty domains", () => {
    expect(domainMatches("taobao.com", "")).toBe(false);
    expect(domainMatches("taobao.com", null)).toBe(false);
  });
});

describe("hostnameMatches", () => {
  it("matches a hostname against a domain list", () => {
    expect(hostnameMatches("world.taobao.com", ["example.com", "taobao.com"])).toBe(true);
    expect(hostnameMatches("example.org", ["example.com", "taobao.com"])).toBe(false);
    expect(hostnameMatches("example.org", null)).toBe(false);
    expect(hostnameMatches("example.org", [])).toBe(false);
  });
});

describe("siteDomain", () => {
  it("normalizes sibling storefront hosts to one site", () => {
    expect(siteDomain("www.taobao.com")).toBe("taobao.com");
    expect(siteDomain("item.taobao.com")).toBe("taobao.com");
    expect(siteMatches("item.taobao.com", "www.taobao.com")).toBe(true);
  });

  it("keeps common country-code sites together without merging unrelated sites", () => {
    expect(siteDomain("shop.example.co.uk")).toBe("example.co.uk");
    expect(siteMatches("checkout.example.co.uk", "www.example.co.uk")).toBe(true);
    expect(siteMatches("notexample.co.uk", "www.example.co.uk")).toBe(false);
  });

  it("keeps local and IP hosts exact", () => {
    expect(siteDomain("localhost")).toBe("localhost");
    expect(siteDomain("127.0.0.1")).toBe("127.0.0.1");
  });
});

describe("auto-translate site boundaries", () => {
  it.each(["github.io", "pages.dev", "co.za", "co.uk", "blogspot.com", "vercel.app",
           "s3.amazonaws.com", "workers.dev", "appspot.com", "netlify.app"])(
    "keeps separate registrations on %s independent", (suffix) => {
      const first = "shop.alpha." + suffix;
      const second = "reader.beta." + suffix;
      expect(siteDomain(first)).toBe("alpha." + suffix);
      expect(siteMatches("reader.alpha." + suffix, first)).toBe(true);
      expect(siteMatches(second, first)).toBe(false);
      expect(siteDomain(suffix)).toBe("");
      expect(siteMatches(second, suffix)).toBe(false);
      expect(siteMatches(suffix, suffix)).toBe(false);
      expect(domainMatches(second, suffix)).toBe(false);
      expect(hostnameMatches(second, [suffix, first])).toBe(false);
    }
  );

  it("keeps a private suffix below a broader saved parent separate", () => {
    expect(siteMatches("a.s3.amazonaws.com", "amazonaws.com")).toBe(false);
    expect(domainMatches("a.s3.amazonaws.com", "amazonaws.com")).toBe(false);
  });

  it("supports wildcard suffixes and their exceptions", () => {
    expect(siteDomain("checkout.alpha.store.ck")).toBe("alpha.store.ck");
    expect(siteMatches("beta.store.ck", "alpha.store.ck")).toBe(false);
    expect(siteDomain("store.ck")).toBe("");
    expect(siteDomain("info.www.ck")).toBe("www.ck");
    expect(siteMatches("shop.www.ck", "www.ck")).toBe(true);
  });

  it.each(["printer", "localhost", "preview.home.arpa", "preview.dev.lan", "host.corp",
           "shop.test", "project.localhost", "test.local", "127.0.0.1", "[::1]"])(
    "uses exact host matching for %s", (host) => {
      expect(siteDomain(host)).toBe(host);
      expect(siteMatches(host, host)).toBe(true);
      expect(siteMatches("x." + host, host)).toBe(false);
      expect(domainMatches("x." + host, host)).toBe(false);
    }
  );

  it("normalizes internationalized and historical dotted entries", () => {
    expect(siteDomain("Bücher.de.")).toBe("xn--bcher-kva.de");
    expect(siteMatches("shop.xn--bcher-kva.de", " .Bücher.de. ")).toBe(true);
    expect(siteMatches("BLOG.Alpha.GitHub.io.", " .alpha.github.io ")).toBe(true);
    expect(siteMatches("BLOG.Alpha.GitHub.io.", ".GitHub.io")).toBe(false);
  });

  it.each(["", "  ", "*", "*.alpha.org", "https://alpha.org", "alpha.org:81", "x@alpha.org",
           "a%2ealpha.org", "alpha.org/path", "alpha.org#test", "alpha.org?q", "a..alpha.org",
           "a b.alpha.org", "a\\b.alpha.org", ".com", "co.uk", null, 3, ["alpha.org"]])(
    "does not grant a site rule from invalid or shared input %j", (value) => {
      expect(siteDomain(value)).toBe("");
      expect(siteMatches("alpha.org", value)).toBe(false);
    }
  );
});
