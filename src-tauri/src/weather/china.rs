use std::{cmp::Reverse, sync::OnceLock};

use super::{distance_km, WeatherCity};

// AreaCity-JsSpider-StatsGov 2025.251231.260403 (MIT). Representative points converted
// from GCJ-02 to WGS-84 at generation time. See docs/third-party-licenses.md.
const DATA: &str = include_str!("china_cities.tsv");
const CITY_RADIUS_KM: f64 = 50.0;

struct Division {
    code: &'static str,
    parent: &'static str,
    official: &'static str,
    short: &'static str,
    pinyin: &'static str,
    initials: &'static str,
    latitude: f64,
    longitude: f64,
}

impl Division {
    fn parse(row: &'static str) -> Option<Self> {
        let mut fields = row.split('\t');
        let (code, parent, official, short) = (
            fields.next()?,
            fields.next()?,
            fields.next()?,
            fields.next()?,
        );
        let (pinyin, initials, latitude, longitude) = (
            fields.next()?,
            fields.next()?,
            fields.next()?,
            fields.next()?,
        );
        Some(Self {
            code,
            parent,
            official,
            short,
            pinyin,
            initials,
            latitude: latitude.parse().ok()?,
            longitude: longitude.parse().ok()?,
        })
    }

    fn names(&self) -> [&str; 4] {
        [self.official, self.short, self.pinyin, self.initials]
    }

    fn is_municipality(&self) -> bool {
        matches!(self.code, "110000" | "120000" | "310000" | "500000")
    }

    fn level(&self) -> u8 {
        if self.is_municipality() || (!self.parent.is_empty() && self.code.ends_with("00")) {
            2
        } else if self.parent.is_empty() {
            0
        } else {
            1
        }
    }

    fn location(&self, latitude: f64, longitude: f64) -> WeatherCity {
        let mut parts = vec![self.official];
        if let Some(parent) = by_code(self.parent) {
            parts.push(parent.official);
            if let Some(province) = by_code(parent.parent) {
                parts.push(province.official);
            }
        }
        WeatherCity {
            name: parts.join(" · "),
            latitude,
            longitude,
        }
    }

    fn representative_location(&self) -> WeatherCity {
        self.location(self.latitude, self.longitude)
    }
}

fn divisions() -> &'static [Division] {
    static INDEX: OnceLock<Vec<Division>> = OnceLock::new();
    INDEX.get_or_init(|| DATA.lines().filter_map(Division::parse).collect())
}

fn by_code(code: &str) -> Option<&'static Division> {
    let rows = divisions();
    rows.binary_search_by_key(&code, |row| row.code)
        .ok()
        .map(|index| &rows[index])
}

fn matches_name(row: &Division, name: &str) -> bool {
    row.official == name || row.short == name
}

fn province_code(row: &Division) -> &str {
    &row.code[..2]
}

pub(super) fn from_ip(
    province: &str,
    city: &str,
    city_code: &str,
    district_code: &str,
) -> Option<WeatherCity> {
    let province = divisions()
        .iter()
        .find(|row| row.parent.is_empty() && matches_name(row, province.trim()))?;
    let city = by_code(city_code.trim())
        .filter(|row| row.level() > 0 && province_code(row) == province_code(province))
        .or_else(|| {
            divisions().iter().find(|row| {
                row.level() > 0
                    && province_code(row) == province_code(province)
                    && matches_name(row, city.trim())
            })
        })
        .or_else(|| province.is_municipality().then_some(province))?;
    let district = by_code(district_code.trim()).filter(|row| row.parent == city.code);
    Some(district.unwrap_or(city).representative_location())
}

pub(super) fn reverse(latitude: f64, longitude: f64) -> Option<WeatherCity> {
    // Reject clearly out-of-range coordinates without even initializing the table.
    if !(3.0..=56.0).contains(&latitude) || !(72.0..=137.0).contains(&longitude) {
        return None;
    }
    divisions()
        .iter()
        .filter(|row| row.level() != 0)
        .map(|row| {
            (
                distance_km(latitude, longitude, row.latitude, row.longitude),
                row,
            )
        })
        .filter(|(distance, _)| *distance <= CITY_RADIUS_KM)
        .min_by(|(a, _), (b, _)| a.total_cmp(b))
        .map(|(_, row)| row.location(latitude, longitude))
}

fn search_key(value: &str) -> String {
    value
        .chars()
        .filter(|ch| !ch.is_whitespace() && !matches!(ch, '\'' | '’' | '-' | '·' | '，' | ','))
        .flat_map(char::to_lowercase)
        .collect()
}

fn matches_parents(prefix: &str, row: &Division) -> bool {
    by_code(row.parent).is_some_and(|parent| {
        let names = parent.names();
        names.contains(&prefix)
            || by_code(parent.parent).is_some_and(|province| {
                province.names().iter().any(|name| {
                    prefix
                        .strip_prefix(name)
                        .is_some_and(|tail| tail.is_empty() || names.contains(&tail))
                })
            })
    })
}

fn match_quality(query: &str, known_alias: Option<&str>, row: &Division) -> u8 {
    if known_alias == Some(row.pinyin) {
        return 4;
    }
    if row.names().iter().any(|name| {
        query
            .strip_suffix(name)
            .is_some_and(|prefix| prefix.is_empty() || matches_parents(prefix, row))
    }) {
        return 3;
    }
    if row.official.starts_with(query)
        || row.short.starts_with(query)
        || (query.len() >= 3 && row.pinyin.starts_with(query))
    {
        return 1;
    }
    0
}

pub(super) fn search(query: &str, expanded: &str) -> (Vec<WeatherCity>, bool) {
    let query = search_key(query);
    if query.chars().count() < 2 {
        return (Vec::new(), false);
    }
    let expanded = search_key(expanded);
    let known_alias = (expanded != query).then_some(expanded.as_str());
    let mut matches: Vec<_> = divisions()
        .iter()
        .filter_map(|row| {
            let quality = match_quality(&query, known_alias, row);
            (quality > 0).then_some((quality, row.level(), row))
        })
        .collect();
    matches.sort_by_key(|&(quality, level, _)| Reverse((quality, level)));
    let confident = matches.first().is_some_and(|(quality, _, _)| *quality >= 3);
    (
        matches
            .into_iter()
            .take(8)
            .map(|(_, _, row)| row.representative_location())
            .collect(),
        confident,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn data_is_complete_sorted_and_has_valid_parents() {
        let list = divisions();
        assert!((3000..3400).contains(&list.len()));
        assert!((150_000..300_000).contains(&DATA.len()));
        assert_eq!(DATA.lines().count(), list.len());
        assert!(list.windows(2).all(|pair| pair[0].code < pair[1].code));
        assert!(list.iter().all(|row| !row.pinyin.is_empty()
            && !row.initials.is_empty()
            && (row.parent.is_empty() || by_code(row.parent).is_some())
            && super::super::coordinates(row.latitude, row.longitude).is_ok()));
    }

    #[test]
    fn searches_chinese_pinyin_initials_and_parents() {
        for (query, expected) in [
            ("昆山", "昆山市"),
            ("江苏昆山", "昆山市"),
            ("江苏省苏州市昆山市", "昆山市"),
            ("kunshan", "昆山市"),
            ("ks", "昆山市"),
            ("南山", "南山区 · 深圳市"),
            ("ns", "南山区 · 深圳市"),
            ("nanshan", "南山区 · 深圳市"),
            ("深圳南山", "南山区 · 深圳市"),
            ("广东深圳", "深圳市"),
            ("北京朝阳", "朝阳区 · 北京市"),
            ("bj", "北京市"),
        ] {
            let (results, confident) = search(query, &super::super::aliases::expand(query));
            assert!(
                confident && results.iter().any(|item| item.name.starts_with(expected)),
                "{query}"
            );
        }
        assert!(search("sz", "shenzhen").0[0].name.starts_with("深圳市"));
        assert!(search("New York", "New York").0.is_empty());
        assert!(search("朝阳", "朝阳").0[0].name.starts_with("朝阳市"));
    }

    #[test]
    fn reverse_keeps_the_original_coordinates_and_honors_the_radius() {
        let beijing = reverse(39.921, 116.437).unwrap();
        assert_eq!(beijing.name, "朝阳区 · 北京市");
        assert_eq!((beijing.latitude, beijing.longitude), (39.921, 116.437));
        assert!(reverse(38.0, 123.0).is_none());
        assert!(reverse(40.7128, -74.0060).is_none());
    }
}
