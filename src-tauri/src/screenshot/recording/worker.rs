use super::{cache, check_space, publish, Control, Geometry, Snapshot};
use super::options::{Codec, Options};
use crate::win32::{
    com::WinRtApartment,
    recording::{audio::{self as audio_capture, AudioStream, CHANNELS, SAMPLE_RATE}, encoder::{Encoder, Encoding, MediaFoundation, AUDIO_BITRATE}, video::Desktop},
};
use std::{
    path::Path, sync::mpsc,
    time::{Duration, Instant},
};
use tauri::AppHandle;
use windows::Win32::Foundation::RECT;

const STEP: Duration = Duration::from_millis(8);
const REPORT: Duration = Duration::from_millis(250);
const SPACE_CHECK: Duration = Duration::from_secs(1);
const SECOND: i64 = 10_000_000;
const AUDIO_LEAD: Duration = Duration::from_millis(60);

pub(super) fn run(app: &AppHandle, id: u64, monitor: RECT, geometry: Geometry, options: Options, receive: mpsc::Receiver<Control>) -> Result<Snapshot, String> {
    let _apartment = WinRtApartment::multithreaded().map_err(|error| error.to_string())?;
    let _foundation = MediaFoundation::start().map_err(|error| format!("Media Foundation could not start: {error}"))?;
    let draft = cache::Draft::new(app)?;
    if !check_space(draft.folder())? { return Err("Recording needs at least 512 MB of free cache space.".into()); }
    let mut desktop = Desktop::start(monitor, geometry, options.cursor)
        .map_err(|error| format!("Screen capture could not start: {error}"))?;
    let mut audio = Sound::start(&options)?;
    let settings = Encoding { codec: options.codec, fps: options.fps, bitrate: options.bitrate(geometry),
        quality: options.quality, audio: audio.enabled() };
    let encoder = Encoder::start(&draft.video(), desktop.device(), geometry, settings).map_err(|error| {
        let hint = if options.codec == Codec::H265 { " Try H.264." } else { " Try a lower frame rate or resolution." };
        format!("The encoder could not start: {error}.{hint}")
    })?;
    log_encoding(geometry, settings, &encoder);

    let mut stats = Snapshot { phase: "recording", ..Default::default() };
    let result = sample(app, id, draft.folder(), &mut desktop, encoder, &mut audio, &options, receive, &mut stats);
    log_result(&audio, &stats);
    result?;
    if stats.frames == 0 { return Err("The recording ended before receiving a video frame.".into()); }
    stats.phase = "done";
    stats.draft = Some(super::export::register(id, draft, stats.elapsed_ms));
    Ok(stats)
}

fn log_encoding(g: Geometry, settings: Encoding, encoder: &Encoder) {
    use crate::app_log::{event, Category};
    event(Category::Screenshot, "recording_encoding", &[
        ("capture", &format!("{}x{}", g.width, g.height)),
        ("output", &format!("{}x{}", g.output_width, g.output_height)),
        ("codec", &format!("{:?}", settings.codec)), ("profile", &encoder.profile.to_string()),
        ("preset", &format!("{:?}", settings.quality)), ("fps", &settings.fps.to_string()),
        ("rate_control", if encoder.quality_mode { "quality" } else { "bitrate" }),
        ("target_video_bps", &settings.bitrate.to_string()),
        ("audio_hz", &if settings.audio { SAMPLE_RATE } else { 0 }.to_string()),
        ("audio_bps", &if settings.audio { AUDIO_BITRATE } else { 0 }.to_string()),
    ]);
}

fn log_result(audio: &Sound, stats: &Snapshot) {
    use crate::app_log::{event, Category};
    event(Category::Screenshot, "recording_finished", &[
        ("elapsed_ms", &stats.elapsed_ms.to_string()),
        ("video_frames", &stats.frames.to_string()), ("dropped", &stats.dropped.to_string()),
        ("audio_frames", &audio.written.to_string()),
        ("system", &format!("{:?}", audio.system.as_ref().map(AudioStream::stats))),
        ("microphone", &format!("{:?}", audio.microphone.as_ref().map(AudioStream::stats))),
    ]);
}

#[derive(Default)]
struct Clock {
    before: Duration,
    started: Option<Instant>,
}

impl Clock {
    fn resume(&mut self) { self.started.get_or_insert_with(Instant::now); }
    fn pause(&mut self) { self.before = self.elapsed(); self.started = None; }
    fn elapsed(&self) -> Duration { self.before + self.started.map_or(Duration::ZERO, |time| time.elapsed()) }
}

#[expect(clippy::too_many_arguments, reason = "Worker inputs and mutable status are scoped to the single recording.")]
fn sample(app: &AppHandle, id: u64, folder: &Path, desktop: &mut Desktop, encoder: Encoder,
    audio: &mut Sound, options: &Options, receive: mpsc::Receiver<Control>, stats: &mut Snapshot) -> Result<(), String>
{
    let mut clock = Clock::default();
    let mut report_at = Instant::now();
    let mut space_at = Instant::now();
    let mut next_frame = 0;
    let mut paused = false;
    let limit = options.max_minutes.filter(|minutes| *minutes > 0).map(|minutes| Duration::from_secs(u64::from(minutes) * 60));
    let start_wait = Instant::now();
    let result = (|| {
        loop {
            if !super::enabled() || super::super::window::active_capture() != Some(id) { break; }
            let wait = if paused { REPORT } else { STEP };
            match receive.recv_timeout(wait) {
                Ok(Control::Stop) | Err(mpsc::RecvTimeoutError::Disconnected) => break,
                Ok(Control::Pause) if !paused => {
                    clock.pause();
                    audio.flush_tail(&encoder, clock.elapsed())?;
                    audio.pause()?;
                    paused = true;
                    stats.phase = "paused";
                    publish(app, id, stats.clone());
                }
                Ok(Control::Resume) if paused => {
                    audio.resume()?;
                    audio.anchor()?;
                    clock.resume();
                    paused = false;
                    stats.phase = "recording";
                    publish(app, id, stats.clone());
                }
                _ => {}
            }
            if space_at.elapsed() >= SPACE_CHECK {
                if !check_space(folder)? { stats.reason = Some("disk".into()); break; }
                space_at = Instant::now();
            }
            let elapsed = clock.elapsed();
            if limit.is_some_and(|duration| elapsed >= duration) {
                stats.reason = Some("time".into());
                break;
            }
            if !paused { audio.poll()?; }
            if paused { continue; }
            let tick = (elapsed.as_nanos() * u128::from(options.fps) / 1_000_000_000) as u64;
            let first_frame = stats.frames == 0;
            if tick >= next_frame {
                if let Some(frame) = desktop.frame(options.highlight).map_err(|error| format!("Screen capture stopped: {error}"))? {
                    if stats.frames == 0 { audio.anchor()?; clock.resume(); }
                    stats.dropped += tick.saturating_sub(next_frame);
                    let time = (tick as i64 * SECOND) / i64::from(options.fps);
                    let next = ((tick + 1) as i64 * SECOND) / i64::from(options.fps);
                    encoder.video(&frame, time, next - time).map_err(|error| format!("Could not encode a video frame: {error}"))?;
                    next_frame = tick + 1;
                    stats.frames += 1;
                } else if stats.frames == 0 && start_wait.elapsed() >= Duration::from_secs(4) {
                    return Err("Windows did not provide a frame from this display.".into());
                }
            }
            if stats.frames != 0 { audio.flush(&encoder, elapsed.saturating_sub(AUDIO_LEAD))?; }
            if (first_frame && stats.frames != 0) || report_at.elapsed() >= REPORT {
                stats.elapsed_ms = elapsed.as_millis() as u64;
                stats.system_peak = audio.system.as_ref().map_or(0, AudioStream::peak);
                stats.microphone_peak = audio.microphone.as_ref().map_or(0, AudioStream::peak);
                publish(app, id, stats.clone());
                report_at = Instant::now();
            }
        }
        clock.pause();
        if stats.frames != 0 && !paused { audio.flush_tail(&encoder, clock.elapsed())?; }
        Ok(())
    })();
    stats.elapsed_ms = clock.elapsed().as_millis() as u64;
    if stats.frames == 0 { return result; }
    stats.phase = "saving";
    publish(app, id, stats.clone());
    let finalized = encoder.finish().map_err(|error| format!("Could not finalize recording: {error}"));
    result.and(finalized)
}

#[derive(Default)]
struct Sound {
    system: Option<AudioStream>,
    microphone: Option<AudioStream>,
    written: u64,
    host_time: i64,
    first_frame: u64,
}

impl Sound {
    fn start(options: &Options) -> Result<Self, String> {
        let system = options.audio.system().then(|| AudioStream::start(true, None)).transpose()
            .map_err(|error| format!("Computer audio is unavailable: {error}"))?;
        let microphone = options.audio.microphone().then(|| AudioStream::start(false, options.microphone_id.as_deref())).transpose()
            .map_err(|error| format!("Microphone is unavailable: {error}"))?;
        Ok(Self { system, microphone, ..Default::default() })
    }

    fn enabled(&self) -> bool { self.system.is_some() || self.microphone.is_some() }

    fn poll(&mut self) -> Result<(), String> {
        for stream in [&mut self.system, &mut self.microphone].into_iter().flatten() {
            stream.poll().map_err(|error| format!("Audio capture stopped: {error}"))?;
        }
        Ok(())
    }

    fn anchor(&mut self) -> Result<(), String> {
        if self.enabled() {
            self.host_time = audio_capture::to_frame(audio_capture::clock().map_err(|error| error.to_string())?);
            self.first_frame = self.written;
        }
        Ok(())
    }

    fn pause(&mut self) -> Result<(), String> {
        for stream in [&mut self.system, &mut self.microphone].into_iter().flatten() {
            stream.pause().map_err(|error| error.to_string())?;
        }
        Ok(())
    }

    fn resume(&self) -> Result<(), String> {
        for stream in [&self.system, &self.microphone].into_iter().flatten() {
            stream.resume().map_err(|error| error.to_string())?;
        }
        Ok(())
    }

    fn flush_tail(&mut self, encoder: &Encoder, elapsed: Duration) -> Result<(), String> {
        if self.enabled() {
            // The endpoint reports packets after their last sample. Let it deliver the tail
            // before writing silence into the last few milliseconds.
            std::thread::sleep(Duration::from_millis(25));
            self.poll()?;
            self.flush(encoder, elapsed)?;
        }
        Ok(())
    }

    fn flush(&mut self, encoder: &Encoder, elapsed: Duration) -> Result<(), String> {
        if !self.enabled() { return Ok(()); }
        let target = (elapsed.as_nanos() * u128::from(SAMPLE_RATE) / 1_000_000_000) as u64;
        let mut pcm = [0i16; 960 * CHANNELS as usize];
        let mut microphone = [0i16; 960 * CHANNELS as usize];
        while self.written < target {
            let frames = (target - self.written).min(960);
            let used = frames as usize * CHANNELS as usize;
            pcm[..used].fill(0);
            let host_time = self.host_time + (self.written - self.first_frame) as i64;
            if let Some(stream) = &mut self.system { stream.mix(host_time, &mut pcm[..used]); }
            if let Some(stream) = &mut self.microphone {
                if self.system.is_some() {
                    microphone[..used].fill(0);
                    stream.mix(host_time, &mut microphone[..used]);
                    for (output, mic) in pcm[..used].iter_mut().zip(&microphone[..used]) {
                        *output = ((i32::from(*output) + i32::from(*mic)) / 2) as i16;
                    }
                } else { stream.mix(host_time, &mut pcm[..used]); }
            }
            let begin = (self.written as i64 * SECOND) / i64::from(SAMPLE_RATE);
            let end = ((self.written + frames) as i64 * SECOND) / i64::from(SAMPLE_RATE);
            encoder.audio(&pcm[..used], begin, end - begin).map_err(|error| format!("Could not encode audio: {error}"))?;
            self.written += frames;
        }
        Ok(())
    }
}
