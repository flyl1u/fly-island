use serde::Deserialize;
use std::{io::Read, path::PathBuf, process::{Command, Stdio}, time::{Duration, Instant}};

#[derive(Clone, Deserialize)]
pub struct Device {
    pub key: String,
    pub name: String,
    #[serde(default)] pub via: String,
    pub percent: i32,
    #[serde(default)] pub level: String,
    #[serde(default)] pub detail: String,
    #[serde(default)] pub charging: bool,
    #[serde(default)] pub asleep: bool,
    #[serde(default = "yes")] pub connected: bool,
}
fn yes() -> bool { true }

impl Device {
    pub fn battery_label(&self, english: bool) -> String {
        if self.level.is_empty() { return format!("{}%", self.percent); }
        let level = if english { self.level.as_str() } else {
            match self.level.as_str() { "Empty" => "电量耗尽", "Low" => "低电量", "Medium" => "中等电量", "High" => "高电量", "Full" => "满电", other => other }
        };
        let level: String = level.chars().take(32).collect();
        format!("{level} (≈{}%)", self.percent)
    }
}

pub fn data_dir() -> Result<PathBuf, String> {
    std::env::var_os("LOCALAPPDATA").map(PathBuf::from)
        .map(|p| p.join("FlyIslandWirelessBattery"))
        .ok_or_else(|| "Local app data unavailable".into())
}

pub fn engine() -> Result<PathBuf, String> {
    // Published plugin versions own their reader; legacy runtime-update pointers are ignored.
    crate::embedded::extract(&data_dir()?)
}

pub fn hidden(command: &mut Command) {
    #[cfg(windows)] {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    #[cfg(not(windows))] let _ = command;
}

pub fn parse(bytes: &[u8]) -> Result<Vec<Device>, String> {
    let devices: Vec<Device> = serde_json::from_slice(bytes).map_err(|_| "Invalid engine output")?;
    if devices.len() > 256 { return Err("Too many devices".into()); }
    let mut keys = std::collections::HashSet::new();
    Ok(devices.into_iter().filter(|d| {
        !d.key.is_empty() && d.key.len() <= 512 && keys.insert(d.key.clone())
            && [&d.name, &d.via, &d.detail, &d.level].iter().all(|s| s.len() <= 1024 && !s.contains('\0'))
    }).collect())
}

pub fn read() -> Result<Vec<Device>, String> {
    let mut command = Command::new(engine()?);
    hidden(&mut command);
    let mut child = command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null())
        .spawn().map_err(|_| "Reader unavailable")?;
    let output = child.stdout.take().ok_or("Reader output unavailable")?;
    let collect = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        output.take(262145).read_to_end(&mut bytes).map(|_| bytes)
    });
    let start = Instant::now();
    let success = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) if start.elapsed() < Duration::from_secs(180) => std::thread::sleep(Duration::from_millis(50)),
            _ => { let _ = child.kill(); let _ = child.wait(); break false; }
        }
    };
    let bytes = collect.join().map_err(|_| "Reader stopped")?.map_err(|_| "Reader output failed")?;
    if !success || bytes.len() > 262144 { return Err("Reader failed or timed out".into()); }
    parse(&bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn unknown_and_disconnected_are_preserved() {
        let d = parse(br#"[{"key":"a","name":"Mouse","percent":-1,"connected":false,"future":42}]"#).expect("fixture");
        assert_eq!(d[0].percent, -1);
        assert!(!d[0].connected);
        assert!(parse(b"{}").is_err());
    }
    #[test] fn duplicate_identity_is_removed() {
        assert_eq!(parse(br#"[{"key":"a","name":"M","percent":42},{"key":"a","name":"M","percent":42}]"#).expect("fixture").len(), 1);
    }
}
