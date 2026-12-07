//! 窗口观测与聚焦。
//!
//! 这里只回答两件事：一堆候选窗口里哪个代表豆包、什么状态才算"已经正常显示出来"；
//! 以及把窗口带到前台时，用哪一套动作才不会把对方弄卡。
//!
//! 关键区别在两种场景：
//! - 豆包本来就在跑，只是被挡住/最小化：可以放开手脚，`SW_RESTORE` / `SW_SHOW` 加置顶闪回都行。
//! - 豆包刚被拉起来：页面可能还在初始化，这时改可见性、强行置顶会让 Chromium 停在第一帧上
//!   不再重绘——渲染进程还活着，键盘输入照常进得去，表现就是"界面卡死、输入正常"。

use super::{Seen, MIN_WINDOW};
use windows::Win32::{
    Foundation::{HWND, RECT},
    System::Threading::{AttachThreadInput, GetCurrentThreadId},
    UI::WindowsAndMessaging::*,
};

/// 窗口当前的显示形态：可见与否，以及窗口矩形大小（够用来区分主窗口和几十像素的辅助小窗）。
#[derive(Clone, Copy, Default)]
pub struct Frame {
    pub visible: bool,
    pub width: i32,
    pub height: i32,
}

impl Frame {
    /// 够不够格当"已经显示出来的主窗口"。
    pub fn shown(&self) -> bool {
        self.visible && self.width >= MIN_WINDOW && self.height >= MIN_WINDOW
    }
}

/// 读窗口的显示形态。`GetWindowRect` 失败时按 0 尺寸处理，这种窗口不会被当成"已显示"。
pub unsafe fn window_frame(hwnd: HWND) -> Frame {
    let mut rect = RECT::default();
    let sized = unsafe { GetWindowRect(hwnd, &mut rect) }.is_ok();
    Frame {
        visible: unsafe { IsWindowVisible(hwnd).as_bool() },
        width: if sized { rect.right - rect.left } else { 0 },
        height: if sized { rect.bottom - rect.top } else { 0 },
    }
}

/// 选哪个窗口代表豆包。正常只有一个；真有多个时优先前台那个，其次句柄最小的那个，
/// 这样同一组窗口每次算出来的结果完全一样，卡片不会在两行之间来回跳。
pub fn best_window(windows: &[Seen], foreground: isize) -> Option<&Seen> {
    windows
        .iter()
        .find(|window| window.hwnd == foreground)
        .or_else(|| windows.iter().min_by_key(|window| window.hwnd))
}

/// 已经正常显示出来的主窗口：可见且够大。选择规则和 [`best_window`] 一样（前台优先、其次句柄最小），
/// 只是先把启动初期的辅助小窗筛掉。
pub fn shown_window(windows: &[Seen], foreground: isize) -> Option<&Seen> {
    let shown: Vec<&Seen> = windows
        .iter()
        .filter(|window| window.frame.shown())
        .collect();
    shown
        .iter()
        .find(|window| window.hwnd == foreground)
        .or_else(|| shown.iter().min_by_key(|window| window.hwnd))
        .copied()
}

/// 把已经在跑的窗口带到前台：最小化就恢复、被藏起来就显示，再抢一次前台。
pub unsafe fn focus_window(hwnd: HWND) -> bool {
    if unsafe { IsIconic(hwnd).as_bool() } {
        let _ = unsafe { ShowWindowAsync(hwnd, SW_RESTORE) };
    } else if !unsafe { IsWindowVisible(hwnd).as_bool() } {
        let _ = unsafe { ShowWindowAsync(hwnd, SW_SHOW) };
    }
    let foreground = unsafe { GetForegroundWindow() };
    let current = unsafe { GetCurrentThreadId() };
    let other = if foreground.0.is_null() {
        0
    } else {
        unsafe { GetWindowThreadProcessId(foreground, None) }
    };
    let attached = other != 0
        && other != current
        && unsafe { AttachThreadInput(other, current, true).as_bool() };
    let _ = unsafe { BringWindowToTop(hwnd) };
    let _ = unsafe {
        SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        )
    };
    let _ = unsafe {
        SetWindowPos(
            hwnd,
            Some(HWND_NOTOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        )
    };
    let _ = unsafe { SetForegroundWindow(hwnd) };
    let focused = unsafe { GetForegroundWindow() }.0 == hwnd.0;
    if attached {
        let _ = unsafe { AttachThreadInput(other, current, false) };
    }
    focused
}

/// 刚拉起来的窗口用的温和聚焦：已经是前台就什么都不做，最小化了就恢复，其余只抢一次前台。
///
/// 刻意不做 [`focus_window`] 里那套 `ShowWindowAsync(SW_SHOW)` + 置顶闪回 + `BringWindowToTop`。
pub unsafe fn reveal_window(hwnd: HWND) -> bool {
    if unsafe { GetForegroundWindow() }.0 == hwnd.0 {
        return true;
    }
    if unsafe { IsIconic(hwnd).as_bool() } {
        let _ = unsafe { ShowWindowAsync(hwnd, SW_RESTORE) };
    }
    let foreground = unsafe { GetForegroundWindow() };
    let current = unsafe { GetCurrentThreadId() };
    let other = if foreground.0.is_null() {
        0
    } else {
        unsafe { GetWindowThreadProcessId(foreground, None) }
    };
    let attached = other != 0
        && other != current
        && unsafe { AttachThreadInput(other, current, true).as_bool() };
    let _ = unsafe { SetForegroundWindow(hwnd) };
    let focused = unsafe { GetForegroundWindow() }.0 == hwnd.0;
    if attached {
        let _ = unsafe { AttachThreadInput(other, current, false) };
    }
    focused
}
