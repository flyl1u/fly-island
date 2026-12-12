//! Windows Graphics Capture and GPU-only crop, scale and color conversion.
use std::{mem::ManuallyDrop, time::{Duration, Instant}};
use windows::{
    core::{Interface, Result},
    Graphics::{
        Capture::{Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession},
        DirectX::{Direct3D11::IDirect3DDevice, DirectXPixelFormat},
        SizeInt32,
    },
    Win32::{
        Foundation::{E_FAIL, POINT, RECT},
        Graphics::{
            Direct3D::D3D_DRIVER_TYPE_HARDWARE,
            Direct3D11::*,
            Dxgi::{Common::*, IDXGIDevice},
            Gdi::{MonitorFromPoint, MONITOR_DEFAULTTONULL},
        },
        System::WinRT::{
            Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess},
            Graphics::Capture::IGraphicsCaptureItemInterop,
        },
        UI::{Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON}, WindowsAndMessaging::GetCursorPos},
    },
};
use crate::screenshot::recording::Geometry;

pub(crate) struct Desktop {
    session: GraphicsCaptureSession,
    pool: Direct3D11CaptureFramePool,
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    crop: ID3D11Texture2D,
    processor: Processor,
    bounds: RECT,
    geometry: Geometry,
    cursor: Clicks,
    ready: bool,
}

fn error() -> windows::core::Error { E_FAIL.into() }

impl Desktop {
    pub(crate) fn start(bounds: RECT, geometry: Geometry, cursor: bool) -> Result<Self> {
        if !GraphicsCaptureSession::IsSupported()? {
            return Err(windows::core::Error::new(E_FAIL, "Windows Graphics Capture is unavailable on this desktop"));
        }
        let mut device = None;
        let mut context = None;
        // SAFETY: all optional output pointers are valid and the default adapter is requested.
        unsafe {
            D3D11CreateDevice(None, D3D_DRIVER_TYPE_HARDWARE, Default::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
                None, D3D11_SDK_VERSION, Some(&mut device), None, Some(&mut context))?;
        }
        let device = device.ok_or_else(error)?;
        let context = context.ok_or_else(error)?;
        let multithread = context.cast::<ID3D11Multithread>()?;
        // SAFETY: Media Foundation can access this same device on its own worker.
        let _ = unsafe { multithread.SetMultithreadProtected(true) };
        let dxgi = device.cast::<IDXGIDevice>()?;
        // SAFETY: this is a valid D3D11 device queried for its DXGI interface.
        let runtime_device: IDirect3DDevice = unsafe { CreateDirect3D11DeviceFromDXGIDevice(&dxgi) }?.cast()?;
        let interop = windows::core::factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?;
        // SAFETY: bounds came from a real monitor. No monitor handle is owned by this caller.
        let monitor = unsafe { MonitorFromPoint(POINT { x: bounds.left, y: bounds.top }, MONITOR_DEFAULTTONULL) };
        if monitor.is_invalid() {
            return Err(windows::core::Error::new(E_FAIL, "The recording monitor is no longer available"));
        }
        // SAFETY: the factory receives a live monitor and the return type's matching interface ID.
        let item: GraphicsCaptureItem = unsafe { interop.CreateForMonitor(monitor) }?;
        let size = item.Size()?;
        if size.Width != bounds.right - bounds.left || size.Height != bounds.bottom - bounds.top {
            return Err(windows::core::Error::new(E_FAIL, format!(
                "Capture monitor is {}×{}; the selected desktop is {}×{}",
                size.Width, size.Height, bounds.right - bounds.left, bounds.bottom - bounds.top,
            )));
        }
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &runtime_device, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, SizeInt32 { Width: size.Width, Height: size.Height },
        )?;
        let session = pool.CreateCaptureSession(&item)?;
        session.SetIsCursorCaptureEnabled(cursor)?;
        let crop = texture(&device, geometry.width, geometry.height, DXGI_FORMAT_B8G8R8A8_UNORM)?;
        let processor = Processor::new(&device, &context, &crop, geometry)?;
        session.StartCapture()?;
        Ok(Self { session, pool, device, context, crop, processor, bounds, geometry, cursor: Clicks::default(), ready: false })
    }

    pub(crate) fn device(&self) -> &ID3D11Device { &self.device }

    pub(crate) fn frame(&mut self, highlight: bool) -> Result<Option<ID3D11Texture2D>> {
        let right = self.bounds.right - self.bounds.left;
        let bottom = self.bounds.bottom - self.bounds.top;
        let mut latest = None;
        // At most two camera textures are queued by the capture pool.
        for _ in 0..2 {
            match self.pool.TryGetNextFrame() {
                Ok(frame) => latest = Some(frame),
                Err(cause) if cause.code().is_ok() || cause.code() == windows::Win32::Foundation::E_POINTER => break,
                Err(cause) => return Err(cause),
            }
        }
        if let Some(frame) = latest {
            let size = frame.ContentSize()?;
            if size.Width != right || size.Height != bottom { return Err(error()); }
            let access = frame.Surface()?.cast::<IDirect3DDxgiInterfaceAccess>()?;
            // SAFETY: the WinRT surface still owns an underlying texture from the frame pool.
            let source: ID3D11Texture2D = unsafe { access.GetInterface() }?;
            let geometry = self.geometry;
            let bounds = D3D11_BOX {
                left: geometry.left, top: geometry.top, front: 0,
                right: geometry.left + geometry.width, bottom: geometry.top + geometry.height, back: 1,
            };
            // SAFETY: crop and source are on the same device and bounds fit the source.
            unsafe { self.context.CopySubresourceRegion(&self.crop, 0, 0, 0, 0, &source, 0, Some(&bounds)) };
            self.ready = true;
        }
        if !self.ready { return Ok(None); }

        let output = texture(&self.device, self.geometry.output_width, self.geometry.output_height, DXGI_FORMAT_NV12)?;
        // The indicator goes on a separate texture so repeated frames never retain old clicks.
        if let Some(click) = highlight.then(|| self.cursor.sample()).flatten() {
            let marked = texture(&self.device, self.geometry.width, self.geometry.height, DXGI_FORMAT_B8G8R8A8_UNORM)?;
            // SAFETY: both textures share their device, size and format.
            unsafe { self.context.CopyResource(&marked, &self.crop) };
            paint_click(&self.context, &marked, self.bounds, self.geometry, click);
            self.processor.convert(&self.device, &marked, &output)?;
        } else {
            self.processor.convert(&self.device, &self.crop, &output)?;
        }
        Ok(Some(output))
    }
}

impl Drop for Desktop {
    fn drop(&mut self) {
        let _ = self.session.Close();
        let _ = self.pool.Close();
    }
}

fn texture(device: &ID3D11Device, width: u32, height: u32, format: DXGI_FORMAT) -> Result<ID3D11Texture2D> {
    let desc = D3D11_TEXTURE2D_DESC {
        Width: width, Height: height, MipLevels: 1, ArraySize: 1, Format: format,
        SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Usage: D3D11_USAGE_DEFAULT,
        BindFlags: D3D11_BIND_RENDER_TARGET.0 as u32,
        ..Default::default()
    };
    let mut texture = None;
    // SAFETY: the descriptor and output slot are valid throughout this call.
    unsafe { device.CreateTexture2D(&desc, None, Some(&mut texture)) }?;
    texture.ok_or_else(error)
}

struct Processor {
    context: ID3D11VideoContext,
    processor: ID3D11VideoProcessor,
    enumerator: ID3D11VideoProcessorEnumerator,
    source: ID3D11VideoProcessorInputView,
    crop_texture: ID3D11Texture2D,
}

impl Processor {
    fn new(device: &ID3D11Device, context: &ID3D11DeviceContext, crop: &ID3D11Texture2D, g: Geometry) -> Result<Self> {
        let video = device.cast::<ID3D11VideoDevice>()?;
        let context = context.cast::<ID3D11VideoContext>()?;
        let desc = D3D11_VIDEO_PROCESSOR_CONTENT_DESC {
            InputWidth: g.width, InputHeight: g.height, OutputWidth: g.output_width, OutputHeight: g.output_height,
            InputFrameFormat: D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE, Usage: D3D11_VIDEO_USAGE_OPTIMAL_SPEED,
            InputFrameRate: DXGI_RATIONAL { Numerator: 60, Denominator: 1 },
            OutputFrameRate: DXGI_RATIONAL { Numerator: 60, Denominator: 1 },
        };
        // SAFETY: descriptor and rectangles cover the actual dimensions of each texture.
        let (enumerator, processor) = unsafe {
            let enumerator = video.CreateVideoProcessorEnumerator(&desc)?;
            let processor = video.CreateVideoProcessor(&enumerator, 0)?;
            let source = RECT { left: 0, top: 0, right: g.width as i32, bottom: g.height as i32 };
            let target = RECT { left: 0, top: 0, right: g.output_width as i32, bottom: g.output_height as i32 };
            context.VideoProcessorSetStreamSourceRect(&processor, 0, true, Some(&source));
            context.VideoProcessorSetStreamDestRect(&processor, 0, true, Some(&target));
            context.VideoProcessorSetOutputTargetRect(&processor, true, Some(&target));
            context.VideoProcessorSetStreamAutoProcessingMode(&processor, 0, false);
            (enumerator, processor)
        };
        let source = input_view(&video, &enumerator, crop)?;
        Ok(Self { context, processor, enumerator, source, crop_texture: crop.clone() })
    }

    fn convert(&self, device: &ID3D11Device, source: &ID3D11Texture2D, output: &ID3D11Texture2D) -> Result<()> {
        let video = device.cast::<ID3D11VideoDevice>()?;
        let source = if source == &self.crop_texture { self.source.clone() } else { input_view(&video, &self.enumerator, source)? };
        let desc = D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC {
            ViewDimension: D3D11_VPOV_DIMENSION_TEXTURE2D,
            Anonymous: D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC_0 { Texture2D: D3D11_TEX2D_VPOV { MipSlice: 0 } },
        };
        let mut view = None;
        // SAFETY: the descriptor references mip 0 and the output is a compatible NV12 render texture.
        unsafe { video.CreateVideoProcessorOutputView(output, &self.enumerator, &desc, Some(&mut view)) }?;
        let view = view.ok_or_else(error)?;
        let mut stream = D3D11_VIDEO_PROCESSOR_STREAM {
            Enable: true.into(), pInputSurface: ManuallyDrop::new(Some(source)), ..Default::default()
        };
        // SAFETY: the one stream and view own live texture references for the whole call.
        let result = unsafe { self.context.VideoProcessorBlt(&self.processor, &view, 0, std::slice::from_ref(&stream)) };
        // SAFETY: the API call is finished and the stream still owns this COM reference.
        unsafe { ManuallyDrop::drop(&mut stream.pInputSurface) };
        result
    }
}

fn input_view(video: &ID3D11VideoDevice, enumerator: &ID3D11VideoProcessorEnumerator, source: &ID3D11Texture2D) -> Result<ID3D11VideoProcessorInputView> {
    let desc = D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC {
        FourCC: 0, ViewDimension: D3D11_VPIV_DIMENSION_TEXTURE2D,
        Anonymous: D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC_0 { Texture2D: D3D11_TEX2D_VPIV { MipSlice: 0, ArraySlice: 0 } },
    };
    let mut view = None;
    // SAFETY: descriptor references mip 0 of the live texture.
    unsafe { video.CreateVideoProcessorInputView(source, enumerator, &desc, Some(&mut view)) }?;
    view.ok_or_else(error)
}

#[derive(Clone, Copy)]
struct Click { start: Instant, point: POINT, right: bool }
#[derive(Default)]
struct Clicks { left: bool, right: bool, click: Option<Click> }

impl Clicks {
    fn sample(&mut self) -> Option<Click> {
        // SAFETY: these functions only query the two mouse buttons and write into a valid POINT.
        unsafe {
            let left = GetAsyncKeyState(i32::from(VK_LBUTTON.0)) < 0;
            let right = GetAsyncKeyState(i32::from(VK_RBUTTON.0)) < 0;
            if (left && !self.left) || (right && !self.right) {
                let mut point = POINT::default();
                if GetCursorPos(&mut point).is_ok() {
                    self.click = Some(Click { start: Instant::now(), point, right: right && !self.right });
                }
            }
            self.left = left;
            self.right = right;
        }
        self.click = self.click.filter(|click| click.start.elapsed() < Duration::from_millis(350));
        self.click
    }
}

fn paint_click(context: &ID3D11DeviceContext, target: &ID3D11Texture2D, bounds: RECT, g: Geometry, click: Click) {
    let x = click.point.x - bounds.left - g.left as i32;
    let y = click.point.y - bounds.top - g.top as i32;
    if !(0..g.width as i32).contains(&x) || !(0..g.height as i32).contains(&y) { return; }
    let radius = 13.0 + click.start.elapsed().as_secs_f32() * 26.0;
    let color: u32 = if click.right { 0xff49abff } else { 0xffffbd32 };
    let fill = [color; 16];
    for step in 0..32 {
        let angle = step as f32 * std::f32::consts::TAU / 32.0;
        let left = x + (angle.cos() * radius).round() as i32 - 2;
        let top = y + (angle.sin() * radius).round() as i32 - 2;
        let area = D3D11_BOX {
            left: left.max(0) as u32, top: top.max(0) as u32, front: 0,
            right: (left + 4).clamp(0, g.width as i32) as u32,
            bottom: (top + 4).clamp(0, g.height as i32) as u32, back: 1,
        };
        if area.left < area.right && area.top < area.bottom {
            // SAFETY: each clipped box is at most 4×4, exactly the scratch buffer stride and size.
            unsafe { context.UpdateSubresource(target, 0, Some(&area), fill.as_ptr().cast(), 16, 0) };
        }
    }
}

#[cfg(test)]
mod diagnostics {
    use super::*;
    use crate::win32::com::{ComApartment, WinRtApartment};

    /// Holds a monitor Windows Graphics Capture session and never takes a frame, to compare its
    /// cost on DWM's window animations with Desktop Duplication's (glass-live-backdrop.md):
    /// cargo test --manifest-path src-tauri/Cargo.toml hold_graphics_capture_only -- --ignored
    #[test]
    #[ignore]
    fn hold_graphics_capture_only() {
        let _com = ComApartment::multithreaded().unwrap();
        let _winrt = WinRtApartment::multithreaded().unwrap();
        assert!(GraphicsCaptureSession::IsSupported().unwrap());
        let mut device = None;
        let mut context = None;
        // SAFETY: out pointers are live locals; the default adapter is requested.
        unsafe {
            D3D11CreateDevice(None, D3D_DRIVER_TYPE_HARDWARE, Default::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION,
                Some(&mut device), None, Some(&mut context)).unwrap();
        }
        let device = device.unwrap();
        let dxgi = device.cast::<IDXGIDevice>().unwrap();
        // SAFETY: the DXGI interface comes from the live device.
        let runtime: IDirect3DDevice = unsafe { CreateDirect3D11DeviceFromDXGIDevice(&dxgi) }.unwrap().cast().unwrap();
        let interop = windows::core::factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>().unwrap();
        // SAFETY: the point lies on the primary monitor; this caller owns no handle.
        let monitor = unsafe { MonitorFromPoint(POINT { x: 1, y: 1 }, MONITOR_DEFAULTTONULL) };
        assert!(!monitor.is_invalid());
        // SAFETY: the factory receives a live monitor and the matching interface ID.
        let item: GraphicsCaptureItem = unsafe { interop.CreateForMonitor(monitor) }.unwrap();
        let size = item.Size().unwrap();
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &runtime, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, size).unwrap();
        let session = pool.CreateCaptureSession(&item).unwrap();
        let _ = session.SetIsBorderRequired(false);
        session.StartCapture().unwrap();
        std::thread::sleep(Duration::from_secs(30));
        let _ = session.Close();
        let _ = pool.Close();
    }
}
