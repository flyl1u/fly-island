//! Fetch the official mainland China holiday notice data on demand.
//! The raw JSON is parsed and validated in the front end; Rust only downloads it with the
//! system curl, which avoids the TLS fingerprint problems a Rust HTTP client hits on some networks.

use std::collections::HashMap;
use std::process::Command;

const MAX_BYTES: usize = 512 * 1024;

fn curl_path() -> String {
    std::env::var("WINDIR")
        .map(|root| format!("{root}\\System32\\curl.exe"))
        .unwrap_or_else(|_| "curl.exe".to_string())
}

fn fetch_one(year: i32) -> Result<String, String> {
    if !(2020..=2100).contains(&year) {
        return Err(format!("年份 {year} 超出范围"));
    }
    let url = format!("https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/{year}.json");
    let output = Command::new(curl_path())
        .args(["-q", "-fsS", "--max-time", "20", "--connect-timeout", "8", "--max-filesize", "524288", &url])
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

/// Download raw holiday JSON keyed by year. The caller decides whether to apply it.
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
    for year in years {
        result.insert(year.to_string(), fetch_one(year)?);
    }
    Ok(result)
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)* crate::holidays::fetch_holiday_json,] $($rest)*)
    };
}
pub(crate) use tauri_commands;
