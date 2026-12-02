//! A click-through border and input observer, alive only during an explicit scrolling capture.
use std::sync::{Arc, Mutex, atomic::{AtomicU64, Ordering}, mpsc};
use windows::{core::w, Win32::{Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM}, Graphics::Gdi::{
    BeginPaint, CombineRgn, CreateRectRgn, CreateSolidBrush, DeleteObject, EndPaint, FillRect,
    HRGN, PAINTSTRUCT, RGN_DIFF, SetWindowRgn}, System::Threading::GetCurrentThreadId,
    UI::{Input::KeyboardAndMouse::VK_ESCAPE, WindowsAndMessaging::{
        CallNextHookEx, CreateWindowExW, DestroyWindow, GetAncestor, GetClientRect, GetMessageW,
        IsWindow, KBDLLHOOKSTRUCT, MSLLHOOKSTRUCT, MSG, PostMessageW, PostThreadMessageW,
        SetWindowsHookExW, ShowWindow, UnhookWindowsHookEx, WindowFromPoint, GA_ROOT, HHOOK,
        GetSystemMetrics,SetLayeredWindowAttributes,SM_XVIRTUALSCREEN,SM_YVIRTUALSCREEN,SM_CXVIRTUALSCREEN,SM_CYVIRTUALSCREEN,LWA_ALPHA,WS_EX_LAYERED,
        SW_SHOWNOACTIVATE, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_ERASEBKGND, WM_KEYDOWN,
        WM_MOUSEWHEEL, WM_PAINT, WM_QUIT, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP}}}};
use super::message_window::{self, WindowMessages};

#[derive(Clone,Copy)]
pub(crate) enum Signal { Wheel(i32), Escape }
type Callback=Arc<dyn Fn(Signal)+Send+Sync>;
struct Configuration {id:u64,rect:(i32,i32,i32,i32),callback:Callback}
static CONFIG:Mutex<Option<Configuration>>=Mutex::new(None);
static REVISION:AtomicU64=AtomicU64::new(0);

struct Hook(HHOOK);
impl Drop for Hook {fn drop(&mut self){
    // SAFETY: this thread owns the hook and its callback outlives it.
    let _=unsafe{UnhookWindowsHookEx(self.0)};
}}
struct Region(HRGN);
impl Drop for Region {fn drop(&mut self){
    // SAFETY: region is owned and was not transferred to a window.
    let _=unsafe{DeleteObject(self.0.into())};
}}
struct Border(HWND);
impl Drop for Border {fn drop(&mut self){
    // SAFETY: the border is destroyed by the creating thread.
    let _=unsafe{DestroyWindow(self.0)};
}}
struct Brush(windows::Win32::Graphics::Gdi::HBRUSH);
impl Drop for Brush{fn drop(&mut self){
    // SAFETY: this solid brush is owned and is not selected into the paint DC.
    let _=unsafe{DeleteObject(self.0.into())};
}}
struct Paint{window:HWND,state:PAINTSTRUCT}
impl Drop for Paint{fn drop(&mut self){
    // SAFETY: this state was initialized by BeginPaint on the same window/thread.
    let _=unsafe{EndPaint(self.window,&self.state)};
}}

// SAFETY: Windows invokes this with a valid hook structure for nonnegative action codes.
unsafe extern "system" fn mouse(code:i32,wparam:WPARAM,lparam:LPARAM)->LRESULT{
    if code>=0&&wparam.0 as u32==WM_MOUSEWHEEL{
        // SAFETY: WH_MOUSE_LL supplies MSLLHOOKSTRUCT for this callback's duration.
        let input=unsafe{&*(lparam.0 as *const MSLLHOOKSTRUCT)};
        if let Ok(config)=CONFIG.lock(){if let Some(config)=config.as_ref(){
            let (x,y,w,h)=config.rect;
            if input.pt.x>=x&&input.pt.x<x+w&&input.pt.y>=y&&input.pt.y<y+h{
                (config.callback)(Signal::Wheel((input.mouseData>>16) as i16 as i32));
            }
        }}
    }
    // SAFETY: preserve the normal input chain; manual wheel messages still reach the page.
    unsafe{CallNextHookEx(None,code,wparam,lparam)}
}
// SAFETY: Windows invokes this with KBDLLHOOKSTRUCT while the hook remains installed.
unsafe extern "system" fn keyboard(code:i32,wparam:WPARAM,lparam:LPARAM)->LRESULT{
    if code>=0&&wparam.0 as u32==WM_KEYDOWN{
        // SAFETY: WH_KEYBOARD_LL supplies a live keyboard structure.
        let input=unsafe{&*(lparam.0 as *const KBDLLHOOKSTRUCT)};
        if input.vkCode==u32::from(VK_ESCAPE.0){
            if let Ok(config)=CONFIG.lock(){if let Some(config)=config.as_ref(){(config.callback)(Signal::Escape);return LRESULT(1)}}
        }
    }
    // SAFETY: all other keys are forwarded, without reading or retaining their content.
    unsafe{CallNextHookEx(None,code,wparam,lparam)}
}

struct Frame;
impl WindowMessages for Frame {
    fn handle(hwnd:HWND,message:u32,_:WPARAM,_:LPARAM)->Option<LRESULT>{
        if message==WM_ERASEBKGND{return Some(LRESULT(1))}
        if message!=WM_PAINT{return None}
        let mut paint=Paint{window:hwnd,state:PAINTSTRUCT::default()};
        // SAFETY: standard paired paint calls on our live border; the window region clips its interior.
        unsafe{
            let dc=BeginPaint(hwnd,&mut paint.state);let brush=Brush(CreateSolidBrush(windows::Win32::Foundation::COLORREF(0xff964d)));
            let mut rect=Default::default();let _=GetClientRect(hwnd,&mut rect);
            let _=FillRect(dc,&rect,brush.0);
        }
        Some(LRESULT(0))
    }
}
struct Shade;
impl WindowMessages for Shade{
    fn handle(hwnd:HWND,message:u32,_:WPARAM,_:LPARAM)->Option<LRESULT>{
        if message==WM_ERASEBKGND{return Some(LRESULT(1))}
        if message!=WM_PAINT{return None}
        let mut paint=Paint{window:hwnd,state:PAINTSTRUCT::default()};
        // SAFETY: paired paint and owned brush; its window region excludes the selected pixels.
        unsafe{let dc=BeginPaint(hwnd,&mut paint.state);let brush=Brush(CreateSolidBrush(windows::Win32::Foundation::COLORREF(0)));
            let mut rect=Default::default();let _=GetClientRect(hwnd,&mut rect);let _=FillRect(dc,&rect,brush.0);}
        Some(LRESULT(0))
    }
}
fn shade(instance:windows::Win32::Foundation::HINSTANCE,class:&str,rect:(i32,i32,i32,i32),controller:isize)->Result<Border,String>{
    message_window::register_class::<Shade>(instance,class).map_err(|e|e.to_string())?;
    let name:Vec<u16>=class.encode_utf16().chain(Some(0)).collect();let (x,y,w,h)=rect;
    // SAFETY: system metrics are plain desktop coordinates; the native mask owns no input focus.
    unsafe{
        let left=GetSystemMetrics(SM_XVIRTUALSCREEN);let top=GetSystemMetrics(SM_YVIRTUALSCREEN);
        let width=GetSystemMetrics(SM_CXVIRTUALSCREEN);let height=GetSystemMetrics(SM_CYVIRTUALSCREEN);
        let window=Border(CreateWindowExW(WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW|WS_EX_TOPMOST|WS_EX_TRANSPARENT|WS_EX_LAYERED,
            windows::core::PCWSTR(name.as_ptr()),w!("Fly Island capture shade"),WS_POPUP,left,top,width,height,None,None,Some(instance),None).map_err(|e|e.to_string())?);
        let outer=Region(CreateRectRgn(0,0,width,height));let hole=Region(CreateRectRgn(x-left,y-top,x-left+w,y-top+h));
        let _=CombineRgn(Some(outer.0),Some(outer.0),Some(hole.0),RGN_DIFF);
        if SetWindowRgn(window.0,Some(outer.0),true)!=0{std::mem::forget(outer)}else{return Err("无法创建选区外遮罩".into())}
        SetLayeredWindowAttributes(window.0,windows::Win32::Foundation::COLORREF(0),115,LWA_ALPHA).map_err(|e|e.to_string())?;
        if controller==0{let _=ShowWindow(window.0,SW_SHOWNOACTIVATE);}else{
            use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos,SWP_NOMOVE,SWP_NOSIZE,SWP_NOACTIVATE,SWP_SHOWWINDOW};
            SetWindowPos(window.0,Some(HWND(controller as *mut _)),0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE|SWP_SHOWWINDOW).map_err(|e|e.to_string())?;
        }Ok(window)
    }
}

pub(crate) struct Observer {thread:u32,join:Option<std::thread::JoinHandle<()>>}
impl Drop for Observer {fn drop(&mut self){
    // SAFETY: thread id belongs to the observer's own live message queue.
    let _=unsafe{PostThreadMessageW(self.thread,WM_QUIT,WPARAM(0),LPARAM(0))};
    if let Some(join)=self.join.take(){let _=join.join();}
}}
#[cfg(test)]
pub(crate) fn observe(rect:(i32,i32,i32,i32),callback:Callback)->Result<Observer,String>{
    observe_below(rect,callback,0)
}
pub(crate) fn observe_below(rect:(i32,i32,i32,i32),callback:Callback,controller:isize)->Result<Observer,String>{
    let (ready,receiver)=mpsc::channel();let id=REVISION.fetch_add(1,Ordering::AcqRel)+1;
    let join=std::thread::spawn(move||{
        let run=||->Result<(),String>{
            let instance=message_window::module_instance().map_err(|e|e.to_string())?;
            let class=format!("Fly Island Scroll Border {id}");
            let shade_class=format!("Fly Island Scroll Shade {id}");
            let dim=shade(instance,&shade_class,rect,controller)?;
            message_window::register_class::<Frame>(instance,&class).map_err(|e|e.to_string())?;
            let name:Vec<u16>=class.encode_utf16().chain(Some(0)).collect();let (x,y,width,height)=rect;
            // SAFETY: class is registered and all window parameters are plain values.
            let border=Border(unsafe{CreateWindowExW(WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW|WS_EX_TOPMOST|WS_EX_TRANSPARENT,
                windows::core::PCWSTR(name.as_ptr()),w!("Fly Island scrolling area"),WS_POPUP,x-2,y-2,width+4,height+4,None,None,Some(instance),None)}.map_err(|e|e.to_string())?);
            // SAFETY: positive rectangles describe an outer ring around the capture area.
            let outer=Region(unsafe{CreateRectRgn(0,0,width+4,height+4)});
            // SAFETY: inner rectangle exactly excludes every captured source pixel.
            let inner=Region(unsafe{CreateRectRgn(2,2,width+2,height+2)});
            // SAFETY: live owned regions; SetWindowRgn takes ownership only on success.
            unsafe{
                let _=CombineRgn(Some(outer.0),Some(outer.0),Some(inner.0),RGN_DIFF);
                if SetWindowRgn(border.0,Some(outer.0),true)!=0{std::mem::forget(outer)}
                let _=ShowWindow(border.0,SW_SHOWNOACTIVATE);
            }
            *CONFIG.lock().map_err(|e|e.to_string())?=Some(Configuration{id,rect,callback:callback.clone()});
            // SAFETY: callbacks live for the entire hook lifetime and run on this pumping thread.
            let _mouse=Hook(unsafe{SetWindowsHookExW(WH_MOUSE_LL,Some(mouse),Some(instance),0)}.map_err(|e|e.to_string())?);
            // SAFETY: as above; only Escape is inspected by this callback.
            let _keyboard=Hook(unsafe{SetWindowsHookExW(WH_KEYBOARD_LL,Some(keyboard),Some(instance),0)}.map_err(|e|e.to_string())?);
            // SAFETY: this thread owns its message queue.
            let thread=unsafe{GetCurrentThreadId()};let _=ready.send(Ok(thread));
            let mut message=MSG::default();
            // SAFETY: dispatching only our thread's native messages; no pointers escape.
            unsafe{while GetMessageW(&mut message,None,0,0).0>0{
                let _=windows::Win32::UI::WindowsAndMessaging::TranslateMessage(&message);
                windows::Win32::UI::WindowsAndMessaging::DispatchMessageW(&message);
            }}
            drop(_keyboard);drop(_mouse);drop(border);drop(dim);
            let _=message_window::unregister_class(instance,&shade_class);
            let _=message_window::unregister_class(instance,&class);Ok(())
        };
        if let Err(error)=run(){let _=ready.send(Err(error));}
        if let Ok(mut config)=CONFIG.lock(){if config.as_ref().is_some_and(|value|value.id==id){*config=None}}
    });
    let thread=receiver.recv_timeout(std::time::Duration::from_secs(3)).map_err(|e|e.to_string())??;Ok(Observer{thread,join:Some(join)})
}

pub(crate) fn target_at(x:i32,y:i32)->isize{
    // SAFETY: screen coordinates identify the page beneath the hidden screenshot overlay.
    unsafe{WindowFromPoint(POINT{x,y}).0 as isize}
}
pub(crate) fn focus_target(target:isize){
    let hwnd=HWND(target as *mut _);
    // SAFETY: a live window is converted to its root; invalid handles simply fail.
    let root=unsafe{GetAncestor(hwnd,GA_ROOT)};let _=super::capture_activation::foreground(root.0 as isize);
}
pub(crate) fn wheel(target:isize,x:i32,y:i32,delta:i32)->Result<(),String>{
    let hwnd=HWND(target as *mut _);
    // SAFETY: target is validated and WM_MOUSEWHEEL parameters contain only plain signed coordinates.
    unsafe{
        if !IsWindow(Some(hwnd)).as_bool(){return Err("原页面窗口已关闭".into())}
        let keys=WPARAM(((delta as u16 as usize)<<16)&0xffff0000);
        let position=LPARAM(((x as u16 as u32)|((y as u16 as u32)<<16)) as isize);
        PostMessageW(Some(hwnd),WM_MOUSEWHEEL,keys,position).map_err(|e|e.to_string())
    }
}
