use serde::Deserialize;

use super::net::{client, response};
use super::{aliases, china, coordinates, distance_km, WeatherCity};

#[derive(Deserialize)]
struct Geocoding {
    #[serde(default)]
    results: Vec<City>,
}
#[derive(Deserialize)]
struct City {
    name: String,
    latitude: f64,
    longitude: f64,
    #[serde(default)]
    feature_code: Option<String>,
    #[serde(default)]
    population: Option<u64>,
    admin1: Option<String>,
    admin2: Option<String>,
    admin3: Option<String>,
    admin4: Option<String>,
    country: Option<String>,
}
struct RankedCity {
    city: WeatherCity,
    name_key: String,
    feature_rank: u8,
    population: u64,
}

pub(super) fn clean_name(value: Option<&str>, language: &str) -> Option<String> {
    let value = value?.trim();
    if value.is_empty() {
        return None;
    }
    let mut variants = value
        .split(" or ")
        .map(str::trim)
        .filter(|part| !part.is_empty());
    let first = variants.next()?;
    let selected = if language == "zh" {
        crate::win32::chinese::to_simplified(first).unwrap_or_else(|| first.to_string())
    } else {
        first.to_string()
    };
    (!selected.is_empty()).then_some(selected)
}

pub(super) fn name_key(value: &str) -> String {
    value
        .chars()
        .filter(|character| !character.is_whitespace() && !matches!(character, '·' | ',' | '，'))
        .flat_map(char::to_lowercase)
        .collect()
}

fn place_key(value: &str) -> String {
    let mut key = name_key(value);
    for suffix in ["自治区", "自治州", "地区", "省", "市", "州", "县", "区"] {
        if key.ends_with(suffix) && key.len() > suffix.len() {
            key.truncate(key.len() - suffix.len());
            break;
        }
    }
    key
}

fn feature_rank(feature_code: Option<&str>) -> u8 {
    let code = feature_code.unwrap_or_default();
    if code == "PPLC" {
        return 100;
    }
    if let Some(level) = code.strip_prefix("PPLA").and_then(|suffix| {
        if suffix.is_empty() {
            Some(0)
        } else {
            suffix.parse::<u8>().ok()
        }
    }) {
        return if level == 0 {
            90
        } else {
            96_u8.saturating_sub(level).max(90)
        };
    }
    if code.starts_with("PPL") {
        return 50;
    }
    0
}

fn nearby(first: &RankedCity, second: &RankedCity) -> bool {
    if first.name_key != second.name_key {
        return false;
    }
    distance_km(
        first.city.latitude,
        first.city.longitude,
        second.city.latitude,
        second.city.longitude,
    ) <= 25.0
}

fn display_name(city: &City, language: &str) -> Option<(String, String)> {
    let city_name = clean_name(Some(&city.name), language)?;
    let key = name_key(&city_name);
    let mut parts = vec![city_name];
    let add = |parts: &mut Vec<String>, value: Option<&str>| {
        let Some(value) = clean_name(value, language) else {
            return false;
        };
        let value_key = place_key(&value);
        if !value_key.is_empty() && !parts.iter().any(|part| place_key(part) == value_key) {
            parts.push(value);
            true
        } else {
            false
        }
    };
    for admin in [
        city.admin1.as_deref(),
        city.admin2.as_deref(),
        city.admin3.as_deref(),
        city.admin4.as_deref(),
    ] {
        if add(&mut parts, admin) {
            break;
        }
    }
    if let Some(country) = clean_name(city.country.as_deref(), language) {
        let country_key = name_key(&country);
        if !parts.iter().any(|part| name_key(part) == country_key) {
            parts.push(country);
        }
    }
    Some((parts.join(" · "), key))
}

fn cities(data: &[u8], query: &str, language: &str) -> Result<Vec<WeatherCity>, String> {
    let result: Geocoding =
        serde_json::from_slice(data).map_err(|error| format!("Invalid city result: {error}"))?;
    let query_key = clean_name(Some(query), language)
        .map(|value| name_key(&value))
        .unwrap_or_else(|| name_key(query));
    let mut ranked = result
        .results
        .into_iter()
        .filter_map(|city| {
            coordinates(city.latitude, city.longitude).ok()?;
            let rank = feature_rank(city.feature_code.as_deref());
            if rank == 0 {
                return None;
            }
            let (name, display_key) = display_name(&city, language)?;
            let raw_name_key = clean_name(Some(&city.name), language)
                .map(|value| name_key(&value))
                .unwrap_or_else(|| name_key(&city.name));
            // 拼音 / 英文查询由接口按别名匹配，返回的中文名里不含查询串，不能按名称过滤。
            if !query_key.is_empty()
                && !query_key.is_ascii()
                && !raw_name_key.contains(&query_key)
                && !query_key.contains(&raw_name_key)
            {
                return None;
            }
            Some(RankedCity {
                city: WeatherCity {
                    name,
                    latitude: city.latitude,
                    longitude: city.longitude,
                },
                name_key: display_key,
                feature_rank: rank,
                population: city.population.unwrap_or(0),
            })
        })
        .collect::<Vec<_>>();
    let max_population = ranked.iter().map(|city| city.population).max().unwrap_or(0);
    let has_administrative_city = ranked.iter().any(|city| city.feature_rank >= 90);
    ranked.retain(|city| {
        city.feature_rank >= 90
            || !has_administrative_city
            || city.population >= max_population.saturating_div(50)
    });
    ranked.sort_by(|first, second| {
        let exact = |candidate: &RankedCity| candidate.name_key == query_key;
        exact(second)
            .cmp(&exact(first))
            .then_with(|| second.feature_rank.cmp(&first.feature_rank))
            .then_with(|| second.population.cmp(&first.population))
            .then_with(|| first.city.name.cmp(&second.city.name))
    });
    let mut unique = Vec::with_capacity(ranked.len());
    for city in ranked {
        if unique.iter().any(|existing| nearby(existing, &city)) {
            continue;
        }
        unique.push(city);
        if unique.len() == 8 {
            break;
        }
    }
    Ok(unique.into_iter().map(|city| city.city).collect())
}
pub(super) async fn find(name: &str, language: &str) -> Result<Vec<WeatherCity>, String> {
    if !(2..=100).contains(&name.chars().count()) {
        return Err("Enter a city name (2–100 characters).".into());
    }
    let expanded = aliases::expand(name);
    let (mut offline, confident) = china::search(name, &expanded);
    if confident {
        return Ok(offline);
    }
    match online(&expanded, language).await {
        Ok(online) => {
            for city in online {
                if offline.len() == 8 {
                    break;
                }
                if !offline.iter().any(|known| same_city(known, &city)) {
                    offline.push(city);
                }
            }
        }
        Err(error) if offline.is_empty() => return Err(error),
        Err(_) => {}
    }
    Ok(offline)
}

fn same_city(first: &WeatherCity, second: &WeatherCity) -> bool {
    let key = |city: &WeatherCity| place_key(city.name.split('·').next().unwrap_or(&city.name));
    key(first) == key(second)
        && distance_km(
            first.latitude,
            first.longitude,
            second.latitude,
            second.longitude,
        ) <= 25.0
}

async fn online(name: &str, language: &str) -> Result<Vec<WeatherCity>, String> {
    let mut url = reqwest::Url::parse("https://geocoding-api.open-meteo.com/v1/search")
        .map_err(|error| error.to_string())?;
    url.query_pairs_mut().extend_pairs([
        ("name", name),
        ("language", language),
        ("count", "30"),
        ("format", "json"),
    ]);
    let data = response(client()?.get(url)).await?;
    cities(&data, name, language)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "live Open-Meteo request for Windows smoke testing"]
    async fn live_search_and_reverse() {
        use std::time::Instant;
        for query in ["昆山", "南山", "北京朝阳", "sz", "New York"] {
            let start = Instant::now();
            let results = find(query, "en").await;
            eprintln!(
                "{query}: {:.2} ms, {results:?}",
                start.elapsed().as_secs_f64() * 1000.0
            );
            assert!(!results.unwrap().is_empty());
        }
        for (lat, lon) in [(39.921, 116.437), (22.536, 113.926), (31.388, 120.977)] {
            let start = Instant::now();
            let result = super::super::reverse::find(lat, lon, "zh").await;
            eprintln!(
                "{lat}/{lon}: {:.2} ms, {result:?}",
                start.elapsed().as_secs_f64() * 1000.0
            );
            assert_eq!((result.latitude, result.longitude), (lat, lon));
        }
    }

    #[test]
    fn parses_cities_and_empty_results() {
        assert!(cities(b"{}", "Beijing", "en").unwrap().is_empty());
        let list = cities(r#"{"results":[{"name":"Beijing","latitude":39.9,"longitude":116.4,"feature_code":"PPLC","population":18960744,"admin1":"Beijing","admin2":"Beijing","country":"China"},{"name":"invalid","latitude":999,"longitude":0}]}"#.as_bytes(), "Beijing", "en").unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "Beijing · China");
        assert!(cities(b"not json", "Beijing", "en").is_err());
    }
    #[test]
    fn pinyin_query_keeps_chinese_named_results() {
        let data = r#"{"results":[{"name":"北京","latitude":39.9,"longitude":116.4,"feature_code":"PPLC","population":18960744,"admin1":"北京","country":"中国"}]}"#;
        let list = cities(data.as_bytes(), "beijing", "zh").unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].name.starts_with("北京"));
    }
    #[test]
    fn same_name_places_stay_distinguishable() {
        let data = r#"{"results":[
            {"name":"朝阳","latitude":39.92,"longitude":116.44,"feature_code":"PPLA2","population":3500000,"admin1":"北京","country":"中国"},
            {"name":"朝阳","latitude":41.57,"longitude":120.45,"feature_code":"PPLA2","population":3000000,"admin1":"辽宁","country":"中国"}
        ]}"#;
        let list = cities(data.as_bytes(), "朝阳", "zh").unwrap();
        assert_eq!(list.len(), 2);
        assert_ne!(list[0].name, list[1].name);
    }
    #[test]
    fn ranks_and_filters_real_shenzhen_duplicates() {
        let list = cities(r#"{"results":[
            {"name":"深圳","latitude":22.54554,"longitude":114.0683,"feature_code":"PPLA2","population":17494398,"admin1":"广东","admin2":"深圳","country":"中国"},
            {"name":"深圳","latitude":24.95694,"longitude":121.01222,"feature_code":"PPL","population":6700,"admin1":"臺灣省 or 台灣省","admin2":"桃園市","country":"台湾"},
            {"name":"深圳","latitude":24.79594,"longitude":118.43899,"feature_code":"PPL","admin1":"福建省","admin2":"泉州市","country":"中国"},
            {"name":"深圳","latitude":22.54560,"longitude":114.06835,"feature_code":"PPLA2","population":1000,"admin1":"广东","country":"中国"},
            {"name":"深圳宝安国际机场","latitude":22.63926,"longitude":113.81066,"feature_code":"AIRP","population":0,"admin1":"广东","country":"中国"}
        ]}"#.as_bytes(), "深圳", "zh").unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "深圳 · 广东 · 中国");
    }
    #[test]
    fn keeps_small_place_results_when_no_city_level_match_exists() {
        let list = cities(r#"{"results":[
            {"name":"Littleville","latitude":10.0,"longitude":10.0,"feature_code":"PPL","population":1200,"country":"Example"},
            {"name":"Littleville","latitude":20.0,"longitude":20.0,"feature_code":"PPL","population":0,"country":"Example"}
        ]}"#.as_bytes(), "Littleville", "en").unwrap();
        assert_eq!(list.len(), 2);
    }
    #[test]
    fn cleans_variant_names_and_deduplicates_admin_parts() {
        let list = cities(r#"{"results":[{"name":"北京","latitude":39.9,"longitude":116.4,"feature_code":"PPLC","population":100,"admin1":"北京市","admin2":"北京市","country":"中国"}]}"#.as_bytes(), "北京", "zh").unwrap();
        assert_eq!(list[0].name, "北京 · 中国");
        let list = cities(r#"{"results":[{"name":"深圳","latitude":24.95694,"longitude":121.01222,"feature_code":"PPL","population":6700,"admin1":"臺灣省 or 台灣省","country":"台湾"}]}"#.as_bytes(), "深圳", "zh").unwrap();
        assert_eq!(list[0].name, "深圳 · 台湾省 · 台湾");
        let list = cities(r#"{"results":[{"name":"臺北","latitude":25.03,"longitude":121.56,"feature_code":"PPLC","population":2500000,"admin1":"臺北市","country":"臺灣"}]}"#.as_bytes(), "台北", "zh").unwrap();
        assert_eq!(list[0].name, "台北 · 台湾");
    }
    #[test]
    fn ranks_all_administrative_city_levels_above_generic_places() {
        assert!(feature_rank(Some("PPLA1")) > feature_rank(Some("PPLA6")));
        assert!(feature_rank(Some("PPLA6")) > feature_rank(Some("PPL")));
        assert_eq!(feature_rank(Some("PPLA")), 90);
    }
}
