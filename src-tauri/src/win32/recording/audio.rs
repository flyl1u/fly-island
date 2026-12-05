//! Capture the default playback endpoint and a selectable microphone at a common PCM format.
use std::{collections::VecDeque, slice};
use windows::{
    core::{HSTRING, PCWSTR},
    Win32::{
        Media::Audio::*,
        System::{Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL}, Performance::{QueryPerformanceCounter, QueryPerformanceFrequency}},
        UI::Shell::PropertiesSystem::IPropertyStore,
    },
};

pub(crate) const SAMPLE_RATE: u32 = 48_000;
pub(crate) const CHANNELS: u32 = 2;
const FRAME_BYTES: usize = 4;
const TICKS: i64 = 10_000_000;
const BUFFER_FRAMES: i64 = SAMPLE_RATE as i64 / 2;
const MICROPHONE_NAME: windows::Win32::Foundation::PROPERTYKEY = windows::Win32::Foundation::PROPERTYKEY {
    fmtid: windows::core::GUID::from_u128(0xa45c254e_df1c_4efd_8020_67d146a850e0),
    pid: 14,
};

#[derive(serde::Serialize)]
pub(crate) struct Microphone { id: String, name: String }

fn enumerator() -> windows::core::Result<IMMDeviceEnumerator> {
    // SAFETY: the worker has initialized COM, and the requested interface matches the class.
    unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }
}

pub(crate) fn microphones() -> windows::core::Result<Vec<Microphone>> {
    let _com = crate::win32::com::ComApartment::multithreaded()?;
    let devices = enumerator()?;
    // SAFETY: the collection owns its returned COM reference; device IDs are task-allocated.
    unsafe {
        let devices = devices.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE)?;
        (0..devices.GetCount()?).map(|index| {
            let device = devices.Item(index)?;
            let id = device.GetId()?;
            let text = id.to_string();
            CoTaskMemFree(Some(id.0.cast()));
            let id = text.map_err(|_| windows::core::Error::from_hresult(windows::Win32::Foundation::E_FAIL))?;
            let store: IPropertyStore = device.OpenPropertyStore(windows::Win32::System::Com::STGM_READ)?;
            let mut property = store.GetValue(&MICROPHONE_NAME)?;
            let display = windows::Win32::System::Com::StructuredStorage::PropVariantToStringAlloc(&property);
            windows::Win32::System::Com::StructuredStorage::PropVariantClear(&mut property)?;
            let display = display?;
            let name = display.to_string();
            CoTaskMemFree(Some(display.0.cast()));
            Ok(Microphone { name: name.unwrap_or_else(|_| id.clone()), id })
        }).collect()
    }
}

pub(crate) struct AudioStream {
    client: IAudioClient,
    capture: IAudioCaptureClient,
    buffer: VecDeque<Packet>,
    peak: u16,
    timeline: PacketTimeline,
}

impl AudioStream {
    pub(crate) fn start(loopback: bool, endpoint: Option<&str>) -> windows::core::Result<Self> {
        let devices = enumerator()?;
        // SAFETY: format stays alive through Initialize and all interfaces are owned COM references.
        unsafe {
            let device = match endpoint {
                Some(id) if !loopback => devices.GetDevice(PCWSTR(HSTRING::from(id).as_ptr()))?,
                _ => devices.GetDefaultAudioEndpoint(if loopback { eRender } else { eCapture }, eConsole)?,
            };
            let client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;
            let format = WAVEFORMATEX {
                wFormatTag: WAVE_FORMAT_PCM as u16,
                nChannels: CHANNELS as u16,
                nSamplesPerSec: SAMPLE_RATE,
                nAvgBytesPerSec: SAMPLE_RATE * FRAME_BYTES as u32,
                nBlockAlign: FRAME_BYTES as u16,
                wBitsPerSample: 16,
                cbSize: 0,
            };
            let flags = AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY
                | if loopback { AUDCLNT_STREAMFLAGS_LOOPBACK } else { 0 };
            client.Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 3_000_000, 0, &format, None)?;
            let capture = client.GetService()?;
            client.Start()?;
            Ok(Self { client, capture, buffer: VecDeque::new(), peak: 0, timeline: PacketTimeline::default() })
        }
    }

    pub(crate) fn poll(&mut self) -> windows::core::Result<()> {
        // SAFETY: every acquired packet is released before the next one, even if we drop its samples.
        unsafe {
            while self.capture.GetNextPacketSize()? != 0 {
                let mut data = std::ptr::null_mut();
                let mut count = 0;
                let mut flags = 0;
                let mut timestamp = 0;
                self.capture.GetBuffer(&mut data, &mut count, &mut flags, None, Some(&mut timestamp))?;
                let valid = timestamp != 0 && flags & AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR.0 as u32 == 0;
                let observed = if valid { Some(to_frame(timestamp as i64)) } else { None };
                let discontinuity = flags & AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY.0 as u32 != 0;
                let start = self.timeline.place(count, observed, discontinuity);
                let silent = data.is_null() || flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0;
                let samples = if !silent && i64::from(count) <= BUFFER_FRAMES {
                    slice::from_raw_parts(data, count as usize * FRAME_BYTES)
                        .as_chunks::<2>().0.iter().copied().map(i16::from_le_bytes).collect::<Vec<_>>()
                } else { Vec::new() };
                self.capture.ReleaseBuffer(count)?;
                self.peak = samples.iter().map(|sample| sample.unsigned_abs()).max().unwrap_or(0);
                while self.buffer.front().is_some_and(|packet| packet.start < start - BUFFER_FRAMES) {
                    self.buffer.pop_front();
                    self.timeline.stats.evicted += 1;
                }
                if !samples.is_empty() { self.buffer.push_back(Packet { start, samples }); }
            }
        }
        Ok(())
    }

    fn clear(&mut self) { self.buffer.clear(); self.timeline.next = None; self.timeline.filtered_skew = 0; self.peak = 0; }

    pub(crate) fn pause(&mut self) -> windows::core::Result<()> {
        // SAFETY: the stream is started and only this thread acquires packets.
        unsafe { self.client.Stop()?; self.client.Reset()?; }
        self.clear();
        Ok(())
    }

    pub(crate) fn resume(&self) -> windows::core::Result<()> {
        // SAFETY: this stream was stopped and reset for pause.
        unsafe { self.client.Start() }
    }

    pub(crate) fn mix(&mut self, at: i64, output: &mut [i16]) { mix_packets(&mut self.buffer, at, output); }
    pub(crate) fn peak(&self) -> u16 { self.peak }
    pub(crate) fn stats(&self) -> PacketStats { self.timeline.stats }
}

struct Packet { start: i64, samples: Vec<i16> }

pub(crate) fn to_frame(ticks: i64) -> i64 {
    ((i128::from(ticks) * i128::from(SAMPLE_RATE) + i128::from(TICKS / 2))
        .div_euclid(i128::from(TICKS))) as i64
}

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct PacketStats {
    packets: u64,
    timestamp_errors: u64,
    discontinuities: u64,
    gap_frames: u64,
    overlap_frames: u64,
    evicted: u64,
    max_skew_frames: u64,
}

#[derive(Default)]
struct PacketTimeline {
    next: Option<i64>,
    filtered_skew: i64,
    stats: PacketStats,
}

impl PacketTimeline {
    fn place(&mut self, count: u32, observed: Option<i64>, discontinuity: bool) -> i64 {
        self.stats.packets += 1;
        self.stats.timestamp_errors += u64::from(observed.is_none());
        self.stats.discontinuities += u64::from(discontinuity && self.next.is_some());
        let predicted = self.next.unwrap_or_else(|| {
            observed.or_else(|| clock().ok().map(|now| to_frame(now) - i64::from(count))).unwrap_or(0)
        });
        let skew = observed.map_or(0, |at| at - predicted);
        self.stats.max_skew_frames = self.stats.max_skew_frames.max(skew.unsigned_abs());
        // QPC aligns sources, but only the PCM frame count defines an uninterrupted packet boundary.
        // Re-anchor for a real device interruption or a sustained jump (e.g. loopback went silent).
        self.filtered_skew = if observed.is_some() {
            (self.filtered_skew * 15 + skew * 16) / 16
        } else {
            0
        };
        let adjustment = if (discontinuity && skew.unsigned_abs() >= 96)
            || (self.filtered_skew.unsigned_abs() > 960 * 16 && skew.unsigned_abs() > 960) {
            self.filtered_skew = 0;
            skew.max(0)
        } else { 0 };
        self.stats.gap_frames += adjustment as u64;
        if discontinuity && skew < -96 { self.stats.overlap_frames += skew.unsigned_abs(); }
        let start = predicted + adjustment;
        self.next = Some(start + i64::from(count));
        start
    }
}

pub(crate) fn clock() -> windows::core::Result<i64> {
    use std::sync::OnceLock;
    static FREQUENCY: OnceLock<i64> = OnceLock::new();
    let mut count = 0;
    let mut frequency = FREQUENCY.get().copied().unwrap_or(0);
    // SAFETY: both parameters point to valid signed 64-bit outputs.
    unsafe {
        if frequency == 0 { QueryPerformanceFrequency(&mut frequency)?; let _ = FREQUENCY.set(frequency); }
        QueryPerformanceCounter(&mut count)?;
    }
    Ok((i128::from(count) * i128::from(TICKS) / i128::from(frequency)) as i64)
}

fn mix_packets(packets: &mut VecDeque<Packet>, at: i64, output: &mut [i16]) {
    let offset = |time: i64| (time - at) * i64::from(CHANNELS);
    while packets.front().is_some_and(|packet| offset(packet.start) + packet.samples.len() as i64 <= 0) {
        packets.pop_front();
    }
    for packet in packets.iter() {
        let at = offset(packet.start);
        if at >= output.len() as i64 { break; }
        let input_start = (-at).max(0) as usize;
        let output_start = at.max(0) as usize;
        if let Some(input) = packet.samples.get(input_start..) {
            for (out, value) in output[output_start..].iter_mut().zip(input) { *out = out.saturating_add(*value); }
        }
    }
}

impl Drop for AudioStream {
    fn drop(&mut self) {
        // SAFETY: the client was initialized and started on this worker.
        let _ = unsafe { self.client.Stop() };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jittered_device_timestamps_never_insert_or_overlay_samples() {
        let mut timeline = PacketTimeline::default();
        for (packet, offset) in [0, 2, -1, 3, -2].into_iter().enumerate() {
            let expected = 2000 + packet as i64 * 480;
            assert_eq!(timeline.place(480, Some(expected + offset), false), expected);
        }
        assert_eq!(timeline.place(480, Some(5000), true), 5000);
        assert_eq!(timeline.place(480, None, false), 5480);
        assert_eq!(timeline.stats.gap_frames, 600);
    }

    #[test]
    fn timestamps_preserve_silence_and_keep_stereo_channels_aligned() {
        let when = 48_000;
        let mut packets = VecDeque::from([Packet { start: when + 2, samples: vec![10, -10, 20, -20] }]);
        let mut output = [0; 12];
        mix_packets(&mut packets, when, &mut output);
        assert_eq!(output, [0, 0, 0, 0, 10, -10, 20, -20, 0, 0, 0, 0]);
        mix_packets(&mut packets, when + 6, &mut [0; 4]);
        assert!(packets.is_empty());
    }
}
