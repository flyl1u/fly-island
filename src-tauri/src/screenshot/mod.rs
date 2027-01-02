//! 截图类插件（截图标注 / 长截图 / 录屏）共用的原生能力。
//!
//! 三个插件是三次独立的 PR，但抓屏、裁切、OCR 这些底子是同一套，放在这里共享；
//! 每个插件只加自己的命令与界面。

mod capture;
pub(crate) mod document_api;
mod document_export;
mod document_ocr;
mod document_pixels;
mod document_save;
mod document_store;
mod frame;
pub(crate) mod scroll_capture;
mod scroll_match;
mod scroll_samples;
mod scroll_static;
#[cfg(test)]
mod flash_tests;
#[cfg(test)]
mod scroll_desktop_tests;
#[cfg(test)]
mod scroll_source_tests;
pub(crate) mod runtime;
pub(crate) mod recording;
mod session;
mod start_failure;
mod ocr;
mod ocr_engine;
pub(crate) mod ocr_resources;
pub(crate) mod hotkey;
pub(crate) mod pin;
pub(crate) mod window;
// Tauri 的 #[command] 宏把辅助符号生成在定义模块（pin）里；注册路径需要这里重导出。


use image::GenericImageView;

#[derive(Clone, Copy)]
struct PinPlacement {
    origin: Option<(i32, i32)>,
    physical_size: Option<(u32, u32)>,
}

/// Computes exact physical window dimensions `(win_w, win_h, glow_phys)` for a pinned image.
/// Normal screenshots that fit the monitor stay strictly 1:1 physical pixels for razor-sharp rendering;
/// only oversized captures (e.g. long screenshots taller than the screen) are scaled to 90% of the monitor.
fn pin_physical_dimensions(
    image_w: u32,
    image_h: u32,
    monitor_w: u32,
    monitor_h: u32,
    scale_factor: f64,
) -> (u32, u32, u32) {
    let glow_phys = (8.0 * scale_factor.max(0.1)).round().max(1.0) as u32;
    let img_w = image_w.max(1);
    let img_h = image_h.max(1);
    let (target_w, target_h) = if img_w <= monitor_w && img_h <= monitor_h {
        (img_w, img_h)
    } else {
        let max_w = (f64::from(monitor_w) * 0.9).max(1.0);
        let max_h = (f64::from(monitor_h) * 0.9).max(1.0);
        let fit = (max_w / f64::from(img_w)).min(max_h / f64::from(img_h)).min(1.0);
        (
            (f64::from(img_w) * fit).round().max(1.0) as u32,
            (f64::from(img_h) * fit).round().max(1.0) as u32,
        )
    };
    (target_w + glow_phys * 2, target_h + glow_phys * 2, glow_phys)
}

/// Register lightweight state only. Installation enables hotkeys; capture resources load on demand.
pub(crate) fn init(app: &tauri::AppHandle) {
    use tauri::{Emitter as _, Manager};
    pin::cleanup_stale(app);
    let recording_app = app.clone();
    tauri::async_runtime::spawn_blocking(move || recording::cache::cleanup_stale(&recording_app));
    // 贴图窗口 label → 本地图片路径。窗口 URL 只带 window=pinned-image 一个参数
    // （见 window.rs：查询串带额外参数会被资产解析丢掉），路径由前端用命令取。
    app.manage(std::sync::Mutex::new(std::collections::HashMap::<String, String>::new()));
    // 贴图窗口 label → 精确物理坐标与尺寸。隐藏窗口 show 时 Windows 可能重定位或按旧 DPI 缩放，
    // 显示前强制 set_position + set_size 回目标物理像素，保证 1:1 清晰显示且「框在哪贴哪」不挪动。
    app.manage(std::sync::Mutex::new(std::collections::HashMap::<String, PinPlacement>::new()));
    // 贴图右键用系统原生菜单（DOM 菜单在小窗口里会被裁掉）。记录菜单属于哪张贴图，
    // 点击后把动作 emit 回那张贴图窗口，由前端执行复制/保存/关闭等。
    app.manage(std::sync::Mutex::new(Option::<(String, tauri::menu::Menu<tauri::Wry>)>::None));
    app.on_menu_event(|app, event| {
        let id = event.id.as_ref();
        if !id.starts_with("pin:") { return; }
        let state = app.state::<std::sync::Mutex<Option<(String, tauri::menu::Menu<tauri::Wry>)>>>();
        let target = state.lock().ok().and_then(|value| value.as_ref().map(|(label, _)| label.clone()));
        if let Some(label) = target {
            let _ = app.emit_to(&label, "pin-menu-action", id.strip_prefix("pin:").unwrap_or(id));
        }
    });
    hotkey::init(app);
}

/// 打开截图覆盖层；设置页的「立即截图」按钮也走这里。冻结屏幕是阻塞操作，不占 UI 线程。
#[tauri::command]
pub async fn screenshot_open(app: tauri::AppHandle) -> Result<(), String> {
    runtime::require_enabled()?;
    tauri::async_runtime::spawn_blocking(move || window::show_overlay(&app))
        .await
        .map_err(|error| format!("截图任务失败：{error}"))?
}

/// 把标注合成后的 PNG（base64）放进剪贴板。
#[tauri::command]
pub async fn screenshot_copy_png(png_base64: String) -> Result<(), String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64.as_bytes())
        .map_err(|error| format!("图片数据无法解码：{error}"))?;
    tauri::async_runtime::spawn_blocking(move || capture::copy_png_to_clipboard(&bytes))
        .await
        .map_err(|error| format!("复制任务失败：{error}"))?
}

/// Writes the PNG into an explicit absolute folder or Downloads, then adds it to the file shelf
/// and notifies the island. Returns the saved path.
#[tauri::command]
pub async fn screenshot_copy_to_shelf(app: tauri::AppHandle, png_base64: String, folder: Option<String>) -> Result<String, String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64.as_bytes())
        .map_err(|error| format!("图片数据无法解码：{error}"))?;
    let custom = folder.map(|value| value.trim().to_string()).filter(|value| {
        let path = std::path::Path::new(value.as_str());
        path.is_absolute() && !path.components().any(|part| matches!(part, std::path::Component::ParentDir))
    });
    let path = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let dir = match custom {
            Some(value) => std::path::PathBuf::from(value),
            None => crate::win32::known_folder::downloads().ok_or("找不到下载目录")?,
        };
        std::fs::create_dir_all(&dir).map_err(|error| format!("无法创建截图目录：{error}"))?;
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|v| v.as_millis()).unwrap_or(0);
        let mut path = dir.join(format!("shot-{stamp}.png"));
        let mut suffix = 0u32;
        while path.exists() {
            suffix += 1;
            path = dir.join(format!("shot-{stamp}-{suffix}.png"));
        }
        std::fs::write(&path, &bytes).map_err(|error| format!("无法写入截图：{error}"))?;
        Ok(path.to_string_lossy().into_owned())
    }).await.map_err(|error| format!("保存任务失败：{error}"))??;
    crate::file_shelf::add_paths_and_notify(&app, vec![path.clone()])?;
    Ok(path)
}

/// 把标注合成后的 PNG（base64）保存到「图片\fly-island」，返回保存路径。
#[tauri::command]
pub async fn screenshot_save_png(png_base64: String) -> Result<String, String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64.as_bytes())
        .map_err(|error| format!("图片数据无法解码：{error}"))?;
    tauri::async_runtime::spawn_blocking(move || capture::save_png(&bytes))
        .await
        .map_err(|error| format!("保存任务失败：{error}"))?
        .map(|path| path.to_string_lossy().into_owned())
}

/// 把标注合成后的 PNG 写到用户指定的路径（保存弹窗用）。可选 `width`/`height` 在原生侧以 Lanczos3 缩放。
#[tauri::command]
pub async fn screenshot_save_png_to(
    png_base64: String,
    path: String,
    quality: Option<u8>,
    width: Option<u32>,
    height: Option<u32>,
) -> Result<String, String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64.as_bytes())
        .map_err(|error| format!("图片数据无法解码：{error}"))?;
    let target = std::path::PathBuf::from(&path);
    let resize = width.zip(height);
    tauri::async_runtime::spawn_blocking(move || capture::save_image_to(&bytes, &target, quality, resize))
        .await.map_err(|error| format!("保存任务失败：{error}"))??;
    let target = std::path::PathBuf::from(&path);
    Ok(target.to_string_lossy().into_owned())
}

/// 识别 PNG 里的文字（系统自带 OCR，离线）。
#[tauri::command]
pub async fn screenshot_ocr(app: tauri::AppHandle, png_base64: String) -> Result<String, String> {
    runtime::require_enabled()?;
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64.as_bytes())
        .map_err(|error| format!("图片数据无法解码：{error}"))?;
    let dir = resolve_engine_dir(&app);
    tauri::async_runtime::spawn_blocking(move || match dir {
        Some(dir) => ocr_engine::recognize_text(&bytes, &dir),
        None => ocr::recognize(&bytes),
    })
    .await
    .map_err(|error| format!("识别任务失败：{error}"))?
}

/// 调试用：前端把关键动作写进日志，便于定位生命周期问题。
#[tauri::command]
pub fn screenshot_trace(line: String) {
    eprintln!("screenshot: {line}");
}

/// 系统已安装字体族，供字体下拉使用（复用现有 DirectWrite 枚举）。
#[tauri::command]
pub async fn screenshot_fonts() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let families = crate::win32::fonts::installed_families(false).map_err(|error| error.to_string())?;
        Ok(families.into_iter().map(|(name, _label)| name).collect())
    }).await.map_err(|error| error.to_string())?
}

/// 按行识别，返回 (文字, x, y, 宽, 高)，坐标是截图区域的像素。
#[tauri::command]
pub async fn screenshot_ocr_lines(app: tauri::AppHandle, png_base64: String) -> Result<Vec<(String, i32, i32, i32, i32)>, String> {
    runtime::require_enabled()?;
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64.as_bytes())
        .map_err(|error| format!("图片数据无法解码：{error}"))?;
    let dir = resolve_engine_dir(&app);
    let lines = tauri::async_runtime::spawn_blocking(move || match dir {
        Some(dir) => ocr_engine::recognize_lines(&bytes, &dir),
        None => ocr::recognize_lines(&bytes).map(|items| {
            items
                .into_iter()
                .map(|line| ocr_engine::Line {
                    text: line.text,
                    x: line.x,
                    y: line.y,
                    width: line.width,
                    height: line.height,
                })
                .collect()
        }),
    })
    .await
    .map_err(|error| format!("识别任务失败：{error}"))??;
    Ok(lines
        .into_iter()
        .map(|line| (line.text, line.x, line.y, line.width, line.height))
        .collect())
}
/// 内置 OCR 模型的资源目录；还没下载时返回 None，调用方使用系统 OCR（模型由用户在设置中手动下载）。
fn resolve_engine_dir(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    use tauri::Manager;
    ocr_resources::installed_dir(app).or_else(|| ocr_engine::resolve_dir(app.path().resource_dir().ok()))
}


/// 贴图诊断：关键节点写进临时日志，卡在哪儿一查便知。
fn trace(line: &str) {
    eprintln!("screenshot: {line}");
}

/// 新建一张贴图窗口，窗口尺寸跟随图片（上限为屏幕的 80%）。
///
/// 窗口创建必须走 run_on_main_thread（eye_care / file_shelf / qq_notifications 同款模式）：
/// 直接在命令线程上 build() 要等 WebView2 的「创建完成」回调，等不到时命令挂死，
/// 前端 busy 卡住 → 整个截图层的功能全部失效、退不出来（贴图「卡死」的根因）。
#[derive(serde::Deserialize)]
pub struct PinOrigin { x: f64, y: f64 }

#[tauri::command]
pub(crate) async fn screenshot_pin_image(
    app: tauri::AppHandle,
    png_base64: String,
    origin: Option<PinOrigin>,
    recognition: Option<bool>,
    window: tauri::WebviewWindow,
) -> Result<String, String> {
    use base64::Engine as _;
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    runtime::require_enabled()?;
    trace("pin: start");
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64.as_bytes())
        .map_err(|error| format!("图片数据无法解码：{error}"))?;
    // 解码图片 + 落盘是重活，丢到阻塞线程池，别占主线程。
    let app_for_file = app.clone();
    let (image_w, image_h, path) = tauri::async_runtime::spawn_blocking(move || {
        let (width, height) = image::load_from_memory(&bytes)
            .map(|image| image.dimensions())
            .map_err(|error| format!("无法解析图片：{error}"))?;
        let path = pin::write_png(&app_for_file, &png_base64)?;
        Ok::<(u32, u32, String), String>((width, height, path))
    })
    .await
    .map_err(|error| format!("贴图任务失败：{error}"))??;
    trace(&format!("pin: file ok {path}"));
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|value| value.as_nanos())
        .unwrap_or(0);
    let label = format!("pinned-image-{stamp}");
    // URL 只带 window=pinned-image 一个参数（见 window.rs：查询串带额外参数会被资产解析丢掉）；
    // 图片路径存进托管状态，贴图窗口用 screenshot_pinned_src 取。
    let is_ocr = recognition.unwrap_or(false);
    let url = if is_ocr { "index.html?window=screenshot-ocr" } else { "index.html?window=pinned-image" };
    // PNG 的像素是物理像素（抓屏时乘过 DPI），这里直接按目标显示器的精确物理尺寸建窗，
    // 避免 125%/150%/175% 缩放下逻辑像素换算差 1px 触发 WebView 双线性拉伸模糊。
    let monitor = window.current_monitor().ok().flatten().or_else(|| app.primary_monitor().ok().flatten());
    let scale_factor = monitor.as_ref().map(|m| m.scale_factor()).unwrap_or(1.0).max(0.1);
    let monitor_w = monitor.as_ref().map(|m| m.size().width).unwrap_or(1920);
    let monitor_h = monitor.as_ref().map(|m| m.size().height).unwrap_or(1080);
    let max_ocr_w = f64::from(monitor_w) / scale_factor * 0.8;
    let max_ocr_h = f64::from(monitor_h) / scale_factor * 0.8;
    let (pin_phys_w, pin_phys_h, glow_phys) = pin_physical_dimensions(image_w, image_h, monitor_w, monitor_h, scale_factor);
    let width = if is_ocr { 1080.0_f64.min(max_ocr_w) } else { f64::from(pin_phys_w) / scale_factor };
    let height = if is_ocr { 720.0_f64.min(max_ocr_h) } else { f64::from(pin_phys_h) / scale_factor };
    let target_physical_size = (!is_ocr).then_some((pin_phys_w, pin_phys_h));
    // 贴图必须钉在框选的那个位置：origin 是框选区左上角的逻辑坐标；
    // 窗口外扩了 glow_phys，左上角按精确物理像素左移/上移并四舍五入，图片正好落在原像素网格上。
    let physical_origin = if is_ocr {
        monitor.as_ref().map(|monitor| (
            (f64::from(monitor.position().x) + (f64::from(monitor.size().width) - width * scale_factor) / 2.0).round() as i32,
            (f64::from(monitor.position().y) + (f64::from(monitor.size().height) - height * scale_factor) / 2.0).round() as i32,
        ))
    } else {
        let position = window.inner_position().map_err(|error| error.to_string())?;
        origin.map(|value| (
            (f64::from(position.x) + value.x * scale_factor - f64::from(glow_phys)).round() as i32,
            (f64::from(position.y) + value.y * scale_factor - f64::from(glow_phys)).round() as i32,
        )).or_else(|| monitor.as_ref().map(|monitor| (
            (f64::from(monitor.position().x) + (f64::from(monitor.size().width) - f64::from(pin_phys_w)) / 2.0).round() as i32,
            (f64::from(monitor.position().y) + (f64::from(monitor.size().height) - f64::from(pin_phys_h)) / 2.0).round() as i32,
        )))
    };
    let placement = PinPlacement { origin: physical_origin, physical_size: target_physical_size };
    // Register before the WebView loads: its first IPC must already find the image.
    use tauri::Manager;
    app.state::<std::sync::Mutex<std::collections::HashMap<String, String>>>()
        .lock().map_err(|error| error.to_string())?.insert(label.clone(), path.clone());
    app.state::<std::sync::Mutex<std::collections::HashMap<String, PinPlacement>>>()
        .lock().map_err(|error| error.to_string())?.insert(label.clone(), placement);
    // 窗口创建丢到主线程执行，结果用 channel 带回；带 10s 超时，绝不让前端干等。
    let (sender, receiver) = std::sync::mpsc::sync_channel::<Result<(), String>>(1);
    let app_for_build = app.clone();
    let label_for_build = label.clone();
    app.run_on_main_thread(move || {
        if let Err(error) = runtime::require_enabled() { let _ = sender.send(Err(error)); return; }
        let builder = WebviewWindowBuilder::new(&app_for_build, &label_for_build, WebviewUrl::App(url.into()))
            .title("Fly Island")
            .inner_size(width, height)
            .decorations(false)
            .transparent(!is_ocr)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(is_ocr)
            // 贴图光晕由前端 CSS 画，阴影关掉避免重复；提取文字结果窗口保留系统阴影。
            .shadow(is_ocr)
            // 先隐藏，等前端图片加载完再 show，避免「空白窗口闪一下再出图」。
            .visible(false);
        let builder = if physical_origin.is_none() { builder.center() } else { builder };
        let result = builder
            .build()
            .map(|window| {
                if let Some((x, y)) = placement.origin {
                    let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
                }
                if let Some((w, h)) = placement.physical_size {
                    let _ = window.set_size(tauri::PhysicalSize::new(w, h));
                }
            })
            .map_err(|error| format!("无法创建贴图窗口：{error}"));
        let _ = sender.send(result);
    })
    .map_err(|error| format!("无法调度贴图窗口创建：{error}"))?;
    let built = tauri::async_runtime::spawn_blocking(move || {
        receiver.recv_timeout(std::time::Duration::from_secs(10))
    })
    .await
    .map_err(|error| format!("贴图任务失败：{error}"))?
    .map_err(|_| "创建贴图窗口超时".to_string())?;
    if let Err(error) = built {
        let _ = app.state::<std::sync::Mutex<std::collections::HashMap<String, String>>>().lock().map(|mut entries| entries.remove(&label));
        let _ = app.state::<std::sync::Mutex<std::collections::HashMap<String, PinPlacement>>>().lock().map(|mut entries| entries.remove(&label));
        let _ = std::fs::remove_file(path);
        return Err(error);
    }
    trace("pin: window built");
    Ok(label)
}

/// 贴图窗口取自己的本地图片路径。
#[tauri::command]
pub(crate) fn screenshot_pinned_src(app: tauri::AppHandle, label: String) -> Result<String, String> {
    use tauri::Manager;
    let map = app.state::<std::sync::Mutex<std::collections::HashMap<String, String>>>();
    let entries = map.lock().map_err(|error| format!("贴图状态不可用：{error}"))?;
    entries
        .get(&label)
        .cloned()
        .ok_or_else(|| "贴图不存在或已关闭".to_string())
}

/// 图片就绪后显示贴图：先强制设回框选坐标与精确物理尺寸（show 不会挪位或拉伸），再显示+聚焦。
#[tauri::command]
pub(crate) async fn screenshot_pin_reveal(app: tauri::AppHandle, label: String) -> Result<(), String> {
    use tauri::Manager;
    let window = app.get_webview_window(&label).ok_or_else(|| "贴图窗口不存在".to_string())?;
    let placement = {
        let origins = app.state::<std::sync::Mutex<std::collections::HashMap<String, PinPlacement>>>();
        origins.lock().ok().and_then(|entries| entries.get(&label).copied())
    };
    if let Some(placement) = placement {
        if let Some((x, y)) = placement.origin {
            let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition { x, y }));
        }
        if let Some((width, height)) = placement.physical_size {
            let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize { width, height }));
        }
    }
    window.show().map_err(|error| format!("显示贴图失败：{error}"))?;
    let _ = window.set_focus();
    Ok(())
}

/// 贴图右键菜单：系统原生菜单，弹出在鼠标处，不受贴图小窗口边界裁剪。
#[tauri::command]
#[expect(clippy::too_many_arguments, reason = "Preserve the existing typed IPC arguments")]
pub(crate) async fn screenshot_pin_menu(
    app: tauri::AppHandle,
    label: String,
    x: f64,
    y: f64,
    text_selectable: bool,
    shadow: bool,
    topmost: bool,
    english: Option<bool>,
) -> Result<(), String> {
    use tauri::menu::{CheckMenuItem, ContextMenu, Menu, MenuItem, PredefinedMenuItem};
    use tauri::Manager;
    let window = app.get_webview_window(&label).ok_or_else(|| "贴图窗口不存在".to_string())?;
    let en = english.unwrap_or(false);
    // Native menus use the same locale as their WebView.
    let text = CheckMenuItem::with_id(&app, "pin:text", if en { "Text selectable" } else { "文本可选" }, true, text_selectable, None::<&str>)
        .map_err(|error| format!("菜单创建失败：{error}"))?;
    let recognize = MenuItem::with_id(&app, "pin:recognize", if en { "Recognize and copy text" } else { "识别并复制文字" }, true, None::<&str>)
        .map_err(|error| format!("菜单创建失败：{error}"))?;
    let copy = MenuItem::with_id(&app, "pin:copy", if en { "Copy image" } else { "复制图像" }, true, None::<&str>)
        .map_err(|error| format!("菜单创建失败：{error}"))?;
    let save = MenuItem::with_id(&app, "pin:save", if en { "Save image" } else { "保存图像" }, true, None::<&str>)
        .map_err(|error| format!("菜单创建失败：{error}"))?;
    let sep1 = PredefinedMenuItem::separator(&app).map_err(|error| format!("菜单创建失败：{error}"))?;
    let shadow_item = CheckMenuItem::with_id(&app, "pin:shadow", if en { "Window shadow" } else { "窗口阴影" }, true, shadow, None::<&str>)
        .map_err(|error| format!("菜单创建失败：{error}"))?;
    let topmost_item = CheckMenuItem::with_id(&app, "pin:topmost", if en { "Always on top" } else { "窗口置顶" }, true, topmost, None::<&str>)
        .map_err(|error| format!("菜单创建失败：{error}"))?;
    let sep2 = PredefinedMenuItem::separator(&app).map_err(|error| format!("菜单创建失败：{error}"))?;
    let close = MenuItem::with_id(&app, "pin:close", if en { "Close" } else { "关闭" }, true, None::<&str>)
        .map_err(|error| format!("菜单创建失败：{error}"))?;
    let destroy = MenuItem::with_id(&app, "pin:destroy", if en { "Destroy" } else { "销毁" }, true, None::<&str>)
        .map_err(|error| format!("菜单创建失败：{error}"))?;
    let menu = Menu::with_items(&app, &[
        &text, &recognize, &copy, &save, &sep1, &shadow_item, &topmost_item, &sep2, &close, &destroy,
    ]).map_err(|error| format!("菜单创建失败：{error}"))?;
    // 菜单对象必须保活到点击完成，存进托管状态（新菜单会替掉旧的）。
    let state = app.state::<std::sync::Mutex<Option<(String, tauri::menu::Menu<tauri::Wry>)>>>();
    if let Ok(mut slot) = state.lock() { *slot = Some((label, menu.clone())); }
    // 不传坐标：muda 在 Windows 上用 GetCursorPos() 取当前鼠标位置（屏幕坐标），
    // 正好是右键指针处。传 PhysicalPosition 反而要相对窗口左上角且被 DPI 换算搞偏。
    let _ = (x, y);
    menu.popup(window.as_ref().window())
        .map_err(|error| format!("菜单弹出失败：{error}"))?;
    Ok(())
}

/// 把一段文本写进剪贴板（贴图窗口复制 OCR 文字用；WebView 的 navigator.clipboard 不可靠）。
#[tauri::command]
pub(crate) fn screenshot_copy_text(text: String) -> Result<(), String> {
    let mut clipboard = arboard::Clipboard::new().map_err(|error| format!("无法打开剪贴板：{error}"))?;
    clipboard.set_text(text).map_err(|error| format!("无法写入剪贴板：{error}"))
}

#[tauri::command]
pub(crate) async fn screenshot_copy_document(html: String, text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut clipboard = arboard::Clipboard::new().map_err(|error| error.to_string())?;
        clipboard.set_html(html, Some(text)).map_err(|error| format!("复制排版失败：{error}"))
    }).await.map_err(|error| error.to_string())?
}

/// 从托管状态取贴图的临时文件路径。
fn pinned_path(app: &tauri::AppHandle, label: &str) -> Result<std::path::PathBuf, String> {
    use tauri::Manager;
    let state = app.state::<std::sync::Mutex<std::collections::HashMap<String, String>>>();
    let entries = state.lock().map_err(|error| format!("贴图状态不可用：{error}"))?;
    let path = entries.get(label).ok_or_else(|| "找不到这张贴图的文件记录".to_string())?;
    Ok(std::path::PathBuf::from(path))
}

/// 复制贴图图片到剪贴板：直接读临时文件，绕开 WebView canvas 可能的跨域污染。
#[tauri::command]
pub(crate) async fn screenshot_pin_copy_image(app: tauri::AppHandle, label: String) -> Result<(), String> {
    let path = pinned_path(&app, &label)?;
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = std::fs::read(&path).map_err(|error| format!("读取贴图文件失败：{error}"))?;
        capture::copy_png_to_clipboard(&bytes)
    })
    .await
    .map_err(|error| format!("复制任务失败：{error}"))?
}

/// 把贴图另存为用户指定的文件。
#[tauri::command]
pub(crate) async fn screenshot_pin_save_image(app: tauri::AppHandle, label: String, target: String) -> Result<(), String> {
    let path = pinned_path(&app, &label)?;
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = std::fs::read(&path).map_err(|error| format!("读取贴图失败：{error}"))?;
        capture::save_image_to(&bytes, std::path::Path::new(&target), None, None)
    })
    .await
    .map_err(|error| format!("保存任务失败：{error}"))?
}

/// 按行识别贴图里的文字，坐标是原图像素；读临时文件，不经过 WebView。
#[tauri::command]
pub(crate) async fn screenshot_pin_ocr_lines(app: tauri::AppHandle, label: String) -> Result<Vec<(String, i32, i32, i32, i32)>, String> {
    runtime::require_enabled()?;
    use image::GenericImageView as _;
    let dir = resolve_engine_dir(&app);
    let path = pinned_path(&app, &label)?;
    let (lines, zoom) = tauri::async_runtime::spawn_blocking(move || {
        let bytes = std::fs::read(&path).map_err(|error| format!("读取贴图文件失败：{error}"))?;
        // 小图上的字太小、OCR 识别不全：放大到至少 2 倍再识别，坐标最后按比例缩回。
        let (source, zoom) = match image::load_from_memory(&bytes) {
            Ok(img) if img.height() > 2048 => {
                let lines = document_ocr::recognize_bitmap(&img.into_rgba8(), dir.as_deref())
                    .map_err(|error| format!("文字识别失败：{error}"))?;
                return Ok((lines, 1));
            }
            Ok(img) if img.width() < 1000 => {
                let (w, h) = img.dimensions();
                let big = img.resize_exact(w * 2, h * 2, image::imageops::FilterType::Lanczos3);
                let mut png = Vec::new();
                big.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
                    .map_err(|error| format!("准备识别图片失败：{error}"))?;
                (png, 2)
            }
            _ => (bytes, 1),
        };
        let lines = match dir {
            Some(dir) => ocr_engine::recognize_lines(&source, &dir),
            None => ocr::recognize_lines(&source).map(|items| {
                items
                    .into_iter()
                    .map(|line| ocr_engine::Line {
                        text: line.text,
                        x: line.x,
                        y: line.y,
                        width: line.width,
                        height: line.height,
                    })
                    .collect()
            }),
        }
        .map_err(|error| format!("文字识别失败：{error}"))?;
        Ok::<_, String>((lines, zoom))
    })
    .await
    .map_err(|error| format!("识别任务失败：{error}"))??;
    Ok(lines
        .into_iter()
        .map(|line| (line.text, line.x / zoom, line.y / zoom, line.width / zoom, line.height / zoom))
        .collect())
}

/// 关掉一张贴图窗口。
#[tauri::command]
pub(crate) async fn screenshot_pin_close(app: tauri::AppHandle, label: String) -> Result<(), String> {
    use tauri::Manager;
    if let Some(window) = app.get_webview_window(&label) {
        window.close().map_err(|error| format!("无法关闭贴图：{error}"))?;
    }
    if let Ok(mut entries) = app
        .state::<std::sync::Mutex<std::collections::HashMap<String, String>>>()
        .lock()
    {
        if let Some(path) = entries.remove(&label) { let _ = std::fs::remove_file(path); }
    }
    let _ = app.state::<std::sync::Mutex<std::collections::HashMap<String, PinPlacement>>>().lock().map(|mut entries| entries.remove(&label));
    Ok(())
}

/// 销毁一张贴图窗口：关闭之外还要删掉临时图片文件（PixPin 的「销毁」语义）。
#[tauri::command]
pub(crate) async fn screenshot_pin_destroy(app: tauri::AppHandle, label: String) -> Result<(), String> {
    use tauri::Manager;
    let path = {
        let state = app.state::<std::sync::Mutex<std::collections::HashMap<String, String>>>();
        let mut entries = state.lock().map_err(|error| format!("贴图状态不可用：{error}"))?;
        entries.remove(&label)
    };
    if let Some(window) = app.get_webview_window(&label) {
        window.close().map_err(|error| format!("无法关闭贴图：{error}"))?;
    }
    let _ = app.state::<std::sync::Mutex<std::collections::HashMap<String, PinPlacement>>>().lock().map(|mut entries| entries.remove(&label));
    if let Some(path) = path {
        // 先关窗再删文件；删失败不影响关闭。
        let _ = std::fs::remove_file(&path);
    }
    Ok(())
}

/// This module's Tauri commands, chained into `generate_handler!` by `lib.rs`.
macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::screenshot::ocr_resources::screenshot_ocr_installed,
            crate::screenshot::ocr_resources::install_screenshot_ocr,
            crate::screenshot::screenshot_copy_png,
            crate::screenshot::screenshot_copy_to_shelf,
            crate::screenshot::screenshot_save_png,
            crate::screenshot::screenshot_save_png_to,
            crate::screenshot::screenshot_pin_image,
            crate::screenshot::screenshot_pin_close,
            crate::screenshot::screenshot_pin_destroy,
            crate::screenshot::screenshot_pinned_src,
            crate::screenshot::screenshot_copy_text,
            crate::screenshot::screenshot_copy_document,
            crate::screenshot::screenshot_pin_copy_image,
            crate::screenshot::screenshot_pin_save_image,
            crate::screenshot::screenshot_pin_ocr_lines,
            crate::screenshot::screenshot_pin_menu,
            crate::screenshot::screenshot_pin_reveal,
            crate::screenshot::screenshot_ocr,
            crate::screenshot::screenshot_ocr_lines,
            crate::screenshot::screenshot_fonts,
            crate::screenshot::screenshot_trace,
            crate::screenshot::screenshot_open,
            crate::screenshot::scroll_capture::screenshot_scroll_start,
            crate::screenshot::scroll_capture::screenshot_scroll_control,
            crate::screenshot::document_api::screenshot_document_info,
            crate::screenshot::document_api::screenshot_document_image,
            crate::screenshot::document_api::screenshot_document_export,
            crate::screenshot::document_api::screenshot_document_save,
            crate::screenshot::document_api::screenshot_document_copy,
            crate::screenshot::document_api::screenshot_document_ocr,
            crate::screenshot::document_api::screenshot_document_pin,
            crate::screenshot::window::screenshot_frame,
            crate::screenshot::window::screenshot_activate,
            crate::screenshot::window::screenshot_dismiss,
            crate::screenshot::window::screenshot_failed,
            crate::screenshot::window::screenshot_close,
            crate::screenshot::hotkey::set_screenshot_shortcut,
            crate::screenshot::runtime::configure_screenshot_plugin,
            crate::screenshot::runtime::configure_screenshot_recording,
            crate::screenshot::recording::screenshot_recording_devices,
            crate::screenshot::recording::panel::screenshot_recording_clip,
            crate::screenshot::recording::panel::screenshot_recording_panel_size,
            crate::screenshot::recording::screenshot_recording_start,
            crate::screenshot::recording::screenshot_recording_control,
            crate::screenshot::recording::export::screenshot_recording_preview,
            crate::screenshot::recording::export::screenshot_recording_export,
            crate::screenshot::recording::export::screenshot_recording_copy,
            crate::screenshot::runtime::screenshot_capabilities,
            crate::screenshot::runtime::screenshot_start_task,
            crate::screenshot::window::screenshot_ready,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;

/// Also runs for Alt+F4 / OS destruction, not only the explicit Close button.
pub(crate) fn cleanup_pin(app: &tauri::AppHandle, label: &str) {
    use tauri::Manager;
    scroll_capture::destroyed(label);
    if !label.starts_with("pinned-image-") { return; }
    if let Ok(mut entries) = app.state::<std::sync::Mutex<std::collections::HashMap<String, String>>>().lock() {
        if let Some(path) = entries.remove(label) { let _ = std::fs::remove_file(path); }
    }
    let _ = app.state::<std::sync::Mutex<std::collections::HashMap<String, PinPlacement>>>().lock().map(|mut entries| entries.remove(label));
    if let Ok(mut menu) = app.state::<std::sync::Mutex<Option<(String, tauri::menu::Menu<tauri::Wry>)>>>().lock() {
        if menu.as_ref().is_some_and(|(target, _)| target == label) { *menu = None; }
    }
}

#[cfg(test)]
mod pin_size_tests {
    use super::pin_physical_dimensions;

    #[test]
    fn normal_captures_pin_at_exact_physical_1to1_on_hidpi() {
        // 2560x1600 @ 150% DPI: even a 90% capture stays strictly 1:1 physical pixels.
        let (w, h, glow) = pin_physical_dimensions(2300, 1400, 2560, 1600, 1.5);
        assert_eq!(glow, 12);
        assert_eq!((w, h), (2324, 1424));

        // Odd physical dimensions stay exact without 1px rounding blur.
        let (w, h, glow) = pin_physical_dimensions(601, 401, 2560, 1600, 1.5);
        assert_eq!(glow, 12);
        assert_eq!((w, h), (625, 425));
    }

    #[test]
    fn oversized_long_screenshots_scale_to_fit_monitor() {
        let (w, h, glow) = pin_physical_dimensions(900, 6000, 2560, 1600, 1.5);
        assert_eq!(glow, 12);
        assert_eq!(h, 1440 + 24);
        assert_eq!(w, 216 + 24);
    }
}
