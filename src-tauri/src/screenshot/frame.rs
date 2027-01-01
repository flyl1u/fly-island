//! 冻结帧：按下快捷键的那一刻抓下的整块显示器画面。
//!
//! 抓屏在快捷键线程上完成，早于覆盖层的任何窗口操作，所以画面里不会有覆盖层自己。
//! 只保留最新一帧；前端取走后这里就不再持有，免得 4K 画面在内存里留好几份。

use std::sync::Mutex;

use super::capture::ScreenRect;

/// 一次截图的元数据，随 `screenshot-arm` 事件发给覆盖层（前端 `ArmPayload`）。
#[derive(Clone, serde::Serialize)]
pub(crate) struct ArmPayload {
    pub(crate) id: u64,
    pub(crate) recording: bool,
    /// 显示器左上角与物理像素尺寸。
    pub(crate) x: i32,
    pub(crate) y: i32,
    pub(crate) width: u32,
    pub(crate) height: u32,
    /// 覆盖层窗口定位到这块显示器后的 DPI 缩放。
    pub(crate) scale: f64,
    /// 冻结时刻光标的屏幕物理坐标：页面不等鼠标移动就能画放大镜和候选窗口。
    pub(crate) cursor: [i32; 2],
    /// 冻结时刻可见窗口的矩形（屏幕物理像素，最上层在前），用于鼠标吸附。
    pub(crate) windows: Vec<[i32; 4]>,
    /// 与 `windows` 一一对应的可见子控件矩形（各自按面积从小到大排序，供 Tab 逐级切换）。
    pub(crate) children: Vec<Vec<[i32; 4]>>,
}

struct Frozen { id: u64, width: u32, height: u32, rgba: Vec<u8> }

static FRAME: Mutex<Option<Frozen>> = Mutex::new(None);

/// 抓下 `monitor` 并保存，返回尚未填 `scale` 的元数据。
pub(crate) fn freeze(id: u64, monitor: ScreenRect) -> Result<ArmPayload, String> {
    let (width, height, rgba) = super::capture::capture_screen(monitor)?;
    let entries = crate::win32::window_rects::visible_window_entries(None);
    let windows: Vec<[i32; 4]> = entries.iter()
        .map(|(_, rect)| [rect.left, rect.top, rect.right, rect.bottom]).collect();
    let children: Vec<Vec<[i32; 4]>> = entries.iter().take(48).map(|(hwnd, top)| {
        let mut list: Vec<_> = crate::win32::window_rects::child_window_rects(*hwnd).into_iter()
            .filter(|rect| {
                let w = rect.right - rect.left;
                let h = rect.bottom - rect.top;
                rect.left >= top.left && rect.top >= top.top && rect.right <= top.right && rect.bottom <= top.bottom
                    && !(w >= (top.right - top.left) - 8 && h >= (top.bottom - top.top) - 8)
            })
            .map(|rect| [rect.left, rect.top, rect.right, rect.bottom])
            .collect();
        list.sort_by_key(|rect| i64::from(rect[2] - rect[0]) * i64::from(rect[3] - rect[1]));
        list.truncate(80);
        list
    }).collect();
    let cursor = crate::win32::window::cursor_position().map_or([monitor.0, monitor.1], |point| [
        point.x.clamp(monitor.0, monitor.2 - 1), point.y.clamp(monitor.1, monitor.3 - 1),
    ]);
    let mut slot = FRAME.lock().map_err(|error| error.to_string())?;
    if slot.as_ref().is_none_or(|frame| frame.id < id) {
        *slot = Some(Frozen { id, width, height, rgba });
    }
    Ok(ArmPayload { id, recording: false, x: monitor.0, y: monitor.1, width, height, scale: 1.0, cursor, windows, children })
}

/// 取走 `id` 这一帧，编码成 `[宽 u32 LE][高 u32 LE][RGBA...]`。
pub(crate) fn take(id: u64) -> Result<Vec<u8>, String> {
    let frame = {
        let mut slot = FRAME.lock().map_err(|error| error.to_string())?;
        match slot.as_ref() {
            Some(frame) if frame.id == id => slot.take(),
            _ => None,
        }
    };
    let Frozen { width, height, rgba, .. } = frame.ok_or_else(|| "这次截图的画面已失效，请重新截图".to_string())?;
    let mut payload = Vec::with_capacity(8 + rgba.len());
    payload.extend_from_slice(&width.to_le_bytes());
    payload.extend_from_slice(&height.to_le_bytes());
    payload.extend_from_slice(&rgba);
    Ok(payload)
}

/// 会话结束或失败时丢掉没被取走的画面。
pub(crate) fn clear() {
    if let Ok(mut slot) = FRAME.lock() { *slot = None; }
}

pub(super) fn discard(id: u64) {
    if let Ok(mut slot) = FRAME.lock() {
        if slot.as_ref().is_some_and(|frame| frame.id == id) { *slot = None; }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_frame_is_handed_out_once_and_only_to_its_session() {
        *FRAME.lock().unwrap() = Some(Frozen { id: 7, width: 2, height: 1, rgba: vec![1, 2, 3, 4, 5, 6, 7, 8] });
        assert!(take(6).is_err());
        let payload = take(7).unwrap();
        assert_eq!(&payload[..8], &[2, 0, 0, 0, 1, 0, 0, 0]);
        assert_eq!(&payload[8..], &[1, 2, 3, 4, 5, 6, 7, 8]);
        assert!(take(7).is_err(), "the pixels are released after the first read");
    }
}
