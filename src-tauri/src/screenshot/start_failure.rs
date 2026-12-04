//! 截图启动失败时的诊断日志：前端带来视口与冻结帧尺寸，这里只写数字，不写错误原文。

use serde::Deserialize;

use crate::app_log::{event, Category};

/// 对应 `features/screenshot/api.ts` 的 `ScreenshotStartFailure`。
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StartFailure {
    reason: String,
    viewport_width: f64,
    viewport_height: f64,
    dpr: f64,
    payload_scale: f64,
    region_width: u32,
    region_height: u32,
    frame_width: Option<u32>,
    frame_height: Option<u32>,
}

impl StartFailure {
    /// `native_scale` 是 Tauri 此刻记录的窗口缩放，和页面里的 `dpr` 对比就知道哪一边没跟上。
    pub(crate) fn record(&self, native_scale: Option<f64>) {
        let fields = self.fields(native_scale);
        let borrowed: Vec<(&str, &str)> = fields.iter().map(|(key, value)| (*key, value.as_str())).collect();
        event(Category::Screenshot, "start_failed", &borrowed);
    }

    fn fields(&self, native_scale: Option<f64>) -> Vec<(&'static str, String)> {
        let reason = match self.reason.as_str() {
            reason @ ("viewport" | "frame_size") => reason,
            _ => "other",
        };
        let frame = match (self.frame_width, self.frame_height) {
            (Some(width), Some(height)) => format!("{width}x{height}"),
            _ => "none".into(),
        };
        vec![
            ("reason", reason.into()),
            ("region", format!("{}x{}", self.region_width, self.region_height)),
            ("frame", frame),
            ("viewport", format!("{:.0}x{:.0}", self.viewport_width, self.viewport_height)),
            ("dpr", format!("{:.3}", self.dpr)),
            ("payload_scale", format!("{:.3}", self.payload_scale)),
            ("native_scale", native_scale.map_or_else(|| "unknown".into(), |scale| format!("{scale:.3}"))),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn failure(reason: &str) -> StartFailure {
        StartFailure {
            reason: reason.into(), viewport_width: 960.0, viewport_height: 540.0, dpr: 2.0, payload_scale: 1.0,
            region_width: 1920, region_height: 1080, frame_width: Some(1920), frame_height: Some(1080),
        }
    }

    #[test]
    fn writes_numbers_and_a_known_reason() {
        let fields = failure("viewport").fields(Some(1.0));
        let value = |key| fields.iter().find(|(name, _)| *name == key).map(|(_, value)| value.as_str());
        assert_eq!(value("reason"), Some("viewport"));
        assert_eq!(value("viewport"), Some("960x540"));
        assert_eq!(value("dpr"), Some("2.000"));
        assert_eq!(value("native_scale"), Some("1.000"));
        assert_eq!(value("frame"), Some("1920x1080"));
    }

    #[test]
    fn unknown_reason_and_missing_frame_stay_generic() {
        let mut item = failure("Error: something private");
        item.frame_width = None;
        let fields = item.fields(None);
        assert!(fields.contains(&("reason", "other".into())));
        assert!(fields.contains(&("frame", "none".into())));
        assert!(fields.contains(&("native_scale", "unknown".into())));
    }
}
