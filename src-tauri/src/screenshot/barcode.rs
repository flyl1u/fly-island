//! Offline QR / barcode decoding with bounded pixel budget (pure-Rust `rxing` ZXing port, Apache-2.0).
//!
//! Budget cap and position dedupe follow DefuSnap `src/Barcode.cs` (MIT,
//! Copyright (c) 2026 a1010779477 and DefuSnap contributors; see licenses/DefuSnap-MIT.txt).
//! Decoded payloads are returned to the caller only and never written to logs.

use std::collections::HashSet;
use serde::Serialize;

/// Max side of one scan pass; keeps retry/binarize work bounded on 4K captures.
const MAX_SCAN_EDGE: u32 = 1600;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BarcodeHit {
    pub(crate) text: String,
    pub(crate) format: String,
    pub(crate) center_x: f32,
    pub(crate) center_y: f32,
    pub(crate) width: i32,
    pub(crate) height: i32,
}

fn possible_formats() -> HashSet<rxing::BarcodeFormat> {
    use rxing::BarcodeFormat as F;
    [
        F::QR_CODE, F::DATA_MATRIX, F::AZTEC, F::PDF_417, F::CODE_128, F::CODE_39, F::CODE_93,
        F::ITF, F::EAN_13, F::EAN_8, F::UPC_A, F::UPC_E, F::CODABAR,
    ]
    .into_iter()
    .collect()
}

/// Returns a downscale ratio in (0, 1] so the longest side never exceeds `max_edge`.
pub(crate) fn scan_scale(width: u32, height: u32, max_edge: u32) -> f32 {
    let longest = width.max(height).max(1) as f32;
    (max_edge.max(32) as f32 / longest).min(1.0)
}

fn clean_text(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() || value.contains('\0') { None } else { Some(value.to_string()) }
}

/// Keeps distinct symbols apart while collapsing duplicate readers of the same symbol.
pub(crate) fn push_unique(hits: &mut Vec<BarcodeHit>, candidate: BarcodeHit) {
    let duplicate = hits.iter().any(|hit| {
        (hit.center_x - candidate.center_x).abs() < 10.0 && (hit.center_y - candidate.center_y).abs() < 10.0
    });
    if !duplicate { hits.push(candidate); }
}

fn scan_luma(luma: &[u8], width: u32, height: u32, scale: f32, into: &mut Vec<BarcodeHit>) {
    let mut hints = rxing::DecodeHints {
        PossibleFormats: Some(possible_formats()),
        TryHarder: Some(true),
        ..Default::default()
    };
    let Ok(results) = rxing::helpers::detect_multiple_in_luma_with_hints(luma.to_vec(), width, height, &mut hints) else {
        return;
    };
    let inv = 1.0 / scale;
    for item in results {
        let Some(text) = clean_text(item.getText()) else { continue };
        let pts = item.getPoints();
        if pts.len() < 2 { continue; }
        let left = pts.iter().map(|p| p.x).fold(f32::MAX, f32::min) * inv;
        let right = pts.iter().map(|p| p.x).fold(f32::MIN, f32::max) * inv;
        let top = pts.iter().map(|p| p.y).fold(f32::MAX, f32::min) * inv;
        let bottom = pts.iter().map(|p| p.y).fold(f32::MIN, f32::max) * inv;
        let w = (right - left).round().max(1.0) as i32;
        let h = (bottom - top).round().max(1.0) as i32;
        if w < 6 || h < 4 { continue; }
        let format = format!("{:?}", item.getBarcodeFormat()).replace('_', " ");
        push_unique(into, BarcodeHit {
            text,
            format,
            center_x: (left + right) / 2.0,
            center_y: (top + bottom) / 2.0,
            width: w,
            height: h,
        });
    }
}

pub(crate) fn decode_barcodes(png: &[u8]) -> Result<Vec<BarcodeHit>, String> {
    let decoded = image::load_from_memory(png)
        .map_err(|error| format!("识码图片无法解码：{error}"))?
        .to_rgba8();
    let (orig_w, orig_h) = decoded.dimensions();
    if orig_w < 8 || orig_h < 8 { return Ok(Vec::new()); }
    let scale = scan_scale(orig_w, orig_h, MAX_SCAN_EDGE);
    let sized = if scale < 1.0 {
        image::imageops::resize(
            &decoded,
            ((orig_w as f32 * scale).round() as u32).max(1),
            ((orig_h as f32 * scale).round() as u32).max(1),
            image::imageops::FilterType::Triangle,
        )
    } else { decoded };
    let (w, h) = sized.dimensions();
    let luma: Vec<u8> = sized.pixels().map(|p| {
        let [r, g, b, a] = p.0;
        let lum = (u32::from(r) * 299 + u32::from(g) * 587 + u32::from(b) * 114) / 1000;
        ((lum * u32::from(a) + 255 * (255 - u32::from(a))) / 255) as u8
    }).collect();
    let mut hits = Vec::new();
    scan_luma(&luma, w, h, scale, &mut hits);
    let inverted: Vec<u8> = luma.iter().map(|v| 255 - v).collect();
    scan_luma(&inverted, w, h, scale, &mut hits);
    Ok(hits)
}

#[tauri::command]
pub(crate) async fn screenshot_decode_barcodes(png_base64: String) -> Result<Vec<BarcodeHit>, String> {
    super::runtime::require_enabled()?;
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64.as_bytes())
        .map_err(|error| format!("图片数据无法解码：{error}"))?;
    tauri::async_runtime::spawn_blocking(move || decode_barcodes(&bytes))
        .await
        .map_err(|error| format!("识码任务失败：{error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_budget_and_dedupe_bound_work_and_keep_distinct_symbols() {
        assert_eq!(scan_scale(800, 600, 1600), 1.0);
        assert!((scan_scale(3200, 1600, 1600) - 0.5).abs() < 1e-6);
        assert!(clean_text("  \n").is_none() && clean_text("a\0b").is_none());
        let base = BarcodeHit { text: "hello".into(), format: "QR CODE".into(), center_x: 100.0, center_y: 50.0, width: 40, height: 40 };
        let mut hits = Vec::new();
        push_unique(&mut hits, base.clone());
        push_unique(&mut hits, BarcodeHit { center_x: 103.0, ..base.clone() });
        push_unique(&mut hits, BarcodeHit { center_x: 300.0, ..base });
        assert_eq!(hits.len(), 2);
    }
}
