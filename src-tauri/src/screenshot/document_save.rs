//! Save a tiled document using one decoded tile, a bounded row cache, and eight output rows.
//! Resizing uses separable anti-aliased Lanczos3 resampling for crisp text and edges.
use std::{cell::RefCell, f64::consts::PI, fs::{File, OpenOptions}, io::{BufWriter, Write}, path::{Path, PathBuf}, sync::Arc};
use image::{GenericImageView, Rgba, RgbaImage};
use super::document_store::Info;

const DEFAULT_JPEG_QUALITY: u8 = 95;
const LANCZOS_A: f64 = 3.0;
const MAX_CACHED_ROWS: usize = 16;

fn lanczos3(x: f64) -> f64 {
    let ax = x.abs();
    if ax < 1e-9 {
        1.0
    } else if ax >= LANCZOS_A {
        0.0
    } else {
        let px = PI * ax;
        let px_a = px / LANCZOS_A;
        (px.sin() / px) * (px_a.sin() / px_a)
    }
}

struct Tap { start: usize, weights: Vec<f32> }

fn build_taps(source_len: u32, target_len: u32) -> Vec<Tap> {
    let scale = f64::from(source_len) / f64::from(target_len);
    let filter_scale = scale.max(1.0);
    let radius = LANCZOS_A * filter_scale;
    let max_index = (source_len - 1) as f64;
    (0..target_len).map(|dst| {
        let center = ((f64::from(dst) + 0.5) * scale - 0.5).clamp(0.0, max_index);
        let first = (center - radius).floor().max(0.0) as usize;
        let last = (center + radius).ceil().min(max_index) as usize;
        let mut raw: Vec<f64> = (first..=last)
            .map(|src| lanczos3((src as f64 - center) / filter_scale))
            .collect();
        let sum: f64 = raw.iter().sum();
        if sum.abs() > 1e-12 {
            for weight in &mut raw { *weight /= sum; }
        } else {
            raw.fill(0.0);
            let nearest = center.round() as usize;
            let index = nearest.saturating_sub(first).min(raw.len() - 1);
            raw[index] = 1.0;
        }
        Tap { start: first, weights: raw.into_iter().map(|w| w as f32).collect() }
    }).collect()
}

struct Rows {
    info: Info,
    tile: Option<(usize, RgbaImage)>,
    rows: Vec<(u32, Arc<Vec<u8>>)>,
    scaled_rows: Vec<(u32, Arc<Vec<f32>>)>,
}

impl Rows {
    fn row(&mut self, y: u32) -> Result<Arc<Vec<u8>>, String> {
        if let Some((_, row)) = self.rows.iter().find(|(at, _)| *at == y) { return Ok(row.clone()); }
        let (index, tile) = self.info.tiles.iter().enumerate()
            .find(|(_, tile)| u64::from(y) >= tile.y && u64::from(y) < tile.y + u64::from(tile.height))
            .ok_or("长图缺少像素行")?;
        if !self.tile.as_ref().is_some_and(|(at, _)| *at == index) {
            self.tile = Some((index, image::open(&tile.path).map_err(|e| e.to_string())?.into_rgba8()));
        }
        let image = &self.tile.as_ref().ok_or("长图分块不可用")?.1;
        let source_y = tile.source_y + (u64::from(y) - tile.y) as u32;
        if image.width() != self.info.width || source_y >= image.height() { return Err("长图分块尺寸不一致".into()); }
        let stride = self.info.width as usize * 4;
        let begin = source_y as usize * stride;
        let row = Arc::new(image.as_raw()[begin..begin + stride].to_vec());
        if self.rows.len() >= MAX_CACHED_ROWS { self.rows.remove(0); }
        self.rows.push((y, row.clone()));
        Ok(row)
    }

    fn scaled_row(&mut self, y: u32, x_taps: &[Tap]) -> Result<Arc<Vec<f32>>, String> {
        if let Some((_, row)) = self.scaled_rows.iter().find(|(at, _)| *at == y) { return Ok(row.clone()); }
        let raw = self.row(y)?;
        let mut out = vec![0.0_f32; x_taps.len() * 4];
        for (x, tap) in x_taps.iter().enumerate() {
            let mut acc = [0.0_f32; 4];
            for (offset, &weight) in tap.weights.iter().enumerate() {
                if weight == 0.0 { continue; }
                let src = (tap.start + offset) * 4;
                for c in 0..4 { acc[c] += f32::from(raw[src + c]) * weight; }
            }
            let dst = x * 4;
            out[dst..dst + 4].copy_from_slice(&acc);
        }
        let row = Arc::new(out);
        if self.scaled_rows.len() >= MAX_CACHED_ROWS { self.scaled_rows.remove(0); }
        self.scaled_rows.push((y, row.clone()));
        Ok(row)
    }
}

struct Band { source: Rows, top: u32, pixels: Vec<u8>, error: Option<String> }

struct Raster {
    width: u32,
    height: u32,
    source_height: u32,
    x_taps: Vec<Tap>,
    y_taps: Vec<Tap>,
    band: RefCell<Band>,
}

impl Raster {
    fn new(info: &Info, width: u32, height: u32) -> Result<Self, String> {
        if width == 0 || height == 0 || info.width == 0 || info.height == 0 { return Err("图片尺寸必须大于零".into()); }
        let source_height = u32::try_from(info.height).map_err(|_| "原图高度超出格式范围")?;
        let length = (width as usize).checked_mul(8 * 4).ok_or("图片宽度超出可用内存范围")?;
        let mut pixels = Vec::new();
        pixels.try_reserve_exact(length).map_err(|e| e.to_string())?;
        pixels.resize(length, 0);
        let identity = width == info.width && height == source_height;
        let x_taps = if identity { Vec::new() } else { build_taps(info.width, width) };
        let y_taps = if identity { Vec::new() } else { build_taps(source_height, height) };
        Ok(Self {
            width,
            height,
            source_height,
            x_taps,
            y_taps,
            band: RefCell::new(Band {
                source: Rows { info: info.clone(), tile: None, rows: Vec::new(), scaled_rows: Vec::new() },
                top: u32::MAX,
                pixels,
                error: None,
            }),
        })
    }

    fn fill(&self, band: &mut Band, top: u32) -> Result<(), String> {
        let source_width = band.source.info.width;
        let row_bytes = self.width as usize * 4;
        let mut accum = if self.width == source_width && self.height == self.source_height { Vec::new() } else { vec![0.0_f32; row_bytes] };
        for row in 0..8.min(self.height - top) {
            let y = top + row;
            let begin = row as usize * row_bytes;
            if self.width == source_width && self.height == self.source_height {
                let pixels = band.source.row(y)?;
                band.pixels[begin..begin + pixels.len()].copy_from_slice(&pixels);
                continue;
            }
            accum.fill(0.0);
            let tap = &self.y_taps[y as usize];
            for (offset, &weight) in tap.weights.iter().enumerate() {
                if weight == 0.0 { continue; }
                let src_row = band.source.scaled_row((tap.start + offset) as u32, &self.x_taps)?;
                for (dst, &src) in accum.iter_mut().zip(src_row.iter()) {
                    *dst += src * weight;
                }
            }
            for (dst, &value) in band.pixels[begin..begin + row_bytes].iter_mut().zip(accum.iter()) {
                *dst = value.round().clamp(0.0, 255.0) as u8;
            }
        }
        band.top = top;
        Ok(())
    }

    fn png(&self, file: File) -> Result<(), String> {
        let mut encoder = png::Encoder::new(BufWriter::new(file), self.width, self.height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?.into_stream_writer().map_err(|e| e.to_string())?;
        let mut band = self.band.borrow_mut();
        for top in (0..self.height).step_by(8) {
            self.fill(&mut band, top)?;
            let count = 8.min(self.height - top) as usize * self.width as usize * 4;
            writer.write_all(&band.pixels[..count]).map_err(|e| e.to_string())?;
        }
        writer.finish().map_err(|e| e.to_string())
    }

    fn jpeg(&self, file: File, quality: u8) -> Result<(), String> {
        let mut writer = BufWriter::new(file);
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut writer, quality).encode_image(self).map_err(|e| e.to_string())?;
        if let Some(error) = self.band.borrow_mut().error.take() { return Err(error); }
        writer.flush().map_err(|e| e.to_string())
    }
}

impl GenericImageView for Raster {
    type Pixel = Rgba<u8>;
    fn dimensions(&self) -> (u32, u32) { (self.width, self.height) }
    fn get_pixel(&self, x: u32, y: u32) -> Self::Pixel {
        let mut band = self.band.borrow_mut();
        let top = y / 8 * 8;
        if band.top != top {
            if let Err(error) = self.fill(&mut band, top) { band.error = Some(error); band.top = top; }
        }
        if band.error.is_some() { return Rgba([255; 4]); }
        let i = ((y - top) as usize * self.width as usize + x as usize) * 4;
        let alpha = u16::from(band.pixels[i + 3]);
        // JPEG has no alpha channel; composite transparent pixels on white.
        let mut pixel = [255; 4];
        for (channel, value) in pixel.iter_mut().take(3).enumerate() {
            *value = ((u16::from(band.pixels[i + channel]) * alpha + 255 * (255 - alpha) + 127) / 255) as u8;
        }
        Rgba(pixel)
    }
}

struct Temporary(PathBuf);
impl Drop for Temporary { fn drop(&mut self) { let _ = std::fs::remove_file(&self.0); } }

pub(super) fn save(info: &Info, target: &Path, width: Option<u32>, height: Option<u32>, quality: Option<u8>) -> Result<(), String> {
    if !target.is_absolute() { return Err("请选择完整的保存路径".into()); }
    let extension = target.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase();
    if !matches!(extension.as_str(), "png" | "jpg" | "jpeg") { return Err("只支持 PNG 或 JPG 格式".into()); }
    let width = width.unwrap_or(info.width);
    let height = height.unwrap_or(u32::try_from(info.height).map_err(|_| "原图高度超出格式范围")?);
    if extension != "png" && (width > 65535 || height > 65535) {
        return Err("JPEG 的宽高不能超过 65535 像素，请选择 PNG 或缩小尺寸".into());
    }
    let image = Raster::new(info, width, height)?;
    let parent = target.parent().ok_or("保存目录无效")?;
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let temporary_path = parent.join(format!(".fly-island-save-{}.tmp", getrandom::u64().map_err(|e| e.to_string())?));
    let file = OpenOptions::new().write(true).create_new(true).open(&temporary_path).map_err(|e| e.to_string())?;
    let temporary = Temporary(temporary_path);
    if extension == "png" {
        image.png(file)?;
    } else {
        image.jpeg(file, quality.unwrap_or(DEFAULT_JPEG_QUALITY).clamp(1, 100))?;
    }
    std::fs::rename(&temporary.0, target).map_err(|e| e.to_string())
}

#[cfg(test)]
#[path = "document_save_tests.rs"]
mod tests;
