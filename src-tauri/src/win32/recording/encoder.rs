//! Media Foundation: stream H.264/HEVC and optional AAC to disk.
use std::{path::Path, ptr};
use windows::{
    core::{Interface, Result, PCWSTR, GUID},
    Win32::{
        Foundation::E_FAIL,
        Graphics::Direct3D11::{ID3D11Device, ID3D11Texture2D},
        Media::MediaFoundation::*,
        System::{Com::CoTaskMemFree, Variant::{VARIANT, VT_UI4}},
    },
};

use super::{audio::{CHANNELS, SAMPLE_RATE}, wide};
use crate::screenshot::recording::{options::Quality, Codec, Geometry};

pub(crate) const AUDIO_BITRATE: u32 = 192_000;

#[derive(Clone, Copy)]
pub(crate) struct Encoding {
    pub(crate) codec: Codec,
    pub(crate) fps: u32,
    pub(crate) bitrate: u32,
    pub(crate) quality: Quality,
    pub(crate) audio: bool,
}

pub(crate) struct MediaFoundation;

impl MediaFoundation {
    pub(crate) fn start() -> Result<Self> {
        // SAFETY: every successful startup has a paired shutdown outside the MF worker pool.
        unsafe { MFStartup(MF_VERSION, MFSTARTUP_FULL) }?;
        Ok(Self)
    }
}

impl Drop for MediaFoundation {
    fn drop(&mut self) {
        // SAFETY: this guard represents one successfully initialized MF instance.
        let _ = unsafe { MFShutdown() };
    }
}

fn error() -> windows::core::Error { E_FAIL.into() }

pub(crate) fn hevc_available() -> Result<bool> {
    let _com = crate::win32::com::ComApartment::multithreaded()?;
    let _foundation = MediaFoundation::start()?;
    let input = MFT_REGISTER_TYPE_INFO { guidMajorType: MFMediaType_Video, guidSubtype: MFVideoFormat_NV12 };
    let output = MFT_REGISTER_TYPE_INFO { guidMajorType: MFMediaType_Video, guidSubtype: MFVideoFormat_HEVC };
    let mut activations = ptr::null_mut();
    let mut count = 0;
    // SAFETY: enumeration returns count task-allocated COM entries; release all before freeing.
    unsafe {
        MFTEnumEx(MFT_CATEGORY_VIDEO_ENCODER, MFT_ENUM_FLAG_HARDWARE | MFT_ENUM_FLAG_SORTANDFILTER,
            Some(&input), Some(&output), &mut activations, &mut count)?;
        if !activations.is_null() {
            for index in 0..count as usize { ptr::drop_in_place(activations.add(index)); }
            CoTaskMemFree(Some(activations.cast()));
        }
    }
    Ok(count != 0)
}

pub(crate) struct Encoder {
    writer: IMFSinkWriter,
    sink: Option<IMFMediaSink>,
    video_index: u32,
    audio_index: u32,
    pub(crate) profile: u32,
    pub(crate) quality_mode: bool,
}

impl Encoder {
    pub(crate) fn start(path: &Path, device: &ID3D11Device, g: Geometry, settings: Encoding) -> Result<Self> {
        let preferred = settings.codec == Codec::H264 && settings.quality.preferred_high_profile();
        match Self::start_with_profile(path, device, g, settings, preferred) {
            Err(_) if preferred => {
                // The session owns this newly created temporary path, including a failed partial.
                let _ = std::fs::remove_file(path);
                Self::start_with_profile(path, device, g, settings, false)
            }
            result => result,
        }
    }

    fn start_with_profile(path: &Path, device: &ID3D11Device, g: Geometry, settings: Encoding, high: bool) -> Result<Self> {
        let Encoding { codec, fps, bitrate, quality, audio } = settings;
        let file = wide(path);
        let input_video = video_type(&MFVideoFormat_NV12, g, fps)?;
        let format = if codec == Codec::H265 { MFVideoFormat_HEVC } else { MFVideoFormat_H264 };
        let output_video = video_type(&format, g, fps)?;
        let output_audio = audio.then(|| audio_type(true)).transpose()?;
        // SAFETY: all MF and D3D objects were initialized on the worker and remain alive.
        unsafe {
            output_video.SetUINT32(&MF_MT_AVG_BITRATE, bitrate)?;

            let mut attributes = None;
            MFCreateAttributes(&mut attributes, 3)?;
            let attributes = attributes.ok_or_else(error)?;
            attributes.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1)?;
            let mut token = 0;
            let mut manager = None;
            MFCreateDXGIDeviceManager(&mut token, &mut manager)?;
            let manager = manager.ok_or_else(error)?;
            manager.ResetDevice(device, token)?;
            attributes.SetUnknown(&MF_SINK_WRITER_D3D_MANAGER, &manager)?;
            let profile = match (codec, high) {
                (Codec::H265, _) => eAVEncH265VProfile_Main_420_8.0,
                (Codec::H264, true) => eAVEncH264VProfile_High.0,
                (Codec::H264, false) => eAVEncH264VProfile_Main.0,
            } as u32;
            output_video.SetUINT32(&MF_MT_MPEG2_PROFILE, profile)?;
            let file = MFCreateFile(MF_ACCESSMODE_READWRITE, MF_OPENMODE_FAIL_IF_EXIST, MF_FILEFLAGS_NONE, PCWSTR(file.as_ptr()))?;
            let fragmented = MFCreateFMPEG4MediaSink(&file, &output_video, output_audio.as_ref());
            let (writer, sink, video_index, audio_index) = match fragmented {
                Ok(sink) => {
                    let writer = MFCreateSinkWriterFromMediaSink(&sink, &attributes)?;
                    let first = sink.GetStreamSinkByIndex(0)?.GetMediaTypeHandler()?.GetMajorType()?;
                    let video_index = u32::from(first != MFMediaType_Video);
                    (writer, Some(sink), video_index, 1 - video_index)
                }
                Err(error) if codec == Codec::H265 && error.code() == MF_E_INVALIDMEDIATYPE => {
                    // Some Windows builds accept HEVC only in the regular MP4 sink.
                    attributes.SetGUID(&MF_TRANSCODE_CONTAINERTYPE, &MFTranscodeContainerType_MPEG4)?;
                    let writer = MFCreateSinkWriterFromURL(PCWSTR::null(), &file, &attributes)?;
                    let video_index = writer.AddStream(&output_video)?;
                    let audio_index = output_audio.as_ref().map_or(Ok(0), |audio| writer.AddStream(audio))?;
                    (writer, None, video_index, audio_index)
                }
                Err(error) => return Err(error),
            };
            writer.SetInputMediaType(video_index, &input_video, None)?;
            if audio { writer.SetInputMediaType(audio_index, &audio_type(false)?, None)?; }
            let quality_mode = prefer_quality(&writer, video_index, quality.quality_level());
            writer.BeginWriting()?;
            Ok(Self { writer, sink, video_index, audio_index, profile, quality_mode })
        }
    }

    pub(crate) fn video(&self, texture: &ID3D11Texture2D, time: i64, duration: i64) -> Result<()> {
        // SAFETY: texture stays alive through conversion to an MF-owned surface buffer.
        let buffer = unsafe { MFCreateDXGISurfaceBuffer(&ID3D11Texture2D::IID, texture, 0, false) }?;
        // SAFETY: this buffer describes the full NV12 surface and owns its texture reference.
        unsafe { buffer.SetCurrentLength(buffer.GetMaxLength()?) }?;
        self.write(self.video_index, &buffer, time, duration)
    }

    pub(crate) fn audio(&self, pcm: &[i16], time: i64, duration: i64) -> Result<()> {
        let len = std::mem::size_of_val(pcm);
        // SAFETY: the memory buffer owns len bytes; Lock grants exclusive writable memory.
        let buffer = unsafe {
            let buffer = MFCreateMemoryBuffer(len as u32)?;
            let mut data = ptr::null_mut();
            buffer.Lock(&mut data, None, None)?;
            ptr::copy_nonoverlapping(pcm.as_ptr().cast::<u8>(), data, len);
            buffer.Unlock()?;
            buffer.SetCurrentLength(len as u32)?;
            buffer
        };
        self.write(self.audio_index, &buffer, time, duration)
    }

    fn write(&self, index: u32, buffer: &IMFMediaBuffer, time: i64, duration: i64) -> Result<()> {
        // SAFETY: index and buffer belong to a configured sink stream; the sample owns its references.
        unsafe {
            let sample = MFCreateSample()?;
            sample.AddBuffer(buffer)?;
            sample.SetSampleTime(time)?;
            sample.SetSampleDuration(duration)?;
            self.writer.WriteSample(index, &sample)
        }
    }

    pub(crate) fn finish(self) -> Result<()> {
        // SAFETY: Finalize drains the streams; the sink is shut down only after this attempt.
        unsafe { self.writer.Finalize() }
    }
}

impl Drop for Encoder {
    fn drop(&mut self) {
        // SAFETY: the initialized sink is owned by this encoder and cannot be reused after shutdown.
        if let Some(sink) = &self.sink { let _ = unsafe { sink.Shutdown() }; }
    }
}

fn prefer_quality(writer: &IMFSinkWriter, stream: u32, quality: u32) -> bool {
    let mut raw = ptr::null_mut();
    // SAFETY: the writer supplies an owned ICodecAPI pointer for this stream on success.
    unsafe {
        if writer.GetServiceForStream(stream, &GUID::zeroed(), &ICodecAPI::IID, &mut raw).is_err() || raw.is_null() {
            return false;
        }
        let api = ICodecAPI::from_raw(raw);
        let val = |number| {
            let mut value = VARIANT::default();
            let inner = &mut *value.Anonymous.Anonymous;
            inner.vt = VT_UI4;
            inner.Anonymous.ulVal = number;
            value
        };
        api.SetValue(&CODECAPI_AVEncCommonQuality, &val(quality)).is_ok()
            && api.SetValue(&CODECAPI_AVEncCommonRateControlMode,
                &val(eAVEncCommonRateControlMode_Quality.0 as u32)).is_ok()
    }
}

fn video_type(format: &windows::core::GUID, g: Geometry, fps: u32) -> Result<IMFMediaType> {
    // SAFETY: attribute names and values match the documented media-type property types.
    unsafe {
        let kind = MFCreateMediaType()?;
        kind.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
        kind.SetGUID(&MF_MT_SUBTYPE, format)?;
        kind.SetUINT64(&MF_MT_FRAME_SIZE, (u64::from(g.output_width) << 32) | u64::from(g.output_height))?;
        kind.SetUINT64(&MF_MT_FRAME_RATE, (u64::from(fps) << 32) | 1)?;
        kind.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, (1u64 << 32) | 1)?;
        kind.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
        if *format == MFVideoFormat_NV12 {
            kind.SetUINT32(&MF_MT_DEFAULT_STRIDE, g.output_width)?;
            kind.SetUINT32(&MF_MT_ALL_SAMPLES_INDEPENDENT, 1)?;
        }
        Ok(kind)
    }
}

fn audio_type(compressed: bool) -> Result<IMFMediaType> {
    // SAFETY: attribute names and values match the documented AAC and PCM format fields.
    unsafe {
        let kind = MFCreateMediaType()?;
        kind.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
        kind.SetGUID(&MF_MT_SUBTYPE, if compressed { &MFAudioFormat_AAC } else { &MFAudioFormat_PCM })?;
        kind.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, CHANNELS)?;
        kind.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, SAMPLE_RATE)?;
        kind.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16)?;
        if compressed {
            kind.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, AUDIO_BITRATE / 8)?;
            kind.SetUINT32(&MF_MT_AAC_PAYLOAD_TYPE, 0)?;
        } else {
            kind.SetUINT32(&MF_MT_AUDIO_BLOCK_ALIGNMENT, CHANNELS * 2)?;
            kind.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, SAMPLE_RATE * CHANNELS * 2)?;
        }
        Ok(kind)
    }
}
