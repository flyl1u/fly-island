//! Main island window: Tauri commands, window access, and the submodules for state,
//! stage geometry, liquid glass, cursor passthrough and top-edge attachment.

pub(crate) mod glass_capture;
pub(crate) mod focus;
mod composition;
mod corridor;
mod diagnostics;
mod follow;
mod geometry;
mod glass;
mod gpu_adapter;
pub(crate) mod memory;
pub(crate) mod outside_click;
pub(crate) mod passthrough;
mod state;
pub(crate) mod top_edge;

#[cfg(test)]
mod tests;

use serde::Deserialize;
use std::{
    sync::{atomic::Ordering, PoisonError},
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use geometry::{
    monitor_for_island_position, DEFAULT_EXPANDED_ISLAND_HEIGHT, EXPANDED_ISLAND_HEIGHT_RANGE,
    MAX_COLLAPSED_CORNER_RADIUS, MAX_COLLAPSED_ISLAND_HEIGHT, MAX_COLLAPSED_ISLAND_WIDTH, MAX_CORNER_RADIUS,
    MIN_COLLAPSED_CORNER_RADIUS, MIN_COLLAPSED_ISLAND_HEIGHT, MIN_COLLAPSED_ISLAND_WIDTH, MIN_CORNER_RADIUS,
    MIN_EXPANDED_ISLAND_HEIGHT, MAX_TUCKED_EDGE_HEIGHT, MIN_TUCKED_EDGE_HEIGHT,
    POSITION_ANIMATION_GENERATION,
};
use glass::{apply_glass_material, parse_hex_color};
use crate::win32;
use state::{mutate_window_state, read_window_state, window_state, CornerShape, IslandMode, MonitorFollow};

pub(crate) use geometry::{apply_stage_geometry, start_taskbar_tracking};
pub(crate) use gpu_adapter::start_gpu_adapter_watch;
pub(crate) use follow::start_monitor_follow_loop;
pub(crate) use passthrough::start_cursor_passthrough_loop;
pub(crate) use state::{record_dragged_position, IslandPosition, IslandWindowState};

pub(crate) const WINDOW_LABEL: &str = "main";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IslandLayout {
    collapsed_scale: f64,
    expanded_scale: f64,
    margin_y: f64,
}

#[tauri::command]
pub fn set_island_layout(app: AppHandle, layout: IslandLayout) -> Result<(), String> {
    let window = main_window(&app)?;
    let state = mutate_window_state(|state| {
        state.collapsed_scale = layout.collapsed_scale.clamp(0.75, 1.4);
        state.expanded_scale = layout.expanded_scale.clamp(0.75, 1.4);
        state.margin_y = layout.margin_y.clamp(0.0, 160.0);
        *state
    });
    apply_stage_geometry(&window, state, false)
}

#[tauri::command]
#[expect(
    clippy::too_many_arguments,
    reason = "each argument is a named field of the set_island_interaction IPC contract"
)]
pub fn set_island_interaction(
    app: AppHandle,
    mode: String,
    collapsed_scale: f64,
    expanded_scale: f64,
    margin_y: Option<f64>,
    expanded_height: Option<f64>,
    collapsed_width: Option<f64>,
    collapsed_height: Option<f64>,
    custom_position: Option<IslandPosition>,
    is_tucked: Option<bool>,
    tuck_style: Option<String>,
    tuck_edge_height: Option<f64>,
    animate_position: Option<bool>,
    glass_enabled: Option<bool>,
    glass_intensity: Option<f64>,
    glass_tint: Option<String>,
    corner_radius: Option<f64>,
    collapsed_corner_radius: Option<f64>,
    corner_shape: Option<String>,
    monitor_follow: Option<String>,
    position_locked: Option<bool>,
    notice_width: Option<f64>,
    notice_height: Option<f64>,
    click_through: Option<bool>,
) -> Result<String, String> {
    let window = main_window(&app)?;
    let mode = IslandMode::from_value(&mode)?;
    let previous_state = read_window_state();
    let collapsed_scale = collapsed_scale.clamp(0.75, 1.4);
    let collapsed_height = collapsed_height.filter(|height| height.is_finite())
        .map(|height| height.clamp(MIN_COLLAPSED_ISLAND_HEIGHT, MAX_COLLAPSED_ISLAND_HEIGHT))
        .unwrap_or(previous_state.collapsed_height);
    let position_state = IslandWindowState { collapsed_scale, collapsed_height, ..previous_state };
    let next_is_tucked = is_tucked.unwrap_or(false);
    let remembered_position = geometry::remember_position_before_tuck(&window, previous_state, next_is_tucked)?;
    let restored_custom_position = previous_state.custom_position.or_else(|| {
        custom_position.filter(|position| {
            monitor_for_island_position(&window, *position, position_state)
                .ok()
                .flatten()
                .is_some()
        })
    });
    let state = mutate_window_state(|state| {
        state.mode = mode;
        state.is_tucked = next_is_tucked;
        state.tuck_style = state::TuckStyle::from_value(tuck_style.as_deref());
        if let Some(height) = tuck_edge_height.filter(|height| height.is_finite()) {
            state.tuck_edge_height = height.clamp(MIN_TUCKED_EDGE_HEIGHT, MAX_TUCKED_EDGE_HEIGHT);
        }
        state.position_locked = position_locked.unwrap_or(false);
        state.collapsed_scale = collapsed_scale;
        state.collapsed_height = collapsed_height;
        state.expanded_scale = expanded_scale.clamp(0.75, 1.4);
        if let Some(margin_y) = margin_y {
            state.margin_y = margin_y.clamp(0.0, 160.0);
        }
        if let Some(expanded_height) = expanded_height.filter(|height| height.is_finite()) {
            state.expanded_height = expanded_height.clamp(
                MIN_EXPANDED_ISLAND_HEIGHT,
                DEFAULT_EXPANDED_ISLAND_HEIGHT + EXPANDED_ISLAND_HEIGHT_RANGE,
            );
        }
        if let Some(collapsed_width) = collapsed_width.filter(|width| width.is_finite()) {
            state.collapsed_width =
                collapsed_width.clamp(MIN_COLLAPSED_ISLAND_WIDTH, MAX_COLLAPSED_ISLAND_WIDTH);
        }
        if state.custom_position == previous_state.custom_position && !state.is_dragging {
            state.custom_position = remembered_position.or(restored_custom_position);
        } else if state.custom_position.is_none() {
            state.custom_position = restored_custom_position;
        }
        state.glass_enabled = glass_enabled.unwrap_or(false);
        if let Some(glass_intensity) = glass_intensity {
            state.glass_intensity = glass_intensity.clamp(25.0, 100.0);
        }
        if let Some(glass_tint) = glass_tint.as_deref().and_then(parse_hex_color) {
            state.glass_tint = glass_tint;
        }
        if let Some(corner_radius) = corner_radius {
            state.corner_radius = corner_radius.clamp(MIN_CORNER_RADIUS, MAX_CORNER_RADIUS);
        }
        if let Some(radius) = collapsed_corner_radius.filter(|radius| radius.is_finite()) {
            state.collapsed_corner_radius = Some(radius.clamp(MIN_COLLAPSED_CORNER_RADIUS, MAX_COLLAPSED_CORNER_RADIUS));
        }
        if let Some(corner_shape) = corner_shape.as_deref().and_then(CornerShape::from_value) {
            state.corner_shape = corner_shape;
        }
        if let Some(monitor_follow) = monitor_follow.as_deref().and_then(MonitorFollow::from_value) {
            state.monitor_follow = monitor_follow;
        }
        // Older front ends send neither: the collapsed size, and clicks as before.
        state.notice_size = state::notice_size_within_stage(notice_width, notice_height, collapsed_scale);
        state.click_through = click_through.unwrap_or(false);
        *state
    });
    if state.monitor_follow != previous_state.monitor_follow {
        follow::wake_monitor_follow();
    }
    if previous_state.custom_position.is_some() && state.custom_position != previous_state.custom_position {
        if let Some(position) = state.custom_position {
            let _ = window.emit("island-position-changed", position);
        }
    }
    apply_stage_geometry(
        &window,
        state,
        animate_position.unwrap_or(true) && previous_state.is_tucked != state.is_tucked,
    )?;
    apply_glass_material(&window, state)
}

#[tauri::command]
pub fn start_island_drag(
    app: AppHandle,
    from_header: Option<bool>,
    with_ctrl: Option<bool>,
) -> Result<(), String> {
    let window = main_window(&app)?;
    let current_state = read_window_state();

    let allow_expanded = from_header.unwrap_or(false) || with_ctrl.unwrap_or(false);
    if !current_state.can_start_drag(allow_expanded) {
        crate::app_log::event(crate::app_log::Category::Island, "drag_blocked", &[("reason", "drag_not_allowed")]);
        return Ok(());
    }

    drag_island(window, current_state)
}

fn drag_island(window: WebviewWindow, current_state: IslandWindowState) -> Result<(), String> {
    if current_state.is_tucked || current_state.is_dragging {
        return Ok(());
    }

    let position = window.outer_position().map_err(|error| error.to_string())?;
    POSITION_ANIMATION_GENERATION.fetch_add(1, Ordering::SeqCst);
    mutate_window_state(|state| {
        state.custom_position = Some(IslandPosition {
            x: position.x,
            y: position.y,
        });
        state.is_dragging = true;
        *state
    });
    top_edge::set_attached(&window, false);

    if let Err(error) = window.start_dragging() {
        crate::app_log::event(crate::app_log::Category::Island, "drag_blocked", &[("reason", "native_drag_failed")]);
        mutate_window_state(|state| {
            state.is_dragging = false;
            state.custom_position = current_state.custom_position;
            *state
        });
        return Err(error.to_string());
    }
    crate::app_log::event(crate::app_log::Category::Island, "drag_start", &[("reason", "pointer"), ("position", &format!("{},{}", position.x, position.y))]);

    thread::spawn(move || {
        while win32::input::is_left_button_down() {
            thread::sleep(Duration::from_millis(8));
        }
        thread::sleep(Duration::from_millis(8));

        let final_position = window.outer_position().ok().map(|position| {
            top_edge::snap_to_top(
                &window,
                IslandPosition {
                    x: position.x,
                    y: position.y,
                },
            )
        });
        let did_finish_drag = {
            let mut state = window_state().lock().unwrap_or_else(PoisonError::into_inner);
            if !state.is_dragging {
                false
            } else {
                state.is_dragging = false;
                if let Some(position) = final_position {
                    state.custom_position = Some(position);
                }
                true
            }
        };

        if did_finish_drag {
            if let Some(position) = final_position {
                let attached = read_window_state().top_attached;
                crate::app_log::event(crate::app_log::Category::Island, "drag_end", &[
                    ("reason", if attached { "drag_to_edge" } else { "pointer_release" }), ("position", &format!("{},{}", position.x, position.y)),
                ]);
                let _ = window.emit("island-position-changed", position);
            } else {
                crate::app_log::event(crate::app_log::Category::Island, "drag_end", &[("reason", "position_unavailable")]);
            }
        }
    });

    Ok(())
}

#[tauri::command]
pub fn reset_island_position(app: AppHandle) -> Result<(), String> {
    let window = main_window(&app)?;
    let state = mutate_window_state(|state| {
        state.custom_position = None;
        state.is_dragging = false;
        *state
    });

    apply_stage_geometry(&window, state, false)
}

#[tauri::command]
pub fn minimize_island(app: AppHandle) -> Result<(), String> {
    crate::app_log::event(crate::app_log::Category::Island, "tray_hide", &[("reason", "minimize_button")]);
    hide_island(&app);
    Ok(())
}

#[tauri::command]
pub fn show_ready_island(app: AppHandle) -> Result<(), String> {
    // At sign-in the island appears without taking the focus: forcing the foreground there
    // (AttachThreadInput into whatever is starting up) only fights the desktop and other apps.
    show_island_window(&app, !crate::system::startup::launched_at_startup())
}

pub(crate) fn main_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window(WINDOW_LABEL)
        .ok_or_else(|| "Main island window was not found.".to_string())
}

pub(crate) fn show_island(app: &AppHandle) -> Result<(), String> {
    // A summon ends game mode's hold on the island; the full-screen check restores it if needed.
    crate::system::fullscreen::end_for_summon(app);
    show_island_window(app, true)
}

fn show_island_window(app: &AppHandle, focus: bool) -> Result<(), String> {
    let window = main_window(app)?;
    apply_stage_geometry(&window, read_window_state(), false)?;
    // tao can re-add the caption between startup and the first show; drop it again
    // so Windows never paints a white title bar behind the transparent stage (#252).
    if let Ok(hwnd) = window.hwnd() {
        win32::island_stage::enforce_frameless(hwnd);
    }
    window.show().map_err(|error| error.to_string())?;
    // The first show presents the layered surface built before install() removed tao's
    // caption styles; erase those stale non-client pixels once the window is mapped.
    if let Ok(hwnd) = window.hwnd() {
        win32::island_stage::refresh_stage_surface(hwnd);
        log_stage_pixel("show_refresh", hwnd);
    }
    // WebView2's first composition can queue another WM_NCPAINT after show();
    // rebuild the frame once on the next tick as a geometry-neutral fallback.
    static DEFERRED_REFRESH_DONE: std::sync::atomic::AtomicBool =
        std::sync::atomic::AtomicBool::new(false);
    if !DEFERRED_REFRESH_DONE.swap(true, Ordering::SeqCst) {
        let app = app.clone();
        let window = window.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(450));
            let _ = app.run_on_main_thread(move || {
                if let Ok(hwnd) = window.hwnd() {
                    let ok = win32::island_stage::refresh_stage_surface(hwnd);
                    log_stage_pixel(if ok { "deferred_refresh_ok" } else { "deferred_refresh_failed" }, hwnd);
                }
            });
        });
    }
    if focus {
        crate::system::window_focus::focus_window(&window)?;
    }
    if let Ok(hwnd) = window.hwnd() {
        win32::taskbar_edge::raise_topmost(hwnd);
    }
    Ok(())
}

fn log_stage_pixel(event: &'static str, hwnd: windows::Win32::Foundation::HWND) {
    let pixel = win32::island_stage::stage_top_pixel(hwnd)
        .map(|p| format!("{:02x}{:02x}{:02x}", p & 0xFF, (p >> 8) & 0xFF, (p >> 16) & 0xFF))
        .unwrap_or_else(|| "none".to_string());
    crate::app_log::event(
        crate::app_log::Category::Window,
        "stage_frame",
        &[("event", event), ("pixel", &pixel)],
    );
}

/// Heal a caption frame that DWM resurrects from its cache after a geometry or
/// composition change (#252). Geometry-neutral and skipped while the stage is hidden.
pub(crate) fn start_stage_surface_guard(app: AppHandle, window: WebviewWindow) {
    thread::spawn(move || {
        for _ in 0..60 {
            thread::sleep(Duration::from_millis(400));
            if !window.is_visible().unwrap_or(false) {
                continue;
            }
            let Ok(hwnd) = window.hwnd() else { continue; };
            if !win32::island_stage::caption_pixels_present(hwnd) {
                continue;
            }
            let app = app.clone();
            let window = window.clone();
            let _ = app.run_on_main_thread(move || {
                if let Ok(hwnd) = window.hwnd() {
                    if win32::island_stage::caption_pixels_present(hwnd) {
                        let ok = win32::island_stage::refresh_stage_surface(hwnd);
                        log_stage_pixel(if ok { "heal_ok" } else { "heal_failed" }, hwnd);
                    }
                }
            });
        }
    });
}

pub(crate) fn hide_island(app: &AppHandle) {
    POSITION_ANIMATION_GENERATION.fetch_add(1, Ordering::SeqCst);
    if let Ok(window) = main_window(app) {
        let _ = window.hide();
    }
}

/// Game mode's quiet changed (see `state::set_game_quiet`).
#[tauri::command]
pub fn set_island_game_quiet(quiet: bool) {
    state::set_game_quiet(quiet);
}

#[tauri::command]
pub fn get_island_top_attachment() -> bool {
    top_edge::is_attached()
}

/// This module's Tauri commands. `lib.rs` chains every module's list into one
/// `generate_handler!`, so adding a command only touches this file.
macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::island::set_island_layout,
            crate::island::set_island_interaction,
            crate::island::start_island_drag,
            crate::island::reset_island_position,
            crate::island::get_island_top_attachment,
            crate::island::memory::set_island_webview_memory_low,
            crate::island::set_island_game_quiet,
            crate::island::show_ready_island,
            crate::island::minimize_island,
            crate::island::focus::take_island_hover_focus,
            crate::island::focus::release_island_hover_focus,
            crate::island::outside_click::set_island_outside_click_watch,
            crate::island::glass_capture::start_glass_capture,
            crate::island::glass_capture::set_glass_capture_region,
            crate::island::glass_capture::stop_glass_capture,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;
