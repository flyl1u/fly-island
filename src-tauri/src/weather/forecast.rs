//! The 15-day outlook behind the island's weather page: the reading now, the next two days
//! hour by hour (so rain can be announced before it starts) and one line per day.
//! Times stay in the city's own time zone, as Open-Meteo returns them, so a day starts when
//! it starts there rather than in the computer's zone.

use reqwest::Url;
use serde::{Deserialize, Serialize};

use super::{client, coordinates, response};

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WeatherNow {
    temperature: f64,
    feels_like: f64,
    humidity: u8,
    wind_speed: f64,
    code: u8,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ForecastHour {
    /// `2026-12-05T14:00`, in the city's time zone.
    time: String,
    probability: u8,
    precipitation: f64,
    code: u8,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ForecastDay {
    /// `2026-12-05`, in the city's time zone.
    date: String,
    code: u8,
    max: f64,
    min: f64,
    feels_max: f64,
    feels_min: f64,
    precipitation_probability: u8,
    precipitation_sum: f64,
    wind_max: f64,
    uv_max: f64,
    /// Local time, or empty where the sun does not rise or set that day.
    sunrise: String,
    sunset: String,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WeatherForecast {
    utc_offset_seconds: i32,
    current: WeatherNow,
    hourly: Vec<ForecastHour>,
    daily: Vec<ForecastDay>,
}

#[derive(Deserialize)]
struct Raw {
    utc_offset_seconds: i32,
    current: RawNow,
    hourly: RawHourly,
    daily: RawDaily,
}

#[derive(Deserialize)]
struct RawNow {
    temperature_2m: Option<f64>,
    apparent_temperature: Option<f64>,
    relative_humidity_2m: Option<f64>,
    wind_speed_10m: Option<f64>,
    weather_code: Option<i64>,
}

#[derive(Deserialize)]
struct RawHourly {
    #[serde(default)]
    time: Vec<String>,
    #[serde(default)]
    precipitation_probability: Vec<Option<i64>>,
    #[serde(default)]
    precipitation: Vec<Option<f64>>,
    #[serde(default)]
    weather_code: Vec<Option<i64>>,
}

#[derive(Deserialize)]
struct RawDaily {
    #[serde(default)]
    time: Vec<String>,
    #[serde(default)]
    weather_code: Vec<Option<i64>>,
    #[serde(default)]
    temperature_2m_max: Vec<Option<f64>>,
    #[serde(default)]
    temperature_2m_min: Vec<Option<f64>>,
    #[serde(default)]
    apparent_temperature_max: Vec<Option<f64>>,
    #[serde(default)]
    apparent_temperature_min: Vec<Option<f64>>,
    #[serde(default)]
    precipitation_probability_max: Vec<Option<i64>>,
    #[serde(default)]
    precipitation_sum: Vec<Option<f64>>,
    #[serde(default)]
    wind_speed_10m_max: Vec<Option<f64>>,
    #[serde(default)]
    uv_index_max: Vec<Option<f64>>,
    #[serde(default)]
    sunrise: Vec<Option<String>>,
    #[serde(default)]
    sunset: Vec<Option<String>>,
}

fn number(value: Option<f64>, name: &str, limit: f64) -> Result<f64, String> {
    let value = value.ok_or_else(|| format!("Invalid forecast: missing {name}."))?;
    if !value.is_finite() || value.abs() > limit {
        return Err(format!("Invalid forecast: {name} is out of range."));
    }
    Ok(value)
}

fn code(value: Option<i64>) -> Result<u8, String> {
    match value {
        Some(value) if (0..=255).contains(&value) => Ok(value as u8),
        _ => Err("Invalid forecast: weather code is missing.".into()),
    }
}

fn probability(value: Option<i64>) -> Result<u8, String> {
    match value {
        // A day or hour without a probability means the model has none: show it as none, not an error.
        None => Ok(0),
        Some(value) if (0..=100).contains(&value) => Ok(value as u8),
        Some(_) => Err("Invalid forecast: precipitation probability is out of range.".into()),
    }
}

fn amount(value: Option<f64>, limit: f64) -> f64 {
    match value {
        Some(value) if value.is_finite() && (0.0..=limit).contains(&value) => value,
        _ => 0.0,
    }
}

fn humidity(value: Option<f64>) -> u8 {
    match value {
        Some(value) if value.is_finite() && (0.0..=100.0).contains(&value) => value.round() as u8,
        _ => 0,
    }
}

fn is_day(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes
            .iter()
            .enumerate()
            .all(|(index, byte)| matches!(index, 4 | 7) || byte.is_ascii_digit())
}

fn is_hour(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() >= 16
        && bytes[10] == b'T'
        && is_day(&value[..10])
        && bytes[11..13].iter().all(u8::is_ascii_digit)
}

fn text(value: Option<&String>) -> String {
    value
        .map(|value| value.trim().to_string())
        .filter(|value| is_hour(value))
        .unwrap_or_default()
}

fn hours(raw: RawHourly) -> Result<Vec<ForecastHour>, String> {
    let mut hours = Vec::with_capacity(raw.time.len().min(48));
    for (index, time) in raw.time.iter().enumerate().take(48) {
        if !is_hour(time) {
            return Err("Invalid forecast: hourly time is missing.".into());
        }
        hours.push(ForecastHour {
            time: time.clone(),
            probability: probability(raw.precipitation_probability.get(index).copied().flatten())?,
            precipitation: amount(raw.precipitation.get(index).copied().flatten(), 500.0),
            code: code(raw.weather_code.get(index).copied().flatten())?,
        });
    }
    Ok(hours)
}

fn days(raw: RawDaily) -> Result<Vec<ForecastDay>, String> {
    let count = raw.time.len().min(16);
    let mut days = Vec::with_capacity(count);
    for index in 0..count {
        let date = raw.time.get(index).map(String::as_str).unwrap_or_default();
        // The last requested day is often still empty (the model has not run for it yet): the
        // days before it are complete, so the outlook stops there rather than failing whole.
        let day = if is_day(date) {
            (|| -> Result<ForecastDay, String> {
                Ok(ForecastDay {
                    date: date.to_string(),
                    code: code(raw.weather_code.get(index).copied().flatten())?,
                    max: number(
                        raw.temperature_2m_max.get(index).copied().flatten(),
                        "daily high",
                        100.0,
                    )?,
                    min: number(
                        raw.temperature_2m_min.get(index).copied().flatten(),
                        "daily low",
                        100.0,
                    )?,
                    feels_max: number(
                        raw.apparent_temperature_max.get(index).copied().flatten(),
                        "feels-like high",
                        100.0,
                    )?,
                    feels_min: number(
                        raw.apparent_temperature_min.get(index).copied().flatten(),
                        "feels-like low",
                        100.0,
                    )?,
                    precipitation_probability: probability(
                        raw.precipitation_probability_max.get(index).copied().flatten(),
                    )?,
                    precipitation_sum: amount(
                        raw.precipitation_sum.get(index).copied().flatten(),
                        500.0,
                    ),
                    wind_max: amount(raw.wind_speed_10m_max.get(index).copied().flatten(), 500.0),
                    uv_max: amount(raw.uv_index_max.get(index).copied().flatten(), 30.0),
                    sunrise: text(raw.sunrise.get(index).and_then(Option::as_ref)),
                    sunset: text(raw.sunset.get(index).and_then(Option::as_ref)),
                })
            })()
        } else {
            Err("Invalid forecast: daily date is missing.".into())
        };
        match day {
            Ok(day) => days.push(day),
            // Today itself has to be there; a later day that is not is simply the end of the run.
            Err(error) => {
                if index == 0 {
                    return Err(error);
                }
                break;
            }
        }
    }
    if days.is_empty() {
        return Err("Invalid forecast: no days in the answer.".into());
    }
    Ok(days)
}

/// Reads the service's answer; split out from the request so it can be tested on its own.
pub(super) fn parse(data: &[u8]) -> Result<WeatherForecast, String> {
    let raw: Raw =
        serde_json::from_slice(data).map_err(|error| format!("Invalid forecast result: {error}"))?;
    let current = WeatherNow {
        temperature: number(raw.current.temperature_2m, "temperature", 100.0)?,
        feels_like: number(raw.current.apparent_temperature, "feels-like temperature", 100.0)?,
        humidity: humidity(raw.current.relative_humidity_2m),
        wind_speed: amount(raw.current.wind_speed_10m, 500.0),
        code: code(raw.current.weather_code)?,
    };
    Ok(WeatherForecast {
        utc_offset_seconds: raw.utc_offset_seconds,
        current,
        hourly: hours(raw.hourly)?,
        daily: days(raw.daily)?,
    })
}

pub(super) async fn fetch(latitude: f64, longitude: f64) -> Result<WeatherForecast, String> {
    coordinates(latitude, longitude)?;
    let mut url =
        Url::parse("https://api.open-meteo.com/v1/forecast").map_err(|error| error.to_string())?;
    url.query_pairs_mut().extend_pairs([
        ("latitude", latitude.to_string()),
        ("longitude", longitude.to_string()),
        (
            "current",
            "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code"
                .into(),
        ),
        (
            "hourly",
            "precipitation_probability,precipitation,weather_code".into(),
        ),
        (
            "daily",
            "weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,uv_index_max,sunrise,sunset".into(),
        ),
        ("timezone", "auto".into()),
        ("forecast_days", "16".into()),
        ("forecast_hours", "48".into()),
        ("temperature_unit", "celsius".into()),
        ("wind_speed_unit", "kmh".into()),
    ]);
    let data = response(client()?.get(url)).await?;
    parse(&data)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"{
        "utc_offset_seconds": 28800,
        "current": {"temperature_2m": -3.4, "apparent_temperature": -9.1, "relative_humidity_2m": 41.6,
                    "wind_speed_10m": 18.2, "weather_code": 71},
        "hourly": {"time": ["2026-12-05T08:00", "2026-12-05T09:00"],
                   "precipitation_probability": [0, 65], "precipitation": [0.0, 0.4],
                   "weather_code": [3, 61]},
        "daily": {"time": ["2026-12-05", "2026-12-06"],
                  "weather_code": [71, 3],
                  "temperature_2m_max": [1.2, 3.8], "temperature_2m_min": [-7.4, -2.0],
                  "apparent_temperature_max": [-2.1, 0.6], "apparent_temperature_min": [-12.8, -6.3],
                  "precipitation_probability_max": [80, null], "precipitation_sum": [1.6, 0.0],
                  "wind_speed_10m_max": [26.4, 11.0], "uv_index_max": [0.4, 2.1],
                  "sunrise": ["2026-12-05T07:07", "2026-12-06T07:08"],
                  "sunset": ["2026-12-05T16:39", "2026-12-06T16:40"]}
    }"#;

    #[test]
    fn reads_the_outlook_in_the_city_time_zone() {
        let forecast = parse(SAMPLE.as_bytes()).expect("forecast");
        assert_eq!(forecast.utc_offset_seconds, 28_800);
        assert_eq!(forecast.current.code, 71);
        assert_eq!(forecast.current.humidity, 42);
        assert_eq!(forecast.hourly.len(), 2);
        assert_eq!(forecast.hourly[1].probability, 65);
        assert_eq!(forecast.daily.len(), 2);
        assert_eq!(forecast.daily[0].date, "2026-12-05");
        assert_eq!(forecast.daily[0].feels_min, -12.8);
        // A day the model gives no probability is a dry-looking day, not a failed request.
        assert_eq!(forecast.daily[1].precipitation_probability, 0);
        assert_eq!(forecast.daily[0].sunset, "2026-12-05T16:39");
    }

    #[test]
    fn rejects_answers_the_page_cannot_show() {
        // Today itself must be complete: there would be nothing to show at the top of the page.
        let broken = SAMPLE.replace(r#""temperature_2m_max": [1.2, 3.8]"#, r#""temperature_2m_max": [null, 3.8]"#);
        assert!(parse(broken.as_bytes()).is_err());
        let wrong_probability = SAMPLE.replace(r#""precipitation_probability": [0, 65]"#, r#""precipitation_probability": [0, 180]"#);
        assert!(parse(wrong_probability.as_bytes()).is_err());
        let bad_hour = SAMPLE.replace("2026-12-05T09:00", "tomorrow");
        assert!(parse(bad_hour.as_bytes()).is_err());
        let no_days = SAMPLE.replace("\"2026-12-05\", \"2026-12-06\"", "");
        assert!(parse(no_days.as_bytes()).is_err());
        assert!(parse(b"not json").is_err());
        assert!(parse(br#"{"current":{},"hourly":{},"daily":{}}"#).is_err());
    }

    #[test]
    fn an_unfinished_last_day_ends_the_outlook_instead_of_breaking_it() {
        // Until the model has run for it, the last requested day comes back all null.
        let unfinished = SAMPLE.replace(r#""weather_code": [71, 3]"#, r#""weather_code": [71, null]"#);
        let forecast = parse(unfinished.as_bytes()).expect("forecast");
        assert_eq!(forecast.daily.len(), 1);
        assert_eq!(forecast.daily[0].date, "2026-12-05");
    }

    #[test]
    fn missing_sun_times_stay_empty_instead_of_failing() {
        let polar = SAMPLE.replace(r#""sunrise": ["2026-12-05T07:07", "2026-12-06T07:08"]"#, r#""sunrise": [null, null]"#);
        let forecast = parse(polar.as_bytes()).expect("forecast");
        assert_eq!(forecast.daily[0].sunrise, "");
    }

    #[test]
    fn multibyte_time_text_is_rejected_instead_of_panicking() {
        let bad_hour = SAMPLE.replace("2026-12-05T09:00", "2026-12-0中T08:00");
        assert!(parse(bad_hour.as_bytes()).is_err());
        let bad_sunrise = SAMPLE.replace("2026-12-05T07:07", "2026-12-中T07:07");
        let forecast = parse(bad_sunrise.as_bytes()).expect("forecast");
        assert_eq!(forecast.daily[0].sunrise, "");
    }
}
