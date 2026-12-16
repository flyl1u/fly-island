mod aliases;
mod china;
mod diagnostics;
mod forecast;
mod ip;
mod locate;
mod net;
mod reverse;
mod search;

pub use forecast::WeatherForecast;

use net::{client, response};
use serde::{Deserialize, Serialize};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::AppHandle;

#[derive(Serialize)]
#[cfg_attr(test, derive(Debug))]
#[serde(rename_all = "camelCase")]
pub struct WeatherCity {
    name: String,
    latitude: f64,
    longitude: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CurrentWeather {
    temperature: f64,
    code: u8,
    observed_at: u64,
    fetched_at: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocatedWeather {
    location: WeatherCity,
    source: String,
}

#[derive(Deserialize)]
struct Forecast {
    current: Observation,
}
#[derive(Deserialize)]
struct Observation {
    temperature_2m: f64,
    weather_code: u8,
    time: u64,
}

pub(super) fn coordinates(latitude: f64, longitude: f64) -> Result<(), String> {
    if latitude.is_finite()
        && longitude.is_finite()
        && latitude.abs() <= 90.0
        && longitude.abs() <= 180.0
    {
        Ok(())
    } else {
        Err("Invalid weather coordinates.".into())
    }
}
fn distance_km(lat_a: f64, lon_a: f64, lat_b: f64, lon_b: f64) -> f64 {
    let latitude = (lat_b - lat_a).to_radians() / 2.0;
    let longitude = (lon_b - lon_a).to_radians() / 2.0;
    let haversine = latitude.sin().powi(2)
        + lat_a.to_radians().cos() * lat_b.to_radians().cos() * longitude.sin().powi(2);
    2.0 * 6371.0 * haversine.clamp(0.0, 1.0).sqrt().asin()
}

fn reading(data: &[u8], fetched_at: u64) -> Result<CurrentWeather, String> {
    let result: Forecast =
        serde_json::from_slice(data).map_err(|error| format!("Invalid weather result: {error}"))?;
    let current = result.current;
    let observed_at = current
        .time
        .checked_mul(1000)
        .ok_or("Invalid weather time.")?;
    if !current.temperature_2m.is_finite()
        || current.temperature_2m.abs() > 150.0
        || observed_at == 0
    {
        return Err("Invalid weather observation.".into());
    }
    Ok(CurrentWeather {
        temperature: current.temperature_2m,
        code: current.weather_code,
        observed_at,
        fetched_at,
    })
}

#[tauri::command]
pub async fn search_weather_cities(
    name: String,
    language: String,
) -> Result<Vec<WeatherCity>, String> {
    let name = name.trim();
    let language = if language == "zh" { "zh" } else { "en" };
    let start = Instant::now();
    let result = search::find(name, language).await;
    diagnostics::search(start, name.chars().count(), language, &result);
    result
}

#[tauri::command]
pub async fn locate_weather(
    app: AppHandle,
    language: String,
    silent: Option<bool>,
) -> Result<LocatedWeather, String> {
    let start = Instant::now();
    let result = locate::find(&app, &language, silent.unwrap_or(false), start).await;
    diagnostics::locate(start, &result);
    result
}

#[tauri::command]
pub async fn get_current_weather(latitude: f64, longitude: f64) -> Result<CurrentWeather, String> {
    let start = std::time::Instant::now();
    let result = current_weather(latitude, longitude).await;
    diagnostics::forecast(start, latitude, longitude, &result);
    result
}

async fn current_weather(latitude: f64, longitude: f64) -> Result<CurrentWeather, String> {
    coordinates(latitude, longitude)?;
    let mut url = reqwest::Url::parse("https://api.open-meteo.com/v1/forecast")
        .map_err(|error| error.to_string())?;
    url.query_pairs_mut().extend_pairs([
        ("latitude", latitude.to_string()),
        ("longitude", longitude.to_string()),
        ("current", "temperature_2m,weather_code".into()),
        ("temperature_unit", "celsius".into()),
        ("timeformat", "unixtime".into()),
    ]);
    let data = response(client()?.get(url)).await?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_millis() as u64;
    reading(&data, now)
}

#[tauri::command]
pub async fn get_weather_forecast(
    latitude: f64,
    longitude: f64,
) -> Result<WeatherForecast, String> {
    let start = std::time::Instant::now();
    let result = forecast::fetch(latitude, longitude).await;
    diagnostics::outlook(start, latitude, longitude, &result);
    result
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)* crate::weather::search_weather_cities, crate::weather::locate_weather, crate::weather::get_current_weather, crate::weather::get_weather_forecast,] $($rest)*)
    };
}
pub(crate) use tauri_commands;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_coordinates() {
        assert!(coordinates(90.0, -180.0).is_ok());
        for (lat, lon) in [
            (91.0, 0.0),
            (0.0, 181.0),
            (f64::NAN, 0.0),
            (0.0, f64::INFINITY),
        ] {
            assert!(coordinates(lat, lon).is_err());
        }
    }
    #[test]
    fn observation_uses_service_time_in_milliseconds() {
        let current = reading(
            br#"{"current":{"temperature_2m":-2.5,"weather_code":71,"time":1795089600}}"#,
            1795089700000,
        )
        .unwrap();
        assert_eq!(current.temperature, -2.5);
        assert_eq!(current.code, 71);
        assert_eq!(current.observed_at, 1795089600000);
        assert_eq!(current.fetched_at, 1795089700000);
        assert!(reading(
            br#"{"current":{"temperature_2m":999,"weather_code":0,"time":1}}"#,
            1
        )
        .is_err());
        assert!(reading(br#"{"current":{"weather_code":0,"time":1}}"#, 1).is_err());
    }
}
