// Pure helpers for resolving a site's high-resolution logo. The node tests load this file
// directly, so it must not import React, Tauri or the DOM.

/** Common Chinese nicknames and brand names that a logo search service cannot map on its own. */
const NAME_ALIASES: Readonly<Record<string, string>> = {
  "百度": "baidu.com",
  "度娘": "baidu.com",
  "百度一下": "baidu.com",
  "百度的": "baidu.com",
  "谷歌": "google.com",
  "谷哥": "google.com",
  "google": "google.com",
  "必应": "bing.com",
  "bing": "bing.com",
  "微软必应": "bing.com",
  "腾讯文档": "docs.qq.com",
  "腾讯": "tencent.com",
  "github": "github.com",
  "git hub": "github.com",
  "哔哩哔哩": "bilibili.com",
  "b站": "bilibili.com",
  "bilibili": "bilibili.com",
  "淘宝": "taobao.com",
  "京东": "jd.com",
  "知乎": "zhihu.com",
  "微博": "weibo.com",
  "网易": "163.com",
  "搜狐": "sohu.com",
  "新浪": "sina.com.cn",
  "豆丁": "docin.com",
  "腾讯视频": "v.qq.com",
  "qq": "qq.com",
  "微信": "weixin.qq.com",
  "bilibili.com": "bilibili.com",
};

/** Pull a hostname out of a full URL, a bare domain or a bare host:port. */
export function hostnameOf(value: unknown): string {
  if (typeof value !== "string") return "";
  const input = value.trim();
  if (!input) return "";
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(input) ? input : `https://${input}`;
  try {
    const host = new URL(candidate).hostname.toLowerCase();
    return host.startsWith("www.") ? host.slice(4) : host;
  } catch {
    return "";
  }
}

/** The origin of a page as `scheme://host[:port]`, or "" when the value is not an address. */
export function homepageOf(value: unknown): string {
  if (typeof value !== "string") return "";
  const input = value.trim();
  if (!input) return "";
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(input) ? input : `https://${input}`;
  try {
    const url = new URL(candidate);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.host) return "";
    return `${url.protocol}//${url.host}`;
  } catch {
    return "";
  }
}

/** A domain with a dot, so brand names like "baidu" are not mistaken for hosts. */function isDomain(value: string): boolean {
  return /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(value);
}

/**
 * Resolve a typed name or address to a domain using local aliases and common domains.
 * Returns "" when the service's /search endpoint should be consulted instead.
 */
export function localDomainFor(value: unknown): string {
  if (typeof value !== "string") return "";
  const input = value.trim().toLowerCase();
  if (!input) return "";
  const host = hostnameOf(input);
  if (host && isDomain(host)) return host;
  return NAME_ALIASES[input] ?? NAME_ALIASES[input.replace(/\s+/g, " ")] ?? "";
}

/** The square, transparent SVG logo endpoint (keyless; PNG/SVG catalogue with favicon fallback). */
export function logoUrlFor(domain: string): string {
  if (!isDomain(domain)) return "";
  return `https://logoapi.sh/icon/${domain}.svg`;
}

/** The keyless name→domain search endpoint used when local aliases do not match. */
export function logoSearchUrl(name: string): string {
  const query = name.trim().slice(0, 80);
  return `https://logoapi.sh/search?q=${encodeURIComponent(query)}`;
}

/** Extract the first usable domain from a logo search JSON response. */
export function firstSearchDomain(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const results = (payload as { results?: unknown }).results;
  if (!Array.isArray(results)) return "";
  for (const item of results) {
    if (!item || typeof item !== "object") continue;
    const domain = (item as { domain?: unknown }).domain;
    if (typeof domain === "string" && isDomain(domain.toLowerCase())) return domain.toLowerCase();
  }
  return "";
}
