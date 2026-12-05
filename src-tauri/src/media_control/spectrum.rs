//! Real-time 5-band audio spectrum from WASAPI loopback for the collapsed music waveform.
//!
//! Runs a single dedicated thread ONLY while the collapsed waveform is visible and playing
//! (`set_audio_spectrum_active(true)`). Exits immediately when paused, expanded, tucked or hidden,
//! leaving zero background CPU or audio-capture overhead.

use std::{
    f32::consts::PI,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex, OnceLock, PoisonError,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter};

use crate::win32::{audio::{AudioDevices, OutputRole}, audio_loopback::LoopbackCapture, com::ComApartment};

/// Mirrored in `src/features/media/api.ts`.
const MEDIA_AUDIO_SPECTRUM_EVENT: &str = "media-audio-spectrum";
const FFT_SIZE: usize = 512;
const BAND_COUNT: usize = 5;
const TICK: Duration = Duration::from_millis(32);
const DEVICE_CHECK_INTERVAL: Duration = Duration::from_secs(3);

/// Visual bar order (left -> right): symmetric acoustic silhouette with kick/bass energy near
/// the center and vocal/treble shimmer fanning outward.
/// Band frequency edges (Hz):
/// 0: low-mid  (240..620 Hz)
/// 1: bass     (110..240 Hz)
/// 2: kick/sub (40..110 Hz)
/// 3: vocals   (620..2200 Hz)
/// 4: treble   (2200..8500 Hz)
const BAND_RANGES_HZ: [(f32, f32); BAND_COUNT] = [
    (240.0, 620.0),
    (110.0, 240.0),
    (40.0, 110.0),
    (620.0, 2200.0),
    (2200.0, 8500.0),
];

static WANTED: AtomicBool = AtomicBool::new(false);
static RUNNING: AtomicBool = AtomicBool::new(false);

fn app_slot() -> &'static Mutex<Option<AppHandle>> {
    static SLOT: OnceLock<Mutex<Option<AppHandle>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(None))
}

/// Starts or stops real-time loopback spectrum emission.
pub(super) fn set_active(app: &AppHandle, active: bool) {
    WANTED.store(active, Ordering::Release);
    if !active {
        return;
    }
    *app_slot().lock().unwrap_or_else(PoisonError::into_inner) = Some(app.clone());
    if RUNNING.swap(true, Ordering::AcqRel) {
        return;
    }
    let started = thread::Builder::new().name("media-spectrum".into()).spawn(|| {
        run_loop();
        RUNNING.store(false, Ordering::Release);
        // Handle a race where `set_active(true)` arrived just as the loop checked `WANTED`.
        if WANTED.load(Ordering::Acquire) {
            if let Some(handle) = app_slot().lock().unwrap_or_else(PoisonError::into_inner).clone() {
                set_active(&handle, true);
            }
        }
    });
    if started.is_err() {
        RUNNING.store(false, Ordering::Release);
    }
}

fn run_loop() {
    let Ok(_apartment) = ComApartment::multithreaded() else {
        return;
    };
    let mut analyzer = SpectrumAnalyzer::new();
    let mut capture: Option<LoopbackCapture> = None;
    let mut device_id: Option<String> = None;
    let mut last_device_check = Instant::now();
    let mut last_emitted = [0.0f32; BAND_COUNT];
    let mut pcm = Vec::with_capacity(2048);

    while WANTED.load(Ordering::Acquire) {
        let Some(app) = app_slot().lock().unwrap_or_else(PoisonError::into_inner).clone() else {
            break;
        };

        if capture.is_none() || last_device_check.elapsed() >= DEVICE_CHECK_INTERVAL {
            last_device_check = Instant::now();
            let current_id = AudioDevices::open()
                .ok()
                .and_then(|devices| devices.default_output(OutputRole::Multimedia).ok())
                .and_then(|output| output.id().ok());
            if capture.is_none() || (current_id.is_some() && current_id != device_id) {
                capture = LoopbackCapture::open_default().ok();
                device_id = current_id;
                analyzer.reset();
            }
        }

        pcm.clear();
        let bands = if let Some(active_capture) = capture.as_ref() {
            match active_capture.drain_mono(&mut pcm) {
                Ok(frames) => {
                    if frames > 0 {
                        analyzer.push(&pcm);
                    } else {
                        analyzer.decay_silence();
                    }
                    analyzer.bands(active_capture.sample_rate())
                }
                Err(_) => {
                    capture = None;
                    analyzer.decay_silence();
                    analyzer.bands(48_000)
                }
            }
        } else {
            // Loopback unavailable on this audio driver; wait quietly before retrying.
            thread::sleep(Duration::from_millis(250));
            continue;
        };

        let changed = bands
            .iter()
            .zip(last_emitted.iter())
            .any(|(next, prev)| (next - prev).abs() >= 0.015);
        if changed {
            last_emitted = bands;
            let _ = app.emit(MEDIA_AUDIO_SPECTRUM_EVENT, bands);
        }

        thread::sleep(TICK);
    }
}

/// Rolling Hann-windowed radix-2 FFT + 5-band adaptive AGC analyzer.
pub(super) struct SpectrumAnalyzer {
    ring: [f32; FFT_SIZE],
    cursor: usize,
    filled: bool,
    window: [f32; FFT_SIZE],
    band_env: [f32; BAND_COUNT],
    agc_peak: [f32; BAND_COUNT],
}

impl SpectrumAnalyzer {
    pub(super) fn new() -> Self {
        let mut window = [0.0f32; FFT_SIZE];
        for (i, slot) in window.iter_mut().enumerate() {
            *slot = 0.5 * (1.0 - (2.0 * PI * i as f32 / (FFT_SIZE - 1) as f32).cos());
        }
        Self {
            ring: [0.0; FFT_SIZE],
            cursor: 0,
            filled: false,
            window,
            band_env: [0.0; BAND_COUNT],
            agc_peak: [0.08; BAND_COUNT],
        }
    }

    pub(super) fn reset(&mut self) {
        self.ring.fill(0.0);
        self.cursor = 0;
        self.filled = false;
        self.band_env.fill(0.0);
        self.agc_peak.fill(0.08);
    }

    pub(super) fn push(&mut self, samples: &[f32]) {
        if samples.len() >= FFT_SIZE {
            let tail = &samples[samples.len() - FFT_SIZE..];
            self.ring.copy_from_slice(tail);
            self.cursor = 0;
            self.filled = true;
            return;
        }
        for &sample in samples {
            self.ring[self.cursor] = sample;
            self.cursor += 1;
            if self.cursor >= FFT_SIZE {
                self.cursor = 0;
                self.filled = true;
            }
        }
    }

    pub(super) fn decay_silence(&mut self) {
        for value in &mut self.band_env {
            *value *= 0.72;
            if *value < 0.005 {
                *value = 0.0;
            }
        }
    }

    pub(super) fn bands(&mut self, sample_rate: u32) -> [f32; BAND_COUNT] {
        if !self.filled || sample_rate == 0 {
            return self.band_env;
        }
        let mut real = [0.0f32; FFT_SIZE];
        let mut imag = [0.0f32; FFT_SIZE];
        let mut energy = 0.0f32;
        for (i, slot) in real.iter_mut().enumerate() {
            let sample = self.ring[(self.cursor + i) % FFT_SIZE];
            energy += sample * sample;
            *slot = sample * self.window[i];
        }
        let rms = (energy / FFT_SIZE as f32).sqrt();
        if rms < 0.0008 {
            self.decay_silence();
            return self.band_env;
        }

        fft_in_place(&mut real, &mut imag);

        let hz_per_bin = sample_rate as f32 / FFT_SIZE as f32;
        let max_bin = FFT_SIZE / 2 - 1;
        for (band_idx, &(low_hz, high_hz)) in BAND_RANGES_HZ.iter().enumerate() {
            let start = ((low_hz / hz_per_bin).floor() as usize).clamp(1, max_bin);
            let end = ((high_hz / hz_per_bin).ceil() as usize).clamp(start, max_bin);
            let mut sum = 0.0f32;
            let mut peak_bin = 0.0f32;
            for bin in start..=end {
                let mag = (real[bin] * real[bin] + imag[bin] * imag[bin]).sqrt() / (FFT_SIZE as f32 * 0.25);
                sum += mag;
                if mag > peak_bin {
                    peak_bin = mag;
                }
            }
            let count = (end - start + 1) as f32;
            // Blend bin peak + average so sharp drum transients punch clearly.
            let raw = (sum / count) * 0.55 + peak_bin * 0.45;

            // Adaptive per-band gain: fast rise on loud hits, slow release so quiet passages still move.
            let agc = &mut self.agc_peak[band_idx];
            if raw > *agc {
                *agc = *agc * 0.7 + raw * 0.3;
            } else {
                *agc = (*agc * 0.985).max(0.035);
            }
            let normalized = (raw / (*agc * 1.05)).clamp(0.0, 1.0).powf(0.75);

            // Fast beat attack, smooth musical release.
            let prev = self.band_env[band_idx];
            self.band_env[band_idx] = if normalized > prev {
                prev + (normalized - prev) * 0.68
            } else {
                prev + (normalized - prev) * 0.28
            };
        }
        self.band_env
    }
}

/// Iterative in-place radix-2 Cooley-Tukey FFT (`FFT_SIZE` = power of 2).
fn fft_in_place(real: &mut [f32; FFT_SIZE], imag: &mut [f32; FFT_SIZE]) {
    let mut j = 0usize;
    for i in 1..FFT_SIZE {
        let mut bit = FFT_SIZE >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j ^= bit;
        if i < j {
            real.swap(i, j);
            imag.swap(i, j);
        }
    }

    let mut len = 2usize;
    while len <= FFT_SIZE {
        let half = len / 2;
        let angle = -2.0 * PI / len as f32;
        let (w_step_sin, w_step_cos) = angle.sin_cos();
        let mut start = 0usize;
        while start < FFT_SIZE {
            let mut wr = 1.0f32;
            let mut wi = 0.0f32;
            for offset in 0..half {
                let even = start + offset;
                let odd = even + half;
                let tr = wr * real[odd] - wi * imag[odd];
                let ti = wr * imag[odd] + wi * real[odd];
                real[odd] = real[even] - tr;
                imag[odd] = imag[even] - ti;
                real[even] += tr;
                imag[even] += ti;
                let next_wr = wr * w_step_cos - wi * w_step_sin;
                wi = wr * w_step_sin + wi * w_step_cos;
                wr = next_wr;
            }
            start += len;
        }
        len <<= 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine_wave(freq_hz: f32, sample_rate: u32, amp: f32) -> Vec<f32> {
        (0..FFT_SIZE)
            .map(|i| amp * (2.0 * PI * freq_hz * i as f32 / sample_rate as f32).sin())
            .collect()
    }

    #[test]
    fn bass_and_treble_tones_excite_their_own_bands() {
        let mut bass = SpectrumAnalyzer::new();
        bass.push(&sine_wave(80.0, 48_000, 0.5));
        let bass_bands = bass.bands(48_000);
        // Band 2 is kick/sub-bass (40..110 Hz); band 4 is treble (2200..8500 Hz).
        assert!(bass_bands[2] > 0.4, "kick band should respond strongly to 80 Hz: {bass_bands:?}");
        assert!(bass_bands[2] > bass_bands[4] * 3.0, "treble band should stay quiet for 80 Hz: {bass_bands:?}");

        let mut treble = SpectrumAnalyzer::new();
        treble.push(&sine_wave(4500.0, 48_000, 0.5));
        let treble_bands = treble.bands(48_000);
        assert!(treble_bands[4] > 0.4, "treble band should respond strongly to 4500 Hz: {treble_bands:?}");
        assert!(treble_bands[4] > treble_bands[2] * 3.0, "kick band should stay quiet for 4500 Hz: {treble_bands:?}");
    }

    #[test]
    fn silence_decays_to_zero() {
        let mut analyzer = SpectrumAnalyzer::new();
        analyzer.push(&sine_wave(1000.0, 48_000, 0.4));
        let active = analyzer.bands(48_000);
        assert!(active[3] > 0.3);
        let silence = vec![0.0; FFT_SIZE];
        for _ in 0..20 {
            analyzer.push(&silence);
            analyzer.bands(48_000);
        }
        let quiet = analyzer.bands(48_000);
        assert!(quiet.iter().all(|&value| value < 0.01), "silence should settle near zero: {quiet:?}");
    }
}
