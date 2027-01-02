//! Pure OCR character-peak alignment helpers (peak-midpoint rule from DefuSnap/DefuSnap `Ocr/Layout` MIT ideas).

use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RichLine {
    pub(crate) text: String,
    pub(crate) x: i32,
    pub(crate) y: i32,
    pub(crate) width: i32,
    pub(crate) height: i32,
    pub(crate) char_xs: Vec<f32>,
}

fn char_weight(c: char) -> f32 {
    let code = c as u32;
    if (0x1100..=0x115f).contains(&code)
        || (0x2e80..=0xa4cf).contains(&code)
        || (0xac00..=0xd7a3).contains(&code)
        || (0xf900..=0xfaff).contains(&code)
        || (0xff00..=0xff60).contains(&code)
        || (0x3000..=0x303f).contains(&code)
    {
        1.0
    } else if c.is_whitespace() {
        0.45
    } else {
        0.56
    }
}

pub(crate) fn weighted_char_centers(text: &str, left: f32, width: f32) -> Vec<f32> {
    let weights: Vec<f32> = text.chars().map(char_weight).collect();
    let total: f32 = weights.iter().sum::<f32>().max(1e-3);
    let mut cursor = 0.0f32;
    weights
        .iter()
        .map(|w| {
            let center = left + (cursor + w * 0.5) / total * width;
            cursor += w;
            center
        })
        .collect()
}

pub(crate) fn align_centers_to_text(
    raw_chars: &[char],
    raw_centers: &[f32],
    normalized: &str,
    left: f32,
    width: f32,
) -> Vec<f32> {
    if raw_chars.is_empty() || raw_chars.len() != raw_centers.len() || normalized.is_empty() {
        return weighted_char_centers(normalized, left, width);
    }
    let target: Vec<char> = normalized.chars().collect();
    let mut mapped: Vec<Option<f32>> = vec![None; target.len()];
    let mut cursor = 0usize;
    for (t, ch) in target.iter().enumerate() {
        if ch.is_whitespace() { continue; }
        if let Some(pos) = raw_chars.iter().enumerate().skip(cursor).find(|(_, c)| *c == ch).map(|(idx, _)| idx) {
            mapped[t] = Some(raw_centers[pos]);
            cursor = pos + 1;
        }
    }
    let fallback = weighted_char_centers(normalized, left, width);
    for i in 0..target.len() {
        if mapped[i].is_some() { continue; }
        let prev = (0..i).rev().find(|&j| mapped[j].is_some()).and_then(|j| mapped[j]);
        let next = ((i + 1)..target.len()).find(|&j| mapped[j].is_some()).and_then(|j| mapped[j]);
        mapped[i] = Some(match (prev, next) {
            (Some(a), Some(b)) => a + (b - a) * 0.5,
            (Some(a), None) => a,
            (None, Some(b)) => b,
            (None, None) => fallback[i],
        });
    }
    mapped.into_iter().flatten().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collapsed_whitespace_interpolates_between_neighbouring_peaks() {
        let raw: Vec<char> = "a  b".chars().collect();
        let centers = [110.0, 120.0, 140.0, 180.0];
        assert_eq!(align_centers_to_text(&raw, &centers, "a b", 100.0, 100.0), vec![110.0, 145.0, 180.0]);
        let missing = align_centers_to_text(&[], &[], "中文", 10.0, 200.0);
        assert_eq!(missing.len(), 2);
        assert!(missing[0] > 10.0 && missing[1] > missing[0] && missing[1] < 210.0);
    }
}
