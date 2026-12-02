//! Preserve the already displayed panel while its parent changes native bounds.
use windows::{core::w,Win32::{Foundation::{HWND,LPARAM,WPARAM},Graphics::Gdi::{CreateDIBSection,DeleteObject,BITMAPINFO,BITMAPINFOHEADER,BI_RGB,DIB_RGB_COLORS,HBITMAP},UI::WindowsAndMessaging::{CreateWindowExW,DestroyWindow,SendMessageW,SetWindowPos,HWND_TOPMOST,SWP_NOACTIVATE,SWP_SHOWWINDOW,WINDOW_STYLE,WS_EX_NOACTIVATE,WS_EX_TOOLWINDOW,WS_EX_TOPMOST,WS_EX_TRANSPARENT,WS_POPUP}}};

pub(crate) struct Snapshot {window:isize,bitmap:isize}
impl Snapshot {
    /// Create and close on the parent's UI thread. Handles cross threads as values only.
    pub(crate) fn open(parent:HWND,rect:[i32;4])->Result<Self,String>{
        let [x,y,width,height]=rect;
        let (_,_,mut pixels)=super::screen_capture::capture((x,y,x+width,y+height))?;
        for pixel in pixels.as_chunks_mut::<4>().0{pixel.swap(0,2);}
        let info=BITMAPINFO{bmiHeader:BITMAPINFOHEADER{biSize:std::mem::size_of::<BITMAPINFOHEADER>() as u32,biWidth:width,biHeight:-height,biPlanes:1,biBitCount:32,biCompression:BI_RGB.0,..Default::default()},..Default::default()};
        let mut bits=std::ptr::null_mut();
        // SAFETY: validated capture dimensions and matching initialized pixel allocation.
        let bitmap=unsafe{CreateDIBSection(None,&info,DIB_RGB_COLORS,&mut bits,None,0)}.map_err(|e|e.to_string())?;
        if bits.is_null(){
            // SAFETY: the newly allocated bitmap is not selected into a DC.
            let _=unsafe{DeleteObject(bitmap.into())};return Err("无法保留控制面板画面".into());
        }
        // SAFETY: the DIB allocation exactly matches the captured RGBA byte count.
        unsafe{std::ptr::copy_nonoverlapping(pixels.as_ptr(),bits.cast(),pixels.len());}
        // SAFETY: STATIC is a system class; SS_BITMAP=0x0e displays our owned bitmap.
        // An owned popup remains above its parent throughout fullscreen restoration.
        let result=unsafe{CreateWindowExW(WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW|WS_EX_TOPMOST|WS_EX_TRANSPARENT,w!("STATIC"),w!("Fly Island panel transition"),WS_POPUP|WINDOW_STYLE(0x0e),x,y,width,height,Some(parent),None,None,None)};
        let window=match result{Ok(window)=>window,Err(e)=>{
            // SAFETY: no window owns or displays this bitmap after creation failed.
            let _=unsafe{DeleteObject(bitmap.into())};return Err(e.to_string());
        }};
        // SAFETY: STM_SETIMAGE=0x172, IMAGE_BITMAP=0; the bitmap outlives the popup.
        unsafe{SendMessageW(window,0x172,Some(WPARAM(0)),Some(LPARAM(bitmap.0 as isize)));}
        super::scroll_panel::exclude_capture(window);
        // SAFETY: show only the frozen owned panel, retaining source keyboard focus.
        if let Err(e)=unsafe{SetWindowPos(window,Some(HWND_TOPMOST),x,y,width,height,SWP_NOACTIVATE|SWP_SHOWWINDOW)}{
            Self{window:window.0 as isize,bitmap:bitmap.0 as isize}.close();return Err(e.to_string());
        }
        // SAFETY: force STATIC's pending bitmap paint before the parent's resize;
        // waiting for DWM alone does not dispatch a queued WM_PAINT on this thread.
        let _=unsafe{windows::Win32::Graphics::Gdi::UpdateWindow(window)};
        super::desktop_duplication::wait_for_compositor();
        Ok(Self{window:window.0 as isize,bitmap:bitmap.0 as isize})
    }
    pub(crate) fn close(self){
        // SAFETY: called on the same UI thread that created the temporary popup;
        // destroy its bitmap consumer before freeing the owned bitmap.
        unsafe{let _=DestroyWindow(HWND(self.window as *mut _));let _=DeleteObject(HBITMAP(self.bitmap as *mut _).into());}
    }
}
