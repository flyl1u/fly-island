//! Safe wrappers around Win32 / COM calls. New `unsafe` code lives only in this
//! module; callers elsewhere use the safe functions it exposes.

pub(crate) mod audio;
pub(crate) mod battery;
pub(crate) mod file_version;
pub(crate) mod caption_close;
pub(crate) mod chinese;
pub(crate) mod clipboard;
pub(crate) mod com;
pub(crate) mod desktop_apps;
pub(crate) mod desktop_duplication;
pub(crate) mod device_notify;
pub(crate) mod disk_transfer;
pub(crate) mod drop_files;
pub(crate) mod everything_ipc;
pub(crate) mod file_op;
pub(crate) mod folder_dialog;
pub(crate) mod file_dialog;
pub(crate) mod fonts;
pub(crate) mod gdi_capture;
pub(crate) mod hotkey;
pub(crate) mod icon;
pub(crate) mod ipv4_listeners;
pub(crate) mod island_stage;
pub(crate) mod input;
pub(crate) mod known_folder;
pub(crate) mod message_box;
pub(crate) mod message_window;
pub(crate) mod notification_state;
pub(crate) mod notification_access;
mod notification_wake;
pub(crate) mod toast_activation;
pub(crate) mod ole;
pub(crate) mod process;
pub(crate) mod process_job;
pub(crate) mod process_env;
pub(crate) mod process_memory;
pub(crate) mod process_times;
pub(crate) mod process_tree;
pub(crate) mod registry;
pub(crate) mod shell_hook;
pub(crate) mod shell_open;
pub(crate) mod std_handle;
pub(crate) mod task_switcher;
pub(crate) mod taskbar;
pub(crate) mod taskbar_edge;
pub(crate) mod tree_watch;
pub(crate) mod uia_list;
pub(crate) mod uia_tabs;
pub(crate) mod volume;
pub(crate) mod volume_eject;
pub(crate) mod window;
pub(crate) mod window_topmost;
pub(crate) mod window_rects;
pub(crate) mod webview_memory;
pub(crate) mod webview_gpu;

pub(crate) mod media_plugin_registry;
pub(crate) mod media_plugin_elevation;

pub(crate) mod eye_care;

#[cfg(test)]
pub(crate) mod screen_capture;
pub(crate) mod recording;
pub(crate) mod scroll_input;
pub(crate) mod capture_activation;
pub(crate) mod screenshot_region;
