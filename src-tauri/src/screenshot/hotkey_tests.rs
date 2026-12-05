use crate::win32::{capture_activation as activation, hotkey, input};
use std::{
    sync::mpsc,
    time::{Duration, Instant},
};
use tauri::{WebviewUrl, WebviewWindowBuilder};
use windows::Win32::UI::Input::KeyboardAndMouse::{VK_CONTROL, VK_F24, VK_MENU, VK_SHIFT};

struct HeldChord;
impl HeldChord {
    fn press() -> Self {
        input::send_key_down(VK_CONTROL);
        input::send_key_down(VK_MENU);
        input::send_key_down(VK_SHIFT);
        input::send_key_down(VK_F24);
        Self
    }
}
impl Drop for HeldChord {
    fn drop(&mut self) {
        input::send_key_up(VK_F24);
        input::send_key_up(VK_SHIFT);
        input::send_key_up(VK_MENU);
        input::send_key_up(VK_CONTROL);
    }
}

#[test]
#[ignore = "Owns isolated desktop windows and emits a gated key chord to its own source"]
fn conflict_then_rebind_held_keys_keeps_settings_responsive() {
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    context.config_mut().identifier = "com.flyisland.hotkey-rebind-probe".into();
    let (tx, rx) = mpsc::channel();
    let app=tauri::Builder::default().any_thread().setup(move|app|{
        crate::screenshot::init(app.handle());
        let source=WebviewWindowBuilder::new(app,"owned-settings",WebviewUrl::External("about:blank".parse()?))
            .additional_browser_args(crate::webview_options::BROWSER_ARGS)
            .title("Fly Island shortcut test").inner_size(600.0,400.0).center().always_on_top(true).build()?;
        hotkey::register(source.hwnd()?,73,7,0x86)?;
        let app=app.handle().clone();std::thread::spawn(move||{
            let outcome=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
                let configure=|shortcut:&str|tauri::async_runtime::block_on(crate::screenshot::runtime::configure_screenshot_plugin(app.clone(),true,shortcut.into()));
                let began=Instant::now();assert!(configure("Ctrl+Alt+Shift+F23").is_err());
                assert!(began.elapsed()<Duration::from_secs(3),"an OS conflict must return rather than block settings");
                assert_eq!(crate::screenshot::scroll_desktop_tests::evaluate(&source,"21*2"),42);
                assert!(!input::is_shortcut_modifier_down(),"release physical modifier keys before the owned test");
                let position=source.inner_position().unwrap();let size=source.inner_size().unwrap();
                assert!(activation::click_test_source(source.hwnd().unwrap().0 as isize,std::process::id(),position.x+size.width as i32/2,position.y+size.height as i32/2),"refusing input to a foreign window");
                let held=HeldChord::press();
                configure("Ctrl+Alt+Shift+F24").unwrap();
                // Saving settings makes the main window reconcile the same binding
                // again. That second call must not clear the held-key release gate.
                configure("Ctrl+Alt+Shift+F24").unwrap();
                input::send_key_down(VK_F24);std::thread::sleep(Duration::from_millis(120));
                assert!(!crate::screenshot::window::session_active(),"recording a replacement shortcut must not open a fullscreen capture while those same keys are still held");
                drop(held);std::thread::sleep(Duration::from_millis(40));
                assert_eq!(crate::screenshot::scroll_desktop_tests::evaluate(&source,"22*2"),44);
                {let _pressed=HeldChord::press();}
                let began=Instant::now();while !crate::screenshot::window::session_active(){assert!(began.elapsed()<Duration::from_secs(3));std::thread::sleep(Duration::from_millis(10));}
                tauri::async_runtime::block_on(crate::screenshot::runtime::configure_screenshot_plugin(app.clone(),false,String::new())).unwrap();
                assert_eq!(crate::screenshot::scroll_desktop_tests::evaluate(&source,"23*2"),46);
                println!("OS conflict returned; held-key replacement did not trigger capture; the next fresh chord worked; settings heartbeat remained responsive");
            }));let _=tx.send(outcome.is_ok());app.exit(0);
        });Ok(())
    }).build(context).unwrap();
    app.run_return(|_, _| {});
    assert!(rx.recv_timeout(Duration::from_secs(5)).unwrap());
}
