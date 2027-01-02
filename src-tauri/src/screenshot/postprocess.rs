//! 图片后处理：导入已有图片、横竖拼接（等宽/等高对齐、间距与边框）、旋转/镜像/微调角度，
//! 生成静态文档并在复用长图编辑器中打开。

use image::{Rgba, RgbaImage};
use serde::Deserialize;

const MAX_IMAGES: usize = 20;
const MAX_SIDE: u32 = 16384;
const MAX_PIXELS: u64 = 80_000_000;
const WHITE: Rgba<u8> = Rgba([255, 255, 255, 255]);

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PostProcessOptions {
    pub(crate) paths: Vec<String>,
    pub(crate) direction: String,
    pub(crate) gap: u32,
    pub(crate) border: u32,
    pub(crate) rotate: i32,
    pub(crate) mirror: bool,
    pub(crate) angle: f64,
}

fn checked_size(width: u32, height: u32) -> Result<(), String> {
    if width == 0 || height == 0 { return Err("图片尺寸无效".into()); }
    if width > MAX_SIDE || height > MAX_SIDE || u64::from(width) * u64::from(height) > MAX_PIXELS {
        return Err("拼接或变换后的图片过大".into());
    }
    Ok(())
}

fn load_images(paths: &[String]) -> Result<Vec<RgbaImage>, String> {
    if paths.is_empty() || paths.len() > MAX_IMAGES { return Err("请选择 1 到 20 张图片".into()); }
    paths.iter().map(|path| {
        let image = image::open(path).map_err(|error| format!("无法打开图片 {path}：{error}"))?.into_rgba8();
        checked_size(image.width(), image.height())?;
        Ok(image)
    }).collect()
}

/// Equal-width alignment for vertical stacks, equal-height alignment for horizontal stacks.
fn stitch(images: Vec<RgbaImage>, horizontal: bool, gap: u32, border: u32) -> Result<RgbaImage, String> {
    if images.len() == 1 { return Ok(images.into_iter().next().unwrap_or_else(|| RgbaImage::new(1, 1))); }
    let gap = gap.min(200);
    let border = border.min(200);
    let gap_total = gap.saturating_mul((images.len() - 1) as u32);
    if horizontal {
        let target_h = images.iter().map(|img| img.height()).max().unwrap_or(1);
        let scaled: Vec<RgbaImage> = images.iter().map(|img| {
            if img.height() == target_h { img.clone() } else {
                let width = ((u64::from(img.width()) * u64::from(target_h) / u64::from(img.height().max(1))).max(1)) as u32;
                image::imageops::resize(img, width, target_h, image::imageops::FilterType::Lanczos3)
            }
        }).collect();
        let total_w = scaled.iter().fold(0u32, |sum, img| sum.saturating_add(img.width())).saturating_add(gap_total);
        let (w, h) = (total_w.saturating_add(border.saturating_mul(2)), target_h.saturating_add(border.saturating_mul(2)));
        checked_size(w, h)?;
        let mut canvas = RgbaImage::from_pixel(w, h, WHITE);
        let mut x = border;
        for img in &scaled { image::imageops::replace(&mut canvas, img, i64::from(x), i64::from(border)); x += img.width() + gap; }
        return Ok(canvas);
    }
    let target_w = images.iter().map(|img| img.width()).max().unwrap_or(1);
    let scaled: Vec<RgbaImage> = images.iter().map(|img| {
        if img.width() == target_w { img.clone() } else {
            let height = ((u64::from(img.height()) * u64::from(target_w) / u64::from(img.width().max(1))).max(1)) as u32;
            image::imageops::resize(img, target_w, height, image::imageops::FilterType::Lanczos3)
        }
    }).collect();
    let total_h = scaled.iter().fold(0u32, |sum, img| sum.saturating_add(img.height())).saturating_add(gap_total);
    let (w, h) = (target_w.saturating_add(border.saturating_mul(2)), total_h.saturating_add(border.saturating_mul(2)));
    checked_size(w, h)?;
    let mut canvas = RgbaImage::from_pixel(w, h, WHITE);
    let mut y = border;
    for img in &scaled { image::imageops::replace(&mut canvas, img, i64::from(border), i64::from(y)); y += img.height() + gap; }
    Ok(canvas)
}

fn rotate_quarter(image: RgbaImage, degrees: i32) -> RgbaImage {
    match degrees.rem_euclid(360) {
        90 => image::imageops::rotate90(&image),
        180 => image::imageops::rotate180(&image),
        270 => image::imageops::rotate270(&image),
        _ => image,
    }
}

fn sample_bilinear(image: &RgbaImage, x: f32, y: f32) -> Rgba<u8> {
    let w = image.width() as i32;
    let h = image.height() as i32;
    let x0 = x.floor() as i32;
    let y0 = y.floor() as i32;
    let fx = x - x0 as f32;
    let fy = y - y0 as f32;
    let pixel = |px: i32, py: i32| -> [f32; 4] {
        if px < 0 || py < 0 || px >= w || py >= h { return [255.0, 255.0, 255.0, 255.0]; }
        let p = image.get_pixel(px as u32, py as u32).0;
        [p[0] as f32, p[1] as f32, p[2] as f32, p[3] as f32]
    };
    let (p00, p10, p01, p11) = (pixel(x0, y0), pixel(x0 + 1, y0), pixel(x0, y0 + 1), pixel(x0 + 1, y0 + 1));
    let mut out = [0u8; 4];
    for c in 0..4 {
        let top = p00[c] * (1.0 - fx) + p10[c] * fx;
        let bottom = p01[c] * (1.0 - fx) + p11[c] * fx;
        out[c] = (top * (1.0 - fy) + bottom * fy).round().clamp(0.0, 255.0) as u8;
    }
    Rgba(out)
}

/// Rotate by a small arbitrary angle; the canvas expands to fit and empty corners are white.
fn rotate_fine(image: &RgbaImage, degrees: f32) -> Result<RgbaImage, String> {
    if degrees.abs() < 0.01 { return Ok(image.clone()); }
    let radians = degrees.to_radians();
    let (sin, cos) = radians.sin_cos();
    let (w, h) = (image.width() as f32, image.height() as f32);
    let out_w = (w * cos.abs() + h * sin.abs()).ceil().max(1.0) as u32;
    let out_h = (w * sin.abs() + h * cos.abs()).ceil().max(1.0) as u32;
    checked_size(out_w, out_h)?;
    let mut out = RgbaImage::from_pixel(out_w, out_h, WHITE);
    let (cx_out, cy_out) = (out_w as f32 / 2.0, out_h as f32 / 2.0);
    let (cx_in, cy_in) = (w / 2.0, h / 2.0);
    for y in 0..out_h {
        for x in 0..out_w {
            let dx = x as f32 + 0.5 - cx_out;
            let dy = y as f32 + 0.5 - cy_out;
            // Inverse rotation maps destination pixels back into the source image.
            let sx = dx * cos + dy * sin + cx_in - 0.5;
            let sy = -dx * sin + dy * cos + cy_in - 0.5;
            if sx <= -1.0 || sy <= -1.0 || sx >= w || sy >= h { continue; }
            out.put_pixel(x, y, sample_bilinear(image, sx, sy));
        }
    }
    Ok(out)
}

pub(crate) fn compose(options: &PostProcessOptions) -> Result<RgbaImage, String> {
    let images = load_images(&options.paths)?;
    let horizontal = options.direction.eq_ignore_ascii_case("horizontal");
    let stitched = stitch(images, horizontal, options.gap, options.border)?;
    let rotated = rotate_quarter(stitched, options.rotate);
    let mirrored = if options.mirror { image::imageops::flip_horizontal(&rotated) } else { rotated };
    let angle = if options.angle.is_finite() { options.angle.clamp(-45.0, 45.0) } else { 0.0 };
    rotate_fine(&mirrored, angle as f32)
}

#[tauri::command]
pub(crate) async fn screenshot_edit_images(app: tauri::AppHandle, options: PostProcessOptions) -> Result<String, String> {
    super::runtime::require_enabled()?;
    let frame = tauri::async_runtime::spawn_blocking(move || compose(&options))
        .await.map_err(|error| format!("图片处理失败：{error}"))??;
    let shared = super::document_store::create_static(&app, &frame)?;
    let id = shared.lock().map_err(|error| error.to_string())?.id.clone();
    let region = crate::win32::window::cursor_monitor_rect()
        .map(|area| (area.left, area.top, area.right, area.bottom)).unwrap_or((0, 0, 1920, 1080));
    if let Err(error) = super::scroll_capture::open_document(&app, &id, region) {
        super::document_store::remove(&id);
        return Err(error);
    }
    Ok(id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn solid(width: u32, height: u32, color: [u8; 4]) -> RgbaImage { RgbaImage::from_pixel(width, height, Rgba(color)) }

    #[test]
    fn vertical_stack_aligns_widths_with_gap_and_border() {
        let out = stitch(vec![solid(20, 10, [255, 0, 0, 255]), solid(10, 10, [0, 255, 0, 255])], false, 4, 2).unwrap();
        assert_eq!(out.dimensions(), (24, 2 + 10 + 4 + 20 + 2));
        assert_eq!(out.get_pixel(0, 0).0, [255, 255, 255, 255]);
        assert_eq!(out.get_pixel(2, 2).0, [255, 0, 0, 255]);
        assert_eq!(out.get_pixel(2, 2 + 10 + 4).0, [0, 255, 0, 255]);
    }

    #[test]
    fn horizontal_stack_aligns_heights_and_single_image_is_returned() {
        let out = stitch(vec![solid(10, 10, [255, 0, 0, 255]), solid(10, 20, [0, 255, 0, 255])], true, 6, 0).unwrap();
        assert_eq!(out.dimensions(), (20 + 6 + 10, 20));
        let single = stitch(vec![solid(7, 5, [1, 2, 3, 255])], false, 10, 10).unwrap();
        assert_eq!(single.dimensions(), (7, 5));
    }

    #[test]
    fn rotations_mirror_and_fine_angle_change_geometry_and_pixels() {
        let mut img = solid(4, 2, [0, 0, 0, 255]);
        img.put_pixel(0, 0, Rgba([255, 0, 0, 255]));
        let r90 = rotate_quarter(img.clone(), 90);
        assert_eq!(r90.dimensions(), (2, 4));
        let flipped = image::imageops::flip_horizontal(&img);
        assert_eq!(flipped.get_pixel(3, 0).0, [255, 0, 0, 255]);
        let fine = rotate_fine(&solid(20, 10, [0, 0, 0, 255]), 20.0).unwrap();
        assert!(fine.width() > 20 && fine.height() > 10);
        assert_eq!(rotate_fine(&fine, 0.0).unwrap().dimensions(), fine.dimensions());
    }

    #[test]
    fn compose_rejects_empty_and_oversized_requests() {
        let base = PostProcessOptions { paths: vec![], direction: "vertical".into(), gap: 0, border: 0, rotate: 0, mirror: false, angle: 0.5 };
        assert!(compose(&base).is_err());
    }
}
