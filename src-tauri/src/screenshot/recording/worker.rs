use super::{check_space, destination, paths, publish, Control, Geometry, Snapshot};
use super::options::{Codec, Options};
use crate::win32::{
    com::WinRtApartment,
    recording::{audio::{self as audio_capture, AudioStream, CHANNELS, SAMPLE_RATE}, encoder::{Encoder, MediaFoundation}, video::Desktop},
};
use std::{
    fs, io, path::Path, sync::mpsc,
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
    let folder = destination(options.folder.clone())?;
    let (partial, final_path) = paths(&folder)?;
    let mut desktop = Desktop::start(monitor, geometry, options.cursor)
        .map_err(|error| format!("Screen capture could not start: {error}"))?;
    let mut audio = Sound::start(&options)?;
    let mut file = PartialFile { path: &partial, keep: false };
    let encoder = match Encoder::start(&partial, desktop.device(), geometry, options.fps, options.bitrate(geometry),
        options.codec, audio.enabled()) {
        Ok(encoder) => encoder,
        Err(error) => {
            let hint = if options.codec == Codec::H265 { " Try H.264." } else { " Try a lower frame rate or resolution." };
            return Err(format!("The encoder could not start: {error}.{hint}"));
        }
    };

    let mut stats = Snapshot { phase: "recording", ..Default::default() };
    let run = sample(app, id, &folder, &mut desktop, encoder, &mut audio, &options, receive, &mut stats);
    if stats.frames == 0 {
        return match run {
            Ok(()) => Err("The recording ended before receiving a video frame.".into()),
            Err(error) => Err(error),
        };
    }
    file.keep = true;
    // Finalization failures leave the already written fragments available on disk.
    run.map_err(|error| format!("{error} Partial recording: {}", partial.display()))?;
    fs::rename(&partial, &final_path).map_err(|error| format!("Could not rename {}: {error}", partial.display()))?;
    super::export::register(id, final_path.clone(), stats.elapsed_ms);
    stats.phase = "done";
    stats.path = Some(final_path.to_string_lossy().into_owned());
    Ok(stats)
}

struct PartialFile<'a> { path: &'a Path, keep: bool }
impl Drop for PartialFile<'_> {
    fn drop(&mut self) {
        if !self.keep {
            if let Err(error) = fs::remove_file(self.path) {
                if error.kind() != io::ErrorKind::NotFound { eprintln!("Could not remove {}: {error}", self.path.display()); }
            }
        }
    }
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
            match receive.recv_timeout(STEP) {
                Ok(Control::Stop) | Err(mpsc::RecvTimeoutError::Disconnected) => break,
                Ok(Control::Pause) if !paused => {
                    audio.poll()?;
                    audio.flush(&encoder, clock.elapsed())?;
                    audio.pause()?;
                    clock.pause();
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
            if tick >= next_frame {
                if let Some(frame) = desktop.frame(options.highlight).map_err(|error| format!("Screen capture stopped: {error}"))? {
                    if stats.frames == 0 { audio.clear(); audio.anchor()?; clock.resume(); }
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
            if stats.frames == 1 || report_at.elapsed() >= REPORT {
                stats.elapsed_ms = elapsed.as_millis() as u64;
                stats.system_peak = audio.system.as_ref().map_or(0, AudioStream::peak);
                stats.microphone_peak = audio.microphone.as_ref().map_or(0, AudioStream::peak);
                publish(app, id, stats.clone());
                report_at = Instant::now();
            }
        }
        if stats.frames != 0 { audio.flush(&encoder, clock.elapsed())?; }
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

    fn clear(&mut self) {
        for stream in [&mut self.system, &mut self.microphone].into_iter().flatten() { stream.clear(); }
    }

    fn anchor(&mut self) -> Result<(), String> {
        if self.enabled() {
            self.host_time = audio_capture::clock().map_err(|error| error.to_string())?;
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

    fn flush(&mut self, encoder: &Encoder, elapsed: Duration) -> Result<(), String> {
        if !self.enabled() { return Ok(()); }
        let target = (elapsed.as_nanos() * u128::from(SAMPLE_RATE) / 1_000_000_000) as u64;
        let mut pcm = [0i16; 960 * CHANNELS as usize];
        while self.written < target {
            let frames = (target - self.written).min(960);
            let used = frames as usize * CHANNELS as usize;
            pcm[..used].fill(0);
            let host_time = self.host_time + ((self.written - self.first_frame) as i64 * SECOND) / i64::from(SAMPLE_RATE);
            for stream in [&mut self.system, &mut self.microphone].into_iter().flatten() {
                stream.mix(host_time, &mut pcm[..used]);
            }
            let begin = (self.written as i64 * SECOND) / i64::from(SAMPLE_RATE);
            let end = ((self.written + frames) as i64 * SECOND) / i64::from(SAMPLE_RATE);
            encoder.audio(&pcm[..used], begin, end - begin).map_err(|error| format!("Could not encode audio: {error}"))?;
            self.written += frames;
        }
        Ok(())
    }
}
