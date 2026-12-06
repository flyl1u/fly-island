//! Streams five frequency bands from the Windows multimedia output while the wave is visible.

use std::{
    f32::consts::PI,
    sync::{Mutex, PoisonError},
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter};

use crate::win32::{
    audio::{AudioDevices, OutputRole},
    audio_loopback::LoopbackCapture,
    com::ComApartment,
};

const MEDIA_AUDIO_SPECTRUM_EVENT: &str = "media-audio-spectrum";
const FFT_SIZE: usize = 2048;
const BAND_COUNT: usize = 5;
const TICK: Duration = Duration::from_millis(32);
const DEVICE_CHECK_INTERVAL: Duration = Duration::from_secs(2);
const DEVICE_RETRY: Duration = Duration::from_secs(1);

// Place the kick and bass towards the center of the five bars.
const BAND_RANGES_HZ: [(f32, f32); BAND_COUNT] = [
    (250.0, 630.0),
    (105.0, 250.0),
    (38.0, 105.0),
    (630.0, 2200.0),
    (2200.0, 8500.0),
];
// Mid and high frequencies in music carry less energy than bass, especially across wider bands.
const INITIAL_BAND_PEAKS: [f32; BAND_COUNT] = [0.032, 0.054, 0.070, 0.020, 0.012];

#[derive(Default)]
struct Control {
    active: bool,
    running: bool,
    revision: u64,
}

static CONTROL: Mutex<Control> = Mutex::new(Control {
    active: false,
    running: false,
    revision: 0,
});

pub(super) fn set_active(app: AppHandle, active: bool) -> Result<(), String> {
    let mut control = CONTROL.lock().unwrap_or_else(PoisonError::into_inner);
    if active != control.active {
        control.active = active;
        control.revision = control.revision.wrapping_add(1);
    }
    if !active || control.running {
        return Ok(());
    }
    control.running = true;
    if let Err(error) = thread::Builder::new()
        .name("media-spectrum".into())
        .spawn(move || run_loop(app))
    {
        control.running = false;
        return Err(format!("Failed to start the audio spectrum: {error}"));
    }
    Ok(())
}

fn active_revision() -> Option<u64> {
    let mut control = CONTROL.lock().unwrap_or_else(PoisonError::into_inner);
    if control.active {
        Some(control.revision)
    } else {
        control.running = false;
        None
    }
}

fn run_loop(app: AppHandle) {
    let Ok(_apartment) = ComApartment::multithreaded() else {
        CONTROL
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .running = false;
        return;
    };
    let mut analyzer = SpectrumAnalyzer::new();
    let mut devices = None;
    let mut capture: Option<LoopbackCapture> = None;
    let mut device_id = None;
    let mut last_revision = None;
    let mut next_device_check = Instant::now();
    let mut last_frame: Option<[f32; BAND_COUNT]> = None;
    let mut pcm = Vec::with_capacity(4096);

    while let Some(revision) = active_revision() {
        let now = Instant::now();
        if last_revision != Some(revision) {
            last_revision = Some(revision);
            capture = None;
            device_id = None;
            next_device_check = now;
            last_frame = None;
            analyzer.reset();
        }
        if now >= next_device_check {
            if devices.is_none() {
                devices = AudioDevices::open().ok();
            }
            let endpoint = devices
                .as_ref()
                .and_then(|devices| devices.default_output(OutputRole::Multimedia).ok());
            let current_id = endpoint.as_ref().and_then(|output| output.id().ok());
            if capture.is_none() || current_id != device_id {
                capture = endpoint.and_then(|output| LoopbackCapture::open(&output).ok());
                device_id = current_id;
                analyzer.reset();
            }
            if capture.is_none() {
                devices = None;
            }
            next_device_check = now
                + if capture.is_some() {
                    DEVICE_CHECK_INTERVAL
                } else {
                    DEVICE_RETRY
                };
        }

        pcm.clear();
        let frame = capture.as_ref().and_then(|stream| {
            let frames = stream.drain_mono(&mut pcm).ok()?;
            Some(if frames > 0 {
                analyzer.push(&pcm);
                analyzer.bands(stream.sample_rate())
            } else {
                analyzer.decay_silence()
            })
        });
        if frame.is_none() && capture.take().is_some() {
            analyzer.reset();
            next_device_check = now + DEVICE_RETRY;
        }
        let changed = match (frame, last_frame) {
            (Some(next), Some(prev)) => {
                next.iter()
                    .zip(prev)
                    .any(|(next, prev)| (next - prev).abs() >= 0.012)
                    || (next == [0.0; BAND_COUNT] && next != prev)
            }
            (None, None) => false,
            _ => true,
        };
        if changed {
            last_frame = frame;
            let _ = app.emit_to(
                crate::island::WINDOW_LABEL,
                MEDIA_AUDIO_SPECTRUM_EVENT,
                frame,
            );
        }
        thread::sleep(TICK);
    }
}

/// Rolling Hann-windowed radix-2 FFT + 5-band adaptive AGC analyzer.
struct SpectrumAnalyzer {
    ring: [f32; FFT_SIZE],
    cursor: usize,
    filled: bool,
    window: [f32; FFT_SIZE],
    band_env: [f32; BAND_COUNT],
    agc_peak: [f32; BAND_COUNT],
}

impl SpectrumAnalyzer {
    fn new() -> Self {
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
            agc_peak: INITIAL_BAND_PEAKS,
        }
    }

    fn reset(&mut self) {
        self.ring.fill(0.0);
        self.cursor = 0;
        self.filled = false;
        self.band_env.fill(0.0);
        self.agc_peak = INITIAL_BAND_PEAKS;
    }

    fn push(&mut self, samples: &[f32]) {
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

    fn decay_silence(&mut self) -> [f32; BAND_COUNT] {
        for value in &mut self.band_env {
            *value *= 0.72;
            if *value < 0.005 {
                *value = 0.0;
            }
        }
        self.band_env
    }

    fn bands(&mut self, sample_rate: u32) -> [f32; BAND_COUNT] {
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
            return self.decay_silence();
        }

        fft_in_place(&mut real, &mut imag);

        let hz_per_bin = sample_rate as f32 / FFT_SIZE as f32;
        let max_bin = FFT_SIZE / 2 - 1;
        for (band_idx, &(low_hz, high_hz)) in BAND_RANGES_HZ.iter().enumerate() {
            let start = ((low_hz / hz_per_bin).ceil() as usize).clamp(1, max_bin);
            let end = ((high_hz / hz_per_bin).ceil() as usize)
                .saturating_sub(1)
                .clamp(start, max_bin);
            let mut sum = 0.0f32;
            let mut peak_bin = 0.0f32;
            for bin in start..=end {
                let mag = (real[bin] * real[bin] + imag[bin] * imag[bin]).sqrt()
                    / (FFT_SIZE as f32 * 0.25);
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
                *agc = (*agc * 0.99).max(INITIAL_BAND_PEAKS[band_idx] * 0.5);
            }
            // Leave headroom so a sustained note still has room to pulse on louder hits.
            let normalized = (raw / (*agc * 1.25)).clamp(0.0, 1.0).powf(0.75);

            // Fast beat attack, smooth musical release.
            let prev = self.band_env[band_idx];
            self.band_env[band_idx] = if normalized > prev {
                prev + (normalized - prev) * 0.84
            } else {
                prev + (normalized - prev) * 0.32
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
        // Band 2 is kick/sub-bass (38..105 Hz); band 4 is treble (2200..8500 Hz).
        assert!(
            bass_bands[2] > 0.4,
            "kick band should respond strongly to 80 Hz: {bass_bands:?}"
        );
        assert!(
            bass_bands[2] > bass_bands[4] * 3.0,
            "treble band should stay quiet for 80 Hz: {bass_bands:?}"
        );

        let mut treble = SpectrumAnalyzer::new();
        treble.push(&sine_wave(4500.0, 48_000, 0.5));
        let treble_bands = treble.bands(48_000);
        assert!(
            treble_bands[4] > 0.4,
            "treble band should respond strongly to 4500 Hz: {treble_bands:?}"
        );
        assert!(
            treble_bands[4] > treble_bands[2] * 3.0,
            "kick band should stay quiet for 4500 Hz: {treble_bands:?}"
        );
    }

    #[test]
    fn quiet_mids_and_treble_respond_alongside_louder_bass() {
        let sample_rate = 48_000;
        let mut mix = vec![0.0; FFT_SIZE];
        for (frequency, amplitude) in [
            (80.0, 0.15),
            (160.0, 0.065),
            (410.0, 0.014),
            (1000.0, 0.008),
            (4500.0, 0.0045),
        ] {
            let tone = sine_wave(frequency, sample_rate, amplitude);
            for (sample, tone) in mix.iter_mut().zip(tone) {
                *sample += tone;
            }
        }

        let mut analyzer = SpectrumAnalyzer::new();
        analyzer.push(&mix);
        let bands = analyzer.bands(sample_rate);
        assert!(
            bands.iter().all(|&band| band > 0.16),
            "every band should respond immediately to the mix: {bands:?}"
        );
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
        assert!(
            quiet.iter().all(|&value| value < 0.01),
            "silence should settle near zero: {quiet:?}"
        );
    }
}
