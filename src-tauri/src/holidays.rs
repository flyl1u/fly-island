//! Fetch the official mainland China holiday notice data on demand.
//! The raw JSON is parsed and validated in the front end; Rust only downloads it with the
//! system curl, which avoids the TLS fingerprint problems a Rust HTTP client hits on some networks.

use std::collections::HashMap;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::process::Command;

const MAX_BYTES: usize = 512 * 1024;
const MIRROR_PREFIX: &str = "https://gh-proxy.com/";

fn curl_path() -> String {
    std::env::var("WINDIR")
        .map(|root| format!("{root}\\System32\\curl.exe"))
        .unwrap_or_else(|_| "curl.exe".to_string())
}

fn download(url: &str) -> Result<String, String> {
    let mut command = Command::new(curl_path());
    // The app is a GUI-subsystem process; without this flag Windows opens a console window for curl.
    #[cfg(windows)]
    command.creation_flags(crate::system::CREATE_NO_WINDOW);
    let output = command
        .args([
            "-q",
            "-fsS",
            "--retry",
            "2",
            "--retry-delay",
            "1",
            "--retry-max-time",
            "12",
            "--max-time",
            "20",
            "--connect-timeout",
            "8",
            "--max-filesize",
            "524288",
            url,
        ])
        .output()
        .map_err(|error| format!("无法发起网络请求：{error}"))?;
    if !output.status.success() {
        let reason = String::from_utf8_lossy(&output.stderr);
        return Err(format!("下载失败：{}", reason.trim()));
    }
    if output.stdout.len() > MAX_BYTES {
        return Err("节假日数据过大，已忽略".to_string());
    }
    String::from_utf8(output.stdout).map_err(|_| "节假日数据不是有效的 UTF-8".to_string())
}

fn fetch_one(year: i32) -> Result<String, String> {
    if !(2020..=2100).contains(&year) {
        return Err(format!("年份 {year} 超出范围"));
    }
    let primary =
        format!("https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/{year}.json");
    let mirror = format!("{MIRROR_PREFIX}{primary}");
    let mut last_error = String::new();
    for url in [primary.as_str(), mirror.as_str()] {
        match download(url) {
            Ok(json) => return Ok(json),
            Err(error) => last_error = error,
        }
    }
    Err(last_error)
}

/// Download raw holiday JSON keyed by year. A failed year is skipped so the others still apply;
/// the caller decides whether to use the partial result. Errors are returned only if all years fail.
#[tauri::command]
pub async fn fetch_holiday_json(years: Vec<i32>) -> Result<HashMap<String, String>, String> {
    let result = tauri::async_runtime::spawn_blocking(move || fetch_years(years)).await;
    result.map_err(|error| error.to_string())?
}

fn fetch_years(years: Vec<i32>) -> Result<HashMap<String, String>, String> {
    if years.is_empty() || years.len() > 4 {
        return Err("年份数量无效".to_string());
    }
    let mut result = HashMap::new();
    let mut failures = Vec::new();
    for year in years {
        match fetch_one(year) {
            Ok(json) => {
                result.insert(year.to_string(), json);
            }
            Err(error) => failures.push(format!("{year} 年：{error}")),
        }
    }
    if result.is_empty() {
        return Err(failures.join("；"));
    }
    Ok(result)
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)* crate::holidays::fetch_holiday_json,] $($rest)*)
    };
}
pub(crate) use tauri_commands;
