/** The island's weather page: the reading now, what to wear, and the next two weeks. */
export type ForecastText = {
  title: string;
  today: string;
  tomorrow: string;
  feelsLike: (temperature: string) => string;
  humidity: (percent: number) => string;
  wind: (speed: number) => string;
  uv: (index: string, level: string) => string;
  uvLevels: { low: string; moderate: string; high: string; veryHigh: string };
  sunrise: (time: string) => string;
  sunset: (time: string) => string;
  precipitation: (percent: number) => string;
  clothing: { hot: string; warm: string; mild: string; cool: string; cold: string; freezing: string; arctic: string };
  clothingNotes: { spread: string; umbrella: string; windy: string };
  noteChips: { spread: string; umbrella: string; windy: string };
  trendColder: (delta: number) => string;
  trendWarmer: (delta: number) => string;
  unavailable: string;
  rainAlerts: string;
  rainAlert: (minutes: number, condition: string) => string;
  rainNow: (condition: string) => string;
  daySummary: (name: string, monthDay: string, condition: string, low: string, high: string, advice: string) => string;
  /** Tells the Settings page where the page lives, since the weather slot is a small target. */
  settingsHint: string;
};

export const zhCN: ForecastText = {
  title: "天气预报",
  today: "今天",
  tomorrow: "明天",
  feelsLike: (temperature) => `体感 ${temperature}°`,
  humidity: (percent) => `湿度 ${percent}%`,
  wind: (speed) => `风 ${speed} km/h`,
  uv: (index, level) => `紫外线 ${index} ${level}`,
  uvLevels: { low: "弱", moderate: "中等", high: "强", veryHigh: "很强" },
  sunrise: (time) => `日出 ${time}`,
  sunset: (time) => `日落 ${time}`,
  precipitation: (percent) => `降水 ${percent}%`,
  clothing: {
    hot: "短袖短裤，注意防晒补水",
    warm: "短袖或薄长袖",
    mild: "长袖搭一件薄外套",
    cool: "外套或薄毛衣",
    cold: "毛衣加外套，怕冷再围条围巾",
    freezing: "羽绒服或厚棉衣",
    arctic: "厚羽绒服，帽子和手套都带上",
  },
  clothingNotes: {
    spread: "早晚温差大，带件外套",
    umbrella: "有雨，记得带伞",
    windy: "风大，注意防风",
  },
  noteChips: { spread: "温差大", umbrella: "带伞", windy: "风大" },
  trendColder: (delta) => `明天降温 ${delta}°，记得添衣`,
  trendWarmer: (delta) => `明天升温 ${delta}°，可以减一件`,
  unavailable: "暂时拿不到预报，稍后会自动重试。",
  rainAlert: (minutes, condition) => `约 ${minutes} 分钟后有${condition}，记得带伞`,
  rainNow: (condition) => `正在下${condition}，出门记得带伞`,
  daySummary: (name, monthDay, condition, low, high, advice) => `${name} ${monthDay}，${condition}，${low}° 到 ${high}°，${advice}`,
  settingsHint: "点岛上的天气位，可看 15 天预报和穿衣建议。",
  rainAlerts: "在岛上显示降雨提醒",
};

export const en: ForecastText = {
  title: "Weather forecast",
  today: "Today",
  tomorrow: "Tomorrow",
  feelsLike: (temperature) => `Feels ${temperature}°`,
  humidity: (percent) => `Humidity ${percent}%`,
  wind: (speed) => `Wind ${speed} km/h`,
  uv: (index, level) => `UV ${index} ${level}`,
  uvLevels: { low: "low", moderate: "moderate", high: "high", veryHigh: "very high" },
  sunrise: (time) => `Sunrise ${time}`,
  sunset: (time) => `Sunset ${time}`,
  precipitation: (percent) => `${percent}% rain`,
  clothing: {
    hot: "T-shirt and shorts, shade and water",
    warm: "T-shirt or a light long sleeve",
    mild: "Long sleeves and a light jacket",
    cool: "A jacket or a thin sweater",
    cold: "Sweater and coat, add a scarf if you feel the cold",
    freezing: "Down jacket or a thick coat",
    arctic: "Heavy down jacket, hat and gloves",
  },
  clothingNotes: {
    spread: "Big swing between day and night, take a jacket",
    umbrella: "Rain expected, take an umbrella",
    windy: "Windy, dress for it",
  },
  noteChips: { spread: "Big swing", umbrella: "Umbrella", windy: "Windy" },
  trendColder: (delta) => `Colder tomorrow by ${delta}°, dress warmer`,
  trendWarmer: (delta) => `Warmer tomorrow by ${delta}°, one layer less`,
  unavailable: "The forecast is unavailable; the island retries shortly.",
  rainAlert: (minutes, condition) => `${condition} in about ${minutes} min, take an umbrella`,
  rainNow: (condition) => `${condition} now, take an umbrella if you go out`,
  daySummary: (name, monthDay, condition, low, high, advice) => `${name} ${monthDay}, ${condition}, ${low}° to ${high}°, ${advice}`,
  settingsHint: "Click the weather on the island for the 15-day outlook and what to wear.",
  rainAlerts: "Show rain alerts on the island",
};
