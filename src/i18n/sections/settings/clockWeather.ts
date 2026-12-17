export type ClockWeatherText = {
  showInBar: string; barRequired: string;
  showClock: string; showWeather: string; city: string; currentCity: (name: string) => string;
  noCity: string; cityPlaceholder: string; otherCityPlaceholder: string;
  search: string; searching: string; noCities: string; searchFailed: string; saveFailed: string; privacy: string; clockReplaced: string;
  locate: string; locating: string; locatedByIp: string; locationFailed: string;
  autoLocate: string; autoLocateDescription: string; autoLocateManual: string;
  autoLocateUpdated: string; autoLocateUnchanged: string; autoLocateSaveFailed: string;
  weatherChecking: string; weatherOk: (temperature: string) => string; weatherFailed: (reason: string) => string;
  timeLabel: (time: string) => string;
  weatherLabel: (city: string, condition: string, temperature: string) => string;
  conditions: Record<"clear" | "partlyCloudy" | "cloudy" | "fog" | "drizzle" | "rain" | "freezingRain" | "snow" | "showers" | "snowShowers" | "thunderstorm" | "unknown", string>;
};
export const zhCN: ClockWeatherText = {
  showInBar: "在图标栏显示天气入口",
  barRequired: "收起的小岛没有显示天气，入口会保留在图标栏",
  showClock: "在岛上显示时间", showWeather: "在岛上显示天气", city: "城市",
  currentCity: (name) => `当前：${name}`, noCity: "未选择", cityPlaceholder: "搜索城市", otherCityPlaceholder: "搜索其他城市",
  search: "搜索", searching: "正在搜索城市…",
  noCities: "没有找到城市，请换个名称试试。", searchFailed: "暂时无法搜索城市，请稍后重试。",
  saveFailed: "未能保存城市，请重试。",
  locate: "定位", locating: "正在定位…", locatedByIp: "已按网络位置定位到城市。如果不对（例如开了代理），直接在上面搜索城市。",
  locationFailed: "暂时无法定位。请检查网络后重试，或手动搜索城市。",
  autoLocate: "自动定位",
  autoLocateDescription: "启动时及每隔 6 小时静默更新所在城市。手动选择城市时会自动关闭。",
  autoLocateManual: "已手动选择城市，自动定位已关闭。",
  autoLocateUpdated: "已按网络位置更新城市。",
  autoLocateUnchanged: "已检查网络位置，保留当前城市。",
  autoLocateSaveFailed: "未能保存自动定位设置或城市，请重试。",
  privacy: "天气由 Open-Meteo 提供，每 30 分钟刷新。网络定位仅提供大致位置。",
  clockReplaced: "居中时钟已接管时间显示；天气照常显示。",
  weatherChecking: "正在获取天气…", weatherOk: (temperature) => `已获取天气：${temperature}C`, weatherFailed: (reason) => `获取天气失败，岛上会稍后自动重试：${reason}`,
  timeLabel: (time) => `当前时间 ${time}`,
  weatherLabel: (city, condition, temperature) => `${city} · ${condition} · ${temperature}C`,
  conditions: { clear: "晴", partlyCloudy: "晴间多云", cloudy: "阴", fog: "雾", drizzle: "毛毛雨",
    rain: "雨", freezingRain: "冻雨", snow: "雪", showers: "阵雨", snowShowers: "阵雪", thunderstorm: "雷雨", unknown: "天气" },
};
export const en: ClockWeatherText = {
  showInBar: "Show weather in the icon bar",
  barRequired: "Weather is not shown on the collapsed island. Its button stays in the icon bar.",
  showClock: "Show time on the island", showWeather: "Show weather on the island", city: "City",
  currentCity: (name) => `Current: ${name}`, noCity: "No city selected", cityPlaceholder: "Search for a city", otherCityPlaceholder: "Search for another city",
  search: "Search", searching: "Searching cities…",
  noCities: "No cities found. Try another name.", searchFailed: "City search is unavailable. Please try again later.",
  saveFailed: "Couldn't save the city. Try again.",
  locate: "Locate", locating: "Locating…", locatedByIp: "Located your city from your network. If it's wrong (for example behind a VPN), search for your city above.",
  locationFailed: "Could not find your location. Check your connection or search for a city.",
  autoLocate: "Automatic location",
  autoLocateDescription: "Silently checks your city on startup and every 6 hours. Choosing a city turns this off.",
  autoLocateManual: "City selected. Automatic location is off.",
  autoLocateUpdated: "City updated from your network location.",
  autoLocateUnchanged: "Network location checked. Your current city was kept.",
  autoLocateSaveFailed: "Could not save the automatic location setting or city. Try again.",
  privacy: "Weather by Open-Meteo, refreshed every 30 minutes. Network location is approximate.",
  clockReplaced: "Centered Clock owns the time display; weather still works.",
  weatherChecking: "Fetching weather…", weatherOk: (temperature) => `Weather received: ${temperature}C`, weatherFailed: (reason) => `Could not fetch the weather; the island retries shortly: ${reason}`,
  timeLabel: (time) => `Current time ${time}`,
  weatherLabel: (city, condition, temperature) => `${city} · ${condition} · ${temperature}C`,
  conditions: { clear: "Clear", partlyCloudy: "Partly cloudy", cloudy: "Overcast", fog: "Fog", drizzle: "Drizzle",
    rain: "Rain", freezingRain: "Freezing rain", snow: "Snow", showers: "Rain showers", snowShowers: "Snow showers", thunderstorm: "Thunderstorm", unknown: "Weather" },
};
