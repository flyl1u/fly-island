//! Smart slicing of tall clipboard images into several shorter images, cut at blank rows so
//! text and graphics are not split. Used when a captured image exceeds the configured height.

use image::{imageops, RgbaImage};

/// Horizontal-gradient score: blank/uniform rows ~0, text/graphics rows high (theme-independent).
fn row_score(img: &RgbaImage, y: u32) -> u64 {
    let w = img.width();
    if w < 2 {
        return 0;
    }
    let mut score = 0u64;
    let mut prev = img.get_pixel(0, y).0;
    for x in 1..w {
        let p = img.get_pixel(x, y).0;
        for k in 0..3 {
            score += (p[k] as i32 - prev[k] as i32).unsigned_abs() as u64;
        }
        prev = p;
    }
    score
}

/// Cut ranges [start,end) within [min,max] length, preferring blank rows.
pub(crate) fn cuts(height: u32, min_h: u32, max_h: u32, img: &RgbaImage) -> Vec<(u32, u32)> {
    let min_h = min_h.max(16);
    let max_h = max_h.max(min_h + 16);
    let mut out = Vec::new();
    let mut start = 0u32;
    while start < height {
        let target = start.saturating_add(max_h).min(height);
        if target >= height {
            out.push((start, height));
            break;
        }
        let lo = (start + min_h).min(target);
        let mut best = target;
        let mut best_score = u64::MAX;
        let mut y = lo;
        while y <= target {
            let s = row_score(img, y);
            if s <= best_score {
                best_score = s;
                best = y;
            }
            y += 1;
        }
        let cut = best.max(lo);
        out.push((start, cut));
        start = cut;
    }
    out
}

pub(crate) fn segment(img: &RgbaImage, top: u32, bottom: u32) -> RgbaImage {
    imageops::crop_imm(img, 0, top, img.width(), bottom - top).to_image()
}

pub(super) struct SliceLimits {
    pub(super) max_height: u32,
    pub(super) max_items: usize,
}

/// Builds slice history items for a tall image, persisting each via the callback.
pub(crate) fn slice_items(
    img: &RgbaImage,
    original: &str,
    limits: SliceLimits,
    now: i64,
    mut persist: impl FnMut(&str, &RgbaImage) -> Option<super::ClipboardHistoryImage>,
) -> Vec<super::ClipboardHistoryItem> {
    let height = img.height();
    let mut out = Vec::new();
    for (idx, (a, b)) in cuts(height, limits.max_height / 2, limits.max_height, img)
        .into_iter()
        .take(limits.max_items)
        .enumerate()
    {
        let seg = segment(img, a, b);
        let (w, h) = seg.dimensions();
        let hash = super::store::hash_bytes(format!("{original}:{a}:{b}").as_bytes());
        if let Some(image) = persist(&hash, &seg) {
            out.push(super::ClipboardHistoryItem {
                id: super::store::create_item_id(now, &hash),
                kind: super::ClipboardHistoryItemKind::Image,
                hash,
                created_at: now,
                copied_at: now,
                favorite: false,
                note: String::new(),
                preview: format!("{w} × {h} · #{}", idx + 1),
                text: None,
                image: Some(image),
                files: None,
            });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn slices_cover_image_within_limits() {
        let img = RgbaImage::from_pixel(8, 1000, image::Rgba([255, 255, 255, 255]));
        let r = cuts(1000, 100, 300, &img);
        assert_eq!(r.first().unwrap().0, 0);
        assert_eq!(r.last().unwrap().1, 1000);
        for w in r.windows(2) {
            assert_eq!(w[0].1, w[1].0);
        }
        for &(a, b) in &r {
            assert!(b - a <= 300 || b == 1000);
        }
    }
    #[test]
    fn cuts_avoid_text_rows() {
        // white bg with a dark "text" band at rows 250..290; cut should avoid the band.
        let mut img = RgbaImage::from_pixel(8, 600, image::Rgba([255, 255, 255, 255]));
        for y in 250..290 {
            for x in 2..6 {
                img.put_pixel(x, y, image::Rgba([0, 0, 0, 255]));
            }
        }
        let r = cuts(600, 100, 300, &img);
        for &(a, b) in &r {
            assert!(!(250..290).contains(&a) && !(250..290).contains(&b) || b == 600);
        }
    }
}
