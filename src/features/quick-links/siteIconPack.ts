/**
 * Domains whose mark ships with the plugin, one `src/assets/quick-links/site-icons/<domain>.png`
 * per entry with a short edge of 180px or more.
 *
 * These are the sites a quick-links page is usually made of, and the ones whose own icons are too
 * small to look sharp on a 48px tile at 2× density: baidu.com publishes a 64px favicon, 163.com and
 * ctrip.com none worth showing. The file name is the domain, so the pack and this list cannot drift
 * apart — a unit test compares them.
 *
 * Kept free of Vite and React imports: the node unit tests load it directly.
 */
export const PACKED_SITES: readonly string[] = [
  "01zhuanche.com", "100.me", "10010.com",
  "10086.cn", "10099.com.cn", "12306.cn",
  "163.com", "1688.com", "189.cn",
  "1hai.cn", "36kr.com", "51job.com",
  "58.com", "abchina.com", "acfun.cn",
  "airchina.com.cn", "aliexpress.com", "alipay.com",
  "aliyun.com", "amap.com", "amazon.cn",
  "amazon.com", "apple.com", "baidu.com",
  "bankcomm.com", "bankofbeijing.com.cn", "bankofshanghai.com",
  "bilibili.com", "bing.com", "boc.cn",
  "cainiao.com", "canva.com", "caocao.com",
  "ccb.com", "cctv.com", "ceair.com",
  "cebbank.com", "chatgpt.com", "cib.com.cn",
  "citicbank.com", "claude.ai", "cloudflare.com",
  "cmbc.com.cn", "cmbchina.com", "cnblogs.com",
  "codeforces.com", "costco.com", "csair.com",
  "csdn.net", "ctrip.com", "dangdang.com",
  "deepseek.com", "dev.to", "developer.mozilla.org",
  "dewu.com", "dianping.com", "didatrip.com",
  "didiglobal.com", "digitalocean.com", "dingtalk.com",
  "discord.com", "disneyplus.com", "docker.com",
  "docs.qq.com", "douban.com", "douyin.com",
  "douyu.com", "dramabox.com", "eastmoney.com",
  "ebay.com", "ele.me", "facebook.com",
  "fanqienovel.com", "feishu.cn", "figma.com",
  "fliggy.com", "freshippo.com", "gitee.com",
  "github.com", "gitlab.com", "go.dev",
  "google.com", "hackerrank.com", "haidilao.com",
  "hellobike.com", "hemaju.com", "heytea.com",
  "hongguoduanju.com", "huangguo-duanju.cloud", "huaweicloud.com",
  "huggingface.co", "hulu.com", "hupu.com",
  "huxiu.com", "huya.com", "hxb.com.cn",
  "icbc.com.cn", "ikea.com", "instagram.com",
  "iqiyi.com", "ixigua.com", "jd.com",
  "jetbrains.com", "jianshu.com", "juejin.cn",
  "kaggle.com", "ke.com", "kfc.com.cn",
  "kuaishou.com", "kubernetes.io", "kugou.com",
  "le.com", "leetcode.cn", "lianjia.com",
  "luckincoffee.com", "ly.com", "mafengwo.cn",
  "mcd.cn", "medium.com", "meituan.com",
  "mgtv.com", "mi.com", "microsoft.com",
  "miguvideo.com", "music.163.com", "mxbc.com",
  "nbcb.com.cn", "netflix.com", "netlify.com",
  "news.ycombinator.com", "nodejs.org", "notion.so",
  "npmjs.com", "openai.com", "oschina.net",
  "pinduoduo.com", "postman.com", "primevideo.com",
  "psbc.com", "pupumall.com", "pypi.org",
  "python.org", "pytorch.org", "qq.com",
  "qunar.com", "qyer.com", "rakuten.co.jp",
  "react.dev", "reddit.com", "reelshort.com",
  "rust-lang.org", "samsclub.com", "sf-express.com",
  "shein.com", "shopee.sg", "shortmax.com",
  "sina.com.cn", "smzdm.com", "sohu.com",
  "spdb.com.cn", "spotify.com", "stackoverflow.com",
  "starbucks.com.cn", "steampowered.com", "suning.com",
  "t3go.cn", "tailwindcss.com", "taobao.com",
  "telegram.org", "temu.com", "tencent.com",
  "tensorflow.org", "thepaper.cn", "tiktok.com",
  "tmall.com", "toutiao.com", "trip.com",
  "tuniu.com", "twitch.tv", "typescriptlang.org",
  "umetrip.com", "v.qq.com", "v2ex.com",
  "vercel.com", "vimeo.com", "vip.com",
  "vite.dev", "vuejs.org", "w3school.com.cn",
  "walmart.com", "weibo.com", "weixin.qq.com",
  "wikipedia.org", "wps.cn", "x.com",
  "xiaohongshu.com", "ximalaya.com", "xueqiu.com",
  "y.qq.com", "yangshipin.cn", "youdao.com",
  "youku.com", "youtube.com", "yuque.com",
  "zhihu.com", "zhipin.com", "zuche.com",
  "zuzuche.com",
];

const PACKED = new Set(PACKED_SITES);

/**
 * The packed domain that covers a host. Sub-domains resolve upwards (`mail.qq.com` → `qq.com`,
 * `v.qq.com` → `qq.com`), but never below two labels, so a shared suffix cannot match.
 */
export function packedDomainFor(host: string): string | null {
  const clean = host.trim().toLowerCase().replace(/\.+$/, "");
  if (!clean) return null;
  const labels = clean.split(".");
  for (let start = 0; start + 2 <= labels.length; start += 1) {
    const candidate = labels.slice(start).join(".");
    if (PACKED.has(candidate)) return candidate;
  }
  return null;
}
