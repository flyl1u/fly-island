//! Windows media sessions (SMTC) and the system audio endpoint behind the music page.

mod audio;
mod cover;
mod diagnostics;
pub(crate) mod hotkeys;
mod service;
mod session;
mod session_log;
mod spectrum;
mod timeline;
mod watcher;
mod worker;

#[tauri::command]
pub async fn get_media_diagnostics() -> Result<diagnostics::MediaDiagnostics, String> {
    tauri::async_runtime::spawn_blocking(diagnostics::get)
        .await.map_err(|error| format!("播放器诊断任务失败: {error}"))?
}

#[tauri::command]
pub async fn get_media_state(
    app: tauri::AppHandle,
    target: Option<String>,
) -> Result<service::MediaState, String> {
    let state = tauri::async_runtime::spawn_blocking(move || service::get_state(target))
        .await
        .map_err(|error| format!("Failed to join the media state task: {error}"))??;
    watcher::follow_netease(state.active_session_id.as_deref());
    watcher::keep_alive(&app);
    Ok(state)
}

#[tauri::command]
pub async fn get_audio_level() -> Result<service::AudioLevel, String> {
    tauri::async_runtime::spawn_blocking(service::get_audio_level)
        .await
        .map_err(|error| format!("Failed to join the audio level task: {error}"))?
}

#[tauri::command]
pub fn set_audio_spectrum_active(app: tauri::AppHandle, active: bool) -> Result<(), String> {
    spectrum::set_active(app, active)
}

#[tauri::command]
pub async fn media_play_pause(target: Option<String>) -> Result<service::MediaState, String> {
    run_media_command(service::MediaCommand::PlayPause, target).await
}

#[tauri::command]
pub async fn media_next(target: Option<String>) -> Result<service::MediaState, String> {
    run_media_command(service::MediaCommand::Next, target).await
}

#[tauri::command]
pub async fn media_previous(target: Option<String>) -> Result<service::MediaState, String> {
    run_media_command(service::MediaCommand::Previous, target).await
}

#[tauri::command]
pub async fn media_set_play_mode(
    target: String,
    shuffle: Option<bool>,
    repeat: Option<String>,
) -> Result<session::PlayModeRejections, String> {
    use windows::Media::MediaPlaybackAutoRepeatMode;

    let repeat = match repeat.as_deref() {
        Some("none") => Some(MediaPlaybackAutoRepeatMode::None),
        Some("list") => Some(MediaPlaybackAutoRepeatMode::List),
        Some("track") => Some(MediaPlaybackAutoRepeatMode::Track),
        None => None,
        Some(_) => return Err("Invalid repeat mode.".to_string()),
    };
    tauri::async_runtime::spawn_blocking(move || session::set_play_mode(target, shuffle, repeat))
        .await
        .map_err(|error| format!("Failed to join the play mode task: {error}"))?
}

#[tauri::command]
pub async fn media_seek(
    position_ms: i64,
    target: Option<String>,
) -> Result<service::MediaState, String> {
    tauri::async_runtime::spawn_blocking(move || service::seek(position_ms, target))
        .await
        .map_err(|error| format!("Failed to join the media seek task: {error}"))?
}

#[tauri::command]
pub async fn media_set_volume(level: f32) -> Result<service::MediaState, String> {
    tauri::async_runtime::spawn_blocking(move || service::set_volume(level))
        .await
        .map_err(|error| format!("Failed to join the media volume task: {error}"))?
}

async fn run_media_command(
    command: service::MediaCommand,
    target: Option<String>,
) -> Result<service::MediaState, String> {
    tauri::async_runtime::spawn_blocking(move || service::run_command(command, target))
        .await
        .map_err(|error| format!("Failed to join the media command task: {error}"))?
}

/// This module's Tauri commands. `lib.rs` chains every module's list into one
/// `generate_handler!`, so adding a command only touches this file.
macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::media_control::get_media_state,
            crate::media_control::get_media_diagnostics,
            crate::media_control::hotkeys::set_media_shortcuts,
            crate::media_control::hotkeys::get_media_shortcut_errors,
            crate::media_control::get_audio_level,
            crate::media_control::set_audio_spectrum_active,
            crate::media_control::media_play_pause,
            crate::media_control::media_next,
            crate::media_control::media_previous,
            crate::media_control::media_set_play_mode,
            crate::media_control::media_seek,
            crate::media_control::media_set_volume,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;
