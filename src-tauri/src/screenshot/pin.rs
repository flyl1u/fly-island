//! 贴图 PNG 文件存放：持久目录 app_data/pinned-images/pin-*.png，索引文件 pins-index.json 记录保留关系。

use std::path::PathBuf;
use tauri::{AppHandle, Manager};

pub(crate) fn pin_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|error| format!("找不到应用数据目录：{error}"))?.join("pinned-images"))
}

/// Remove only unreferenced `pin-*.png` files after pins-index.json has been loaded.
pub(crate) fn cleanup_orphans(app: &AppHandle, referenced: &std::collections::HashSet<String>) {
    let Ok(dir) = pin_dir(app) else { return; };
    let Ok(entries) = std::fs::read_dir(&dir) else { return; };
    let names: Vec<String> = entries.flatten()
        .filter_map(|entry| entry.file_name().to_str().map(str::to_string)).collect();
    for name in super::pin_index::orphan_png_names(names, referenced) {
        let _ = std::fs::remove_file(dir.join(name));
    }
}

/// 把 base64 PNG 存到持久贴图目录，返回供前端使用的本地路径。
pub(crate) fn write_png(app: &AppHandle, png_base64: &str) -> Result<String, String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64.as_bytes())
        .map_err(|error| format!("图片数据无法解码：{error}"))?;
    write_png_bytes(app, &bytes)
}

pub(crate) fn write_png_bytes(app: &AppHandle, bytes: &[u8]) -> Result<String, String> {
    let dir = pin_dir(app)?;
    std::fs::create_dir_all(&dir).map_err(|error| format!("无法创建贴图目录：{error}"))?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|value| value.as_nanos())
        .unwrap_or(0);
    let path = dir.join(format!("pin-{stamp}.png"));
    std::fs::write(&path, bytes).map_err(|error| format!("无法写入贴图：{error}"))?;
    Ok(path.to_string_lossy().replace('\\', "/"))
}
