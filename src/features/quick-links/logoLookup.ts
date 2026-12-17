// Pure helpers for resolving a site's domain and homepage. The node tests load this file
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

/**
 * Resolve a typed name or address to a domain using local aliases and common domains.
 * Returns "" when the name does not match a known alias.
 */
export function localDomainFor(value: unknown): string {
  if (typeof value !== "string") return "";
  const input = value.trim().toLowerCase();
  if (!input) return "";
  const host = hostnameOf(input);
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)) return host;
  return NAME_ALIASES[input] ?? NAME_ALIASES[input.replace(/\s+/g, " ")] ?? "";
}
