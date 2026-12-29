mod agent_approval;
mod app_log;
mod agent_status;
mod clipboard_history;
mod clipboard_window;
mod config_transfer;
mod file_icons;
mod file_shelf;
mod holidays;
mod island;
mod lyrics;
mod media_control;
mod media_plugins;
mod legacy_migration;
mod plugin_host;
mod eye_care;
mod external_storage;
mod local_disk;
mod everything;
mod device_battery;
mod release_flags;
mod messenger_activation;
mod notification_diagnostics;
mod mail;
mod qq_notifications;
mod notification_capture;
mod telegram_notifications;
mod settings_window;
mod system;
mod translation;
mod tray;
mod office_im;
mod screenshot;
mod window_topmost;
mod weather;
mod wechat_reminders;
mod win32;

use tauri::{Manager, WindowEvent};

/// Chains each module's `tauri_commands!` list into a single `generate_handler!`.
macro_rules! collect_commands {
    ([$($done:tt)*]) => {
        tauri::generate_handler![$($done)*]
    };
    ([$($done:tt)*] $module:ident $(; $rest:ident)*) => {
        $module::tauri_commands!(collect_commands [$($done)*] $($rest);*)
    };
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    system::startup::note_launch();
    let verification_identifier = notification_diagnostics::verification_identifier();
    let isolated = verification_identifier.is_some();
    // Migrate the old app-data roots before Tauri creates its first WebView; if that fails, stop
    // here rather than let Tauri create empty new ones (the next launch retries).
    // A verification instance already has its own roots and must leave real startup entries alone.
    if !isolated && !legacy_migration::run() {
        return;
    }
    media_plugins::handle_startup();
    agent_status::uninstall::handle_startup();
    // tao 0.37 creates every window with WS_CAPTION first; strip the main stage's
    // caption in HCBT_CREATEWND so DWM never caches a titled frame (#252).
    win32::island_stage::install_creation_guard();
    let mut context = tauri::generate_context!();
    if let Some(identifier) = verification_identifier {
        context.config_mut().identifier = identifier;
    }
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !system::startup::is_startup_command(args.iter().skip(1)) {
                tray::on_relaunch(app);
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::Destroyed) {
                screenshot::cleanup_pin(window.app_handle(), window.label());
                if window.label() == screenshot::window::WINDOW_LABEL { screenshot::window::destroyed(window.app_handle()); }
            }
            if window.label() == "translation" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
                return;
            }
            if window.label() != island::WINDOW_LABEL {
                return;
            }

            if let WindowEvent::Moved(position) = event {
                island::record_dragged_position(*position);
            }

            // Native Acrylic/Region is intentionally not reapplied on DPI
            // changes. Liquid glass is rendered inside the island element.
        })
        .setup(move |app| {
            config_transfer::prepare(app.handle());
            // First, so whatever goes wrong while the rest starts is in the log.
            app_log::init(app.handle());
            tray::build_tray(app)?;
            clipboard_history::init(app.handle());
            translation::init(app.handle());
            if let Err(error) = file_shelf::init(app.handle()) {
                eprintln!("failed to initialize the file shelf: {error}");
            }
            screenshot::init(app.handle());
            if let Err(error) = agent_approval::init(app.handle()) {
                eprintln!("failed to start the agent approval endpoint: {error}");
            }
            if let Err(error) = mail::init(app.handle()) {
                eprintln!("failed to initialize QQ mail: {error}");
            }
            notification_capture::init(app.handle());
            if let Err(error) = qq_notifications::init(app.handle()) {
                eprintln!("failed to initialize QQ notifications: {error}");
            }
            if let Err(error) = telegram_notifications::init(app.handle()) {
                eprintln!("failed to initialize Telegram notifications: {error}");
            }
            if let Err(error) = wechat_reminders::init(app.handle()) {
                eprintln!("failed to initialize WeChat reminders: {error}");
            }
            if let Err(error) = office_im::init(app.handle()) {
                eprintln!("failed to initialize office reminders: {error}");
            }
            if let Err(error) = notification_diagnostics::start(app.handle()) {
                eprintln!("failed to initialize notification diagnostics: {error}");
            }
            if let Ok(window) = island::main_window(app.handle()) {
                island::start_taskbar_tracking(window.clone());
                island::start_gpu_adapter_watch(window.clone());
                // apply_stage_geometry moves/resizes the still-hidden window, which
                // sends WM_NCPAINT. Do that only after the caption is gone, otherwise
                // those first non-client pixels stay in the layered surface (#252).
                // SetWindowSubclass refuses any thread but the one owning the HWND,
                // so queue the native frame fix on the main thread like composition.rs.
                let stage = window.clone();
                let (tx, rx) = std::sync::mpsc::sync_channel(1);
                let on_main = stage.clone();
                let queued = stage.run_on_main_thread(move || {
                    let _ = tx.send(on_main.hwnd().is_ok_and(win32::island_stage::install));
                });
                let protected = queued.is_ok()
                    && rx.recv_timeout(std::time::Duration::from_secs(1)).unwrap_or(false);
                if !protected {
                    app_log::event(app_log::Category::Window, "stage_frame", &[("reason", "install_failed")]);
                    eprintln!("failed to protect the island window's native frame or Alt+Tab state");
                }
                if let Err(error) = island::apply_stage_geometry(
                    &window,
                    island::IslandWindowState::default(),
                    false,
                ) {
                    eprintln!("failed to size and position island window: {error}");
                }
                island::start_monitor_follow_loop(window.clone());
                island::start_cursor_passthrough_loop(window.clone());
                island::start_stage_surface_guard(app.handle().clone(), window);
            }
            system::fullscreen::start(app.handle());
            if let Err(error) = plugin_host::init(app.handle()) {
                eprintln!("failed to initialize plugins: {error}");
            }
            app_log::record_plugins(app.handle());
            agent_status::reply_marker::init();
            agent_status::workbuddy_connection::init(app.handle());
            if !isolated {
                agent_status::hook_migration::repair_legacy_hooks(app.handle());
                system::startup::repair_registration();
            }
            Ok(())
        })
        .invoke_handler(collect_commands!([]
            file_shelf;
            mail;
            wechat_reminders;
            office_im;
            qq_notifications;
            telegram_notifications;
            island;
            system;
            agent_status;
            agent_approval;
            media_control;
            media_plugins;
            plugin_host;
            eye_care;
            external_storage;
            local_disk;
            device_battery;
            lyrics;
            clipboard_history;
            translation;
            settings_window
            ; tray
            ; clipboard_window
            ; app_log
            ; config_transfer
            ; weather
            ; screenshot
            ; holidays
            ; notification_capture
            ; window_topmost
            ; everything
        ))
        .build(context)
        .map(|app| {
            app.run(|handle, event| {
                // Tao delivers LoopDestroyed (and thus Exit) before terminating on
                // WM_ENDSESSION. Use the same cleanup for session end and ordinary exit.
                if let tauri::RunEvent::Exit = event {
                    let bounds = clipboard_window::remember_bounds(handle);
                    // Hooks still waiting go back to the terminal rather than hit their timeout.
                    agent_approval::shutdown();
                    window_topmost::shutdown();
                    wechat_reminders::shutdown();
                    external_storage::shutdown();
                    let plugins_stopped = plugin_host::shutdown(handle);
                    app_log::record_shutdown(bounds, plugins_stopped);
                }
            })
        });
    if let Err(error) = result {
        eprintln!("error while running Fly Island: {error}");
        std::process::exit(1);
    }
}
