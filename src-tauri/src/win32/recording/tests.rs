use super::{encoder::{Encoder, MediaFoundation, hevc_available}, export, video::Desktop};
use crate::{screenshot::recording::{Codec, Geometry}, win32::com::WinRtApartment};
use std::{fs, thread, time::{Duration, Instant}};

#[test]
#[ignore = "requires an unlocked Windows desktop and a graphics driver"]
fn record_desktop_and_export_subclip() {
    use windows::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
    let _apartment = WinRtApartment::multithreaded().unwrap();
    let _media = MediaFoundation::start().unwrap();
    // SAFETY: This test harness has no Tauri manifest. Match the app's physical coordinates on this thread.
    let previous = unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    let monitor = crate::win32::window::cursor_monitor_rect().unwrap();
    let geometry = Geometry { left: 20, top: 20, width: 320, height: 240, output_width: 320, output_height: 240 };
    let target = std::env::temp_dir().join(format!("flyisland-recording-check-{}", std::process::id()));
    fs::create_dir_all(&target).unwrap();
    let mut desktop = Desktop::start(monitor, geometry, true).unwrap();
    // SAFETY: Restore the context returned on this same thread after opening the monitor.
    let _ = unsafe { SetThreadDpiAwarenessContext(previous) };
    let wait = Instant::now();
    let first = loop {
        if let Some(frame) = desktop.frame(false).unwrap() { break frame; }
        assert!(wait.elapsed() < Duration::from_secs(5));
        thread::sleep(Duration::from_millis(33));
    };
    for codec in [Codec::H264, Codec::H265] {
        if codec == Codec::H265 && !hevc_available().unwrap() { continue; }
        let old = target.join(format!("{codec:?}.mp4"));
        let encoder = Encoder::start(&old, desktop.device(), geometry, super::encoder::Encoding { fps: 30, bitrate: 1_000_000, codec, audio: true, quality: crate::screenshot::recording::options::Quality::Standard }).unwrap();
        let start = Instant::now();
        for index in 0..60 {
            let time = index * 10_000_000 / 30;
            let duration = (index + 1) * 10_000_000 / 30 - time;
            encoder.video(&first, time, duration).unwrap();
            let tone: Vec<i16> = (0..3200).map(|i| if (i / 36) % 2 == 0 { 240 } else { -240 }).collect();
            encoder.audio(&tone, time, duration).unwrap();
            thread::sleep(Duration::from_nanos((time + duration) as u64 * 100).saturating_sub(start.elapsed()));
        }
        encoder.finish().unwrap();
        assert!(fs::metadata(&old).unwrap().len() > 4_000);
        let content = fs::read(&old).unwrap();
        assert!(content.windows(4).any(|bytes| bytes == b"moov"));
        if codec == Codec::H264 { assert!(content.windows(4).any(|bytes| bytes == b"moof")); }
        assert!(content.windows(4).any(|bytes| bytes == b"mp4a"));
        let trim = target.join(format!("{codec:?}-trim.mp4"));
        drop(fs::File::create_new(&trim).unwrap());
        export::trim(&old, &trim, 220, 1250).unwrap();
        assert!(fs::metadata(&trim).unwrap().len() > 2_000);
        let gif = target.join(format!("{codec:?}.gif"));
        export::gif(&old, fs::File::create_new(&gif).unwrap(), 300, 1250, 320, 10).unwrap();
        assert!(fs::read(&gif).unwrap().starts_with(b"GIF89a"));
        println!("Verified recording, AAC, trim and GIF: {}", old.display());
        for file in [old, trim, gif] { fs::remove_file(file).unwrap(); }
    }
    fs::remove_dir(target).unwrap();
}
