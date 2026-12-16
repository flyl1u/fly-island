use std::{
    sync::Mutex,
    time::{Duration, Instant},
};

use reqwest::{Client, Url};
use serde::Deserialize;

use super::{
    china,
    net::{client, response},
    search::{clean_name, name_key},
    WeatherCity,
};

pub(super) fn language_tag(language: &str) -> &str {
    match language {
        "zh" | "zh-CN" => "zh-CN",
        "ja" | "ko" | "es" => language,
        _ => "en",
    }
}

pub(super) fn named_location<const N: usize>(
    labels: [Option<&str>; N],
    latitude: f64,
    longitude: f64,
    language: &str,
) -> Option<WeatherCity> {
    let language = if language_tag(language) == "zh-CN" {
        "zh"
    } else {
        language
    };
    let mut parts = Vec::with_capacity(N);
    for label in labels {
        if let Some(label) = clean_name(label, language) {
            if !parts
                .iter()
                .any(|known: &String| name_key(known) == name_key(&label))
            {
                parts.push(label);
            }
        }
    }
    (!parts.is_empty()).then(|| WeatherCity {
        name: parts.join(" · "),
        latitude,
        longitude,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BigDataCloud {
    city: Option<String>,
    locality: Option<String>,
    principal_subdivision: Option<String>,
    country_name: Option<String>,
}

async fn big_data_cloud(http: &Client, lat: f64, lon: f64, language: &str) -> Option<WeatherCity> {
    let language = language_tag(language);
    let mut url = Url::parse("https://api.bigdatacloud.net/data/reverse-geocode-client").ok()?;
    url.query_pairs_mut().extend_pairs([
        ("latitude", &lat.to_string()),
        ("longitude", &lon.to_string()),
        (
            "localityLanguage",
            &language.split('-').next().unwrap_or(language).to_string(),
        ),
    ]);
    let data = response(http.get(url).timeout(Duration::from_secs(4)))
        .await
        .ok()?;
    let info: BigDataCloud = serde_json::from_slice(&data).ok()?;
    let city = [info.city.as_deref(), info.locality.as_deref()]
        .into_iter()
        .flatten()
        .find(|name| !name.trim().is_empty())?;
    named_location(
        [
            Some(city),
            info.principal_subdivision.as_deref(),
            info.country_name.as_deref(),
        ],
        lat,
        lon,
        language,
    )
}

#[derive(Deserialize)]
struct Nominatim {
    address: NominatimAddress,
}

#[derive(Deserialize)]
struct NominatimAddress {
    city: Option<String>,
    town: Option<String>,
    village: Option<String>,
    municipality: Option<String>,
    county: Option<String>,
    region: Option<String>,
    state: Option<String>,
    country: Option<String>,
}

async fn nominatim(http: &Client, lat: f64, lon: f64, language: &str) -> Option<WeatherCity> {
    // The public Nominatim instance permits at most one request per second.
    static LAST_ATTEMPT: Mutex<Option<Instant>> = Mutex::new(None);
    {
        let mut last = LAST_ATTEMPT.lock().ok()?;
        if last.is_some_and(|last| last.elapsed() < Duration::from_secs(1)) {
            return None;
        }
        *last = Some(Instant::now());
    }
    let mut url = Url::parse("https://nominatim.openstreetmap.org/reverse").ok()?;
    url.query_pairs_mut().extend_pairs([
        ("lat", lat.to_string()),
        ("lon", lon.to_string()),
        ("format", "jsonv2".into()),
        ("zoom", "10".into()),
        ("accept-language", language_tag(language).into()),
    ]);
    let data = response(http.get(url).timeout(Duration::from_secs(3)))
        .await
        .ok()?;
    let Nominatim { address } = serde_json::from_slice(&data).ok()?;
    let city = [
        address.city,
        address.town,
        address.village,
        address.municipality,
        address.county,
        address.region,
    ]
    .into_iter()
    .flatten()
    .find(|name| !name.trim().is_empty())?;
    named_location(
        [
            Some(&city),
            address.state.as_deref(),
            address.country.as_deref(),
        ],
        lat,
        lon,
        language,
    )
}

pub(super) async fn find(latitude: f64, longitude: f64, language: &str) -> WeatherCity {
    if let Some(city) = china::reverse(latitude, longitude) {
        return city;
    }
    if let Ok(http) = client() {
        if let Some(city) = big_data_cloud(&http, latitude, longitude, language).await {
            return city;
        }
        if let Some(city) = nominatim(&http, latitude, longitude, language).await {
            return city;
        }
    }
    // A naming service outage shouldn't discard an otherwise valid Windows position.
    let name = match language_tag(language) {
        "zh-CN" => "当前位置",
        "es" => "Ubicación actual",
        "ja" => "現在地",
        "ko" => "현재 위치",
        _ => "Current location",
    };
    WeatherCity {
        name: name.into(),
        latitude,
        longitude,
    }
}
