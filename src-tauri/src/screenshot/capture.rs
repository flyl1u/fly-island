//! 全分辨率抓屏：截图插件的基础。
//!
//! 冻结帧用 GDI 从 DWM 合成后的桌面读取。桌面复制（DXGI）每次新开会话要近 500ms，
//! 而且同一块显示器每个进程只能复制一份，小岛的玻璃背景占着时还会失败；
//! GDI 读整块 2K/4K 屏只要几十毫秒，没有设备要预热，也没有占用冲突。

/// 屏幕像素矩形：左、上、右、下。
pub(crate) type ScreenRect = (i32, i32, i32, i32);

/// 抓取 `region`，返回 `(宽, 高, RGBA)`，alpha 一律为 255。
pub(crate) fn capture_screen(region: ScreenRect) -> Result<(u32, u32, Vec<u8>), String> {
    if region.2 <= region.0 || region.3 <= region.1 {
        return Err("选区无效：宽或高为 0".into());
    }
    let (width, height, mut pixels) = crate::win32::gdi_capture::capture_region(region)
        .map_err(|error| format!("抓屏失败：{error}"))?;
    bgra_to_opaque_rgba(&mut pixels);
    Ok((width, height, pixels))
}

/// GDI 读回的屏幕像素 alpha 通常是 0：原样画进 canvas 会整张透明，
/// 覆盖层只剩灰色底色（「整屏变灰」）。这里换成 RGBA 并补满 alpha。
fn bgra_to_opaque_rgba(pixels: &mut [u8]) {
    for pixel in pixels.as_chunks_mut::<4>().0 {
        let [blue, green, red, _] = *pixel;
        *pixel = [red, green, blue, 255];
    }
}

/// 把 PNG 存到用户「下载」目录，返回保存路径。
pub(crate) fn save_png(png: &[u8]) -> Result<std::path::PathBuf, String> {
    let dir = crate::win32::known_folder::downloads().ok_or_else(|| "找不到下载目录".to_string())?;
    std::fs::create_dir_all(&dir).map_err(|error| format!("无法创建保存目录：{error}"))?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0);
    let path = dir.join(format!("shot-{stamp}.png"));
    std::fs::write(&path, png).map_err(|error| format!("无法写入文件：{error}"))?;
    Ok(path)
}

/// 把一张 PNG 放进剪贴板（前端标注合成后传回来）。
pub(crate) fn copy_png_to_clipboard(png: &[u8]) -> Result<(), String> {
    let image = image::load_from_memory(png)
        .map_err(|error| format!("无法解析这张图：{error}"))?
        .to_rgba8();
    let (width, height) = image.dimensions();
    let mut clipboard = arboard::Clipboard::new().map_err(|error| format!("无法打开剪贴板：{error}"))?;
    clipboard
        .set_image(arboard::ImageData {
            width: width as usize,
            height: height as usize,
            bytes: std::borrow::Cow::from(image.into_raw()),
        })
        .map_err(|error| format!("无法写入剪贴板：{error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gdi_pixels_become_opaque_rgba() {
        let mut pixels = vec![10, 20, 30, 0, 1, 2, 3, 7];
        bgra_to_opaque_rgba(&mut pixels);
        assert_eq!(pixels, vec![30, 20, 10, 255, 3, 2, 1, 255]);
    }

    #[test]
    fn rejects_empty_region() {
        assert!(capture_screen((10, 10, 10, 50)).is_err());
        assert!(capture_screen((10, 10, 50, 10)).is_err());
    }

    /// 真实抓屏，需要桌面会话：`cargo test --release -- --ignored freeze_capture`
    #[test]
    #[ignore = "需要真实桌面会话"]
    fn freeze_capture_is_fast_and_opaque() {
        let monitor = crate::win32::window::cursor_monitor_rect().expect("monitor");
        let region = (monitor.left, monitor.top, monitor.right, monitor.bottom);
        let mut slowest = 0.0_f64;
        for _ in 0..5 {
            let started = std::time::Instant::now();
            let (width, height, rgba) = capture_screen(region).expect("capture");
            slowest = slowest.max(started.elapsed().as_secs_f64() * 1000.0);
            assert_eq!(rgba.len(), width as usize * height as usize * 4);
            assert!(rgba.as_chunks::<4>().0.iter().all(|pixel| pixel[3] == 255));
        }
        println!("monitor={region:?} slowest={slowest:.1}ms");
        assert!(slowest < 150.0, "freezing the screen took {slowest:.1}ms");
    }
}

/// High-quality default JPEG quality when the caller does not pass an explicit value.
const DEFAULT_JPEG_QUALITY: u8 = 95;

/// Encode according to the chosen suffix, rejecting accidental arbitrary-file writes.
/// Optional `resize` resamples with Lanczos3 directly from the full-resolution source.
pub(crate) fn save_image_to(
    bytes: &[u8],
    target: &std::path::Path,
    quality: Option<u8>,
    resize: Option<(u32, u32)>,
) -> Result<(), String> {
    if !target.is_absolute() { return Err("请选择完整的保存路径".into()); }
    let suffix = target.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase();
    let format = match suffix.as_str() {
        "png" => image::ImageFormat::Png,
        "jpg" | "jpeg" => image::ImageFormat::Jpeg,
        _ => return Err("只支持 PNG 或 JPG 格式".into()),
    };
    let mut image = image::load_from_memory(bytes).map_err(|error| format!("无法解析图片：{error}"))?;
    if let Some((width, height)) = resize {
        if width == 0 || height == 0 {
            return Err("图片尺寸必须大于零".into());
        }
        if (width, height) != (image.width(), image.height()) {
            image = image.resize_exact(width, height, image::imageops::FilterType::Lanczos3);
        }
    }
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|error| format!("无法创建保存目录：{error}"))?;
    }
    if format == image::ImageFormat::Jpeg {
        let rgb = image::DynamicImage::ImageRgb8(image.to_rgb8());
        let file = std::fs::File::create(target).map_err(|error| format!("无法保存图片：{error}"))?;
        let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(
            std::io::BufWriter::new(file),
            quality.unwrap_or(DEFAULT_JPEG_QUALITY).clamp(1, 100),
        );
        return encoder.encode_image(&rgb).map_err(|error| format!("无法保存图片：{error}"));
    }
    image.save_with_format(target, format).map_err(|error| format!("无法保存图片：{error}"))
}

#[cfg(test)]
mod save_tests {
    use super::save_image_to;
    #[test]
    fn saved_image_uses_requested_encoding_and_keeps_dimensions() {
        let image = image::RgbaImage::from_pixel(13, 7, image::Rgba([100, 150, 200, 255]));
        let mut bytes = std::io::Cursor::new(Vec::new());
        image.write_to(&mut bytes, image::ImageFormat::Png).unwrap();
        let root = std::env::temp_dir().join(format!("fly-island-save-test-{}", std::process::id()));
        for (suffix, format) in [("png", image::ImageFormat::Png), ("jpg", image::ImageFormat::Jpeg)] {
            let target = root.join(format!("shot.{suffix}"));
            save_image_to(bytes.get_ref(), &target, (suffix == "jpg").then_some(85), None).unwrap();
            let saved = std::fs::read(&target).unwrap();
            assert_eq!(image::guess_format(&saved).unwrap(), format);
            let decoded = image::load_from_memory(&saved).unwrap();
            assert_eq!((decoded.width(), decoded.height()), (13, 7));
        }
        let resized = root.join("resized.png");
        save_image_to(bytes.get_ref(), &resized, None, Some((26, 14))).unwrap();
        let decoded = image::open(&resized).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (26, 14));
        assert!(save_image_to(bytes.get_ref(), &root.join("zero.png"), None, Some((0, 10))).is_err());
        assert!(save_image_to(bytes.get_ref(), &root.join("invalid.exe"), None, None).is_err());
        assert!(!root.join("invalid.exe").exists());
        assert!(save_image_to(bytes.get_ref(), std::path::Path::new("relative.png"), None, None).is_err());
        let _ = std::fs::remove_dir_all(root);
    }
}

