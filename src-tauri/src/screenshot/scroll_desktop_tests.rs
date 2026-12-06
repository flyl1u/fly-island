use std::{sync::mpsc,time::Duration};
use tauri::{Manager,WebviewUrl,WebviewWindowBuilder};
pub(super) fn evaluate(window:&tauri::WebviewWindow,script:&str)->serde_json::Value{
    let (send,receive)=mpsc::channel();window.eval_with_callback(script,move|result|{let _=send.send(result);}).unwrap();
    serde_json::from_str(&receive.recv_timeout(Duration::from_secs(5)).unwrap()).unwrap()
}
fn frame(rect:(i32,i32,i32,i32))->image::RgbaImage{
    crate::win32::desktop_duplication::wait_for_compositor();
    let (w,h,pixels)=super::capture::capture_screen(rect).unwrap_or_else(|error|panic!("owned source region {rect:?}: {error}"));image::RgbaImage::from_raw(w,h,pixels).unwrap()
}
fn settled_frame(rect:(i32,i32,i32,i32))->image::RgbaImage{
    // WebView's wheel animation can outlive a fixed sleep, especially after reversing direction.
    std::thread::sleep(Duration::from_millis(150));let mut previous=frame(rect);let mut stable=0;
    let deadline=std::time::Instant::now()+Duration::from_secs(3);
    while std::time::Instant::now()<deadline{
        std::thread::sleep(Duration::from_millis(50));let next=frame(rect);
        stable=if next==previous{stable+1}else{0};previous=next;if stable>=3{return previous}
    }
    panic!("owned scrolling source did not settle")
}
macro_rules! probe_handler {([$($done:tt)*])=>{tauri::generate_handler![$($done)*]};}
pub(super) fn repeated_shortcut(app:&tauri::AppHandle,source:isize,source_region:(i32,i32,i32,i32),expected_first:Option<isize>){
    use windows::Win32::UI::Input::KeyboardAndMouse::{VK_A,VK_MENU,VK_ESCAPE};
    use crate::win32::{input,capture_activation as activation};
    assert!(!input::is_shortcut_modifier_down(),"release modifiers before the isolated input test");
    tauri::async_runtime::block_on(super::runtime::configure_screenshot_plugin(app.clone(),true,"Alt+A".into())).unwrap();
    assert!(activation::foreground(source));
    let visual=super::flash_tests::Observer::start(app.clone(),source_region);
    for cycle in 0..12{
        assert_eq!(activation::foreground_id(),source,"capture must restore the foreign source without a click or forced activation between cycles");
        let expected=crate::win32::screen_capture::capture(source_region).unwrap();
        let started=std::time::Instant::now();
        input::send_key_down(VK_MENU);input::send_key_down(VK_A);
        if cycle%3==1{std::thread::sleep(Duration::from_millis(120));}
        input::send_key_up(VK_A);input::send_key_up(VK_MENU);
        let overlay=loop{
            if let Some(overlay)=app.get_webview_window("screenshot"){
                if overlay.is_visible().unwrap_or(false)&&!super::window::preparing()&&activation::foreground_id()==overlay.hwnd().unwrap().0 as isize{break overlay;}
            }
            if started.elapsed()>Duration::from_secs(7){
                let detail=app.get_webview_window("screenshot").map(|w|format!("visible={:?} preparing={} foreground={} hwnd={} js={}",w.is_visible(),super::window::preparing(),activation::foreground_id(),w.hwnd().unwrap().0 as isize,evaluate(&w,"JSON.stringify({url:location.href,state:document.readyState,text:document.body.innerText.slice(0,700)})")));
                panic!("cycle {cycle}: shortcut needed another input: {detail:?}");
            }
            std::thread::sleep(Duration::from_millis(10));
        };
        if cycle==0{if let Some(expected)=expected_first{assert_eq!(overlay.hwnd().unwrap().0 as isize,expected,"the first capture after long capture must reuse its cached WebView");}}
        assert_eq!(evaluate(&overlay,"document.hasFocus()"),true);
        let monitor=super::window::screen_bounds(&overlay).unwrap();
        let points:Vec<_>=(200..800).step_by(43).map(|x|{
            let y=200+(x%200);let offset=((y*expected.0+x)*4) as usize;
            serde_json::json!([source_region.0-(monitor[0] as i32)+x as i32,source_region.1-(monitor[1] as i32)+y as i32,&expected.2[offset..offset+3]])
        }).collect();
        assert_eq!(evaluate(&overlay,&format!("(()=>{{let c=document.querySelector('.screenshot-backdrop').getContext('2d');return {}.every(([x,y,rgb])=>{{let p=c.getImageData(x,y,1,1).data;return rgb.every((v,i)=>Math.abs(v-p[i])<=2);}});}})()",serde_json::json!(points))),true,"the actual source pixels must survive the first packaged capture, not just a varied desktop border");
        assert_eq!(evaluate(&overlay,"(()=>{let c=document.querySelector('.screenshot-backdrop'),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let min=255,max=0;for(let i=0;i<p.length;i+=400){min=Math.min(min,p[i]);max=Math.max(max,p[i]);}return max-min>80;})()"),true,"capture must contain the desktop, not an invisible or black WebView");
        println!("real Alt+A cycle {cycle}: visible and focused after {:?}, no extra key or click",started.elapsed());
        input::send_key_down(VK_ESCAPE);input::send_key_up(VK_ESCAPE);
        let closed=std::time::Instant::now();
        while overlay.is_visible().unwrap_or(false){assert!(closed.elapsed()<Duration::from_secs(2));std::thread::sleep(Duration::from_millis(5));}
        std::thread::sleep(Duration::from_millis(30));
        if cycle==3||cycle==7{
            let (done,wait)=mpsc::channel();let old=overlay.clone();
            app.run_on_main_thread(move||{super::window::destroyed(old.app_handle());let _=old.destroy();let _=done.send(());}).unwrap();
            wait.recv_timeout(Duration::from_secs(2)).unwrap();
            println!("destroyed cached WebView after cycle {cycle}; next capture is cold again");
        }
    }
    visual.finish();
    tauri::async_runtime::block_on(super::runtime::configure_screenshot_plugin(app.clone(),false,String::new())).unwrap();
}
fn document_export_and_ocr(app:&tauri::AppHandle,source:&image::RgbaImage){
    let shared=super::document_store::create(app,source,"[]".into()).unwrap();
    let id={let mut doc=shared.lock().unwrap();doc.live=false;doc.id.clone()};let label=format!("screenshot-document-{id}");
    let (send,receive)=mpsc::channel();let handle=app.clone();
    app.run_on_main_thread(move||{
        let result=WebviewWindowBuilder::new(&handle,&label,WebviewUrl::App("index.html?window=screenshot-document".into()))
            .additional_browser_args(crate::webview_options::BROWSER_ARGS)
            .title("Fly Island image export verification").inner_size(1100.0,760.0).center().visible(true).build().map_err(|e|e.to_string());
        let _=send.send(result);
    }).unwrap();let view=receive.recv_timeout(Duration::from_secs(8)).unwrap().unwrap();
    let started=std::time::Instant::now();
    loop{
        let result=evaluate(&view,"(()=>{let c=document.querySelector('.document-canvas-viewport canvas');if(!c||!c.getContext('2d').getImageData(0,0,1,1).data[3])return 'loading';try{return c.toDataURL().startsWith('data:image/png')?'clean':'bad';}catch(e){return String(e)}})()");
        if result!="loading"{assert_eq!(result,"clean","real native file images must remain exportable");break;}
        assert!(started.elapsed()<Duration::from_secs(10));std::thread::sleep(Duration::from_millis(50));
    }
    assert_eq!(evaluate(&view,r#"(()=>{const e=document.querySelector('footer input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'50');e.dispatchEvent(new Event('input',{bubbles:true}));return true;})()"#),true);
    std::thread::sleep(Duration::from_millis(80));
    assert_eq!(evaluate(&view,r#"(()=>{const b=[...document.querySelectorAll('button')].find(b=>/^(裁剪|Crop)$/.test(b.getAttribute('aria-label')??''));if(!b)return false;b.click();return true;})()"#),true);
    std::thread::sleep(Duration::from_millis(80));
    assert_eq!(evaluate(&view,r#"(()=>{const h=document.querySelector('.document-canvas-viewport'),c=h.querySelector('canvas'),r=h.getBoundingClientRect(),x=c.getBoundingClientRect().x,original=h.setPointerCapture;h.setPointerCapture=()=>{};for(const [type,dx,dy] of [['pointerdown',24,20],['pointermove',504,260],['pointerup',504,260]])h.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,pointerId:1,clientX:x+dx*.5,clientY:r.y+dy*.5}));h.setPointerCapture=original;return true;})()"#),true);
    std::thread::sleep(Duration::from_millis(80));
    assert_eq!(evaluate(&view,r#"(()=>{const b=[...document.querySelectorAll('button')].find(b=>/^(应用裁剪|Apply crop)$/.test(b.textContent));if(!b||b.disabled)return false;b.click();return true;})()"#),true);
    std::thread::sleep(Duration::from_millis(80));
    assert_eq!(evaluate(&view,"document.querySelector('.document-title').textContent.includes('480 × 240')"),true);
    assert_eq!(evaluate(&view,"(()=>{let b=[...document.querySelectorAll('button')].find(b=>/识别文字|Recognize text/.test(b.getAttribute('aria-label')??''));if(!b)return false;b.click();return true})()"),true);
    let started=std::time::Instant::now();
    loop{
        let state=evaluate(&view,"({text:document.querySelector('aside')?.textContent??'',status:document.querySelector('footer [role=status]')?.textContent??''})");
        if state["status"]==""&&state["text"].as_str().is_some_and(|text|text.len()>10)&&shared.lock().unwrap().exported.is_some(){break;}
        assert!(started.elapsed()<Duration::from_secs(25),"native OCR failed: {state}");std::thread::sleep(Duration::from_millis(100));
    }
    {let doc=shared.lock().unwrap();let (info,path)=doc.exported.as_ref().unwrap();assert_eq!((info.width,info.height),(480,240));
        let png=image::open(path).unwrap().into_rgba8();assert_eq!(png,image::imageops::crop_imm(source,24,20,480,240).to_image(),"native crop PNG must exactly match the displayed source area");}
    println!("real native file -> clean canvas -> applied crop (480 x 240 exact pixels) -> PNG export -> editable OCR passed");
    let _=view.close();super::document_store::remove(&id);
}
fn stitched_panes(app:&tauri::AppHandle,source:&super::scroll_source_tests::Source,initial:&image::RgbaImage){
    let shared=super::document_store::create(app,initial,"[]".into()).unwrap();let mut previous=initial.clone();
    let anchor=initial.width()/2;
    let region=source.region;
    for _ in 0..6{
        source.wheel((region.0+region.2)/2,(region.1+region.3)/2,-120);
        let next=settled_frame(region);let super::scroll_match::Match::Shift(shift)=super::scroll_match::register_at(&previous,&next,1,None,anchor)else{panic!("real multi-pane frame did not align")};
        let mut doc=shared.lock().unwrap();doc.observe_motion(&previous,&next,anchor,shift);doc.append(&next,shift).unwrap();previous=next;
    }
    let id={let mut doc=shared.lock().unwrap();doc.finish_static().unwrap();let output=super::document_export::original_png(&doc).unwrap();let output=image::open(output).unwrap().into_rgba8();
        assert!(output.height()>initial.height()+400);
        let middle=output.height()/2;let initial_middle=initial.height()/2;
        assert_eq!(output.get_pixel(20,middle),initial.get_pixel(20,initial_middle),"stationary left pane must contain background in the inserted middle");
        assert_eq!(output.get_pixel(output.width()-40,middle),initial.get_pixel(initial.width()-40,initial_middle),"fixed files must not be repeated");
        assert_eq!(output.get_pixel(anchor,output.height()-150),previous.get_pixel(anchor,previous.height()-150),"bottom content must come from the final page frame");
        println!("real multi-pane stitching passed: {} x {}",output.width(),output.height());doc.id.clone()};super::document_store::remove(&id);
}
#[test]
#[ignore="Opens an isolated owned WebView and verifies real wheel delivery and desktop pixel alignment"]
fn real_webview_scrolls_both_ways_without_extra_input(){
    let mut context=tauri::generate_context!();context.config_mut().app.windows.clear();context.config_mut().identifier="com.flyisland.scroll-probe".into();
    let (send,receive)=mpsc::channel();
    let source=super::scroll_source_tests::spawn();
    let app=tauri::Builder::default().any_thread().invoke_handler(super::tauri_commands!(probe_handler[])).setup(move|app|{
        super::init(app.handle());
        let app=app.handle().clone();std::thread::spawn(move||{
            let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
                let region=source.region;
                source.focus_once();
                let cx=(region.0+region.2)/2;let cy=(region.1+region.3)/2;
                let a=frame(region);
                let (ready, receive) = mpsc::channel();
                let handle = app.clone();
                app.run_on_main_thread(move || {
                    let overlay = WebviewWindowBuilder::new(&handle, "scroll-hole-probe", WebviewUrl::External("about:blank".parse().unwrap()))
                        .additional_browser_args(crate::webview_options::BROWSER_ARGS)
                        .fullscreen(true).decorations(false).always_on_top(true).focused(true).build().unwrap();
                    crate::win32::screenshot_region::cut(overlay.hwnd().unwrap(), [region.0, region.1, region.2, region.3]).unwrap();
                    ready.send(overlay).unwrap();
                }).unwrap();
                let overlay = receive.recv_timeout(Duration::from_secs(5)).unwrap();
                let overlay_hwnd = overlay.hwnd().unwrap().0 as isize;
                let activation = crate::win32::capture_activation::foreground_id;
                assert_eq!(activation(), overlay_hwnd);
                assert_eq!(crate::win32::capture_activation::test_hit_root(cx, cy), source.hwnd);
                assert_eq!(frame(region), a, "cutout must expose unchanged source pixels");
                source.wheel(cx,cy,-120);
                let b=settled_frame(region);let scale=source.scale;
                let super::scroll_match::Match::Shift(shift)=super::scroll_match::register(&a,&b,1,None)else{
                    let _=a.save(std::env::temp_dir().join("fly-scroll-owned-before.png"));let _=b.save(std::env::temp_dir().join("fly-scroll-owned-after.png"));
                    panic!("downward pixels could not be aligned in owned region {region:?}")};
                assert!(shift>0);let down=shift;
                source.wheel(cx,cy,120);
                let c=settled_frame(region);
                let super::scroll_match::Match::Shift(shift)=super::scroll_match::register(&b,&c,-1,None)else{panic!("upward pixels could not be aligned")};
                assert!((shift+down).abs()<=2,"settled native wheel distances differ: down={down}, up={shift}");
                println!("foreign-process native wheel verification: +{down} -> {shift}, scale={scale}");
                stitched_panes(&app,&source,&c);
                assert_eq!(activation(), overlay_hwnd, "wheel delivery must not activate the source");
                let (restored, receive) = mpsc::channel();
                app.run_on_main_thread(move || {
                    crate::win32::screenshot_region::restore(overlay.hwnd().unwrap()).unwrap();
                    assert_eq!(crate::win32::capture_activation::test_hit_root(cx, cy), overlay_hwnd);
                    overlay.close().unwrap();
                    restored.send(()).unwrap();
                }).unwrap();
                receive.recv_timeout(Duration::from_secs(5)).unwrap();
                source.focus_once();
                repeated_shortcut(&app,source.hwnd,region,None);
                tauri::async_runtime::block_on(super::runtime::configure_screenshot_plugin(app.clone(),true,String::new())).unwrap();
                document_export_and_ocr(&app,&a);
            }));let _=send.send(result.is_ok());app.exit(0);
        });Ok(())
    }).build(context).unwrap();
    app.run_return(|_,event|{if let tauri::RunEvent::ExitRequested{code:None,api,..}=event{api.prevent_exit();}});assert!(receive.recv_timeout(Duration::from_secs(15)).unwrap());
}
