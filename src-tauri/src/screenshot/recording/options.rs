use serde::{Deserialize, Serialize};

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
pub(crate) enum Quality { Original, High, #[serde(alias = "small")] Standard }

impl Quality {
    pub(crate) fn preferred_high_profile(self) -> bool { !matches!(self, Self::Standard) }

    pub(crate) fn quality_level(self) -> u32 {
        match self { Self::Original => 97, Self::High => 86, Self::Standard => 73 }
    }
}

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
    pub(super) max_minutes: Option<u32>,
    pub(super) quality: Quality,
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
        // The 4:2:0 encoder requires even dimensions. Discard at most the edge pixel
        // instead of shrinking the entire image to fit a differently sized texture.
        let width = (right - left) as u32 & !1;
        let height = (bottom - top) as u32 & !1;
        let (output_width, output_height) = self.quality.dimensions(width, height);
        Ok(Geometry {
            left: (left - x) as u32,
            top: (top - y) as u32,
            width,
            height,
            output_width,
            output_height,
        })
    }

    pub(super) fn bitrate(&self, geometry: Geometry) -> u32 {
        let (base, reference) = match self.quality {
            Quality::Original => (24_000_000, 1920 * 1080),
            Quality::High => (12_000_000, 1920 * 1080),
            Quality::Standard => (5_000_000, 1280 * 720),
        };
        let scale = if self.codec == Codec::H265 { 75 } else { 100 };
        (u64::from(geometry.output_width) * u64::from(geometry.output_height) * u64::from(self.fps)
            * base * scale / (100 * 30 * reference)).clamp(400_000, 150_000_000) as u32
    }
}

impl Quality {
    fn dimensions(self, width: u32, height: u32) -> (u32, u32) {
        let (mut max_w, mut max_h) = match self {
            Self::Original => return (width, height),
            Self::High => (1920, 1080),
            Self::Standard => (1280, 720),
        };
        if height > width { std::mem::swap(&mut max_w, &mut max_h); }
        if width <= max_w && height <= max_h { return (width, height); }
        if width * max_h >= height * max_w {
            (max_w, (height * max_w / width).max(16) & !1)
        } else {
            ((width * max_h / height).max(16) & !1, max_h)
        }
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
    fn presets_use_physical_pixels_and_have_distinct_budgets() {
        let mut opts = options();
        opts.codec = Codec::H264;
        opts.rect = [-1920, 0, 0, 1080];
        let display = [-1920, 0, 1920, 1080];
        for (quality, size, rate) in [
            (Quality::Original, (1920, 1080), 24_000_000),
            (Quality::High, (1920, 1080), 12_000_000),
            (Quality::Standard, (1280, 720), 5_000_000),
        ] {
            opts.quality = quality;
            let g = opts.geometry(display).unwrap();
            assert_eq!((g.output_width, g.output_height), size);
            assert_eq!(opts.bitrate(g), rate);
        }
        assert_eq!(Quality::High.dimensions(1440, 2560), (1080, 1920));
        assert_eq!(Quality::Original.dimensions(1562, 892), (1562, 892));
    }

    #[test]
    fn fits_negative_origin_and_scales_to_even_dimensions() {
        let geometry = options().geometry([-1920, 0, 1920, 1080]).unwrap();
        assert_eq!((geometry.left, geometry.top), (1, 1));
        assert_eq!((geometry.width, geometry.height), (1916, 1078));
        assert_eq!((geometry.output_width, geometry.output_height), (1278, 720));
        assert!(options().geometry([0, 0, 1920, 1080]).is_err());
    }
}
