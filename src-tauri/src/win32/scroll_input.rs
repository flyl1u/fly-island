//! Observe wheel traffic without forwarding or changing it.
use std::{cell::RefCell, sync::mpsc, thread, time::Duration};
use windows::Win32::{
    Foundation::{LPARAM, LRESULT, WPARAM},
    System::Threading::GetCurrentThreadId,
    UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetMessageW, PeekMessageW, PostThreadMessageW,
        SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx, HHOOK, MSLLHOOKSTRUCT, MSG,
        PM_NOREMOVE, WH_MOUSE_LL, WM_MOUSEWHEEL, WM_QUIT, WM_RBUTTONDOWN, WM_RBUTTONUP,
    },
};

pub(crate) enum Signal { Wheel(i32), Cancel }

struct Input {
    rect: [i32; 4],
    notify: Box<dyn Fn(Signal)>,
    right_down: bool,
}

thread_local! { static INPUT: RefCell<Option<Input>> = const { RefCell::new(None) }; }

unsafe extern "system" fn mouse(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    let message = wparam.0 as u32;
    if code >= 0 && matches!(message, WM_MOUSEWHEEL | WM_RBUTTONDOWN | WM_RBUTTONUP) {
        // SAFETY: WH_MOUSE_LL supplies a live structure for these action messages.
        let event = unsafe { &*(lparam.0 as *const MSLLHOOKSTRUCT) };
        let consumed = INPUT.with_borrow_mut(|slot| {
            let Some(input) = slot else { return false; };
            let [left, top, right, bottom] = input.rect;
            let inside = (left..right).contains(&event.pt.x) && (top..bottom).contains(&event.pt.y);
            match message {
                WM_MOUSEWHEEL if inside => (input.notify)(Signal::Wheel(i32::from((event.mouseData >> 16) as i16))),
                // The native hole has no WebView hit target for the cancel shortcut.
                WM_RBUTTONDOWN if inside => { input.right_down = true; return true; }
                WM_RBUTTONUP if input.right_down => {
                    input.right_down = false;
                    (input.notify)(Signal::Cancel);
                    return true;
                }
                _ => {}
            }
            false
        });
        if consumed { return LRESULT(1); }
    }
    // SAFETY: this preserves the normal mouse input chain, including every wheel event.
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

struct Hook(HHOOK);
impl Drop for Hook {
    fn drop(&mut self) {
        // SAFETY: this thread owns the hook; the static callback outlives it.
        let _ = unsafe { UnhookWindowsHookEx(self.0) };
    }
}

pub(crate) struct Observer { thread: u32, join: Option<thread::JoinHandle<()>> }
impl Drop for Observer {
    fn drop(&mut self) {
        // SAFETY: the observer created this message queue before reporting readiness.
        let _ = unsafe { PostThreadMessageW(self.thread, WM_QUIT, WPARAM(0), LPARAM(0)) };
        if let Some(join) = self.join.take() { let _ = join.join(); }
    }
}

pub(crate) fn observe(rect: [i32; 4], notify: impl Fn(Signal) + Send + 'static) -> Result<Observer, String> {
    let (ready, receiver) = mpsc::channel();
    let join = thread::spawn(move || {
        let run = || -> Result<(), String> {
            let module = super::message_window::module_instance().map_err(|error| error.to_string())?;
            INPUT.set(Some(Input { rect, notify: Box::new(notify), right_down: false }));
            // SAFETY: the static hook proc is installed on this pumping thread.
            let _hook = Hook(unsafe { SetWindowsHookExW(WH_MOUSE_LL, Some(mouse), Some(module), 0) }
                .map_err(|error| error.to_string())?);
            let mut message = MSG::default();
            // SAFETY: this creates our thread's queue and obtains its identifier.
            let thread = unsafe { let _ = PeekMessageW(&mut message, None, 0, 0, PM_NOREMOVE); GetCurrentThreadId() };
            if ready.send(Ok(thread)).is_err() { return Ok(()); }
            // SAFETY: pump this thread's messages until its observer posts WM_QUIT.
            unsafe {
                while GetMessageW(&mut message, None, 0, 0).0 > 0 {
                    let _ = TranslateMessage(&message);
                    DispatchMessageW(&message);
                }
            }
            Ok(())
        };
        if let Err(error) = run() { let _ = ready.send(Err(error)); }
    });
    let thread = receiver.recv_timeout(Duration::from_secs(3)).map_err(|error| error.to_string())??;
    Ok(Observer { thread, join: Some(join) })
}
