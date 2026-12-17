# 时间与天气 / Clock & Weather

时间与天气是内置原生插件。当前新用户首启已预装，默认显示天气、关闭时间；其他用户在「设置 → 插件」按需安装。启用后在「设置 → 功能 → 时间与天气」独立开关「在岛上显示时间」和「在岛上显示天气」。手动初次安装和重新安装均打开两个开关，重新安装保留上次选择的城市。卸载立即隐藏两个状态位，保留设置和缓存以便下次恢复。

时间显示本机时区的 24 小时制 `HH:mm`，由叶子组件在整分钟更新；展开或贴边隐藏时暂停，重新显示时校准。数字预留固定宽度，不随分钟变化改变岛的大小。开启多时区（最多添加 5 个 IANA 时区，内置约 115 个中英/拼音/缩写常用城市并兜底全部原生 `Intl.supportedValuesOf('timeZone')`）且启用「收起态显示第二时区」时，排第一的时区会合在同一时间位旁紧凑展示短标签、时间与跨日角标（`-1` / `+1`）；手动窄宽度按「先隐藏副时区 → 再隐藏天气 → 最后隐藏主时间」裁剪。点击收起态时间可展开世界时钟页，展示本地时间与各时区的时差、UTC 偏移和昼夜图标，并支持一键将任意时区置顶为收起态第二时区；世界时钟默认不常驻顶部图标栏，仅在收起态时间不可见或手动开启图标栏入口时出现。全部时区与夏令时（DST）由 WebView2 原生 `Intl` 离线计算，零联网。

当第二时区启用时，默认 275 px 自动长度上限会按字号为时区槽增加余量，保存的上限仍为 275 px。手动宽度或自定义自动上限过窄时，可在「时间与天气」一键调宽并预览。如果岛上时间关闭，同处可一键开启。

天气需要一个城市。没有城市时显示「选择城市后显示天气」。可按搜索按钮或回车搜索城市，也可点击「定位」获取 Windows 位置或网络大致位置。城市名称和坐标保存在本机。

「自动定位」对新旧用户默认关闭。开启后立即静默检查一次，此后在启动约四秒后和每隔六小时按网络位置检查。已启用插件、已打开天气时才调度。检查成功后，仅在没有保存城市或相距超过 15 公里时更新并刷新天气。手动选城同时关闭自动定位，设置页会显示提示。

天气在岛上显示宿主手绘双色天气图标（`WeatherIcon.tsx`）和取整摄氏温度（例如 `23°`），悬停和读屏标签包含城市、天气描述及 ℃。每 30 分钟刷新，失败不弹通知，继续显示有效缓存；观测或获取时间中更早的一项超过三小时即隐藏。切换城市不会混用旧城市数据。宿主文案支持五种界面语言。

点岛上的天气会展开预报页。顶部显示当前天气、穿衣建议、体感等可用信息与日出日落，下面列出最多 15 天的天气、降水概率和高低温，以共享温度尺度绘制区间色带，今天有当前温度标记。窄布局优先保留重要信息；预报页打开时按需读取数据，开启降雨提醒时才在后台共享这份预报。预报每 30 分钟刷新，断网时保留上一份可读数据。

降雨提醒默认关闭。在「时间与天气」打开后，所选城市未来两小时内的预计降水概率达到 60% 且有降水量时，收起岛会显示提醒。点提醒进入预报页，12 秒后自动收起。连续的降水小时只提醒一次。游戏模式、勿扰、贴边、已展开或正在预览消息时不显示提醒。

设置页「时间与天气」在选好城市并开启天气后，会多一行提示指向岛上的天气位，因为那个入口本身很小。

「设置 → 外观 → 岛上的排列」中，安装后增加时间和天气两个可拖动状态位。关闭开关的位变灰且保留顺序；未选城市的天气位也变灰。卸载后编辑器隐藏这两个位，保存的顺序保留。旧用户的排列保持不变，缺少的两个位追加在末尾。实际显示时为时间和有效天气预留宽度，必要时提高窄手动宽度的最小内容空间，上限仍为 480。

## 网络、存储与接入

- 离线表包含中国大陆 31 个省级区划及下属区划，共 3,209 条。地名、上级区划、拼音和代表点取自 AreaCity 2025.251231.260403。代表点由 GCJ-02 转为 WGS-84，用于城市搜索和约 50 公里内的最近点反查。行政边缘的归属为近似值。来源、许可和生成方法见 [第三方许可](../third-party-licenses.md#areacity-jsspider-statsgov-mit)。
- 手动定位并行执行 Windows `Geolocator` 与 IP 定位。Windows 定位有独立六秒预算，优先使用其坐标，拒绝或超时则回落到 IP 结果。反查仅为坐标补地名，两项在线反查都失败时仍保留 Windows 坐标。微软说明 `RequestAccessAsync` 首次可触发许可弹窗，因此静默定位全程只用 IP。 [Windows 定位权限](https://learn.microsoft.com/en-us/uwp/api/windows.devices.geolocation.geolocator.requestaccessasync)

| HTTPS 域名 | 路径与发送的数据 | 路由与单次超时 |
| --- | --- | --- |
| `whois.pconline.com.cn` | `/ipJson.jsp?json=true`，服务端看到连接来源 IP，返回 GBK 城市与区划代码 | 直连，4 秒 |
| `myip.ipip.net` | `/`，服务端看到连接来源 IP，返回 UTF-8 地区文本 | 直连，4 秒 |
| `api.ip.sb` | `/geoip`，服务端看到连接来源 IP，返回 JSON | 系统代理路径，6 秒 |
| `ipwho.is` | `/`，发送语言，服务端看到连接来源 IP | 系统代理路径，6 秒 |
| `geocoding-api.open-meteo.com` | `/v1/search`，离线匹配不足时发送城市查询和语言 | 系统代理路径，12 秒 |
| `api.open-meteo.com` | `/v1/forecast`，发送已选城市坐标和预报参数 | 系统代理路径，12 秒 |
| `api.bigdatacloud.net` | `/data/reverse-geocode-client`，离线反查未命中时发送 Windows 坐标及语言 | 系统代理路径，4 秒 |
| `nominatim.openstreetmap.org` | `/reverse`，最后回退时发送 Windows 坐标和语言。© OpenStreetMap contributors | 系统代理路径，3 秒 |

- 系统代理路径沿用更新器的环境变量和 Windows 系统代理发现顺序。国内两个来源显式绕过应用层代理，运营商网关、VPN 或 TUN 仍可能改变出口。国内来源按表中顺序尝试，均无法映射到国内城市时才尝试 IP.SB 和 IPWho。百度区县接口在开发实测时返回 404，使用 [IPIP MyIP](https://www.ipip.net/myip.html) 作为第二源。
- 应用请求只走列出的固定 HTTPS 服务，禁用重定向，响应上限 256 KiB。运行时无需 API Key。Nominatim 使用包含版本号和项目地址的 User-Agent，且同一进程最多每秒回退一次。 [OpenStreetMap 署名](https://www.openstreetmap.org/copyright)
- 前端 `src/features/weather/api.ts` 封装 `search_weather_cities` / `locate_weather` / `get_current_weather` / `get_weather_forecast`。插件安装态沿用 `features/plugins/native` 的跨窗口同步。预报页在 `ForecastPanel.tsx`，纯逻辑（校验、穿衣建议、降雨判定、缓存）在 `forecast.ts`，取数与轮询在 `useForecast.ts`。
- 设置与两条缓存写入 WebView2 localStorage：`fly-island-clock-weather` / `fly-island-weather-cache` / `fly-island-weather-forecast`。无新增 Rust 数据文件、凭据或后台线程。格式见 [对外契约](../architecture/contracts.md)，位置见 [数据存储](../architecture/data-storage.md)。
- 岛屿接入点为 `IslandCollapsedBar.tsx` 与 `useCollapsedTodo.ts`。`IslandApp.tsx` 挂载唯一的自动定位调度。切换开关时的即时反馈在设置窗口完成。预览与排列位在 `features/appearance/`。

## 回归与人工查看

`pnpm test:regression` 包含中英文插件安装、独立开关、城市选择、卸载与重新安装，以及真实 IslandApp 下的窄岛宽度、storage 同步、离线缓存、三小时过期检查。

启动启用保留功能的回归 Vite 后可查看：
- `/tests/regression/settings.html?page=appearance&clockWeather=1`：排列编辑器，含两个示例位。
- `/tests/regression/settings.html?page=clockWeather&clockWeather=1`：独立时间与天气设置与城市选择。
- `/tests/regression/island-tour.html?test=1&clockWeather=1&notch=1&font=120&features=enabled`：自动跑天气后继续全岛验收。

回归页使用模拟天气。真实 Open-Meteo 可达性、WebView2 多窗口同步、桌面缩放和拖动手感仍须在 Windows 应用中验收。

## English

**Clock & Weather** is preinstalled for new profiles with weather on and the clock off. Manual installation enables both. Open Settings → Features → Clock & Weather to add up to five IANA time zones. The collapsed island can show a second time beside local time, and the expanded World Clock page shows both offsets and lets you pin a time zone. Time zones and daylight saving time are calculated offline. Uninstalling hides the clock, weather and World Clock page while preserving preferences.

Weather needs a city. Search mainland Chinese divisions offline by name, pinyin, or initials. Locate prefers Windows coordinates and can fall back to an approximate network location. Automatic location is off by default. When enabled, it checks your network location immediately, on startup and every six hours while weather is active. It updates a saved city after a move of more than 15 km. Choosing a city turns automatic location off. Weather shows Celsius readings, a 15-day forecast and optional rain alerts. Preferences and weather caches stay on the device. The table above lists the services and data sent for location and weather.
