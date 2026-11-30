//! Launch at startup through the current user's Run key.
//!
//! The Run value (its name stays `Fly Island`) starts the app with [`AUTOSTART_ARG`], so a
//! launch at sign-in can be told from one by hand. At sign-in the desktop, Explorer and every
//! other startup app compete for the machine, so the island then shows without taking the
//! focus and its background services that watch other apps (QQ, WeChat, the NetEase plugin)
//! wait a little and start one after another ([`hold_after_autostart`]). Values written by
//! older versions and entries pointing at a removed installation are repaired in the background
//! when Fly Island is opened by hand.

use std::{
    io::ErrorKind,
    path::Path,
    sync::{Mutex, OnceLock},
    thread,
    time::{Duration, Instant},
};

use windows::Win32::System::Registry::HKEY_CURRENT_USER;

use crate::{legacy_migration, win32::registry};

/// The Run key under `HKEY_CURRENT_USER`.
pub(super) const STARTUP_REGISTRY_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
pub(super) const STARTUP_REGISTRY_VALUE: &str = "Fly Island";
const STARTUP_APPROVED_RUN_KEY: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
/// Passed by the Run value; any other launch has no arguments.
const AUTOSTART_ARG: &str = "--autostart";
const RUN_COMMAND_LIMIT: usize = 260;

static LAUNCHED_AT: OnceLock<Instant> = OnceLock::new();
static REGISTRATION: Mutex<()> = Mutex::new(());

/// Notes when the process started; called first thing in `run()`.
pub(crate) fn note_launch() {
    let _ = LAUNCHED_AT.set(Instant::now());
}

/// Started by the Run value at sign-in.
pub(crate) fn launched_at_startup() -> bool {
    static AT_STARTUP: OnceLock<bool> = OnceLock::new();
    *AT_STARTUP.get_or_init(|| is_startup_command(std::env::args_os().skip(1)))
}

pub(crate) fn is_startup_command(args: impl IntoIterator<Item = impl AsRef<std::ffi::OsStr>>) -> bool {
    args.into_iter().any(|arg| arg.as_ref() == AUTOSTART_ARG)
}

/// Whether this process was started by the Windows Run value.
#[tauri::command]
pub fn is_autostart_launch() -> bool {
    launched_at_startup()
}

/// On a launch at sign-in, blocks the calling background thread until `delay` after the
/// process started; at once otherwise. Each service passes its own delay so they start in turn.
pub(crate) fn hold_after_autostart(delay: Duration) {
    if !launched_at_startup() {
        return;
    }
    let elapsed = LAUNCHED_AT.get_or_init(Instant::now).elapsed();
    if let Some(left) = delay.checked_sub(elapsed) {
        thread::sleep(left);
    }
}

pub(crate) fn startup_value() -> Result<String, String> {
    let executable = std::env::current_exe()
        .map_err(|error| format!("Failed to resolve current executable: {error}"))?;
    checked_command(startup_value_for(&executable))
}

fn startup_value_for(executable: &Path) -> String {
    format!("\"{}\" {AUTOSTART_ARG}", executable.display())
}

fn checked_command(command: String) -> Result<String, String> {
    if command.encode_utf16().count() > RUN_COMMAND_LIMIT {
        return Err("The executable path is too long for Windows launch at startup.".into());
    }
    Ok(command)
}

fn read_value() -> Option<String> {
    registry::read_string(HKEY_CURRENT_USER, STARTUP_REGISTRY_KEY, STARTUP_REGISTRY_VALUE)
}

/// Parses the executable and the remaining arguments from a managed Run entry. Older values
/// without arguments may also be unquoted.
fn registered_command(command: &str) -> Option<(&Path, &str)> {
    let command = command.trim();
    let (path, args) = if let Some(quoted) = command.strip_prefix('"') {
        quoted.split_once('"')?
    } else {
        let end = command.to_ascii_lowercase().match_indices(".exe").find_map(|(index, suffix)| {
            let end = index + suffix.len();
            (end == command.len() || command.as_bytes()[end].is_ascii_whitespace()).then_some(end)
        })?;
        command.split_at(end)
    };
    let path = Path::new(path);
    (path.is_absolute() && path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("exe")))
        .then_some((path, args.trim()))
}

fn repaired_command(command: &str, current: &Path, target_missing: impl FnOnce(&Path) -> bool) -> Option<String> {
    if command.trim().is_empty() {
        return Some(startup_value_for(current));
    }
    let (target, args) = registered_command(command)?;
    if target != current && target_missing(target) {
        return Some(startup_value_for(current));
    }
    // Keep a working installation and any arguments already attached to it.
    let mut quoted = false;
    let has_flag = args.split(|character: char| {
        if character == '"' { quoted = !quoted; }
        character.is_ascii_whitespace() && !quoted
    }).any(|arg| arg.trim_matches('"') == AUTOSTART_ARG);
    if has_flag {
        return (!command.trim_start().starts_with('"') && target.to_string_lossy().contains(' '))
            .then(|| format!("\"{}\" {args}", target.display()));
    }
    let command = startup_value_for(target);
    Some(if args.is_empty() { command } else { format!("{command} {args}") })
}

/// Explorer marks a disabled Run entry with a DWORD state of 3 at the start of its binary blob.
/// Unknown or malformed values are treated as not disabled so the UI only warns on known state.
fn startup_approved_is_disabled(value: &[u8]) -> bool {
    value.len() >= 12 && value[..4] == [3, 0, 0, 0]
}

fn disabled_by_windows() -> bool {
    registry::read_binary(
        HKEY_CURRENT_USER,
        STARTUP_APPROVED_RUN_KEY,
        STARTUP_REGISTRY_VALUE,
    )
    .is_some_and(|value| startup_approved_is_disabled(&value))
}

/// Read-only status of the Task Manager / Startup Apps disable marker.
#[tauri::command]
pub fn is_launch_at_startup_disabled() -> bool {
    read_value().is_some() && disabled_by_windows()
}

/// Repair from a manual launch, keeping Windows' separate Startup Apps setting intact.
pub(crate) fn repair_registration() {
    if launched_at_startup() {
        return;
    }
    tauri::async_runtime::spawn_blocking(|| {
        if let Err(error) = try_repair_registration() {
            eprintln!("failed to repair the startup entry: {error}");
        }
    });
}

fn try_repair_registration() -> Result<(), String> {
    let Some(previous) = read_value() else { return Ok(()); };
    let executable = std::env::current_exe().map_err(|error| error.to_string())?;
    let Some(repaired) = repaired_command(&previous, &executable, |target| {
        match target.metadata() {
            Ok(metadata) => !metadata.is_file(),
            Err(error) => error.kind() == ErrorKind::NotFound,
        }
    }) else { return Ok(()); };
    let _guard = REGISTRATION.lock().map_err(|error| error.to_string())?;
    if read_value().as_deref() == Some(&previous) {
        write_value(&checked_command(repaired)?)?;
    }
    Ok(())
}

#[tauri::command]
pub fn get_launch_at_startup() -> Result<bool, String> {
    Ok(read_value().is_some() || legacy_migration::legacy_startup_value_present())
}

#[tauri::command]
pub fn set_launch_at_startup(enabled: bool) -> Result<(), String> {
    let _guard = REGISTRATION.lock().map_err(|error| error.to_string())?;
    if enabled {
        write_value(&startup_value()?)?;
    } else {
        registry::delete_value(HKEY_CURRENT_USER, STARTUP_REGISTRY_KEY, STARTUP_REGISTRY_VALUE)
            .map_err(|error| format!("Failed to update startup registry: {error}"))?;
    }
    legacy_migration::delete_legacy_startup_value();
    Ok(())
}

fn write_value(command: &str) -> Result<(), String> {
    registry::write_string(HKEY_CURRENT_USER, STARTUP_REGISTRY_KEY, STARTUP_REGISTRY_VALUE, command)
        .map_err(|error| format!("Failed to update startup registry: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repairs_a_removed_installation_even_if_it_already_had_the_startup_argument() {
        let current = Path::new(r"D:\Apps\Fly Island.exe");
        let old = r#""C:\Program Files\Fly Island.exe" --autostart"#;
        assert_eq!(repaired_command(old, current, |_| true), Some(startup_value_for(current)));
        assert_eq!(repaired_command(old, current, |_| false), None);
    }

    #[test]
    fn updates_legacy_working_paths_and_keeps_their_arguments() {
        let current = Path::new(r"D:\Apps\Fly Island.exe");
        let repaired = repaired_command(r#"C:\Program Files\小岛\Fly Island.exe --autostart-old"#, current, |_| false);
        assert_eq!(repaired.as_deref(), Some(r#""C:\Program Files\小岛\Fly Island.exe" --autostart --autostart-old"#));
        assert_eq!(repaired_command(r#"C:\Program Files\Fly Island.exe --autostart"#, current, |_| false).as_deref(),
            Some(r#""C:\Program Files\Fly Island.exe" --autostart"#));
        assert_eq!(repaired_command("shell:AppsFolder", current, |_| false), None);
        assert!(is_startup_command(["--autostart"]));
        assert!(!is_startup_command(["--autostart-old"]));
    }

    #[test]
    fn startup_value_quotes_paths_with_spaces_and_unicode() {
        assert_eq!(
            startup_value_for(Path::new(r"C:\Program Files\小岛\Fly Island.exe")),
            r#""C:\Program Files\小岛\Fly Island.exe" --autostart"#
        );
    }

    #[test]
    fn startup_approved_recognizes_only_the_disabled_dword() {
        assert!(startup_approved_is_disabled(&[3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
        assert!(!startup_approved_is_disabled(&[2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
        assert!(!startup_approved_is_disabled(&[3, 0, 0, 0]));
        assert!(!startup_approved_is_disabled(&[3, 0, 0]));
        assert!(!startup_approved_is_disabled(&[]));
    }

    #[test]
    fn startup_contract_uses_the_current_product_name() {
        assert_eq!(STARTUP_REGISTRY_VALUE, "Fly Island");
    }
}
