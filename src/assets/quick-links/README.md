# 快捷网址图标包

`site-icons/` 是随插件打包的站点标识：每个域名一个 `{域名}.png`，共 208 个。绝大多数为 192×192
（横版 `alipay.com.png` 为 192×144，`cnblogs.com.png`、`openai.com.png` 为 180×180），正好覆盖
48px 圆形图块在 2 倍像素密度下的 96 物理像素。首批抓取与校验：2026-12-14；扩充到常用站点
Top 100 并替换/清理活动图标：2026-12-15；再扩充国内外购物平台、各大银行、开发者社区与在线视频站点
并重绘谷歌图标：2026-12-15；继续扩充外卖、出行、运营商与短剧/短视频站点，补上亚马逊并清理
活动图标：2026-12-15。

图块取值顺序：**本图标包 → 站点自身声明的高清图标 → 在线图标服务**。被图标包覆盖的站点不发起
任何网络请求，也不会因为站点改版而变糊。`src/features/quick-links/siteIconPack.ts` 的域名清单
必须与本目录一一对应，单元测试会校验这层对应关系。

## 取图渠道

- **站点自身**（38 个）：解析首页 `<link rel="apple-touch-icon">`、
  应用清单 `icons`、`/apple-touch-icon.png`，按图片头部记录的**真实像素**择优，不信 `sizes` 声明。
  本轮新增盒马（favicon 265px 河马头）、哈啰（官网 logo 512px）、T3出行、Trip.com（manifest 512px）、
  租租车、朴朴超市，以及黄果短剧（官方 logo 256×68，仅取其中圆角方形果标，经 AI 重绘为清晰 512px 方形图标）。
- **icon.horse**（58 个）：站点只发布 16–64px favicon 时，
  取该服务保留的更大素材（冷门域名首次请求需要现场抓取，可能超时，重试即可）。本轮新增叮咚买菜、
  瑞幸咖啡（干净鹿标）、ReelShort、ShortMax 的 256px 版本。
- **官方应用商店图标**（89 个）：App Store（84 个）与华为应用市场（5 个）的
  官方上架图标，原生为 512×512、216×216 或 256×256 的高清素材，用于替换旧版/模糊 favicon，
  并补齐常用电商、银行、影音、外卖、出行、运营商与短剧类站点。
  - 本轮新增 30 个 App Store 与 3 个华为应用市场图标：餐饮咖啡与生鲜（麦当劳、星巴克、肯德基、喜茶、
    海底捞、蜜雪冰城）、出行与旅行（滴滴、曹操、嘀嗒、飞猪、同程、途牛、马蜂窝、穷游、
    航旅纵横、神州租车、一嗨、东航、国航、南航、首汽约车）、运营商（移动、联通、电信、广电）与
    短剧/视频（红果短剧、河马剧场、番茄、乐视视频、AcFun、央视频、DramaBox）；华为应用市场另补美团
    （替换原灰色占位图）、蜜雪冰城与乐视视频的干净图标。
  - 其中 **16 个**上架图标带有活动角标或宣传语。此前 6 个（淘宝、唯品会、当当、得物、芒果TV、虎扑）
    经 AI 清除无关图案后补齐背景并居中；4 个银行（农业、光大、华夏、北京银行）以程序提取品牌字形、
    在干净品牌底色/渐变上重建并居中；本轮新增 6 个：肯德基、同程旅行、一嗨租车、AcFun 以 AI 清除
    “冬天的第一杯炸鸡”“单单返现金”“全国直营·异地还车”等活动语与冬季/波浪装饰并居中，中国电信
    （裁掉“智享福利”活动条）与河马剧场（按红白分色重建、去掉“热门漫剧”条）以程序处理；
    滴滴、美团、盒马、哈啰、瑞幸、红果、乐视等则直接改用官网/华为/icon.horse 的无活动版。
- **矢量品牌标志**（23 个）：Iconify（logos / selfhst / thesvg-color）与 Simple Icons 的
  品牌 SVG，经无头 Edge 以 1024px 栅格化后缩至 192px，白底呈现。包含谷歌官方四色 G（替换原先
  模糊的低分辨率 favicon）、亚马逊黑“a”+ 橙笑弧官方标志（`amazon.com` 与 `amazon.cn` 同标，替换旧版
  仅有橙色笑脸的模糊图标）、GitLab、Docker、Kubernetes、Python、Node.js、PyTorch、TensorFlow、
  Vue、PyPI、TypeScript、Vite、DigitalOcean、Temu、Costco、Shopee、V2EX、Hacker News、
  Cloudflare、Netlify、HackerRank。
- **favicon.im**（0 个）：前几者都拿不到时的兜底。

图片统一转换为 192×192 的 PNG（`alipay.com` 保持 192×144 原比例）。对近黑且无彩的标记（github.com、wps.cn、x.com）垫了白底：这些图形在深色图块上等于隐形，垫白后才是各家官方图标的常见形态。矢量标志与带透明圆角的 PNG 统一置于白色方形底上（圆形图块裁切后只剩干净的品牌标识），避免透明区域被误存为黑角。

| 文件 | 实际尺寸 | 域名 | 原始地址 |
| --- | --- | --- | --- |
| `01zhuanche.com.png` | 192x192 | 01zhuanche.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/95/55/d4/9555d45c-002a-bfda-c35e-e2d045ffba3a/AppIcon-0-0-1x_U007emarketing-0-6-0-85-220.png/512x512bb.jpg` |
| `100.me.png` | 192x192 | 100.me | `https://icon.horse/icon/100.me?size=256` |
| `10010.com.png` | 192x192 | 10010.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/e4/35/9c/e4359c01-dc63-4772-4134-443103cbdb21/AppIcon-0-0-1x_U007epad-0-11-0-85-220.png/512x512bb.jpg` |
| `10086.cn.png` | 192x192 | 10086.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/6c/b1/2b/6cb12b04-241d-1b2b-83b9-a73d04ff5200/AppIcon-0-0-1x_U007epad-0-1-0-sRGB-85-220.png/512x512bb.jpg` |
| `10099.com.cn.png` | 192x192 | 10099.com.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/1d/6c/c5/1d6cc501-554b-4836-bd3f-8747468cc9b1/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg` |
| `12306.cn.png` | 192x192 | 12306.cn | `https://icon.horse/icon/12306.cn?size=256` |
| `163.com.png` | 192x192 | 163.com | `https://icon.horse/icon/163.com?size=256` |
| `1688.com.png` | 192x192 | 1688.com | `https://icon.horse/icon/1688.com?size=256` |
| `189.cn.png` | 192x192 | 189.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/cd/8b/a7/cd8ba720-a9b2-6d93-668d-6cf2b111372d/AppIcon-0-0-1x_U007ephone-0-1-0-sRGB-85-220.png/512x512bb.jpg`（程序裁除底部“智享福利”活动条并居中） |
| `1hai.cn.png` | 192x192 | 1hai.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/1c/8c/10/1c8c107c-b0af-0433-89d8-b2a83c7d0688/AppIcon-0-0-1x_U007emarketing-0-7-0-85-220.png/512x512bb.jpg`（AI 清除底部“全国直营·异地还车”活动条与英文小字并居中） |
| `36kr.com.png` | 192x192 | 36kr.com | `https://icon.horse/icon/36kr.com?size=256` |
| `51job.com.png` | 192x192 | 51job.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/72/15/57/721557f9-ccdb-faf0-9b79-ceb1a66da5a4/AppIcon-0-1x_U007epad-0-1-0-85-220-0.png/512x512bb.jpg` |
| `58.com.png` | 192x192 | 58.com | `https://icon.horse/icon/58.com?size=256` |
| `abchina.com.png` | 192x192 | abchina.com | `（AI/程序擦除右上角四叶草装饰）https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/14/1f/68/141f68e4-112d-40de-0e7a-d1c188d0ce41/AppIcon-Release-1x_U007emarketing-0-6-0-sRGB-85-220-0.png/512x512bb.jpg`（程序擦除右上角四叶草活动角标） |
| `acfun.cn.png` | 192x192 | acfun.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/4a/f2/91/4af291a4-f7da-4eac-429f-2539b1ce29bc/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg`（AI 清除叠加在背景上的半透明宣传语文字，保留 AC娘 主体） |
| `airchina.com.cn.png` | 192x192 | airchina.com.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/fe/12/75/fe12750f-6b87-d30c-b268-20c4cc7e39b5/Logo26-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg` |
| `aliexpress.com.png` | 192x192 | aliexpress.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/b1/3a/75/b13a7585-aff6-006a-ce55-4a8ef83b3181/AppIcon-0-0-1x_U007epad-0-1-0-sRGB-85-220.png/512x512bb.jpg` |
| `alipay.com.png` | 192x144 | alipay.com | `https://mdn.alipayobjects.com/rms/afts/file/A*7EyORZxdNDkAAAAAAAAAAAAAARQnAQ` |
| `aliyun.com.png` | 192x192 | aliyun.com | `https://icon.horse/icon/aliyun.com?size=256` |
| `amap.com.png` | 192x192 | amap.com | `https://icon.horse/icon/amap.com?size=256` |
| `amazon.cn.png` | 192x192 | amazon.cn | `https://api.iconify.design/selfhst/amazon.svg`（与 amazon.com 同标（亚马逊黑 a + 橙笑弧官方标志）） |
| `amazon.com.png` | 192x192 | amazon.com | `https://api.iconify.design/selfhst/amazon.svg`（替换旧版橙色笑脸，改用亚马逊黑 a + 橙笑弧官方标志（1024px 栅格化）） |
| `apple.com.png` | 192x192 | apple.com | `https://icon.horse/icon/apple.com?size=256` |
| `baidu.com.png` | 192x192 | baidu.com | `https://psstatic.cdn.bcebos.com/video/wiseindex/aa6eef91f8b5b1a33b454c401_1660835115000.png` |
| `bankcomm.com.png` | 192x192 | bankcomm.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/ce/26/0c/ce260cef-5923-6a91-3963-f3311be8c9d6/AppIcon-0-0-1x_U007emarketing-0-8-0-sRGB-85-220.png/512x512bb.jpg` |
| `bankofbeijing.com.cn.png` | 192x192 | bankofbeijing.com.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/71/d4/1a/71d41af9-6112-d5fd-152a-befa002f88db/AppIcon-0-0-1x_U007emarketing-0-6-0-sRGB-85-220.png/512x512bb.jpg`（程序去除底部“京彩生活”活动带并居中） |
| `bankofshanghai.com.png` | 192x192 | bankofshanghai.com | `https://appimg-drcn.dbankcdn.com/application/icon144/3338c753667e406db147d7d7b8f52927.png`（华为应用市场官方图标） |
| `bilibili.com.png` | 192x192 | bilibili.com | `https://i0.hdslb.com/bfs/static/jinkela/long/images/512.png` |
| `bing.com.png` | 192x192 | bing.com | `https://icon.horse/icon/bing.com?size=256` |
| `boc.cn.png` | 192x192 | boc.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/39/fb/f0/39fbf03d-2551-e155-1e01-22356b94d4d4/AppIcon-0-0-1x_U007emarketing-0-8-0-sRGB-85-220.png/512x512bb.jpg` |
| `cainiao.com.png` | 192x192 | cainiao.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/76/01/7b/76017bb2-6d6d-ae12-8483-25d95d929d0b/AppIcon-0-1x_U007epad-0-1-0-85-220-0.png/512x512bb.jpg` |
| `canva.com.png` | 192x192 | canva.com | `https://icon.horse/icon/canva.com?size=256` |
| `caocao.com.png` | 192x192 | caocao.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/32/ea/08/32ea08a9-b52c-4b94-9131-7d6e5e217bcf/AppIcon-0-0-1x_U007emarketing-0-6-0-sRGB-85-220.png/512x512bb.jpg` |
| `ccb.com.png` | 192x192 | ccb.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/f3/16/a2/f316a254-ac73-e7d3-bdc2-f6c34ae41592/AppIcon-0-0-1x_U007ephone-0-1-0-sRGB-85-220.png/512x512bb.jpg` |
| `cctv.com.png` | 192x192 | cctv.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/6c/86/dc/6c86dc2e-9458-1bce-cf6d-e4446d2c9598/AppIcon-0-0-1x_U007emarketing-0-8-0-sRGB-85-220.png/512x512bb.jpg` |
| `ceair.com.png` | 192x192 | ceair.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/21/7b/b4/217bb4bf-0d7e-76d4-6d49-510869d1a026/AppIcon-0-0-1x_U007emarketing-0-6-0-85-220.png/512x512bb.jpg` |
| `cebbank.com.png` | 192x192 | cebbank.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/45/75/dd/4575ddba-90cc-a7fb-c874-2ffc5023dc3f/AppIcon-0-0-1x_U007emarketing-0-8-0-sRGB-85-220.png/512x512bb.jpg`（程序去除底部“财富+”活动带、重建紫色渐变底并居中） |
| `chatgpt.com.png` | 192x192 | chatgpt.com | `https://icon.horse/icon/chatgpt.com?size=256` |
| `cib.com.cn.png` | 192x192 | cib.com.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/84/2d/f2/842df2b1-22d7-935e-fd97-e1be4a045e8b/AppIcon-0-0-1x_U007emarketing-0-6-0-sRGB-85-220.png/512x512bb.jpg` |
| `citicbank.com.png` | 192x192 | citicbank.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/2b/59/46/2b59465d-ee65-3e63-d034-58b462a1df5e/AppIcon-1x_U007emarketing-0-4-0-sRGB-85-220-0.png/512x512bb.jpg` |
| `claude.ai.png` | 192x192 | claude.ai | `https://claude.com/icon.png` |
| `cloudflare.com.png` | 192x192 | cloudflare.com | `https://cdn.simpleicons.org/cloudflare`（Simple Icons，1024px 栅格化） |
| `cmbc.com.cn.png` | 192x192 | cmbc.com.cn | `https://icon.horse/icon/cmbc.com.cn?size=256` |
| `cmbchina.com.png` | 192x192 | cmbchina.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/8b/05/c2/8b05c262-ea54-2a03-76b7-d65427174c07/AppIcon26-0-0-1x_U007epad-0-1-0-sRGB-85-220.png/512x512bb.jpg` |
| `cnblogs.com.png` | 180x180 | cnblogs.com | `https://assets.cnblogs.com/apple-touch-icon.png?v=2` |
| `codeforces.com.png` | 192x192 | codeforces.com | `https://codeforces.com/codeforces.org/s/52063/android-icon-192x192.png` |
| `costco.com.png` | 192x192 | costco.com | `https://api.iconify.design/thesvg-color/costco.svg`（Iconify thesvg-color，1024px 栅格化） |
| `csair.com.png` | 192x192 | csair.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/2a/0f/a7/2a0fa766-af9f-e8df-9a80-32feb9594e29/AppIcon-1x_U007emarketing-0-8-0-85-220-0.png/512x512bb.jpg` |
| `csdn.net.png` | 192x192 | csdn.net | `https://icon.horse/icon/csdn.net?size=256` |
| `ctrip.com.png` | 192x192 | ctrip.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/7e/dc/fd/7edcfde1-2caf-9a8a-dfcb-fd123e238a0a/AppIcon-0-0-1x_U007emarketing-0-5-0-85-220.png/512x512bb.jpg` |
| `dangdang.com.png` | 192x192 | dangdang.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/59/8f/a6/598fa62f-d932-fb40-5f51-b303ba3bd29c/AppIcon-0-0-1x_U007ephone-0-1-0-85-220.png/512x512bb.jpg`（AI 清除 12·12 促销并居中） |
| `deepseek.com.png` | 192x192 | deepseek.com | `https://www.deepseek.com/favicon.ico` |
| `dev.to.png` | 192x192 | dev.to | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/b4/89/0c/b4890cf2-b88f-dffc-1327-bf5361fb5ba2/AppIcon-0-0-1x_U007epad-0-1-85-220.png/512x512bb.jpg` |
| `developer.mozilla.org.png` | 192x192 | developer.mozilla.org | `https://icon.horse/icon/developer.mozilla.org?size=256` |
| `dewu.com.png` | 192x192 | dewu.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/17/e6/cb/17e6cb35-a597-4c80-16e6-ff6d84190bd4/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg`（AI 清除礼物节促销并居中） |
| `dianping.com.png` | 192x192 | dianping.com | `https://icon.horse/icon/dianping.com?size=256` |
| `didatrip.com.png` | 192x192 | didatrip.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/e1/23/f8/e123f80f-65d4-b3f6-cf77-cc61a580ea07/AppIcon-0-0-1x_U007emarketing-0-11-0-85-220.png/512x512bb.jpg` |
| `didiglobal.com.png` | 192x192 | didiglobal.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/bf/48/11/bf481140-f21a-9e90-a7fb-ad91708c6626/AppIcon_default-0-0-1x_U007emarketing-0-6-0-0-85-220.png/512x512bb.jpg` |
| `digitalocean.com.png` | 192x192 | digitalocean.com | `https://api.iconify.design/logos/digital-ocean-icon.svg`（Iconify logos，1024px 栅格化） |
| `dingtalk.com.png` | 192x192 | dingtalk.com | `https://gw.alicdn.com/imgextra/i3/O1CN014ZbI6ZTEhdC0ttN2_!!6000000003783-2-tps-444-444.png` |
| `discord.com.png` | 192x192 | discord.com | `https://icon.horse/icon/discord.com?size=256` |
| `disneyplus.com.png` | 192x192 | disneyplus.com | `https://static-assets.bamgrid.com/product/disneyplus/favicons/msftpwa-512x512-aurora.b544236c6734eb78083b1f4f31d6f873.png` |
| `docker.com.png` | 192x192 | docker.com | `https://api.iconify.design/logos/docker-icon.svg`（Iconify logos，1024px 栅格化） |
| `docs.qq.com.png` | 192x192 | docs.qq.com | `https://icon.horse/icon/docs.qq.com?size=256` |
| `douban.com.png` | 192x192 | douban.com | `https://icon.horse/icon/douban.com?size=256` |
| `douyin.com.png` | 192x192 | douyin.com | `https://icon.horse/icon/douyin.com?size=256` |
| `douyu.com.png` | 192x192 | douyu.com | `https://icon.horse/icon/douyu.com?size=256` |
| `dramabox.com.png` | 192x192 | dramabox.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/9a/8c/2a/9a8c2a52-1cc0-e772-1a61-f846c86e5160/AppIcon-0-0-1x_U007ephone-0-1-0-0-85-220.png/512x512bb.jpg` |
| `eastmoney.com.png` | 192x192 | eastmoney.com | `https://g1.dfcfw.com/g1/special/Apple_ico.png` |
| `ebay.com.png` | 192x192 | ebay.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/28/44/0c/28440caf-50dc-e2f5-b6ed-ebaea922aa63/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg` |
| `ele.me.png` | 192x192 | ele.me | `https://icon.horse/icon/ele.me?size=256` |
| `facebook.com.png` | 192x192 | facebook.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/83/d8/26/83d8260a-7349-bcca-6980-52a13154f51d/Icon-Production-0-0-1x_U007epad-0-1-0-sRGB-85-220.png/512x512bb.jpg` |
| `fanqienovel.com.png` | 192x192 | fanqienovel.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/f9/6a/d6/f96ad69f-51a3-1047-df98-14e76a1a28cd/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg` |
| `feishu.cn.png` | 192x192 | feishu.cn | `https://icon.horse/icon/feishu.cn?size=256` |
| `figma.com.png` | 192x192 | figma.com | `https://static.figma.com/app/icon/2/icon-512.png` |
| `fliggy.com.png` | 192x192 | fliggy.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/19/83/10/198310a1-e805-8e54-ba57-036a42a06081/AppIcon-0-0-1x_U007emarketing-0-11-0-85-220.png/512x512bb.jpg` |
| `freshippo.com.png` | 192x192 | freshippo.com | `https://freshippo.com/favicon.ico` |
| `gitee.com.png` | 192x192 | gitee.com | `https://icon.horse/icon/gitee.com?size=256` |
| `github.com.png` | 192x192 | github.com | `https://icon.horse/icon/github.com?size=256` |
| `gitlab.com.png` | 192x192 | gitlab.com | `https://api.iconify.design/logos/gitlab-icon.svg`（Iconify logos，1024px 栅格化） |
| `go.dev.png` | 192x192 | go.dev | `https://go.dev/images/favicon-gopher.png` |
| `google.com.png` | 192x192 | google.com | `https://api.iconify.design/logos/google-icon.svg`（Iconify logos 官方四色 G，1024px 栅格化重绘） |
| `hackerrank.com.png` | 192x192 | hackerrank.com | `https://cdn.simpleicons.org/hackerrank`（Simple Icons，1024px 栅格化） |
| `haidilao.com.png` | 192x192 | haidilao.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/7a/0a/e6/7a0ae66b-f402-d461-e305-08d4ff46a973/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg` |
| `hellobike.com.png` | 192x192 | hellobike.com | `https://www.hello-inc.com/assets/images/logo-hellobike.webp` |
| `hemaju.com.png` | 192x192 | hemaju.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/0d/c2/c8/0dc2c8ca-b6a1-7c3c-dec1-27319b5c5024/AppIcon-0-0-1x_U007ephone-0-1-85-220.png/512x512bb.jpg`（程序按品牌红白分色重建，去除底部“热门漫剧”活动条） |
| `heytea.com.png` | 192x192 | heytea.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/43/ef/e1/43efe1bd-41ca-8ccc-eade-b737d9edf5fa/AppIcon-883d6ca2-0-0-1x_U007emarketing-0-8-0-0-85-220.png/512x512bb.jpg` |
| `hongguoduanju.com.png` | 192x192 | hongguoduanju.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/8d/91/7d/8d917dc9-5788-64b1-1582-a7daf575318e/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg` |
| `huangguo-duanju.cloud.png` | 192x192 | huangguo-duanju.cloud | `https://www.huangguo-duanju.cloud/logo.png`（按官网 256×68 标志中的粉底黄果图形 AI 重绘为清晰方形图标（原 logo 见来源）） |
| `huaweicloud.com.png` | 192x192 | huaweicloud.com | `https://icon.horse/icon/huaweicloud.com?size=256` |
| `huggingface.co.png` | 192x192 | huggingface.co | `https://icon.horse/icon/huggingface.co?size=256` |
| `hulu.com.png` | 192x192 | hulu.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/a8/77/99/a87799ae-08bd-7e07-5fa8-9d85ee57a436/HuluAppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg` |
| `hupu.com.png` | 192x192 | hupu.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/a1/c1/ff/a1c1ffa0-6bc6-436a-a9ba-ac7d0a5243a2/AppIcon-0-0-1x_U007emarketing-0-8-0-sRGB-85-220.png/512x512bb.jpg`（AI 清除评分促销并居中） |
| `huxiu.com.png` | 192x192 | huxiu.com | `https://icon.horse/icon/huxiu.com?size=256` |
| `huya.com.png` | 192x192 | huya.com | `https://icon.horse/icon/huya.com?size=256` |
| `hxb.com.cn.png` | 192x192 | hxb.com.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/37/1b/d5/371bd544-8a3f-18b2-a70a-6046dce1db78/AppIcon-2-0-0-1x_U007emarketing-0-6-0-sRGB-85-220.png/512x512bb.jpg`（程序去除底部 7.0 活动带并居中） |
| `icbc.com.cn.png` | 192x192 | icbc.com.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/57/0a/ea/570aea4e-bda6-43b4-a021-644177641544/AppIcon-0-0-1x_U007ephone-0-1-0-sRGB-85-220.png/512x512bb.jpg` |
| `ikea.com.png` | 192x192 | ikea.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/72/dc/a9/72dca9aa-c1ce-b577-da32-d13059cd8b44/AppIcon-0-0-1x_U007epad-0-1-85-220.png/512x512bb.jpg` |
| `instagram.com.png` | 192x192 | instagram.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/88/4d/2c/884d2cda-c761-329c-3e84-81f427095b14/Prod-0-0-1x_U007epad-0-0-0-1-0-0-sRGB-85-220.png/512x512bb.jpg` |
| `iqiyi.com.png` | 192x192 | iqiyi.com | `https://www.iqiyi.com/logo.png` |
| `ixigua.com.png` | 192x192 | ixigua.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/16/9c/6d/169c6d8a-21ba-d429-246e-953b9dd7e679/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg` |
| `jd.com.png` | 192x192 | jd.com | `https://img10.360buyimg.com/img/jfs/t1/398559/16/12350/94005/69a94075F0174c9d4/027620020021ca3c.png` |
| `jetbrains.com.png` | 192x192 | jetbrains.com | `https://jetbrains.com/icon-512.png?r=1234` |
| `jianshu.com.png` | 192x192 | jianshu.com | `https://icon.horse/icon/jianshu.com?size=256` |
| `juejin.cn.png` | 192x192 | juejin.cn | `https://juejin.cn/favicons/android-chrome-512x512.png` |
| `kaggle.com.png` | 192x192 | kaggle.com | `https://kaggle.com/static/images/kaggle-k-gradient-512.png` |
| `ke.com.png` | 192x192 | ke.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/4b/c6/bf/4bc6bfad-e6dc-171e-0fa7-1ad51c516856/AppIcon-0-0-1x_U007ephone-0-11-0-85-220.png/512x512bb.jpg` |
| `kfc.com.cn.png` | 192x192 | kfc.com.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/94/41/5f/94415f58-f082-587f-b5ed-8f7768b9ff5a/AppIcon-0-0-1x_U007ephone-0-11-0-85-220.png/512x512bb.jpg`（AI 清除冬季雪花背景、粉色装饰框与“冬天的第一杯炸鸡”宣传语） |
| `kuaishou.com.png` | 192x192 | kuaishou.com | `https://icon.horse/icon/kuaishou.com?size=256` |
| `kubernetes.io.png` | 192x192 | kubernetes.io | `https://api.iconify.design/logos/kubernetes.svg`（Iconify logos，1024px 栅格化） |
| `kugou.com.png` | 192x192 | kugou.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/88/4c/c7/884cc736-acb8-a199-f111-814f8f41e209/AppIcon-0-0-1x_U007epad-0-1-85-220.png/512x512bb.jpg` |
| `le.com.png` | 192x192 | le.com | `https://appimg-drcn.dbankcdn.com/application/icon144/ec452c3044b940bd8703e9235fec04ad.png` |
| `leetcode.cn.png` | 192x192 | leetcode.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/24/aa/3a/24aa3a64-38f6-746d-f918-8a8987867c1c/AppIcon-0-0-1x_U007epad-0-1-85-220.png/512x512bb.jpg` |
| `lianjia.com.png` | 192x192 | lianjia.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/ac/3c/f7/ac3cf7a1-1c04-065c-563a-d06a8e71afaf/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg` |
| `luckincoffee.com.png` | 192x192 | luckincoffee.com | `https://icon.horse/icon/luckincoffee.com?size=256` |
| `ly.com.png` | 192x192 | ly.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/ba/d0/22/bad022ff-6ee5-d912-3d4f-74069c714936/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg`（AI 清除底部“单单返现金”活动条与波浪装饰并居中） |
| `mafengwo.cn.png` | 192x192 | mafengwo.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/48/b1/78/48b17803-2f14-de7a-f2f3-41155ce302ca/AppIcon-0-0-1x_U007emarketing-0-8-0-sRGB-85-220.png/512x512bb.jpg` |
| `mcd.cn.png` | 192x192 | mcd.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/32/ff/be/32ffbe52-7c21-49bd-5847-f7993b79c999/AppIcon-0-0-1x_U007emarketing-0-11-0-85-220.png/512x512bb.jpg` |
| `medium.com.png` | 192x192 | medium.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/8f/17/ed/8f17ede9-4bee-fb90-f891-0cea8085c43c/MediumWordmarkBlack-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg` |
| `meituan.com.png` | 192x192 | meituan.com | `https://appimg-drcn.dbankcdn.com/application/icon144/f7539a6bdc8942e7bd0610a3e0f542d2.png`（替换原灰色占位图） |
| `mgtv.com.png` | 192x192 | mgtv.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/be/ee/9f/beee9f3e-121c-143a-12ea-691229cae77b/AppIcon-0-0-1x_U007ephone-0-1-0-0-0-85-220.png/512x512bb.jpg`（AI 清除促销文字并居中） |
| `mi.com.png` | 192x192 | mi.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/eb/72/ff/eb72ff4b-5fef-a0e1-96c2-099f0dae6e93/AppIcon-0-1x_U007emarketing-0-6-0-85-220-0.png/512x512bb.jpg` |
| `microsoft.com.png` | 192x192 | microsoft.com | `https://icon.horse/icon/microsoft.com?size=256` |
| `miguvideo.com.png` | 192x192 | miguvideo.com | `https://icon.horse/icon/miguvideo.com?size=256` |
| `music.163.com.png` | 192x192 | music.163.com | `https://icon.horse/icon/music.163.com?size=256` |
| `mxbc.com.png` | 192x192 | mxbc.com | `https://appimg-drcn.dbankcdn.com/application/icon144/4716f9ea5f034fb19886f7ebc4a619a5.png` |
| `nbcb.com.cn.png` | 192x192 | nbcb.com.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/cd/fe/ad/cdfead34-1594-ed8c-a969-a435b63ce388/AppIcon-0-0-1x_U007emarketing-0-6-0-sRGB-85-220.png/512x512bb.jpg` |
| `netflix.com.png` | 192x192 | netflix.com | `https://icon.horse/icon/netflix.com?size=256` |
| `netlify.com.png` | 192x192 | netlify.com | `https://cdn.simpleicons.org/netlify`（Simple Icons，1024px 栅格化） |
| `news.ycombinator.com.png` | 192x192 | news.ycombinator.com | `https://cdn.simpleicons.org/ycombinator`（Simple Icons，1024px 栅格化） |
| `nodejs.org.png` | 192x192 | nodejs.org | `https://api.iconify.design/logos/nodejs-icon.svg`（Iconify logos，1024px 栅格化） |
| `notion.so.png` | 192x192 | notion.so | `https://icon.horse/icon/notion.so?size=256` |
| `npmjs.com.png` | 192x192 | npmjs.com | `https://icon.horse/icon/npmjs.com?size=256` |
| `openai.com.png` | 180x180 | openai.com | `https://openai.com/apple-icon.png?apple-icon.3o0tf8iy4mx7y.png` |
| `oschina.net.png` | 192x192 | oschina.net | `https://icon.horse/icon/oschina.net?size=256` |
| `pinduoduo.com.png` | 192x192 | pinduoduo.com | `https://icon.horse/icon/pinduoduo.com?size=256` |
| `postman.com.png` | 192x192 | postman.com | `https://postman.com/_mk-www-next/icons/android-chrome-512x512.png` |
| `primevideo.com.png` | 192x192 | primevideo.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/c7/81/de/c781de16-688e-5d6f-f5b1-689dce2f74e1/AppIcon-0-0-1x_U007epad-0-1-0-0-85-220.png/512x512bb.jpg` |
| `psbc.com.png` | 192x192 | psbc.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/4b/d7/df/4bd7df07-8c75-740d-2c85-b6b37c98b3e1/AppIcon-0-0-1x_U007emarketing-0-6-0-sRGB-85-220.png/512x512bb.jpg` |
| `pupumall.com.png` | 192x192 | pupumall.com | `https://pupumall.com/favicon.ico` |
| `pypi.org.png` | 192x192 | pypi.org | `https://api.iconify.design/logos/pypi.svg`（Iconify logos，1024px 栅格化） |
| `python.org.png` | 192x192 | python.org | `https://api.iconify.design/logos/python.svg`（Iconify logos，1024px 栅格化） |
| `pytorch.org.png` | 192x192 | pytorch.org | `https://api.iconify.design/logos/pytorch-icon.svg`（Iconify logos，1024px 栅格化） |
| `qq.com.png` | 192x192 | qq.com | `https://icon.horse/icon/qq.com?size=256` |
| `qunar.com.png` | 192x192 | qunar.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/a1/67/72/a167724f-9cc7-8dc6-974f-0f78741077bf/AppIcon-0-0-1x_U007epad-0-1-85-220.png/512x512bb.jpg` |
| `qyer.com.png` | 192x192 | qyer.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/b4/7b/33/b47b330c-0b2a-d5a0-1074-4d12319af62c/AppIcon-0-0-1x_U007emarketing-0-8-0-0-85-220.png/512x512bb.jpg` |
| `rakuten.co.jp.png` | 192x192 | rakuten.co.jp | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/42/11/20/421120f7-1c52-739a-0cab-140ae6c06c88/AppIcon-0-0-1x_U007epad-0-1-0-sRGB-85-220.png/512x512bb.jpg` |
| `react.dev.png` | 192x192 | react.dev | `https://react.dev/android-chrome-384x384.png` |
| `reddit.com.png` | 192x192 | reddit.com | `https://icon.horse/icon/reddit.com?size=256` |
| `reelshort.com.png` | 192x192 | reelshort.com | `https://icon.horse/icon/reelshort.com?size=256` |
| `rust-lang.org.png` | 192x192 | rust-lang.org | `https://rust-lang.org/static/images/android-chrome-512x512.png` |
| `samsclub.com.png` | 192x192 | samsclub.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/89/42/39/894239bb-47a9-0cef-91f8-d2e343c95599/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg` |
| `sf-express.com.png` | 192x192 | sf-express.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/2c/a0/0e/2ca00ea5-5293-3635-d9ff-14c94eb7d692/AppIcon-0-0-1x_U007ephone-0-1-85-220.png/512x512bb.jpg` |
| `shein.com.png` | 192x192 | shein.com | `https://icon.horse/icon/shein.com?size=256` |
| `shopee.sg.png` | 192x192 | shopee.sg | `https://cdn.simpleicons.org/shopee`（Simple Icons，1024px 栅格化） |
| `shortmax.com.png` | 192x192 | shortmax.com | `https://icon.horse/icon/shortmax.com?size=256` |
| `sina.com.cn.png` | 192x192 | sina.com.cn | `https://icon.horse/icon/sina.com.cn?size=256` |
| `smzdm.com.png` | 192x192 | smzdm.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/7f/49/39/7f493963-7006-7bb4-872d-b63e73720a97/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg` |
| `sohu.com.png` | 192x192 | sohu.com | `https://icon.horse/icon/sohu.com?size=256` |
| `spdb.com.cn.png` | 192x192 | spdb.com.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/45/92/52/459252fb-3c2b-8198-b65a-fda32f9f3c18/AppIcon-1x_U007emarketing-0-9-0-sRGB-85-220-0.png/512x512bb.jpg` |
| `spotify.com.png` | 192x192 | spotify.com | `https://icon.horse/icon/spotify.com?size=256` |
| `stackoverflow.com.png` | 192x192 | stackoverflow.com | `https://icon.horse/icon/stackoverflow.com?size=256` |
| `starbucks.com.cn.png` | 192x192 | starbucks.com.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/ef/c4/13/efc413be-62bf-e381-d740-02dff02415dd/AppIcon-0-0-1x_U007emarketing-0-6-0-85-220.png/512x512bb.jpg` |
| `steampowered.com.png` | 192x192 | steampowered.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/4a/ce/ad/4acead91-1501-5579-85c8-b68fdc6e5616/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg` |
| `suning.com.png` | 192x192 | suning.com | `https://icon.horse/icon/suning.com?size=256` |
| `t3go.cn.png` | 192x192 | t3go.cn | `https://t3go.cn/img/icon_logo.png?v=20250613` |
| `tailwindcss.com.png` | 192x192 | tailwindcss.com | `https://tailwindcss.com/favicons/android-chrome-256x256.png` |
| `taobao.com.png` | 192x192 | taobao.com | `https://appimg-drcn.dbankcdn.com/application/icon144/6a6d11c4fda0444b98ed86677377fc1a.png`（AI 清除 12·12 促销并居中） |
| `telegram.org.png` | 192x192 | telegram.org | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/86/65/85/866585fb-bc8a-cdfd-df18-759409d68938/Telegram-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg` |
| `temu.com.png` | 192x192 | temu.com | `https://api.iconify.design/selfhst/temu.svg`（Iconify selfhst，1024px 栅格化） |
| `tencent.com.png` | 192x192 | tencent.com | `https://www.tencent.com/wp-content/uploads/2024/05/cropped-04_Tencent_Graphics2-192x192.png` |
| `tensorflow.org.png` | 192x192 | tensorflow.org | `https://api.iconify.design/logos/tensorflow.svg`（Iconify logos，1024px 栅格化） |
| `thepaper.cn.png` | 192x192 | thepaper.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/d9/f5/22/d9f522c2-15d3-e8fa-cb63-179be46dc295/AppIcon-0-0-1x_U007ephone-0-1-0-85-220.png/512x512bb.jpg` |
| `tiktok.com.png` | 192x192 | tiktok.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/7e/8b/cb/7e8bcba5-8ac4-49f1-9935-652ef16899e1/TikTok_AppIcon26-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg` |
| `tmall.com.png` | 192x192 | tmall.com | `https://icon.horse/icon/tmall.com?size=256` |
| `toutiao.com.png` | 192x192 | toutiao.com | `https://sf3-cdn-tos.douyinstatic.com/obj/eden-cn/uhbfnupkbps/toutiao_favicon.ico` |
| `trip.com.png` | 192x192 | trip.com | `https://ak-d.tripcdn.com/images/05E5n12000dj5wsntE6C9.png` |
| `tuniu.com.png` | 192x192 | tuniu.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/80/06/7e/80067edc-3125-0472-7a23-92cd07c098c5/AppIcon-1x_U007emarketing-0-6-0-sRGB-85-220-0.png/512x512bb.jpg` |
| `twitch.tv.png` | 192x192 | twitch.tv | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/e2/40/86/e240866a-fb12-4db6-770e-eb401d107294/TwitchAppIcon-0-0-1x_U007epad-0-1-0-0-sRGB-0-0-0-85-220.png/512x512bb.jpg` |
| `typescriptlang.org.png` | 192x192 | typescriptlang.org | `https://api.iconify.design/logos/typescript-icon.svg`（Iconify logos，1024px 栅格化） |
| `umetrip.com.png` | 192x192 | umetrip.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/08/c9/2e/08c92ebd-9986-66d8-e6c8-8b241b69546c/AppIcon-0-0-1x_U007emarketing-0-7-0-85-220.png/512x512bb.jpg` |
| `v.qq.com.png` | 192x192 | v.qq.com | `https://vfiles.gtimg.cn/wuji_dashboard/xy/starter/4ea79867.png` |
| `v2ex.com.png` | 192x192 | v2ex.com | `https://cdn.simpleicons.org/v2ex`（Simple Icons，1024px 栅格化） |
| `vercel.com.png` | 192x192 | vercel.com | `https://py8fhxnkzwtsqdo9.public.blob.vercel-storage.com/front/favicon/vercel/android-chrome-512x512.png` |
| `vimeo.com.png` | 192x192 | vimeo.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/8f/8a/9b/8f8a9b41-5910-013d-5053-4c3c2e985d85/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg` |
| `vip.com.png` | 192x192 | vip.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/6f/97/c0/6f97c0f7-dc5f-d033-7b51-0ca40d2af568/AppIcon-0-0-1x_U007epad-0-1-0-sRGB-85-220.png/512x512bb.jpg`（AI 清除“品牌特卖”并居中） |
| `vite.dev.png` | 192x192 | vite.dev | `https://api.iconify.design/logos/vitejs.svg`（Iconify logos，1024px 栅格化） |
| `vuejs.org.png` | 192x192 | vuejs.org | `https://api.iconify.design/logos/vue.svg`（Iconify logos，1024px 栅格化） |
| `w3school.com.cn.png` | 192x192 | w3school.com.cn | `https://w3school.com.cn/i/logo/apple-touch-icon.png` |
| `walmart.com.png` | 192x192 | walmart.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/d0/60/15/d06015f7-a134-6d33-9b58-96d5cb40778d/AppIconHolidays-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg` |
| `weibo.com.png` | 192x192 | weibo.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/b1/cc/87/b1cc8729-e21e-773f-f3b1-18697972c3b0/WeiboAppIcon-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg` |
| `weixin.qq.com.png` | 192x192 | weixin.qq.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/f3/40/1f/f3401fb5-9ad1-23f8-4494-ab4cdf7931dc/AppIcon-0-0-1x_U007epad-0-1-0-0-sRGB-0-0-85-220.png/512x512bb.jpg` |
| `wikipedia.org.png` | 192x192 | wikipedia.org | `https://icon.horse/icon/wikipedia.org?size=256` |
| `wps.cn.png` | 192x192 | wps.cn | `https://icon.horse/icon/wps.cn?size=256` |
| `x.com.png` | 192x192 | x.com | `https://icon.horse/icon/x.com?size=256` |
| `xiaohongshu.com.png` | 192x192 | xiaohongshu.com | `https://picasso-static.xiaohongshu.com/fe-platform/a69c624a60147845bad3798489ff0cc1a7cfca03.png` |
| `ximalaya.com.png` | 192x192 | ximalaya.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/b4/02/68/b40268df-ab7d-8a16-b13a-b1d356c3f067/AppIcon-0-0-1x_U007emarketing-0-8-0-sRGB-85-220.png/512x512bb.jpg` |
| `xueqiu.com.png` | 192x192 | xueqiu.com | `https://xqdoc.imedao.com/18c247c0f182c8e03fef6b0c.png` |
| `y.qq.com.png` | 192x192 | y.qq.com | `https://icon.horse/icon/y.qq.com?size=256` |
| `yangshipin.cn.png` | 192x192 | yangshipin.cn | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/9b/9e/5c/9b9e5c29-ca7b-0dda-6168-605b83c4d797/AppIcon-0-0-1x_U007emarketing-0-8-0-sRGB-85-220.png/512x512bb.jpg` |
| `youdao.com.png` | 192x192 | youdao.com | `https://icon.horse/icon/youdao.com?size=256` |
| `youku.com.png` | 192x192 | youku.com | `https://img.alicdn.com/imgextra/i2/O1CN01BeAcgL1ywY0G5nSn8_!!6000000006643-2-tps-195-195.png` |
| `youtube.com.png` | 192x192 | youtube.com | `https://icon.horse/icon/youtube.com?size=256` |
| `yuque.com.png` | 192x192 | yuque.com | `https://mdn.alipayobjects.com/huamei_0prmtq/afts/img/A*f72ER6mn8REAAAAAAAAAAAAADvuFAQ/original` |
| `zhihu.com.png` | 192x192 | zhihu.com | `https://icon.horse/icon/zhihu.com?size=256` |
| `zhipin.com.png` | 192x192 | zhipin.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/1b/a4/f0/1ba4f0c7-4558-2967-cdf2-e06a282f6ce1/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg` |
| `zuche.com.png` | 192x192 | zuche.com | `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/19/a4/82/19a482b0-eb41-6b38-5924-b7ac9ac2aa17/AppIcon-0-0-1x_U007emarketing-0-6-0-85-220.png/512x512bb.jpg` |
| `zuzuche.com.png` | 192x192 | zuzuche.com | `https://www2.zuzuche.com/logo-192.png` |

合计 208 个图标、3283KB：205 个 192×192、2 个 180×180（cnblogs.com、openai.com）、1 个
192×144（alipay.com）；全部图标短边不低于 144px。

站点标识与相关权利归各站点运营方所有，此处仅用于标识对应网站；活动图标的清理只去除活动角标/宣传语
并修复背景、重新居中，不改变品牌标志本身的字形与识别特征；AI 重绘仅用于黄果短剧的方形图标还原，依据为其官网
标志中的果标造型；运行时也不会请求远程图片。
