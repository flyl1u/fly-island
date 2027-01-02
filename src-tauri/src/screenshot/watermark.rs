//! Export watermark helpers: native switch used by long-screenshot completion and image loading
//! for the frontend canvas watermark compositor.

use std::sync::atomic::{AtomicBool, Ordering};

static WATERMARK_ENABLED: AtomicBool = AtomicBool::new(false);

pub(super) fn enabled() -> bool { WATERMARK_ENABLED.load(Ordering::Relaxed) }

#[tauri::command]
pub(crate) fn set_screenshot_watermark_enabled(value: bool) {
    WATERMARK_ENABLED.store(value, Ordering::Relaxed);
}

/// Reads a user-picked image file for the image watermark and returns a bounded PNG data payload.
#[tauri::command]
pub(crate) async fn screenshot_watermark_image(path: String) -> Result<String, String> {
    super::runtime::require_enabled()?;
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine as _;
        let metadata = std::fs::metadata(&path).map_err(|error| format!("无法读取水印图片：{error}"))?;
        if metadata.len() > 20 * 1024 * 1024 { return Err("水印图片不能超过 20 MB".into()); }
        let image = image::open(&path).map_err(|error| format!("无法打开水印图片：{error}"))?;
        let (width, height) = image::GenericImageView::dimensions(&image);
        let max_side = 512u32;
        let scaled = if width > max_side || height > max_side {
            let scale = max_side as f32 / width.max(height) as f32;
            image::imageops::resize(&image.to_rgba8(), ((width as f32 * scale).round() as u32).max(1), ((height as f32 * scale).round() as u32).max(1), image::imageops::FilterType::Lanczos3)
        } else { image.to_rgba8() };
        let mut png = Vec::new();
        image::DynamicImage::ImageRgba8(scaled).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
            .map_err(|error| format!("无法编码水印图片：{error}"))?;
        Ok(base64::engine::general_purpose::STANDARD.encode(png))
    }).await.map_err(|error| format!("水印图片读取失败：{error}"))?
}
