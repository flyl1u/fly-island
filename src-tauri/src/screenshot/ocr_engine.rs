//! 可选 OCR 引擎：PaddleOCR PP-OCRv4（ONNX）+ ONNX Runtime。
//!
//! 检测与识别模型由用户显式下载，离线使用；缺少资源时调用方使用 Windows OCR。
//!
//! 流程：DB 检测（概率图 → 连通域 → 外扩）→ 按框裁剪 → CTC 解码。

use std::path::{Path, PathBuf};
use std::sync::{atomic::{AtomicU64, Ordering}, Arc, Mutex};

use image::RgbaImage;
use ndarray::{Array4, ArrayView2, Axis, Ix3};
use ort::session::Session;
use ort::value::Value;

/// 检测输入的最小边（与 RapidOCR 默认值一致）。
const DET_LIMIT: u32 = 736;
/// 识别输入高度。
const REC_HEIGHT: u32 = 48;
const REC_MAX_WIDTH: u32 = 1280;
const REC_BATCH: usize = 4;
/// 概率图阈值。
const DET_THRESH: f32 = 0.3;
const BOX_THRESH: f32 = 0.5;
const UNCLIP_RATIO: f32 = 1.6;

struct Engine {
    det: Mutex<Session>,
    rec: Mutex<Session>,
    keys: Vec<String>,
}

static ENGINE: Mutex<Option<Arc<Engine>>> = Mutex::new(None);
static IDLE_REVISION: AtomicU64 = AtomicU64::new(0);

struct EngineLease(Arc<Engine>);
impl std::ops::Deref for EngineLease {
    type Target = Engine;
    fn deref(&self) -> &Engine { &self.0 }
}
impl Drop for EngineLease {
    fn drop(&mut self) {
        let revision = IDLE_REVISION.fetch_add(1, Ordering::AcqRel) + 1;
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(60)).await;
            if let Ok(mut engine) = ENGINE.lock() {
                if IDLE_REVISION.load(Ordering::Acquire) == revision && engine.as_ref().is_some_and(|value| Arc::strong_count(value) == 1) {
                    *engine = None;
                }
            }
        });
    }
}
pub(crate) fn release() {
    IDLE_REVISION.fetch_add(1, Ordering::AcqRel);
    if let Ok(mut engine) = ENGINE.lock() { *engine = None; }
}

/// 一行结果：文字 + 原图坐标。
pub(crate) struct Line {
    pub(crate) text: String,
    pub(crate) x: i32,
    pub(crate) y: i32,
    pub(crate) width: i32,
    pub(crate) height: i32,
    pub(crate) char_xs: Vec<f32>,
}

impl From<super::ocr::OcrLine> for Line {
    fn from(line: super::ocr::OcrLine) -> Self {
        Self { text: line.text, x: line.x, y: line.y, width: line.width, height: line.height, char_xs: line.char_xs }
    }
}

fn engine(dir: &Path) -> Option<EngineLease> {
    let mut cached = ENGINE.lock().ok()?;
    if cached.is_none() {
        let dll = dir.join("onnxruntime.dll");
        if dll.exists() {
            // 加载随包附带的 ONNX Runtime，不依赖系统安装。
            let _ = ort::init_from(dll.to_string_lossy().to_string()).commit();
        }
        let det = session(dir.join("det.onnx"))?;
        let rec = session(dir.join("rec.onnx"))?;
        let keys = std::fs::read_to_string(dir.join("keys.txt")).ok()?;
        // Paddle's use_space_char adds a final class that is absent from the dictionary file.
        let mut keys: Vec<String> = keys.lines().map(|line| line.trim_end_matches('\r').to_string()).collect();
        if keys.last().is_none_or(|key| key != " ") { keys.push(" ".into()); }
        *cached = Some(Arc::new(Engine {
            det: Mutex::new(det),
            rec: Mutex::new(rec),
            keys,
        }));
    }
    IDLE_REVISION.fetch_add(1, Ordering::AcqRel);
    Some(EngineLease(Arc::clone(cached.as_ref()?)))
}

fn session(path: PathBuf) -> Option<Session> {
    // Desktop OCR should leave CPU time to the user's foreground work, including between jobs.
    Session::builder().ok()?.with_intra_threads(2).ok()?.with_inter_threads(1).ok()?
        .with_intra_op_spinning(false).ok()?.with_inter_op_spinning(false).ok()?.commit_from_file(path).ok()
}

/// 识别整张图，返回按阅读顺序排列的行。
pub(crate) fn recognize_lines(png: &[u8], dir: &Path) -> Result<Vec<Line>, String> {
    recognize_lines_with_batch(png, dir, REC_BATCH)
}

fn recognize_lines_with_batch(png: &[u8], dir: &Path, batch_size: usize) -> Result<Vec<Line>, String> {
    let Some(engine) = engine(dir) else {
        return Err("内置 OCR 模型加载失败（检查 resources/ocr 是否随包安装）".to_string());
    };
    let image = image::load_from_memory(png)
        .map_err(|error| format!("无法解析图片：{error}"))?
        .to_rgba8();
    let (width, height) = image.dimensions();
    if width == 0 || height == 0 {
        return Err("图片尺寸为 0".into());
    }

    let boxes = detect(&engine, &image)?;
    if boxes.is_empty() {
        return Ok(Vec::new());
    }
    let mut crops: Vec<_> = boxes.into_iter().filter_map(|quad| recognition_crop(&image, quad)).collect();
    if batch_size > 1 { crops.sort_by_key(|crop| crop.target_width); }
    let mut lines = Vec::new();
    let mut can_batch = batch_size > 1;
    for group in crops.chunks(batch_size) {
        if can_batch && group.len() > 1 {
            if let Ok(texts) = recognize_crops(&engine, &image, group) {
                lines.extend(group.iter().zip(texts).filter_map(|(crop, (text, peaks))| crop.line(text, peaks)));
                continue;
            }
            can_batch = false;
        }
        for crop in group {
            if let Ok(mut texts) = recognize_crops(&engine, &image, std::slice::from_ref(crop)) {
                lines.extend(texts.pop().and_then(|(text, peaks)| crop.line(text, peaks)));
            }
        }
    }
    lines.sort_by_key(|line| (line.y / 8, line.x));
    Ok(lines)
}

/// 拼接所有行文字：按视觉行归组并用统一规则合并同行的片段。
pub(crate) fn recognize_text(png: &[u8], dir: &Path) -> Result<String, String> {
    let mut lines = recognize_lines(png, dir)?;
    lines.sort_by_key(|line| (line.y, line.x));
    let mut rows: Vec<Vec<Line>> = Vec::new();
    for line in lines {
        let same_row = rows.last().and_then(|row| row.first()).is_some_and(|first| {
            let limit = (first.height.min(line.height).max(1) as f32) * 0.4;
            (first.y - line.y).abs() as f32 <= limit
        });
        if same_row {
            if let Some(row) = rows.last_mut() {
                row.push(line);
            }
        } else {
            rows.push(vec![line]);
        }
    }
    Ok(rows
        .into_iter()
        .map(|mut row| {
            row.sort_by_key(|line| line.x);
            let parts: Vec<&str> = row.iter().map(|line| line.text.as_str()).collect();
            super::ocr::join_ocr_fragments(&parts)
        })
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n"))
}

type Quad = [(f32, f32); 4];

fn quad_bounds(quad: Quad) -> (i32, i32, i32, i32) {
    let xs: Vec<f32> = quad.iter().map(|point| point.0).collect();
    let ys: Vec<f32> = quad.iter().map(|point| point.1).collect();
    let left = xs.iter().cloned().fold(f32::MAX, f32::min).max(0.0) as i32;
    let top = ys.iter().cloned().fold(f32::MAX, f32::min).max(0.0) as i32;
    let right = xs.iter().cloned().fold(f32::MIN, f32::max) as i32;
    let bottom = ys.iter().cloned().fold(f32::MIN, f32::max) as i32;
    (left, top, (right - left).max(1), (bottom - top).max(1))
}

/// DB 检测：缩放 → 归一化 → 推理 → 概率图 → 连通域 → 外扩成框。
fn detect(engine: &Engine, image: &RgbaImage) -> Result<Vec<Quad>, String> {
    let (width, height) = image.dimensions();
    // Limit both dimensions with one scale; clamping them independently distorts long text.
    let scale = (DET_LIMIT as f32 / width.min(height) as f32).max(1.0)
        .min(2048.0 / width.max(height) as f32);
    let mut target_w = ((width as f32 * scale) / 32.0).round().max(1.0) as u32 * 32;
    let mut target_h = ((height as f32 * scale) / 32.0).round().max(1.0) as u32 * 32;
    target_w = target_w.clamp(32, 2048);
    target_h = target_h.clamp(32, 2048);

    let resized = image::imageops::resize(image, target_w, target_h, image::imageops::FilterType::Triangle);
    let mut input = Array4::<f32>::zeros((1, 3, target_h as usize, target_w as usize));
    for (x, y, pixel) in resized.enumerate_pixels() {
        let [r, g, b, _] = pixel.0;
        // Paddle's DB detector uses ImageNet normalization, unlike its CTC recognizer.
        for (channel, value) in [b, g, r].iter().enumerate() {
            input[[0, channel, y as usize, x as usize]] = (*value as f32 / 255.0 - [0.485, 0.456, 0.406][channel])
                / [0.229, 0.224, 0.225][channel];
        }
    }

    let mut det = engine.det.lock().map_err(|_| "检测模型被占用".to_string())?;
    let value = Value::from_array(input).map_err(|error| format!("检测输入失败：{error}"))?;
    let outputs = det.run(ort::inputs!["x" => value]).map_err(|error| format!("检测推理失败：{error}"))?;
    let output = outputs[0]
        .try_extract_array::<f32>()
        .map_err(|error| format!("检测输出无法读取：{error}"))?;
    let shape = output.shape().to_vec();
    if shape.len() != 4 {
        return Err("检测输出形状异常".to_string());
    }
    let (out_h, out_w) = (shape[2], shape[3]);
    let map = output.as_slice().ok_or_else(|| "检测输出不是连续内存".to_string())?.to_vec();

    // 二值化
    let mut mask = vec![false; out_h * out_w];
    for index in 0..out_h * out_w {
        mask[index] = map[index] > DET_THRESH;
    }

    // 连通域
    let mut visited = vec![false; out_h * out_w];
    let mut quads = Vec::new();
    for start in 0..out_h * out_w {
        if !mask[start] || visited[start] {
            continue;
        }
        let mut stack = vec![start];
        visited[start] = true;
        let (mut min_x, mut min_y, mut max_x, mut max_y) = (out_w, out_h, 0usize, 0usize);
        let mut count = 0usize;
        let mut score_sum = 0f32;
        while let Some(index) = stack.pop() {
            let x = index % out_w;
            let y = index / out_w;
            count += 1;
            score_sum += map[index];
            min_x = min_x.min(x);
            max_x = max_x.max(x);
            min_y = min_y.min(y);
            max_y = max_y.max(y);
            for (dx, dy) in [(-1i32, 0i32), (1, 0), (0, -1), (0, 1)] {
                let nx = x as i32 + dx;
                let ny = y as i32 + dy;
                if nx < 0 || ny < 0 || nx >= out_w as i32 || ny >= out_h as i32 {
                    continue;
                }
                let next = ny as usize * out_w + nx as usize;
                if mask[next] && !visited[next] {
                    visited[next] = true;
                    stack.push(next);
                }
            }
        }
        if count < 6 {
            continue;
        }
        let score = score_sum / count as f32;
        if score < BOX_THRESH {
            continue;
        }
        // 外扩：按面积/周长估算扩张像素
        let box_w = (max_x - min_x + 1) as f32;
        let box_h = (max_y - min_y + 1) as f32;
        let area = box_w * box_h;
        let perimeter = 2.0 * (box_w + box_h);
        let expand = (area * UNCLIP_RATIO / perimeter).max(1.0);
        let ratio_x = width as f32 / target_w as f32;
        let ratio_y = height as f32 / target_h as f32;
        let left = ((min_x as f32 - expand) * ratio_x).max(0.0);
        let top = ((min_y as f32 - expand) * ratio_y).max(0.0);
        let right = (((max_x + 1) as f32 + expand) * ratio_x).min(width as f32);
        let bottom = (((max_y + 1) as f32 + expand) * ratio_y).min(height as f32);
        if right - left < 4.0 || bottom - top < 4.0 {
            continue;
        }
        quads.push([
            (left, top),
            (right, top),
            (right, bottom),
            (left, bottom),
        ]);
        let _ = &mut quads;
    }

    // 少框的情况兜底：整图当一行
    if quads.is_empty() {
        quads.push([
            (0.0, 0.0),
            (width as f32, 0.0),
            (width as f32, height as f32),
            (0.0, height as f32),
        ]);
    }
    Ok(quads)
}

struct RecognitionCrop {
    bounds: (i32, i32, i32, i32),
    crop: (u32, u32, u32, u32),
    target_width: u32,
}

impl RecognitionCrop {
    fn line(&self, raw_text: String, peaks: Vec<f32>) -> Option<Line> {
        let text = super::ocr::normalize_ocr_line(&raw_text);
        if text.is_empty() { return None; }
        let (left, top, width, height) = self.bounds;
        let raw_chars: Vec<char> = raw_text.chars().collect();
        let pixel_centers: Vec<f32> = peaks.iter().map(|p| left as f32 + p * width as f32).collect();
        let char_xs = super::ocr_layout::align_centers_to_text(&raw_chars, &pixel_centers, &text, left as f32, width as f32);
        Some(Line { text, x: left, y: top, width, height, char_xs })
    }
}

fn recognition_crop(image: &RgbaImage, quad: Quad) -> Option<RecognitionCrop> {
    let (bound_left, bound_top, bound_width, bound_height) = quad_bounds(quad);
    let (image_w, image_h) = image.dimensions();
    let pad = 2i32;
    let left = (bound_left - pad).max(0) as u32;
    let top = (bound_top - pad).max(0) as u32;
    let right = ((bound_left + bound_width + pad) as u32).min(image_w);
    let bottom = ((bound_top + bound_height + pad) as u32).min(image_h);
    if right <= left || bottom <= top {
        return None;
    }
    let (width, height) = (right - left, bottom - top);
    let ratio = height as f32 / REC_HEIGHT as f32;
    let target_width = ((width as f32 / ratio).round() as u32).clamp(16, REC_MAX_WIDTH);
    Some(RecognitionCrop { bounds: (bound_left, bound_top, bound_width, bound_height), crop: (left, top, width, height), target_width })
}

fn recognize_crops(engine: &Engine, image: &RgbaImage, crops: &[RecognitionCrop]) -> Result<Vec<(String, Vec<f32>)>, String> {
    let max_width = crops.iter().map(|crop| crop.target_width).max().unwrap_or(1) as usize;
    let mut input = Array4::<f32>::zeros((crops.len(), 3, REC_HEIGHT as usize, max_width));
    for (index, entry) in crops.iter().enumerate() {
        let (left, top, width, height) = entry.crop;
        let crop = image::imageops::crop_imm(image, left, top, width, height).to_image();
        let resized = image::imageops::resize(&crop, entry.target_width, REC_HEIGHT, image::imageops::FilterType::Triangle);
        for (px, py, pixel) in resized.enumerate_pixels() {
            let [red, green, blue, _] = pixel.0;
            for (channel, value) in [blue, green, red].iter().enumerate() {
                input[[index, channel, py as usize, px as usize]] = (*value as f32 / 255.0 - 0.5) / 0.5;
            }
        }
    }

    let mut rec = engine.rec.lock().map_err(|_| "识别模型被占用".to_string())?;
    let value = Value::from_array(input).map_err(|error| format!("识别输入失败：{error}"))?;
    let outputs = rec.run(ort::inputs!["x" => value]).map_err(|error| format!("识别推理失败：{error}"))?;
    let output = outputs[0]
        .try_extract_array::<f32>()
        .map_err(|error| format!("识别输出无法读取：{error}"))?
        .into_dimensionality::<Ix3>()
        .map_err(|error| format!("识别输出维度异常：{error}"))?;
    if output.len_of(Axis(0)) != crops.len() {
        return Err("识别输出形状异常".to_string());
    }
    Ok(output.outer_iter().zip(crops).map(|(logits, crop)| {
        let steps = (logits.nrows() * crop.target_width as usize).div_ceil(max_width);
        decode_ctc(logits, steps, &engine.keys)
    }).collect())
}

/// Greedy CTC decode plus normalized probability-peak position (0..1) of each emitted character.
fn decode_ctc(logits: ArrayView2<'_, f32>, steps: usize, keys: &[String]) -> (String, Vec<f32>) {
    let mut text = String::new();
    let mut peaks = Vec::new();
    let mut last = 0usize;
    let mut run_peak: Option<(usize, f32)> = None;
    let total = steps.max(1) as f32;
    let close_run = |class: usize, peak: Option<(usize, f32)>, text: &mut String, peaks: &mut Vec<f32>| {
        if let (Some(k), Some((pt, _))) = (keys.get(class.saturating_sub(1)), peak) {
            text.push_str(k);
            peaks.push((pt as f32 + 0.5) / total);
        }
    };
    for (t, scores) in logits.outer_iter().take(steps).enumerate() {
        let mut best = 0usize;
        let mut best_score = f32::MIN;
        for (class, &score) in scores.iter().enumerate() {
            if score > best_score { best_score = score; best = class; }
        }
        if best != last {
            if last != 0 { close_run(last, run_peak.take(), &mut text, &mut peaks); }
            if best != 0 { run_peak = Some((t, best_score)); }
        }
        last = best;
    }
    if last != 0 { close_run(last, run_peak, &mut text, &mut peaks); }
    (text, peaks)
}

/// 资源目录：随包安装时由 Tauri 提供，测试时用 `SHOT_OCR_DIR` 覆盖。
pub(crate) fn resolve_dir(resource_dir: Option<PathBuf>) -> Option<PathBuf> {
    let complete = |dir: &Path| ["det.onnx", "rec.onnx", "keys.txt", "onnxruntime.dll"].iter().all(|name| dir.join(name).is_file());
    if let Ok(path) = std::env::var("SHOT_OCR_DIR") {
        let dir = PathBuf::from(path);
        if complete(&dir) {
            return Some(dir);
        }
    }
    let base = resource_dir?;
    [base.join("resources/ocr"), base.join("ocr")].into_iter()
        .find(|candidate| complete(candidate))
}
#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "Requires a local screenshot and optional OCR model pack"]
    fn screenshot_ocr_timing() {
        use std::time::Instant;
        let path = std::env::var_os("SHOT_OCR_FILE").expect("SHOT_OCR_FILE");
        let bytes = std::fs::read(path).unwrap();
        let started = Instant::now();
        if let Ok(lines) = super::super::ocr::recognize_lines(&bytes) {
            println!("WinRT: {} lines, {:?}", lines.len(), started.elapsed());
        }
        let Some(dir) = super::resolve_dir(None) else { return };
        let started = Instant::now();
        let baseline = super::recognize_lines_with_batch(&bytes, &dir, 1).unwrap();
        println!("Paddle cold, single: {} lines, {:?}", baseline.len(), started.elapsed());
        assert!(!baseline.is_empty());
        let engine = super::engine(&dir).unwrap();
        let image = image::load_from_memory(&bytes).unwrap().to_rgba8();
        let crops: Vec<_> = super::detect(&engine, &image).unwrap().into_iter()
            .filter_map(|quad| super::recognition_crop(&image, quad)).take(super::REC_BATCH).collect();
        assert!(crops.len() > 1);
        assert_eq!(super::recognize_crops(&engine, &image, &crops).unwrap().len(), crops.len());
        let pairs = |lines: Vec<super::Line>| lines.into_iter().map(|line| (line.x, line.y, line.width, line.height, line.text)).collect::<Vec<_>>();
        let baseline = pairs(baseline);
        for batch in [1, super::REC_BATCH, 1, super::REC_BATCH, 1, super::REC_BATCH] {
            let started = Instant::now();
            let lines = super::recognize_lines_with_batch(&bytes, &dir, batch).unwrap();
            println!("Paddle warm, batch {batch}: {} lines, {:?}", lines.len(), started.elapsed());
            assert_eq!(pairs(lines), baseline);
        }
        super::release();
    }

    /// 用内置模型识别一张图：`SHOT_OCR_DIR=... SHOT_OCR_FILE=... cargo test -- --ignored engine_reads`
    #[test]
    #[ignore = "需要内置模型文件"]
    fn engine_reads_synthetic() {
        let dir = super::resolve_dir(None).expect("找不到模型目录");
        let path = std::env::var("SHOT_OCR_FILE").expect("缺少 SHOT_OCR_FILE");
        let bytes = std::fs::read(&path).expect("读取图片失败");
        let lines = super::recognize_lines(&bytes, &dir).expect("识别失败");
        println!("ENGINE lines = {}", lines.len());
        for line in lines.iter().take(8) {
            println!("ENGINE LINE ({},{},{},{}) => {}", line.x, line.y, line.width, line.height, line.text);
        }
        let text = super::recognize_text(&bytes, &dir).expect("识别失败");
        println!("ENGINE => {text}");
        assert!(!text.trim().is_empty(), "没有识别出文字");
        if let Ok(expected) = std::env::var("SHOT_OCR_EXPECT") { assert_eq!(text, expected); }
        let previous = std::sync::Arc::downgrade(super::ENGINE.lock().unwrap().as_ref().unwrap());
        super::release();
        assert_eq!(previous.strong_count(), 0, "模型缓存应完整释放");
        assert_eq!(super::recognize_text(&bytes, &dir).unwrap(), text, "释放后仍可重新加载模型");
        super::release();
    }

    #[test]
    #[ignore = "需要内置模型文件，并等待 60 秒空闲回收"]
    fn engine_idle_release() {
        let dir = super::resolve_dir(None).expect("找不到模型目录");
        let lease = super::engine(&dir).expect("加载模型");
        let previous = std::sync::Arc::downgrade(&lease.0);
        drop(lease);
        std::thread::sleep(std::time::Duration::from_secs(62));
        assert_eq!(previous.strong_count(), 0, "空闲计时器应释放模型会话");
        assert!(super::ENGINE.lock().unwrap().is_none());
    }
}
