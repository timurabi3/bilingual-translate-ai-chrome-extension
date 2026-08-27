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
