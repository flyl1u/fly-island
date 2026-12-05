//! WASAPI loopback capture on the default multimedia output endpoint.
//!
//! Reads the live render mix (float32 or PCM16) downmixed to mono so the collapsed music
//! waveform can react to real beats, bass and vocals. Callers must run on a COM thread.

use std::ptr;
use windows::{
    core::{Error, GUID, Result},
    Win32::{
        Foundation::E_UNEXPECTED,
        Media::Audio::{
            eMultimedia, eRender, IAudioCaptureClient, IAudioClient, IMMDevice,
            IMMDeviceEnumerator, MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT,
            AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, WAVEFORMATEX,
            WAVEFORMATEXTENSIBLE, WAVE_FORMAT_PCM,
        },
        System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL},
    },
};

const WAVE_FORMAT_IEEE_FLOAT_TAG: u16 = 3;
const WAVE_FORMAT_EXTENSIBLE_TAG: u16 = 0xFFFE;
const KSDATAFORMAT_SUBTYPE_PCM: GUID = GUID::from_u128(0x00000001_0000_0010_8000_00aa00389b71);
const KSDATAFORMAT_SUBTYPE_IEEE_FLOAT: GUID = GUID::from_u128(0x00000003_0000_0010_8000_00aa00389b71);
/// 50ms shared-mode loopback buffer in 100ns units.
const BUFFER_DURATION_100NS: i64 = 500_000;

#[derive(Clone, Copy)]
enum SampleKind {
    Float32,
    Int16,
}

struct MixFormat(*mut WAVEFORMATEX);

impl Drop for MixFormat {
    fn drop(&mut self) {
        if !self.0.is_null() {
            // SAFETY: GetMixFormat allocated this block with the COM task allocator; free once.
            unsafe { CoTaskMemFree(Some(self.0.cast())) };
        }
    }
}

pub(crate) struct LoopbackCapture {
    client: IAudioClient,
    capture: IAudioCaptureClient,
    sample_rate: u32,
    channels: usize,
    sample_kind: SampleKind,
}

impl LoopbackCapture {
    /// Opens shared-mode WASAPI loopback on the current default multimedia render endpoint.
    pub(crate) fn open_default() -> Result<Self> {
        // SAFETY: MMDeviceEnumerator is a standard CLSID with no outer object.
        let enumerator: IMMDeviceEnumerator =
            unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)? };
        // SAFETY: enumerator is live; eRender and eMultimedia are valid enum variants.
        let device: IMMDevice = unsafe { enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia)? };
        // SAFETY: device is live; no activation parameters are passed.
        let client: IAudioClient = unsafe { device.Activate(CLSCTX_ALL, None)? };
        // SAFETY: client is live; GetMixFormat returns a COM-allocated WAVEFORMATEX pointer.
        let mix_format = MixFormat(unsafe { client.GetMixFormat()? });
        if mix_format.0.is_null() {
            return Err(Error::from(E_UNEXPECTED));
        }

        // SAFETY: `mix_format.0` is non-null and points to a valid WAVEFORMATEX from GetMixFormat.
        let (sample_rate, channels, sample_kind) = unsafe { parse_format(mix_format.0)? };

        // SAFETY: `client` is live and `mix_format.0` is the exact format returned by GetMixFormat.
        unsafe {
            client.Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                AUDCLNT_STREAMFLAGS_LOOPBACK,
                BUFFER_DURATION_100NS,
                0,
                mix_format.0,
                None,
            )?;
        }
        // SAFETY: client has been initialized; GetService returns an owned IAudioCaptureClient.
        let capture: IAudioCaptureClient = unsafe { client.GetService()? };
        // SAFETY: client is initialized and ready to start streaming loopback packets.
        unsafe { client.Start()? };

        Ok(Self { client, capture, sample_rate, channels, sample_kind })
    }

    pub(crate) fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    /// Drains all queued loopback packets, appending downmixed mono samples in `-1.0..=1.0`.
    pub(crate) fn drain_mono(&self, out: &mut Vec<f32>) -> Result<usize> {
        let mut total_frames = 0usize;
        loop {
            // SAFETY: `self.capture` is a live started loopback capture client.
            let packet_frames = unsafe { self.capture.GetNextPacketSize()? };
            if packet_frames == 0 {
                break;
            }
            let mut data = ptr::null_mut();
            let mut frames = 0u32;
            let mut flags = 0u32;
            // SAFETY: out pointers are valid stack locals; buffer is released before next call.
            unsafe {
                self.capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
            }
            let frame_count = frames as usize;
            let silent = (flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32) != 0 || data.is_null();
            if silent {
                out.resize(out.len().saturating_add(frame_count), 0.0);
            } else {
                // SAFETY: WASAPI guarantees `data` contains `frame_count * self.channels` samples
                // matching `self.sample_kind` until `ReleaseBuffer` is called immediately below.
                unsafe { append_mono(data, frame_count, self.channels, self.sample_kind, out) };
            }
            // SAFETY: pairs directly with the successful GetBuffer call above.
            let release = unsafe { self.capture.ReleaseBuffer(frames) };
            release?;
            total_frames = total_frames.saturating_add(frame_count);
        }
        Ok(total_frames)
    }
}

impl Drop for LoopbackCapture {
    fn drop(&mut self) {
        // SAFETY: stopping an initialized IAudioClient on drop is safe and idempotent.
        let _ = unsafe { self.client.Stop() };
    }
}

/// # Safety
/// `raw` must point to a valid `WAVEFORMATEX` (or `WAVEFORMATEXTENSIBLE` when `wFormatTag == 0xFFFE`).
unsafe fn parse_format(raw: *const WAVEFORMATEX) -> Result<(u32, usize, SampleKind)> {
    let base = ptr::read_unaligned(raw);
    let sample_rate = base.nSamplesPerSec;
    let channels = usize::from(base.nChannels);
    if sample_rate == 0 || channels == 0 {
        return Err(Error::from(E_UNEXPECTED));
    }
    let tag = base.wFormatTag;
    let bits = base.wBitsPerSample;
    let kind = if tag == WAVE_FORMAT_IEEE_FLOAT_TAG && bits == 32 {
        SampleKind::Float32
    } else if tag == WAVE_FORMAT_PCM as u16 && bits == 16 {
        SampleKind::Int16
    } else if tag == WAVE_FORMAT_EXTENSIBLE_TAG && base.cbSize >= 22 {
        let ext = ptr::read_unaligned(raw.cast::<WAVEFORMATEXTENSIBLE>());
        let sub = ext.SubFormat;
        if sub == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT && bits == 32 {
            SampleKind::Float32
        } else if sub == KSDATAFORMAT_SUBTYPE_PCM && bits == 16 {
            SampleKind::Int16
        } else {
            return Err(Error::from(E_UNEXPECTED));
        }
    } else {
        return Err(Error::from(E_UNEXPECTED));
    };
    Ok((sample_rate, channels, kind))
}

/// # Safety
/// `data` must point to `frames * channels` samples of `kind`.
unsafe fn append_mono(data: *const u8, frames: usize, channels: usize, kind: SampleKind, out: &mut Vec<f32>) {
    let inv = 1.0 / channels as f32;
    out.reserve(frames);
    match kind {
        SampleKind::Float32 => {
            let bytes = std::slice::from_raw_parts(data, frames.saturating_mul(channels).saturating_mul(4));
            for frame in bytes.chunks_exact(channels * 4) {
                let mut sum = 0.0f32;
                for &sample in frame.as_chunks::<4>().0 {
                    sum += f32::from_le_bytes(sample);
                }
                out.push((sum * inv).clamp(-1.0, 1.0));
            }
        }
        SampleKind::Int16 => {
            let bytes = std::slice::from_raw_parts(data, frames.saturating_mul(channels).saturating_mul(2));
            for frame in bytes.chunks_exact(channels * 2) {
                let mut sum = 0.0f32;
                for &sample in frame.as_chunks::<2>().0 {
                    sum += f32::from(i16::from_le_bytes(sample)) / 32768.0;
                }
                out.push((sum * inv).clamp(-1.0, 1.0));
            }
        }
    }
}
