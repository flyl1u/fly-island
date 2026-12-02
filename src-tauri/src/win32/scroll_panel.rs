//! Reuse the already painted screenshot WebView as a clipped control panel.
use windows::Win32::{Foundation::{HWND,POINT,RECT},Graphics::Gdi::{CreateRectRgn,DeleteObject,SetWindowRgn},UI::WindowsAndMessaging::{GetWindowRect,GetCursorPos,SetCursorPos}};
static CLIPPED:std::sync::atomic::AtomicBool=std::sync::atomic::AtomicBool::new(false);
#[cfg(test)]
static OBSERVE_PIXELS:std::sync::atomic::AtomicBool=std::sync::atomic::AtomicBool::new(false);
#[cfg(test)]
pub(crate) struct PixelProbe;
#[cfg(test)]
impl PixelProbe{pub(crate) fn start()->Self{OBSERVE_PIXELS.store(true,std::sync::atomic::Ordering::Release);Self}}
#[cfg(test)]
impl Drop for PixelProbe{fn drop(&mut self){OBSERVE_PIXELS.store(false,std::sync::atomic::Ordering::Release);}}
pub(crate) fn is_clipped()->bool{CLIPPED.load(std::sync::atomic::Ordering::Acquire)}
pub(crate) fn clear_clipped() { CLIPPED.store(false, std::sync::atomic::Ordering::Release); }
pub(crate) fn clip(window:HWND,rect:[i32;4])->Result<(),String>{
    let [x,y,w,h]=rect;if w<1||h<1{return Err("控制面板尺寸无效".into())}
    let mut outer=RECT::default();
    // SAFETY: the live screenshot HWND owns the stack rectangle output.
    unsafe{GetWindowRect(window,&mut outer).map_err(|e|e.to_string())?;}
    set_region(window,[x-outer.left,y-outer.top,w,h])
}
pub(crate) fn clip_client(window:HWND,width:i32,height:i32)->Result<(),String>{
    // After placement, the region must follow the client, independently of when
    // queued fullscreen/position messages update the screen-space window origin.
    set_region(window,[0,0,width,height])
}
pub(crate) fn place(window:HWND,rect:[i32;4])->Result<(),String>{
    use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos,HWND_TOPMOST,SWP_NOACTIVATE,SWP_SHOWWINDOW};
    let [x,y,w,h]=rect;if w<=0||h<=0{return Err("控制面板尺寸无效".into())}
    // SAFETY: one placement of the owned panel preserves source focus and avoids
    // a visible fullscreen-exit restoration followed by separate move/resize calls.
    unsafe{SetWindowPos(window,Some(HWND_TOPMOST),x,y,w,h,SWP_NOACTIVATE|SWP_SHOWWINDOW)}.map_err(|e|e.to_string())
}
fn set_region(window:HWND,rect:[i32;4])->Result<(),String>{
    let [x,y,w,h]=rect;if w<1||h<1{return Err("控制面板尺寸无效".into())}
    // SAFETY: owned live screenshot HWND, positive region dimensions; ownership transfers on success.
    unsafe{
        let region=CreateRectRgn(x,y,x+w,y+h);
        if region.is_invalid(){return Err("无法分配控制面板区域".into())}
        if SetWindowRgn(window,Some(region),true)==0{let _=DeleteObject(region.into());return Err("无法显示长截图控制面板".into())}}
    CLIPPED.store(true,std::sync::atomic::Ordering::Release);
    exclude_capture(window);Ok(())
}
pub(crate) fn exclude_capture(window:HWND){
    #[cfg(test)]
    if OBSERVE_PIXELS.load(std::sync::atomic::Ordering::Acquire){return;}
    super::desktop_duplication::exclude_from_capture(window,true);
}
pub(crate) fn restore(window:HWND){
    clear_clipped();
    // SAFETY: clearing the owned screenshot window's optional clipping region.
    unsafe{SetWindowRgn(window,None,true);}
    exclude_capture(window);
}
#[derive(Debug)]
pub(crate) struct PanelState {pub(crate) rect:[i32;4],pub(crate) rendered:bool}
pub(crate) fn inspect(window:HWND)->Result<PanelState,String>{
    use windows::Win32::{Graphics::Gdi::GetWindowRgnBox,UI::WindowsAndMessaging::{GetAncestor,GetClientRect,IsIconic,IsWindowVisible,WindowFromPoint,GA_ROOT}};
    let mut outer=RECT::default();let mut client=RECT::default();let mut region=RECT::default();
    // SAFETY: read-only queries on a live owned panel HWND and stack rectangle outputs.
    let rendered=unsafe{
        GetWindowRect(window,&mut outer).map_err(|e|e.to_string())?;GetClientRect(window,&mut client).map_err(|e|e.to_string())?;
        let kind=GetWindowRgnBox(window,&mut region).0;
        let intersects=kind==0||(kind>1&&region.right>0&&region.bottom>0&&region.left<client.right&&region.top<client.bottom);
        // WS_VISIBLE stays true when another topmost source covers the controls.
        // The header must actually be reachable through the desktop's Z-order.
        let header=POINT{x:outer.left+(outer.right-outer.left)/2,y:outer.top+20.min((outer.bottom-outer.top)/2)};
        IsWindowVisible(window).as_bool()&&!IsIconic(window).as_bool()&&intersects
            &&GetAncestor(WindowFromPoint(header),GA_ROOT)==window
    }&&!super::capture_activation::is_cloaked(window);
    Ok(PanelState{rect:[outer.left,outer.top,outer.right-outer.left,outer.bottom-outer.top],rendered})
}
pub(crate) fn recover(window:HWND,rect:[i32;4],clipped:bool)->Result<(),String>{
    use windows::Win32::UI::WindowsAndMessaging::{GetWindowPlacement,SetWindowPlacement,SetWindowPos,IsIconic,WINDOWPLACEMENT,SW_SHOWNOACTIVATE,HWND_TOPMOST,SWP_NOACTIVATE,SWP_SHOWWINDOW};
    let [x,y,w,h]=rect;if w<=0||h<=0{return Err("控制面板尺寸无效".into())}
    // SAFETY: only the owned controller is restored, using its last valid bounds;
    // all show/position operations explicitly preserve the source's input focus.
    unsafe{
        if IsIconic(window).as_bool(){let mut placement=WINDOWPLACEMENT{length:std::mem::size_of::<WINDOWPLACEMENT>() as u32,..Default::default()};
            GetWindowPlacement(window,&mut placement).map_err(|e|e.to_string())?;placement.showCmd=SW_SHOWNOACTIVATE.0 as u32;
            SetWindowPlacement(window,&placement).map_err(|e|e.to_string())?;}
        SetWindowPos(window,Some(HWND_TOPMOST),x,y,w,h,SWP_NOACTIVATE|SWP_SHOWWINDOW).map_err(|e|e.to_string())?;
    }
    if clipped{clip_client(window,w,h)?;}
    super::capture_activation::reveal(window)
}
pub(crate) fn inside(rect:(i32,i32,i32,i32))->bool{
    let mut p=POINT::default();
    // SAFETY: a plain stack output pointer, no borrowed Windows state is retained.
    unsafe{GetCursorPos(&mut p)}.is_ok()&&p.x>=rect.0&&p.x<rect.2&&p.y>=rect.1&&p.y<rect.3
}
pub(crate) fn move_inside(rect:(i32,i32,i32,i32),point:(i32,i32))->Result<(),String>{
    // SAFETY: the user explicitly requested auto-scroll and cursor movement into the selected area.
    unsafe{SetCursorPos(point.0.clamp(rect.0,rect.2-1),point.1.clamp(rect.1,rect.3-1))}.map_err(|e|e.to_string())
}
