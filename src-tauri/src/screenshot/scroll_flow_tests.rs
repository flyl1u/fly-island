//! Exercise the real controller, capture loop and a sparse article with a sticky publisher bar.
use std::{sync::mpsc,time::{Duration,Instant}};
use tauri::{Manager,WebviewUrl,WebviewWindowBuilder};
use super::scroll_desktop_tests::evaluate;
macro_rules! handler{([$($done:tt)*])=>{tauri::generate_handler![$($done)*]};}
fn wait(view:&tauri::WebviewWindow,script:&str){let started=Instant::now();while evaluate(view,script)!=true{assert!(started.elapsed()<Duration::from_secs(10),"timed out: {script}");std::thread::sleep(Duration::from_millis(30));}}
#[test]
#[ignore="Uses owned desktop windows and actual wheel delivery, cursor movement and PNG pixels"]
fn article_capture_reuses_panel_and_auto_stops_outside(){
    let mut context=tauri::generate_context!();context.config_mut().app.windows.clear();context.config_mut().identifier="com.flyisland.scroll-flow".into();
    let (tx,rx)=mpsc::channel();
    let app=tauri::Builder::default().any_thread().plugin(tauri_plugin_dialog::init()).invoke_handler(super::tauri_commands!(handler[])).setup(move|app|{
        super::init(app.handle());
        let source=WebviewWindowBuilder::new(app,"owned-article",WebviewUrl::External("about:blank".parse()?)).inner_size(800.0,650.0).decorations(false).always_on_top(true).center().visible(true).build()?;
        let app=app.handle().clone();std::thread::spawn(move||{
            let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
                std::thread::sleep(Duration::from_millis(300));
                assert_eq!(evaluate(&source,r#"(()=>{document.body.style='margin:0;font:20px Arial;background:white;overflow:hidden';document.body.innerHTML='<header style="position:fixed;inset:0 0 auto;height:40px;background:#ddd">Article</header><article id="pane" style="position:fixed;inset:40px 0 70px;overflow-y:auto;padding:0 24px"></article><footer style="position:fixed;inset:auto 0 0;height:69px;border-top:1px solid #bbb;background:rgb(238,244,249);display:flex;align-items:center;padding-left:24px">Publisher · 83 · 215 · 16 · 1</footer>';pane.innerHTML=Array.from({length:150},(_,i)=>`<p data-line="${i}" style="margin:35px 0 60px;line-height:1.7">Paragraph ${i}: different publication results and financial reports. This text must appear exactly once.</p>`).join('');window.wheels=0;pane.addEventListener('wheel',()=>window.wheels++);return true})()"#),true);
                let p=source.inner_position().unwrap();let size=source.inner_size().unwrap();let region=(p.x,p.y,p.x+size.width as i32,p.y+size.height as i32);
                let ready=Instant::now();
                while !crate::win32::capture_activation::click_test_source(source.hwnd().unwrap().0 as isize,std::process::id(),(region.0+region.2)/2,(region.1+region.3)/2){
                    assert!(ready.elapsed()<Duration::from_secs(5),"owned source is obscured or a mouse button is held; refusing foreign input");std::thread::sleep(Duration::from_millis(50));
                }
                tauri::async_runtime::block_on(super::runtime::configure_screenshot_plugin(app.clone(),true,String::new())).unwrap();
                tauri::async_runtime::block_on(super::screenshot_open(app.clone())).unwrap();
                let start=Instant::now();let overlay=loop{if let Some(w)=app.get_webview_window("screenshot"){if w.is_visible().unwrap_or(false)&&!super::window::preparing(){break w;}}assert!(start.elapsed()<Duration::from_secs(10));std::thread::sleep(Duration::from_millis(30));};
                let hwnd=overlay.hwnd().unwrap();let screen=super::window::screen_bounds(&overlay).unwrap();
                let script=format!(r#"(()=>{{let e=document.querySelector('.screenshot-overlay');e.setPointerCapture=()=>{{}};let sx=innerWidth/{},sy=innerHeight/{};for(let [t,x,y] of [['pointerdown',{},{}],['pointermove',{},{}],['pointerup',{},{}]])e.dispatchEvent(new PointerEvent(t,{{bubbles:true,button:0,pointerId:1,clientX:(x-{})*sx,clientY:(y-{})*sy}}));return true}})()"#,(screen[2] as i32),(screen[3] as i32),region.0,region.1,region.2,region.3,region.2,region.3,(screen[0] as i32),(screen[1] as i32));
                assert_eq!(evaluate(&overlay,&script),true);std::thread::sleep(Duration::from_millis(80));
                assert_eq!(evaluate(&overlay,r#"(()=>{[...document.querySelectorAll('button')].find(b=>['长截图','Scrolling capture'].includes(b.getAttribute('aria-label'))).click();return true})()"#),true);
                wait(&overlay,"!!document.querySelector('.screenshot-scroll-ready')");
                std::thread::sleep(Duration::from_millis(180));crate::win32::desktop_duplication::wait_for_compositor();
                evaluate(&overlay,"window.savedPanel=document.querySelector('.screenshot-scroll-ready');true");
                let viewport=evaluate(&overlay,"[innerWidth,innerHeight]");
                let box_rect=evaluate(&overlay,"(()=>{const r=document.querySelector('.screenshot-scroll-ready').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()");
                let panel_x=(screen[0] as i32)+(box_rect[0].as_f64().unwrap()*screen[2] as f64/viewport[0].as_f64().unwrap()).round() as i32;
                let panel_y=(screen[1] as i32)+(box_rect[1].as_f64().unwrap()*screen[3] as f64/viewport[1].as_f64().unwrap()).round() as i32;
                let pixels=crate::win32::scroll_panel::PixelProbe::start();
                let record_panel=|name:&str|{if let Some(folder)=std::env::var_os("FLY_SCROLL_FRAME_PROBE"){
                    let folder=std::path::PathBuf::from(folder);let _=std::fs::create_dir_all(&folder);
                    let (w,h,p)=crate::win32::screen_capture::capture((panel_x,panel_y,panel_x+220,panel_y+480)).unwrap();
                    image::RgbaImage::from_raw(w,h,p).unwrap().save(folder.join(name)).unwrap();
                }};record_panel("panel-before.png");
                let transition=super::flash_tests::Observer::region(app.clone(),(panel_x+180,panel_y+12,panel_x+200,panel_y+32),false,2);
                let cx=(region.0+region.2)/2;let cy=(region.1+region.3)/2;let began=Instant::now();
                assert!(crate::win32::capture_activation::wheel_test_source(hwnd.0 as isize,std::process::id(),cx,cy,-120),"first physical wheel must hit the owned overlay");
                let id=loop{if let Ok(id)=super::scroll_capture::active_id(){break id;}assert!(began.elapsed()<Duration::from_secs(5));std::thread::sleep(Duration::from_millis(5));};
                // Whole-caption activation changes must not connect fixed panes
                // to the scrolling article, as happened with real native windows.
                assert_eq!(evaluate(&source,"document.querySelector('header').style.background='rgb(74,54,34)';true"),true);
                println!("first wheel -> active capture: {:?}; same native HWND",began.elapsed());
                assert_eq!(overlay.hwnd().unwrap(),hwnd);assert!(app.get_webview_window(&format!("screenshot-scroll-{id}")).is_none());
                assert!(overlay.inner_size().unwrap().width<size.width,"controller HWND must physically shrink, so a foreign Chromium source is not considered occluded");
                assert_eq!(evaluate(&overlay,"window.savedPanel===document.querySelector('.screenshot-scroll-ready')"),true);
                std::thread::sleep(Duration::from_millis(900));
                println!("panel before={box_rect} viewport={viewport}; after={} viewport={} native={:?}",evaluate(&overlay,"(()=>{const r=document.querySelector('.screenshot-scroll-ready').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()"),evaluate(&overlay,"[innerWidth,innerHeight]"),overlay.inner_position());
                record_panel("panel-after.png");
                transition.finish();drop(pixels);crate::win32::desktop_duplication::exclude_from_capture(hwnd,true);
                assert_eq!(evaluate(&overlay,"[innerWidth,innerHeight]"),viewport,"scrolling must preserve the painted WebView viewport");
                let source_hwnd=source.hwnd().unwrap().0 as isize;
                let panel_origin=overlay.inner_position().unwrap();let panel_size=overlay.inner_size().unwrap();
                assert!(overlay.is_visible().unwrap(),"the reused control window must remain visible after the first wheel");
                assert_eq!(crate::win32::capture_activation::test_hit_root(panel_origin.x+panel_size.width as i32/2,panel_origin.y+20),hwnd.0 as isize,"the panel header must be physically visible and hit-testable, not just present in the DOM");
                tauri::async_runtime::block_on(super::window::screenshot_activate(overlay.clone(), None)).unwrap();
                assert_eq!(crate::win32::capture_activation::foreground_id(),source_hwnd,"late capture activation must preserve scrolling source focus");
                assert!(overlay.is_visible().unwrap(),"late activation must not dismiss the scrolling controller");
                for damage in ["hidden","cloaked","clipped-out"] {
                    let view=overlay.clone();let (send,receive)=mpsc::channel();
                    overlay.run_on_main_thread(move||{match damage{
                        "hidden"=>view.hide().unwrap(),
                        "cloaked"=>crate::win32::capture_activation::conceal_view(view.hwnd().unwrap()).unwrap(),
                        _=>crate::win32::scroll_panel::clip(view.hwnd().unwrap(),[panel_origin.x+8000,panel_origin.y+8000,panel_size.width as i32,panel_size.height as i32]).unwrap(),
                    }let _=send.send(());}).unwrap();receive.recv_timeout(Duration::from_secs(2)).unwrap();
                    let began=Instant::now();loop{
                        if overlay.is_visible().unwrap()&&!crate::win32::capture_activation::is_cloaked(hwnd)&&crate::win32::capture_activation::test_hit_root(panel_origin.x+panel_size.width as i32/2,panel_origin.y+20)==hwnd.0 as isize{break;}
                        assert!(began.elapsed()<Duration::from_secs(3),"{damage} controller must recover without a click or new capture");std::thread::sleep(Duration::from_millis(20));
                    }
                    assert_eq!(crate::win32::capture_activation::foreground_id(),source_hwnd,"controller repair must not take source focus");
                    assert_eq!(evaluate(&overlay,"[innerWidth,innerHeight]"),viewport,"controller recovery must preserve the viewport backing");
                    println!("{damage} controller recovered in {:?}",began.elapsed());
                }
                // Native visibility alone remains true when another topmost window
                // covers the panel. Exercise that separate state without touching
                // the selected article or granting a new foreground input.
                let (send,receive)=mpsc::channel();let handle=app.clone();
                overlay.run_on_main_thread(move||{
                    let cover=WebviewWindowBuilder::new(&handle,"owned-panel-cover",WebviewUrl::External("about:blank".parse().unwrap()))
                        .title("Owned controller occlusion probe").decorations(false).shadow(false)
                        .always_on_top(true).focused(false).visible(false).build().unwrap();
                    cover.set_position(tauri::PhysicalPosition::new(panel_origin.x,panel_origin.y)).unwrap();
                    cover.set_size(tauri::PhysicalSize::new(panel_size.width,panel_size.height)).unwrap();
                    cover.show().unwrap();crate::win32::capture_activation::raise(cover.hwnd().unwrap());
                    let hit=crate::win32::capture_activation::test_hit_root(panel_origin.x+panel_size.width as i32/2,panel_origin.y+20);
                    let _=send.send((cover,hit));
                }).unwrap();
                let (cover,hit)=receive.recv_timeout(Duration::from_secs(3)).unwrap();
                assert_eq!(hit,cover.hwnd().unwrap().0 as isize,"the owned cover must actually obscure the panel before recovery");
                let began=Instant::now();loop{
                    if crate::win32::capture_activation::test_hit_root(panel_origin.x+panel_size.width as i32/2,panel_origin.y+20)==hwnd.0 as isize{break;}
                    assert!(began.elapsed()<Duration::from_secs(3),"occluded controller must recover above another topmost window without input");
                    std::thread::sleep(Duration::from_millis(20));
                }
                assert_eq!(crate::win32::capture_activation::foreground_id(),source_hwnd,"occlusion repair must preserve source focus");
                println!("occluded controller recovered in {:?}",began.elapsed());let _=cover.close();
                assert_eq!(crate::win32::capture_activation::test_hit_root(cx,cy),source_hwnd,"clipped overlay must let physical wheel reach original page");
                println!("after first physical wheel: source={}, captured={}",evaluate(&source,"Math.round(pane.scrollTop)"),super::document_store::get(&id).unwrap().lock().unwrap().position);
                assert_eq!(super::document_store::get(&id).unwrap().lock().unwrap().position,100,"caption repaint must not stop the first actual scroll");
                let expected=serde_json::json!(format!("{} × {} px",size.width,super::document_store::get(&id).unwrap().lock().unwrap().info().height));
                wait(&overlay,&format!("document.querySelector('.screenshot-scroll-ready b').textContent==={expected}"));
                assert!(crate::win32::capture_activation::wheel_test_source(source_hwnd,std::process::id(),cx,cy,120));
                std::thread::sleep(Duration::from_millis(900));
                println!("after physical reverse wheel: source={}, captured={}",evaluate(&source,"Math.round(pane.scrollTop)"),super::document_store::get(&id).unwrap().lock().unwrap().position);
                // Scrollbar/touchpad/app scrolls can bypass the low-level wheel hook.
                // After its old watch deadline, pixels must still update in both directions.
                std::thread::sleep(Duration::from_millis(800));
                for offset in [120,40]{
                    assert_eq!(evaluate(&source,&format!("pane.scrollTop={offset};true")),true);
                    let started=Instant::now();loop{
                        if super::document_store::get(&id).unwrap().lock().unwrap().position==offset{break;}
                        assert!(started.elapsed()<Duration::from_secs(6),"eventless scroll {offset} must be captured");std::thread::sleep(Duration::from_millis(30));
                    }
                    println!("eventless source offset {offset} captured in {:?}",started.elapsed());
                }
                let baseline=evaluate(&source,"window.wheels").as_u64().unwrap();
                super::scroll_capture::fail_next_frame();
                let began=Instant::now();loop{if super::document_store::get(&id).unwrap().lock().unwrap().status=="owned injected frame failure"{break;}assert!(began.elapsed()<Duration::from_secs(3));std::thread::sleep(Duration::from_millis(20));}
                assert!(overlay.is_visible().unwrap(),"a frame-read error must leave the controls available rather than dismiss capture");
                assert!(app.get_webview_window(&format!("screenshot-document-{id}")).is_none(),"frame failure must not unexpectedly switch to another dialog");
                assert_eq!(evaluate(&overlay,r#"(()=>{let b=[...document.querySelectorAll('.screenshot-scroll-ready button')].find(b=>/自动向下滚动|Auto scroll down/.test(b.textContent));if(!b||b.disabled)return false;b.click();return true})()"#),true);
                std::thread::sleep(Duration::from_millis(650));assert!(crate::win32::scroll_panel::inside(region));
                let wheels=evaluate(&source,"window.wheels").as_u64().unwrap()-baseline;assert!(wheels>=7,"auto input must continue independently of matching");
                crate::win32::scroll_panel::move_inside((region.0-50,region.1,region.0-1,region.3),(region.0-20,cy)).unwrap();
                std::thread::sleep(Duration::from_millis(120));let stopped=evaluate(&source,"window.wheels");
                std::thread::sleep(Duration::from_millis(150));assert_eq!(evaluate(&source,"window.wheels"),stopped,"no further wheel inputs after pointer leaves");
                std::thread::sleep(Duration::from_millis(700));
                // Move beyond the desktop automation cursor spotlight before exact
                // PNG comparison. These scrolls do not move the pointer or emit a wheel.
                let stopped_offset=evaluate(&source,"Math.round(pane.scrollTop)").as_i64().unwrap();
                for offset in [stopped_offset+200,stopped_offset+400]{
                    assert_eq!(evaluate(&source,&format!("pane.scrollTop={offset};true")),true);
                    let started=Instant::now();loop{
                        if super::document_store::get(&id).unwrap().lock().unwrap().position==offset{break;}
                        assert!(started.elapsed()<Duration::from_secs(6),"final clean viewport {offset} must be captured");std::thread::sleep(Duration::from_millis(30));
                    }
                }
                let offset=evaluate(&source,"Math.round(pane.scrollTop)").as_i64().unwrap();
                let shared=super::document_store::get(&id).unwrap();
                {let doc=shared.lock().unwrap();assert!((doc.position-offset).abs()<=2,"capture must keep up with visible scroll position: {} vs {offset}, status {}",doc.position,doc.status);}
                let (w,h,pixels)=crate::win32::screen_capture::capture(region).unwrap();let final_view=image::RgbaImage::from_raw(w,h,pixels).unwrap();
                // Do not request the UI thread while holding a document lock: the
                // editor's initial IPC may already be waiting for that same lock.
                let expected_footer=(69.0*source.scale_factor().unwrap()) as usize;
                super::scroll_capture::screenshot_scroll_control(overlay.clone(),"edit".into()).unwrap();
                let start=Instant::now();while shared.lock().unwrap().live{assert!(start.elapsed()<Duration::from_secs(8));std::thread::sleep(Duration::from_millis(30));}
                {let doc=shared.lock().unwrap();let png=super::document_export::original_png(&doc).unwrap();let output=image::open(png).unwrap().into_rgba8();
                    let footer=(0..output.height()).filter(|&y|output.get_pixel(5,y).0==[238,244,249,255]).count();
                    assert!(footer.abs_diff(expected_footer)<=8,"fixed publisher footer repeated: {footer} rows instead of {expected_footer}");
                    assert!((output.height() as i64-i64::from(size.height)-offset).abs()<=2);
                    // The owned body contains grayscale text only. An external desktop
                    // cursor spotlight is blue and remains in old strips after the mouse
                    // moves; it is not article ink. Exclude only its narrow columns (plus
                    // the pointer tip), while checking every remaining pixel exactly.
                    let blue=|p:&image::Rgba<u8>|p[2]>p[0]&&p[2]>p[1];
                    let marked:Vec<_>=(0..w).map(|x|(60..h-90).any(|y|blue(output.get_pixel(x,(offset+y as i64) as u32))||blue(final_view.get_pixel(x,y)))).collect();
                    let blocked:Vec<_>=(0..w as usize).map(|x|marked[x.saturating_sub(8)..(x+9).min(w as usize)].iter().any(|v|*v)).collect();
                    assert!(blocked.iter().filter(|v|**v).count()<w as usize/3,"external overlay must not hide a substantial part of the pixel check");
                    for y in 60..h-90{for x in 20..w-25{if !blocked[x as usize]{assert_eq!(output.get_pixel(x,(offset+y as i64) as u32),final_view.get_pixel(x,y),"article text must retain its exact position at {x},{y}");}}}
                    println!("actual sparse article PNG {}x{}, sticky footer once ({footer} rows), {} automatic wheel events before pointer exit",output.width(),output.height(),wheels);
                }
                let ended=Instant::now();
                while super::scroll_capture::active_id().is_ok()||super::window::session_active()
                    ||(overlay.is_visible().unwrap()&&!crate::win32::capture_activation::is_cloaked(hwnd)){
                    assert!(ended.elapsed()<Duration::from_secs(15),"long capture must finish hiding: native={:?}, visible={:?}, session={}",super::scroll_capture::active_id(),overlay.is_visible(),super::window::session_active());std::thread::sleep(Duration::from_millis(10));
                }
                if let Some(editor)=app.get_webview_window(&format!("screenshot-document-{id}")){let _=editor.close();}
                // Keep the same cached screenshot WebView: its old scrolling DOM
                // must not swallow the second and later real hotkey presses.
                super::scroll_desktop_tests::repeated_shortcut(&app,source_hwnd,region,Some(hwnd.0 as isize));
                super::scroll_capture::stop();super::document_store::remove(&id);let _=source.close();
            }));let _=tx.send(result.is_ok());app.exit(0);
        });Ok(())
    }).build(context).unwrap();
    app.run_return(|_,event|{if let tauri::RunEvent::ExitRequested{code:None,api,..}=event{api.prevent_exit();}});assert!(rx.recv_timeout(Duration::from_secs(10)).unwrap());
}
