import type { LocaleCode } from "../../i18n/types";
import { formatUtcOffset, getUtcOffsetMinutes, isValidTimeZone } from "./worldClock.ts";

/** Compact city record: [ianaTimeZone, zhName, enName, shortZh, shortEn, searchAliases]. */
type CityTuple = readonly [string, string, string, string, string, string];

export type TimeZoneCandidate = {
  timeZone: string;
  name: string;
  defaultLabel: string;
  secondaryName: string;
};

/** ~115 curated global hubs with Chinese/English names, short collapsed labels, pinyin & abbreviations. */
const CURATED_CITIES: readonly CityTuple[] = [
  // Top hubs first (shown as quick picks when the search box is empty)
  ["America/New_York", "纽约", "New York", "纽约", "NYC", "ny nyc niuyue meidong east est edt us usa 纽约 美东 美国东部"],
  ["America/Los_Angeles", "旧金山", "San Francisco", "旧金山", "SF", "sf sfo jiujinshan guigu silicon valley meixi west pst pdt 硅谷 湾区 美西"],
  ["Europe/London", "伦敦", "London", "伦敦", "LDN", "ldn lon lundun uk britain gmt bst 英国"],
  ["Asia/Tokyo", "东京", "Tokyo", "东京", "TYO", "tyo dongjing jp japan jst 日本"],
  ["Asia/Singapore", "新加坡", "Singapore", "新加坡", "SG", "sg sin xinjiapo sgt"],
  ["Australia/Sydney", "悉尼", "Sydney", "悉尼", "SYD", "syd xini au australia aedt aest 澳大利亚 澳洲"],
  ["Europe/Paris", "巴黎", "Paris", "巴黎", "PAR", "par bali fr france cet cest 法国"],
  ["UTC", "协调世界时", "UTC", "UTC", "UTC", "utc gmt zulu 格林威治 世界时 标准时间"],
  // Greater China & East Asia
  ["Asia/Shanghai", "北京", "Beijing", "北京", "BJ", "bj bjs beijing china cn cst dongba 中国 东八区"],
  ["Asia/Shanghai", "上海", "Shanghai", "上海", "SH", "sh sha shanghai china cn cst 中国"],
  ["Asia/Shanghai", "深圳", "Shenzhen", "深圳", "SZ", "sz szx shenzhen china cn 中国"],
  ["Asia/Hong_Kong", "香港", "Hong Kong", "香港", "HK", "hk hkg xianggang hkt"],
  ["Asia/Taipei", "台北", "Taipei", "台北", "TPE", "tpe taibei tw taiwan 台湾"],
  ["Asia/Macau", "澳门", "Macau", "澳门", "MO", "mo mfm aomen macao"],
  ["Asia/Seoul", "首尔", "Seoul", "首尔", "SEL", "sel icn shouer kr korea kst 韩国"],
  ["Asia/Tokyo", "大阪", "Osaka", "大阪", "OSA", "osa daban jp japan 日本"],
  ["Asia/Ulaanbaatar", "乌兰巴托", "Ulaanbaatar", "乌兰巴托", "ULN", "uln wulanbatuo mongolia 蒙古"],
  // Southeast Asia
  ["Asia/Bangkok", "曼谷", "Bangkok", "曼谷", "BKK", "bkk mangu th thailand 泰国"],
  ["Asia/Kuala_Lumpur", "吉隆坡", "Kuala Lumpur", "吉隆坡", "KL", "kl kul jilongpo my malaysia 马来西亚"],
  ["Asia/Jakarta", "雅加达", "Jakarta", "雅加达", "JKT", "jkt yajiada id indonesia 印度尼西亚 印尼"],
  ["Asia/Manila", "马尼拉", "Manila", "马尼拉", "MNL", "mnl manila ph philippines 菲律宾"],
  ["Asia/Ho_Chi_Minh", "胡志明市", "Ho Chi Minh City", "胡志明", "SGN", "sgn saigon huzhiming vn vietnam 越南 西贡"],
  ["Asia/Bangkok", "河内", "Hanoi", "河内", "HAN", "han henei vn vietnam 越南"],
  ["Asia/Phnom_Penh", "金边", "Phnom Penh", "金边", "PNH", "pnh jinbian cambodia 柬埔寨"],
  ["Asia/Yangon", "仰光", "Yangon", "仰光", "RGN", "rgn yangguang myanmar burma 缅甸"],
  ["Asia/Makassar", "巴厘岛", "Bali", "巴厘岛", "DPS", "dps balidao indonesia 印尼"],
  // South & Central Asia
  ["Asia/Kolkata", "孟买", "Mumbai", "孟买", "BOM", "bom mengmai in india ist 印度"],
  ["Asia/Kolkata", "新德里", "New Delhi", "新德里", "DEL", "del xindeli delhi in india ist 印度"],
  ["Asia/Kolkata", "班加罗尔", "Bengaluru", "班加罗尔", "BLR", "blr bangalore banjialuoer in india 印度"],
  ["Asia/Karachi", "卡拉奇", "Karachi", "卡拉奇", "KHI", "khi kalaqi pk pakistan 巴基斯坦"],
  ["Asia/Dhaka", "达卡", "Dhaka", "达卡", "DAC", "dac daka bd bangladesh 孟加拉"],
  ["Asia/Colombo", "科伦坡", "Colombo", "科伦坡", "CMB", "cmb kelunpo sri lanka 斯里兰卡"],
  ["Asia/Kathmandu", "加德满都", "Kathmandu", "加德满都", "KTM", "ktm jiademandu nepal 尼泊尔"],
  ["Asia/Almaty", "阿拉木图", "Almaty", "阿拉木图", "ALA", "ala alamutu kazakhstan 哈萨克斯坦"],
  ["Asia/Tashkent", "塔什干", "Tashkent", "塔什干", "TAS", "tas tashigan uzbekistan 乌兹别克斯坦"],
  // Middle East & West Asia
  ["Asia/Dubai", "迪拜", "Dubai", "迪拜", "DXB", "dxb dibai uae gst 阿联酋"],
  ["Asia/Dubai", "阿布扎比", "Abu Dhabi", "阿布扎比", "AUH", "auh abuzhabi uae 阿联酋"],
  ["Asia/Riyadh", "利雅得", "Riyadh", "利雅得", "RUH", "ruh liyade saudi arabia 沙特"],
  ["Asia/Qatar", "多哈", "Doha", "多哈", "DOH", "doh duoha qatar 卡塔尔"],
  ["Asia/Kuwait", "科威特", "Kuwait", "科威特", "KWI", "kwi keweite"],
  ["Asia/Jerusalem", "特拉维夫", "Tel Aviv", "特拉维夫", "TLV", "tlv telaweifu israel 以色列"],
  ["Asia/Jerusalem", "耶路撒冷", "Jerusalem", "耶路撒冷", "JRS", "yelusaleng israel 以色列"],
  ["Europe/Istanbul", "伊斯坦布尔", "Istanbul", "伊斯坦布尔", "IST", "ist yisitanbuer turkey turkiye 土耳其"],
  ["Asia/Tehran", "德黑兰", "Tehran", "德黑兰", "THR", "thr deheilan iran 伊朗"],
  ["Asia/Baku", "巴库", "Baku", "巴库", "GYD", "gyd baku azerbaijan 阿塞拜疆"],
  ["Asia/Tbilisi", "第比利斯", "Tbilisi", "第比利斯", "TBS", "tbs dibilisi georgia 格鲁吉亚"],
  // Europe
  ["Europe/Berlin", "柏林", "Berlin", "柏林", "BER", "ber bolin de germany cet cest 德国"],
  ["Europe/Berlin", "法兰克福", "Frankfurt", "法兰克福", "FRA", "fra falankefu de germany 德国"],
  ["Europe/Berlin", "慕尼黑", "Munich", "慕尼黑", "MUC", "muc munihei de germany 德国"],
  ["Europe/Amsterdam", "阿姆斯特丹", "Amsterdam", "阿姆斯特丹", "AMS", "ams amusitedan nl netherlands 荷兰"],
  ["Europe/Brussels", "布鲁塞尔", "Brussels", "布鲁塞尔", "BRU", "bru bulusaier be belgium 比利时"],
  ["Europe/Zurich", "苏黎世", "Zurich", "苏黎世", "ZRH", "zrh sulishi ch switzerland 瑞士"],
  ["Europe/Zurich", "日内瓦", "Geneva", "日内瓦", "GVA", "gva rineiwa ch switzerland 瑞士"],
  ["Europe/Madrid", "马德里", "Madrid", "马德里", "MAD", "mad madeli es spain 西班牙"],
  ["Europe/Madrid", "巴塞罗那", "Barcelona", "巴塞罗那", "BCN", "bcn basailuona es spain 西班牙"],
  ["Europe/Lisbon", "里斯本", "Lisbon", "里斯本", "LIS", "lis lisiben pt portugal 葡萄牙"],
  ["Europe/Dublin", "都柏林", "Dublin", "都柏林", "DUB", "dub dubolin ie ireland 爱尔兰"],
  ["Europe/Rome", "罗马", "Rome", "罗马", "ROM", "rom fco luoma it italy 意大利"],
  ["Europe/Rome", "米兰", "Milan", "米兰", "MIL", "mil mxp milan it italy 意大利"],
  ["Europe/Vienna", "维也纳", "Vienna", "维也纳", "VIE", "vie weiyena at austria 奥地利"],
  ["Europe/Prague", "布拉格", "Prague", "布拉格", "PRG", "prg bulage cz czech 捷克"],
  ["Europe/Warsaw", "华沙", "Warsaw", "华沙", "WAW", "waw huasha pl poland 波兰"],
  ["Europe/Budapest", "布达佩斯", "Budapest", "布达佩斯", "BUD", "bud budapeisi hu hungary 匈牙利"],
  ["Europe/Stockholm", "斯德哥尔摩", "Stockholm", "斯德哥尔摩", "ARN", "arn sto sidegeermo se sweden 瑞典"],
  ["Europe/Oslo", "奥斯陆", "Oslo", "奥斯陆", "OSL", "osl aosilu no norway 挪威"],
  ["Europe/Copenhagen", "哥本哈根", "Copenhagen", "哥本哈根", "CPH", "cph gebenhagen dk denmark 丹麦"],
  ["Europe/Helsinki", "赫尔辛基", "Helsinki", "赫尔辛基", "HEL", "hel heerxinji fi finland 芬兰"],
  ["Europe/Athens", "雅典", "Athens", "雅典", "ATH", "ath yadian gr greece 希腊"],
  ["Europe/Bucharest", "布加勒斯特", "Bucharest", "布加勒斯特", "OTP", "otp bujialesite ro romania 罗马尼亚"],
  ["Europe/Kyiv", "基辅", "Kyiv", "基辅", "IEV", "iev kiev jifu ua ukraine 乌克兰"],
  ["Europe/Moscow", "莫斯科", "Moscow", "莫斯科", "MOW", "mow svo mosike ru russia msk 俄罗斯"],
  ["Atlantic/Reykjavik", "雷克雅未克", "Reykjavik", "雷克雅未克", "REK", "rek leikeyaweike is iceland 冰岛"],
  // North America
  ["America/Los_Angeles", "洛杉矶", "Los Angeles", "洛杉矶", "LA", "la lax luoshanji meixi west pst pdt us usa 美西 加州"],
  ["America/Los_Angeles", "西雅图", "Seattle", "西雅图", "SEA", "sea xiyatu meixi pst pdt us usa 美西"],
  ["America/Los_Angeles", "拉斯维加斯", "Las Vegas", "拉斯维加斯", "LAS", "las lasiweijiasi us usa"],
  ["America/New_York", "波士顿", "Boston", "波士顿", "BOS", "bos boshidun meidong est edt us usa 美东"],
  ["America/New_York", "华盛顿", "Washington, D.C.", "华盛顿", "DC", "dc iad huashengdun meidong us usa 美东"],
  ["America/New_York", "迈阿密", "Miami", "迈阿密", "MIA", "mia maiami meidong us usa 美东"],
  ["America/New_York", "亚特兰大", "Atlanta", "亚特兰大", "ATL", "atl yatelanda meidong us usa"],
  ["America/Chicago", "芝加哥", "Chicago", "芝加哥", "CHI", "chi ord zhijiage central cst cdt us usa 美中"],
  ["America/Chicago", "达拉斯", "Dallas", "达拉斯", "DFW", "dfw dalasi tx texas us usa"],
  ["America/Chicago", "休斯顿", "Houston", "休斯顿", "HOU", "hou iah xiusidun tx texas us usa"],
  ["America/Chicago", "奥斯汀", "Austin", "奥斯汀", "AUS", "aus aositing tx texas us usa"],
  ["America/Denver", "丹佛", "Denver", "丹佛", "DEN", "den danfo mountain mst mdt us usa"],
  ["America/Phoenix", "凤凰城", "Phoenix", "凤凰城", "PHX", "phx fenghuangcheng arizona us usa"],
  ["America/Anchorage", "安克雷奇", "Anchorage", "安克雷奇", "ANC", "anc ankeleiqi alaska us usa 阿拉斯加"],
  ["Pacific/Honolulu", "火奴鲁鲁", "Honolulu", "火奴鲁鲁", "HNL", "hnl huonululu hawaii us usa 夏威夷"],
  ["America/Toronto", "多伦多", "Toronto", "多伦多", "YYZ", "yyz tor duolunduo ca canada 加拿大"],
  ["America/Toronto", "蒙特利尔", "Montreal", "蒙特利尔", "YUL", "yul mengtelier ca canada 加拿大"],
  ["America/Toronto", "渥太华", "Ottawa", "渥太华", "YOW", "yow wotaihua ca canada 加拿大"],
  ["America/Vancouver", "温哥华", "Vancouver", "温哥华", "YVR", "yvr wengehua ca canada 加拿大"],
  ["America/Edmonton", "卡尔加里", "Calgary", "卡尔加里", "YYC", "yyc kaerjiali ca canada 加拿大"],
  ["America/Halifax", "哈利法克斯", "Halifax", "哈利法克斯", "YHZ", "yhz halifakesi ca canada 加拿大"],
  ["America/Mexico_City", "墨西哥城", "Mexico City", "墨西哥城", "MEX", "mex moxigecheng mx mexico 墨西哥"],
  ["America/Cancun", "坎昆", "Cancun", "坎昆", "CUN", "cun kankun mx mexico 墨西哥"],
  // South America
  ["America/Sao_Paulo", "圣保罗", "Sao Paulo", "圣保罗", "GRU", "gru sao shengbaoluo br brazil 巴西"],
  ["America/Sao_Paulo", "里约热内卢", "Rio de Janeiro", "里约", "RIO", "rio gig liyue br brazil 巴西"],
  ["America/Argentina/Buenos_Aires", "布宜诺斯艾利斯", "Buenos Aires", "布宜诺斯", "EZE", "eze buyinuosiailisi ar argentina 阿根廷"],
  ["America/Santiago", "圣地亚哥", "Santiago", "圣地亚哥", "SCL", "scl shengdiyage cl chile 智利"],
  ["America/Bogota", "波哥大", "Bogota", "波哥大", "BOG", "bog bogeda co colombia 哥伦比亚"],
  ["America/Lima", "利马", "Lima", "利马", "LIM", "lim lima pe peru 秘鲁"],
  ["America/Caracas", "加拉加斯", "Caracas", "加拉加斯", "CCS", "ccs jialajiasi ve venezuela 委内瑞拉"],
  ["America/Montevideo", "蒙得维的亚", "Montevideo", "蒙得维的亚", "MVD", "mvd mengdeweideya uy uruguay 乌拉圭"],
  // Oceania
  ["Australia/Melbourne", "墨尔本", "Melbourne", "墨尔本", "MEL", "mel moerben au australia 澳大利亚 澳洲"],
  ["Australia/Brisbane", "布里斯班", "Brisbane", "布里斯班", "BNE", "bne bulisiban au australia 澳大利亚 澳洲"],
  ["Australia/Perth", "珀斯", "Perth", "珀斯", "PER", "per posi au australia 澳大利亚 澳洲"],
  ["Australia/Adelaide", "阿德莱德", "Adelaide", "阿德莱德", "ADL", "adl adelaide au australia 澳大利亚"],
  ["Pacific/Auckland", "奥克兰", "Auckland", "奥克兰", "AKL", "akl aokelan nz new zealand 新西兰"],
  ["Pacific/Fiji", "苏瓦", "Fiji", "斐济", "SUV", "suv nan feiji fiji 斐济"],
  // Africa
  ["Africa/Johannesburg", "约翰内斯堡", "Johannesburg", "约堡", "JNB", "jnb yuehanneisibao za south africa 南非"],
  ["Africa/Johannesburg", "开普敦", "Cape Town", "开普敦", "CPT", "cpt kaipudun za south africa 南非"],
  ["Africa/Cairo", "开罗", "Cairo", "开罗", "CAI", "cai kailuo eg egypt 埃及"],
  ["Africa/Nairobi", "内罗毕", "Nairobi", "内罗毕", "NBO", "nbo neiluobi ke kenya 肯尼亚"],
  ["Africa/Lagos", "拉各斯", "Lagos", "拉各斯", "LOS", "los lagesi ng nigeria 尼日利亚"],
  ["Africa/Casablanca", "卡萨布兰卡", "Casablanca", "卡萨布兰卡", "CMN", "cmn kasabulanka ma morocco 摩洛哥"],
  ["Africa/Accra", "阿克拉", "Accra", "阿克拉", "ACC", "acc akela gh ghana 加纳"],
  ["Africa/Addis_Ababa", "亚的斯亚贝巴", "Addis Ababa", "亚的斯", "ADD", "add yadisiyabeiba et ethiopia 埃塞俄比亚"],
];

let supportedZonesCache: readonly string[] | null = null;

function supportedIanaTimeZones(): readonly string[] {
  if (supportedZonesCache) return supportedZonesCache;
  try {
    const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] };
    const values = typeof intl.supportedValuesOf === "function" ? intl.supportedValuesOf("timeZone") : [];
    const list = values.includes("UTC") ? values : ["UTC", ...values];
    supportedZonesCache = list;
  } catch {
    supportedZonesCache = [...new Set(CURATED_CITIES.map(([tz]) => tz))];
  }
  return supportedZonesCache;
}

/** Extracts a readable city name from an IANA identifier (e.g. America/Argentina/Buenos_Aires -> Buenos Aires). */
export function ianaCityName(timeZone: string): string {
  const parts = timeZone.split("/");
  return (parts[parts.length - 1] ?? timeZone).replace(/_/g, " ");
}

function candidateFromTuple(tuple: CityTuple, locale: LocaleCode): TimeZoneCandidate {
  const [timeZone, zh, en, shortZh, shortEn] = tuple;
  const isZh = locale === "zh-CN";
  return {
    timeZone,
    name: isZh ? zh : en,
    defaultLabel: isZh ? shortZh : shortEn,
    secondaryName: isZh ? `${en} · ${timeZone}` : timeZone,
  };
}

/** Friendly local city label for a given IANA timeZone (curated lookup with IANA fallback). */
export function cityLabelForTimeZone(timeZone: string, locale: LocaleCode): string {
  const target = timeZone.toLowerCase();
  const match = CURATED_CITIES.find(([tz]) => tz.toLowerCase() === target);
  if (match) return locale === "zh-CN" ? match[1] : match[2];
  return ianaCityName(timeZone);
}

/** Returns curated quick-pick cities (top global hubs) when search input is empty. */
export function defaultTimeZoneSuggestions(
  locale: LocaleCode,
  excludeTimeZones: readonly string[] = [],
  limit = 8,
): TimeZoneCandidate[] {
  const excluded = new Set(excludeTimeZones.map((tz) => tz.toLowerCase()));
  const seen = new Set<string>();
  const results: TimeZoneCandidate[] = [];
  for (const tuple of CURATED_CITIES) {
    const key = tuple[0].toLowerCase();
    if (excluded.has(key) || seen.has(key)) continue;
    seen.add(key);
    results.push(candidateFromTuple(tuple, locale));
    if (results.length >= limit) break;
  }
  return results;
}

function scoreField(field: string, needle: string, exactBonus: number, prefixBonus: number, subBonus: number): number {
  const lower = field.toLowerCase();
  if (lower === needle) return exactBonus;
  if (lower.startsWith(needle)) return prefixBonus;
  if (lower.includes(needle)) return subBonus;
  return 0;
}

function scoreAliases(aliases: string, needle: string): number {
  const tokens = aliases.toLowerCase().split(/\s+/);
  let best = 0;
  for (const token of tokens) {
    if (token === needle) return 90;
    if (token.startsWith(needle)) best = Math.max(best, 70);
    else if (token.includes(needle)) best = Math.max(best, 40);
  }
  return best;
}

function normalizeOffsetNeedle(needle: string) {
  const match = /^(?:utc|gmt)?([+-])(\d{1,2})(?::(\d{2}))?$/.exec(needle);
  if (!match) return null;
  const minutes = Number(match[3] ?? 0);
  if (minutes >= 60) return null;
  const total = (Number(match[2]) * 60 + minutes) * (match[1] === "-" ? -1 : 1);
  // Keep prefix suggestions for short forms like UTC+1. UTC+01:00 and zero are exact.
  return { total, prefix: match[3] === undefined && total !== 0 ? formatUtcOffset(total) : null };
}

/**
 * Synchronous 0ms search over ~115 curated cities (Chinese/English/pinyin/abbreviations/regions)
 * plus fallback over all native Intl.supportedValuesOf('timeZone') IANA identifiers & UTC offsets.
 */
export function searchTimeZones(
  query: string,
  locale: LocaleCode,
  { now = new Date(), limit = 10 }: { now?: Date; limit?: number } = {},
): TimeZoneCandidate[] {
  const trimmed = query.trim();
  if (!trimmed) return defaultTimeZoneSuggestions(locale, [], limit);
  const needle = trimmed.toLowerCase();
  const offsetNeedle = normalizeOffsetNeedle(needle);

  const scored: { score: number; candidate: TimeZoneCandidate }[] = [];
  const bestByZone = new Map<string, { score: number; candidate: TimeZoneCandidate }>();

  const consider = (score: number, candidate: TimeZoneCandidate) => {
    if (score <= 0) return;
    const key = candidate.timeZone.toLowerCase();
    const previous = bestByZone.get(key);
    if (!previous || score > previous.score) {
      bestByZone.set(key, { score, candidate });
    }
  };

  for (const tuple of CURATED_CITIES) {
    const [timeZone, zh, en, shortZh, shortEn, aliases] = tuple;
    let score = Math.max(
      scoreField(zh, needle, 120, 95, 65),
      scoreField(en, needle, 120, 95, 65),
      scoreField(shortZh, needle, 115, 90, 55),
      scoreField(shortEn, needle, 115, 90, 55),
      scoreField(timeZone, needle, 100, 75, 50),
      scoreAliases(aliases, needle),
    );
    if (offsetNeedle) {
      const offset = getUtcOffsetMinutes(now, timeZone);
      if (offset === offsetNeedle.total) score = Math.max(score, 85);
      else if (offsetNeedle.prefix && formatUtcOffset(offset).startsWith(offsetNeedle.prefix)) score = Math.max(score, 60);
    }
    if (score > 0) consider(score, candidateFromTuple(tuple, locale));
  }

  // Fallback across all standard IANA zones supported by WebView2 / V8.
  for (const timeZone of supportedIanaTimeZones()) {
    const key = timeZone.toLowerCase();
    if (bestByZone.has(key)) continue;
    const city = ianaCityName(timeZone);
    let score = Math.max(
      scoreField(city, needle, 95, 70, 45),
      scoreField(timeZone, needle, 90, 65, 38),
      scoreField(timeZone.replace(/_/g, " "), needle, 90, 65, 38),
    );
    if (offsetNeedle && isValidTimeZone(timeZone)) {
      const offset = getUtcOffsetMinutes(now, timeZone);
      if (offset === offsetNeedle.total) score = Math.max(score, 75);
      else if (offsetNeedle.prefix && formatUtcOffset(offset).startsWith(offsetNeedle.prefix)) score = Math.max(score, 50);
    }
    if (score > 0) {
      consider(score, {
        timeZone,
        name: city,
        defaultLabel: [...city].slice(0, 12).join("").trim() || timeZone.slice(0, 12),
        secondaryName: timeZone,
      });
    }
  }

  for (const entry of bestByZone.values()) scored.push(entry);
  scored.sort((a, b) => b.score - a.score || a.candidate.name.localeCompare(b.candidate.name));
  return scored.slice(0, limit).map((entry) => entry.candidate);
}

export const CURATED_TIME_ZONES_FOR_TEST = CURATED_CITIES;
