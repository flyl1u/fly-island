//! 枚举可见的顶层窗口矩形，供截图时"鼠标停在窗口上自动吸附"使用。
//!
//! 用 DWM 的扩展边框（`DWMWA_EXTENDED_FRAME_BOUNDS`），否则 `GetWindowRect`
//! 会把不可见的阴影边距也算进去，吸附出来的框会比窗口大一圈。

use windows::{
    core::BOOL,
    Win32::{
        Foundation::{HWND, LPARAM, RECT},
        Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS},
        UI::WindowsAndMessaging::{EnumChildWindows, GetWindowRect},
    },
};

/// 一个候选吸附区域，屏幕物理像素。
#[derive(Clone, Copy)]
pub(crate) struct WindowRect {
    pub(crate) left: i32,
    pub(crate) top: i32,
    pub(crate) right: i32,
    pub(crate) bottom: i32,
}

/// 按 z 序（最上层在前）返回可见窗口的矩形；太小或不可见的会被丢掉。
pub(crate) fn visible_window_entries(exclude: Option<HWND>) -> Vec<(HWND, WindowRect)> {
    let mut found = Vec::new();
    let _ = crate::win32::window::for_each_top_level_window(|window| {
        if Some(window) == exclude || !crate::win32::window::is_visible(window) || crate::win32::window::is_minimized(window) {
            return;
        }
        // 其他虚拟桌面、挂起的 UWP 窗口是 cloaked 的：可见标志还在，但屏幕上看不到，不能吸附。
        if is_cloaked(window) {
            return;
        }
        // 工具窗口（托盘弹出菜单等）不参与吸附。
        let (style, ex_style) = crate::win32::window::styles(window);
        const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
        if ex_style & WS_EX_TOOLWINDOW != 0 {
            return;
        }
        let _ = style;
        if let Some(rect) = frame_rect(window) {
            let width = rect.right - rect.left;
            let height = rect.bottom - rect.top;
            // 16px 以下的多半是分隔条、隐藏宿主之类。
            if width >= 16 && height >= 16 {
                found.push((window, rect));
            }
        }
    });
    found
}

pub(crate) fn child_window_rects(parent: HWND) -> Vec<WindowRect> {
    unsafe extern "system" fn visit(child: HWND, data: LPARAM) -> BOOL {
        // SAFETY: `data` points to the caller's Vec which outlives EnumChildWindows on this thread.
        let list = unsafe { &mut *(data.0 as *mut Vec<WindowRect>) };
        if list.len() >= 160 || !crate::win32::window::is_visible(child) || crate::win32::window::is_minimized(child) {
            return BOOL(1);
        }
        let (style, ex_style) = crate::win32::window::styles(child);
        let _ = style;
        if ex_style & 0x0000_0080 != 0 {
            return BOOL(1);
        }
        let mut rect = RECT::default();
        // SAFETY: `rect` is a valid stack RECT and `child` comes from EnumChildWindows.
        if unsafe { GetWindowRect(child, &mut rect) }.is_ok()
            && rect.right - rect.left >= 32 && rect.bottom - rect.top >= 20
        {
            list.push(WindowRect { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
        }
        BOOL(1)
    }
    let mut found = Vec::new();
    // SAFETY: `visit` only writes to the local Vec pointer for the duration of this synchronous call.
    let _ = unsafe { EnumChildWindows(Some(parent), Some(visit), LPARAM(&mut found as *mut _ as isize)) };
    found
}

fn is_cloaked(window: HWND) -> bool {
    let mut cloaked = 0u32;
    // SAFETY: 传入栈上的 u32，长度与 DWMWA_CLOAKED 的 DWORD 类型匹配。
    let result = unsafe {
        DwmGetWindowAttribute(window, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut _, std::mem::size_of::<u32>() as u32)
    };
    result.is_ok() && cloaked != 0
}

fn frame_rect(window: HWND) -> Option<WindowRect> {
    let mut rect = RECT::default();
    // SAFETY: 传入的 RECT 是栈上有效内存，长度与类型匹配。
    let result = unsafe {
        DwmGetWindowAttribute(
            window,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut rect as *mut _ as *mut _,
            std::mem::size_of::<RECT>() as u32,
        )
    };
    if result.is_ok() && rect.right > rect.left && rect.bottom > rect.top {
        return Some(WindowRect { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    }
    crate::win32::window::normal_position(window).map(|rect| WindowRect {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
    })
}
