use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Codec {
    #[default]
    H264,
    H265,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Audio {
    #[default]
    Silent,
    System,
    Microphone,
    Both,
}

impl Audio {
    pub(crate) fn system(self) -> bool { matches!(self, Self::System | Self::Both) }
    pub(crate) fn microphone(self) -> bool { matches!(self, Self::Microphone | Self::Both) }
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Quality { Small, Standard, High }

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Options {
    pub(super) rect: [i32; 4],
    pub(super) fps: u32,
    pub(super) codec: Codec,
    pub(super) audio: Audio,
    pub(super) microphone_id: Option<String>,
    pub(super) cursor: bool,
    pub(super) highlight: bool,
    pub(super) max_height: Option<u32>,
    pub(super) max_minutes: Option<u32>,
    pub(super) folder: Option<PathBuf>,
    quality: Quality,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Geometry {
    pub(crate) left: u32,
    pub(crate) top: u32,
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) output_width: u32,
    pub(crate) output_height: u32,
}

impl Options {
    pub(super) fn geometry(&self, [x, y, w, h]: [i64; 4]) -> Result<Geometry, String> {
        let [left, top, right, bottom] = self.rect.map(i64::from);
        if left < x || top < y || right > x + w || bottom > y + h
            || right - left < 16 || bottom - top < 16
        {
            return Err("Recording area must be at least 16 × 16 pixels and fit on one display.".into());
        }
        if !matches!(self.fps, 15 | 30 | 60) {
            return Err("Unsupported recording frame rate.".into());
        }
        let width = (right - left) as u32;
        let height = (bottom - top) as u32;
        let limit = self.max_height.unwrap_or(height).clamp(16, height);
        let output_width = ((u64::from(width) * u64::from(limit)) / u64::from(height)) as u32;
        Ok(Geometry {
            left: (left - x) as u32,
            top: (top - y) as u32,
            width,
            height,
            // 4:2:0 video encoders require even dimensions.
            output_width: output_width.max(16) & !1,
            output_height: limit & !1,
        })
    }

    pub(super) fn bitrate(&self, geometry: Geometry) -> u32 {
        let factor = match self.quality { Quality::Small => 5, Quality::Standard => 10, Quality::High => 18 };
        let scale = if self.codec == Codec::H265 { 70 } else { 100 };
        (u64::from(geometry.output_width) * u64::from(geometry.output_height) * u64::from(self.fps) * factor * scale / 10_000)
            .clamp(300_000, 80_000_000) as u32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn options() -> Options {
        serde_json::from_value(serde_json::json!({
            "rect": [-1919, 1, -2, 1080], "fps": 30, "codec": "h265", "audio": "both",
            "cursor": true, "highlight": true, "maxHeight": 720, "quality": "standard"
        })).unwrap()
    }

    #[test]
    fn fits_negative_origin_and_scales_to_even_dimensions() {
        let geometry = options().geometry([-1920, 0, 1920, 1080]).unwrap();
        assert_eq!((geometry.left, geometry.top), (1, 1));
        assert_eq!((geometry.width, geometry.height), (1917, 1079));
        assert_eq!((geometry.output_width, geometry.output_height), (1278, 720));
        assert!(options().geometry([0, 0, 1920, 1080]).is_err());
    }
}
