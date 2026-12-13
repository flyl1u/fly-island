//! Desktop executables the window picker can identify by name.

use std::{collections::{BTreeMap, HashSet}, fs, path::Path};

use serde::Serialize;
use windows::{
    core::{HSTRING, Interface, PCWSTR},
    Win32::{
        System::Com::{CoCreateInstance, IPersistFile, CLSCTX_INPROC_SERVER, STGM_READ},
        UI::Shell::{IShellLinkW, ShellLink, SLGP_RAWPATH},
    },
};

use super::{com::ComApartment, known_folder, process, window};

#[derive(Serialize)]
pub(crate) struct DesktopApp {
    pub executable: String,
    pub name: String,
}

pub(crate) fn list() -> Vec<DesktopApp> {
    let mut apps = BTreeMap::new();
    if let Ok(_apartment) = ComApartment::multithreaded() {
        for folder in known_folder::programs() {
            add_start_menu_apps(&folder, 8, &mut apps);
        }
    }
    let mut seen_pids = HashSet::new();
    let _ = window::for_each_top_level_window(|handle| {
        if !window::is_visible(handle) || window::root_owner(handle) != handle
            || window::window_text(handle, 2).is_empty()
        {
            return;
        }
        let pid = process::window_process_id(handle);
        if pid == 0 || pid == std::process::id() || !seen_pids.insert(pid) {
            return;
        }
        let Some(path) = process::image_path(pid) else { return };
        let Some((key, name)) = executable_entry(Path::new(&path)) else { return };
        apps.entry(key).or_insert(name);
    });
    apps.into_iter()
        .map(|(executable, name)| DesktopApp { executable, name })
        .collect()
}

fn add_start_menu_apps(folder: &Path, remaining_depth: u8, apps: &mut BTreeMap<String, String>) {
    let Ok(entries) = fs::read_dir(folder) else { return };
    for entry in entries.flatten() {
        let Ok(kind) = entry.file_type() else { continue };
        let path = entry.path();
        if kind.is_dir() && remaining_depth > 0 {
            add_start_menu_apps(&path, remaining_depth - 1, apps);
        } else if kind.is_file() && path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("lnk")) {
            let Some(name) = path.file_stem().and_then(|stem| stem.to_str()) else { continue };
            let Some((key, _)) = shortcut_executable(&path) else { continue };
            apps.entry(key).or_insert_with(|| name.to_owned());
        }
    }
}

fn shortcut_executable(path: &Path) -> Option<(String, String)> {
    let path = HSTRING::from(path.as_os_str());
    // SAFETY: the caller initialized COM on this thread, and the link is loaded read-only.
    let link: IShellLinkW = unsafe { CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER) }.ok()?;
    let file: IPersistFile = link.cast().ok()?;
    // SAFETY: the path is NUL-terminated and lives through the call.
    unsafe { file.Load(PCWSTR(path.as_ptr()), STGM_READ) }.ok()?;
    let mut target = [0u16; 260];
    // SAFETY: the output buffer and its length match; no optional find data requested.
    // Read the stored target without resolving, opening or executing it.
    unsafe { link.GetPath(&mut target, std::ptr::null_mut(), SLGP_RAWPATH.0 as u32) }.ok()?;
    let end = target.iter().position(|&unit| unit == 0)?;
    executable_entry(Path::new(&String::from_utf16_lossy(&target[..end])))
}

fn executable_entry(path: &Path) -> Option<(String, String)> {
    let file = path.file_name()?.to_str()?;
    let stem = path.file_stem()?.to_str()?;
    let key = file.to_ascii_lowercase();
    if path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
        && !matches!(key.as_str(), "fly-island.exe" | "applicationframehost.exe"
            | "rundll32.exe" | "update.exe" | "uninstall.exe" | "unins000.exe")
    {
        Some((key, stem.to_owned()))
    } else {
        None
    }
}
