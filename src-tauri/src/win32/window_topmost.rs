//! A window-lifetime pin. All windows and hooks belong to the existing UI thread.

mod border;

use std::{cell::RefCell, path::Path};

use serde::Deserialize;
use windows::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    System::Diagnostics::Debug::MessageBeep,
    UI::{
        Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK},
        WindowsAndMessaging::{
            GetWindowThreadProcessId, IsHungAppWindow, SetWindowPos, EVENT_OBJECT_CLOAKED,
            EVENT_OBJECT_DESTROY, EVENT_OBJECT_HIDE, EVENT_OBJECT_LOCATIONCHANGE,
            EVENT_OBJECT_UNCLOAKED, EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_MINIMIZEEND, EVENT_SYSTEM_MINIMIZESTART,
            HWND_NOTOPMOST, HWND_TOPMOST, MB_OK, OBJID_WINDOW, SWP_NOACTIVATE, SWP_NOMOVE,
            SWP_NOOWNERZORDER, SWP_NOSIZE, WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS,
            WM_HOTKEY, WS_EX_TOPMOST,
        },
    },
};

use crate::clipboard_history::ShortcutBinding;
use super::{hotkey, message_window, process, window};
use border::Border;

const CLASS: &str = "FlyIslandWindowTopmostHotkey";
const HOTKEY_IDS: [i32; 2] = [1, 2];

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Options {
    pub show_border: bool,
    pub play_sound: bool,
    pub excluded_apps: Vec<String>,
}

impl Options {
    fn excludes(&self, pid: u32) -> bool {
        !self.excluded_apps.is_empty()
            && process::image_path(pid)
                .as_deref()
                .and_then(|path| Path::new(path).file_name()?.to_str())
                .is_some_and(|name| self.excluded_apps.iter().any(|app| app.eq_ignore_ascii_case(name)))
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct WindowIdentity {
    thread: u32,
    pid: u32,
}

impl WindowIdentity {
    fn of(hwnd: HWND) -> Option<Self> {
        let mut pid = 0;
        // SAFETY: the PID output points to a live local. Invalid handles return zero.
        let thread = unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
        (thread != 0).then_some(Self { thread, pid })
    }
}

struct Pin {
    target: HWND,
    identity: WindowIdentity,
    border: Option<Border>,
}

impl Pin {
    fn is_live(&self) -> bool {
        WindowIdentity::of(self.target) == Some(self.identity) && is_topmost(self.target)
    }

    fn release(&self) -> bool {
        !self.is_live() || set_topmost(self.target, false)
    }

    fn update_border(&mut self, show: bool) {
        if !show {
            self.border = None;
        } else if let Some(border) = self.border.as_mut() {
            border.update(self.target);
        } else {
            self.border = Border::new(self.target);
        }
    }
}

#[derive(Default)]
struct Controller {
    receiver: Option<HWND>,
    binding: Option<(i32, u32, u32)>,
    hooks: Vec<HWINEVENTHOOK>,
    pins: Vec<Pin>,
    options: Options,
}

thread_local! {
    static CONTROLLER: RefCell<Controller> = RefCell::new(Controller::default());
}

pub(crate) fn configure(binding: Option<ShortcutBinding>, options: Options) -> Result<(), &'static str> {
    CONTROLLER.with(|controller| {
        let mut controller = controller.borrow_mut();
        let Some(binding) = binding else {
            controller.stop();
            return controller.clear();
        };

        controller.register(&binding)?;
        // Applying a new exclusion also releases any windows already pinned from that app.
        controller.pins.retain_mut(|pin| {
            if !pin.is_live() || (options.excludes(pin.identity.pid) && pin.release()) {
                return false;
            }
            pin.update_border(options.show_border);
            true
        });
        controller.options = options;
        controller.release_idle_hooks();
        Ok(())
    })
}

pub(crate) fn clear() -> Result<(), &'static str> {
    CONTROLLER.with(|controller| controller.borrow_mut().clear())
}

pub(crate) fn shutdown() {
    let _ = configure(None, Options::default());
}

impl Controller {
    fn register(&mut self, binding: &ShortcutBinding) -> Result<(), &'static str> {
        if self.binding.is_some_and(|(_, modifiers, key)| {
            modifiers == binding.modifiers && key == binding.key_code
        }) {
            return Ok(());
        }
        let receiver = match self.receiver {
            Some(receiver) => receiver,
            None => {
                let instance = message_window::module_instance().map_err(|_| "unavailable")?;
                message_window::register_class::<HotkeyMessages>(instance, CLASS).map_err(|_| "unavailable")?;
                match message_window::create_message_only_window(instance, CLASS, "") {
                    Ok(receiver) => {
                        self.receiver = Some(receiver);
                        receiver
                    }
                    Err(_) => {
                        let _ = message_window::unregister_class(instance, CLASS);
                        return Err("unavailable");
                    }
                }
            }
        };
        let previous = self.binding.map(|(id, _, _)| id);
        let id = if previous == Some(HOTKEY_IDS[0]) { HOTKEY_IDS[1] } else { HOTKEY_IDS[0] };
        if let Err(error) = hotkey::register(receiver, id, binding.modifiers, binding.key_code) {
            if previous.is_none() {
                self.stop();
            }
            return Err(if error.code() == windows::Win32::Foundation::ERROR_HOTKEY_ALREADY_REGISTERED.to_hresult() {
                "occupied"
            } else {
                "invalid"
            });
        }
        if let Some(previous) = previous {
            let _ = hotkey::unregister(receiver, previous);
        }
        self.binding = Some((id, binding.modifiers, binding.key_code));
        Ok(())
    }

    fn stop(&mut self) {
        if let Some(receiver) = self.receiver.take() {
            if let Some((id, _, _)) = self.binding.take() {
                let _ = hotkey::unregister(receiver, id);
            }
            let _ = message_window::destroy_window(receiver);
            if let Ok(instance) = message_window::module_instance() {
                let _ = message_window::unregister_class(instance, CLASS);
            }
        }
    }

    fn clear(&mut self) -> Result<(), &'static str> {
        self.pins.retain(|pin| !pin.release());
        self.release_idle_hooks();
        if self.pins.is_empty() { Ok(()) } else { Err("windowBusy") }
    }

    fn toggle(&mut self, target: HWND) {
        self.pins.retain(Pin::is_live);
        if let Some(index) = self.pins.iter().position(|pin| pin.target == target) {
            if self.pins[index].release() {
                self.pins.remove(index);
                self.beep();
            }
        } else if let Some(identity) = eligible_window(target) {
            if !self.options.excludes(identity.pid) && self.ensure_hooks() && set_topmost(target, true) {
                let mut pin = Pin { target, identity, border: None };
                pin.update_border(self.options.show_border);
                self.pins.push(pin);
                self.beep();
            }
        }
        self.release_idle_hooks();
    }

    fn beep(&self) {
        if self.options.play_sound {
            // SAFETY: MessageBeep uses a predefined system sound and no pointers.
            let _ = unsafe { MessageBeep(MB_OK) };
        }
    }

    fn ensure_hooks(&mut self) -> bool {
        if !self.hooks.is_empty() {
            return true;
        }
        for (first, last) in [
            (EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND),
            (EVENT_OBJECT_DESTROY, EVENT_OBJECT_HIDE),
            (EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE),
            (EVENT_OBJECT_CLOAKED, EVENT_OBJECT_UNCLOAKED),
            (EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND),
        ] {
            // SAFETY: event callbacks are delivered out of context to this message-pumping
            // thread, the callback lives for the process lifetime and the handles are retained.
            let hook = unsafe {
                SetWinEventHook(first, last, None, Some(window_changed), 0, 0,
                    WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS)
            };
            if hook.is_invalid() {
                self.release_idle_hooks();
                return false;
            }
            self.hooks.push(hook);
        }
        true
    }

    fn release_idle_hooks(&mut self) {
        if self.pins.is_empty() {
            for hook in self.hooks.drain(..) {
                // SAFETY: each hook was registered on this thread and is released once.
                let _ = unsafe { UnhookWinEvent(hook) };
            }
        }
    }

    fn window_changed(&mut self, target: HWND, event: u32) {
        let Some(index) = self.pins.iter().position(|pin| pin.target == target) else { return };
        if event == EVENT_OBJECT_DESTROY || !self.pins[index].is_live() {
            self.pins.remove(index);
            self.release_idle_hooks();
        } else if matches!(event, EVENT_OBJECT_HIDE | EVENT_OBJECT_CLOAKED | EVENT_SYSTEM_MINIMIZESTART) {
            if let Some(border) = self.pins[index].border.as_mut() {
                border.hide();
            }
        } else {
            if event == EVENT_SYSTEM_FOREGROUND {
                if let Some(border) = self.pins[index].border.as_mut() {
                    border.invalidate_position();
                }
            }
            self.pins[index].update_border(self.options.show_border);
        }
    }
}

fn eligible_window(target: HWND) -> Option<WindowIdentity> {
    let identity = WindowIdentity::of(target)?;
    if identity.pid == std::process::id() || !window::is_visible(target)
        || window::is_minimized(target) || is_topmost(target)
        || matches!(window::class_name(target).as_str(),
            "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "Progman" | "WorkerW")
    {
        return None;
    }
    Some(identity)
}

fn is_topmost(target: HWND) -> bool {
    window::styles(target).1 & WS_EX_TOPMOST.0 != 0
}

fn set_topmost(target: HWND, on: bool) -> bool {
    let insert = if on { HWND_TOPMOST } else { HWND_NOTOPMOST };
    // SAFETY: both handles are values. The flags change z-order without activating, moving
    // or resizing the target. Avoid waiting on a window already marked unresponsive.
    let positioned = unsafe {
        !IsHungAppWindow(target).as_bool()
            && SetWindowPos(target, Some(insert), 0, 0, 0, 0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER).is_ok()
    };
    positioned && is_topmost(target) == on
}

struct HotkeyMessages;

impl message_window::WindowMessages for HotkeyMessages {
    fn handle(_: HWND, message: u32, wparam: WPARAM, _: LPARAM) -> Option<LRESULT> {
        if message != WM_HOTKEY {
            return None;
        }
        CONTROLLER.with(|controller| {
            if let Ok(mut controller) = controller.try_borrow_mut() {
                if controller.binding.is_some_and(|(id, _, _)| id as usize == wparam.0) {
                    controller.toggle(window::root_owner(window::foreground_window()));
                }
            }
        });
        Some(LRESULT(0))
    }
}

unsafe extern "system" fn window_changed(
    _: HWINEVENTHOOK,
    event: u32,
    target: HWND,
    object: i32,
    child: i32,
    _: u32,
    _: u32,
) {
    if object == OBJID_WINDOW.0 && child == 0 && !target.is_invalid() {
        CONTROLLER.with(|controller| {
            if let Ok(mut controller) = controller.try_borrow_mut() {
                controller.window_changed(target, event);
            }
        });
    }
}
