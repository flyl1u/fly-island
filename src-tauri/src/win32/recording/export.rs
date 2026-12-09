//! Read completed recordings on demand. GIF decoding buffers only the current frame.
use std::{fs::File, os::windows::ffi::OsStrExt, path::Path, ptr, slice};
use image::{codecs::gif::{GifEncoder, Repeat}, Delay, Frame, RgbaImage};
use windows::{
    core::{Interface, HSTRING, PCWSTR, GUID},
    Foundation::TimeSpan,
    Media::{
        Editing::{MediaClip, MediaComposition, MediaTrimmingPreference},
        MediaProperties::{MediaEncodingProfile, VideoEncodingQuality},
        Transcoding::{MediaTranscoder, TranscodeFailureReason},
    },
    Storage::StorageFile,
    Win32::Media::MediaFoundation::*,
    Win32::System::{Com::StructuredStorage::PROPVARIANT, Variant::VT_I8},
};
use crate::win32::com::WinRtApartment;

fn storage(path: &Path) -> windows::core::Result<StorageFile> {
    let path = HSTRING::from_wide(&path.as_os_str().encode_wide().collect::<Vec<_>>());
    StorageFile::GetFileFromPathAsync(&path)?.join()
}

pub(crate) fn trim(input: &Path, out: &Path, start: u64, end: u64) -> Result<(), String> {
    trim_windows(input, out, start, end).map_err(|error| format!("MP4 export failed: {error}"))
}

fn trim_windows(input: &Path, out: &Path, start: u64, end: u64) -> windows::core::Result<()> {
    let _apartment = WinRtApartment::multithreaded()?;
    let file = storage(input)?;
    let clip = MediaClip::CreateFromFileAsync(&file)?.join()?;
    let duration = clip.OriginalDuration()?.Duration;
    let start = (start * 10_000) as i64;
    let end = ((end * 10_000) as i64).min(duration);
    if start >= end { return Err(windows::Win32::Foundation::E_INVALIDARG.into()); }
    let target = storage(out)?;
    let original = clip.GetVideoEncodingProperties()?;
    let profile = MediaEncodingProfile::CreateMp4(VideoEncodingQuality::HD1080p)?;
    let video = profile.Video()?;
    video.SetWidth(original.Width()?)?;
    video.SetHeight(original.Height()?)?;
    let frame_rate = original.FrameRate()?;
    if frame_rate.Numerator()? != 0 && frame_rate.Denominator()? != 0 {
        video.FrameRate()?.SetNumerator(frame_rate.Numerator()?)?;
        video.FrameRate()?.SetDenominator(frame_rate.Denominator()?)?;
    }
    if original.Bitrate()? > 0 { video.SetBitrate(original.Bitrate()?)?; }
    let h264 = video.Subtype()?;
    video.SetSubtype(&original.Subtype()?)?;
    let audio = profile.Audio()?;
    audio.SetSampleRate(super::audio::SAMPLE_RATE)?;
    audio.SetChannelCount(super::audio::CHANNELS)?;
    audio.SetBitrate(super::encoder::AUDIO_BITRATE)?;
    if preferred_trim(&file, &target, &profile, start, end).is_ok() {
        let length = MediaClip::CreateFromFileAsync(&target).and_then(|task| task.join())
            .and_then(|clip| clip.OriginalDuration());
        if length.is_ok_and(|time| (time.Duration - (end - start)).abs() <= 500_000) { return Ok(()); }
    }
    clip.SetTrimTimeFromStart(TimeSpan { Duration: start })?;
    clip.SetTrimTimeFromEnd(TimeSpan { Duration: duration - end })?;
    let composition = MediaComposition::new()?;
    composition.Clips()?.Append(&clip)?;
    let render = || composition.RenderToFileWithProfileAsync(&target, MediaTrimmingPreference::Precise, &profile)?.join();
    let result = render();
    let result = if original.Subtype()? != h264 && !matches!(result, Ok(TranscodeFailureReason::None)) {
        video.SetSubtype(&h264)?;
        render()
    } else { result }?;
    if result == TranscodeFailureReason::None { Ok(()) } else {
        Err(windows::core::Error::new(windows::Win32::Foundation::E_FAIL, format!("Windows transcoder status {}", result.0)))
    }
}

fn preferred_trim(file: &StorageFile, target: &StorageFile, profile: &MediaEncodingProfile, start: i64, end: i64) -> windows::core::Result<()> {
    let transcoder = MediaTranscoder::new()?;
    transcoder.SetAlwaysReencode(false)?;
    transcoder.SetHardwareAccelerationEnabled(true)?;
    transcoder.SetTrimStartTime(TimeSpan { Duration: start })?;
    transcoder.SetTrimStopTime(TimeSpan { Duration: end })?;
    let prepared = transcoder.PrepareFileTranscodeAsync(file, target, profile)?.join()?;
    if !prepared.CanTranscode()? { return Err(windows::Win32::Foundation::E_FAIL.into()); }
    prepared.TranscodeAsync()?.join()
}

fn mf<T>(result: windows::core::Result<T>) -> Result<T, String> {
    result.map_err(|error| format!("Could not decode the recorded video: {error}"))
}

pub(crate) fn gif(input: &Path, out: File, start_ms: u64, end_ms: u64, width: u32, fps: u32) -> Result<(), String> {
    let _apartment = mf(WinRtApartment::multithreaded())?;
    let _foundation = mf(super::encoder::MediaFoundation::start())?;
    let path = super::wide(input);
    const VIDEO: u32 = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;
    let start = (start_ms * 10_000) as i64;
    let end = (end_ms * 10_000) as i64;
    // SAFETY: the reader and output pointers stay alive throughout. Only the selected video
    // stream is read, and all CPU pixel access is bounded by the media buffer's layout.
    unsafe {
        let mut attrs = None;
        mf(MFCreateAttributes(&mut attrs, 1))?;
        let attrs = attrs.ok_or("Cannot allocate video decoding attributes.")?;
        mf(attrs.SetUINT32(&MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING, 1))?;
        let reader = mf(MFCreateSourceReaderFromURL(PCWSTR(path.as_ptr()), &attrs))?;
        mf(reader.SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS.0 as u32, false))?;
        mf(reader.SetStreamSelection(VIDEO, true))?;
        let rgb = mf(MFCreateMediaType())?;
        mf(rgb.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video))?;
        mf(rgb.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_RGB32))?;
        mf(reader.SetCurrentMediaType(VIDEO, None, &rgb))?;
        let media_type = mf(reader.GetCurrentMediaType(VIDEO))?;
        let dimensions = mf(media_type.GetUINT64(&MF_MT_FRAME_SIZE))?;
        let (src_w, src_h) = ((dimensions >> 32) as u32, dimensions as u32);
        if src_w == 0 || src_h == 0 || src_w > 16384 || src_h > 16384 {
            return Err("The clip dimensions are unsupported.".into());
        }
        let width = width.min(src_w);
        let height = ((u64::from(src_h) * u64::from(width)) / u64::from(src_w)).clamp(1, 960) as u32;
        let width = width.min(((u64::from(src_w) * u64::from(height)) / u64::from(src_h)).max(1) as u32);
        if start > 0 {
            let mut position = PROPVARIANT::default();
            let value = &mut *position.Anonymous.Anonymous;
            value.vt = VT_I8;
            value.Anonymous.hVal = start;
            mf(reader.SetCurrentPosition(&GUID::zeroed(), &position))?;
        }
        let mut gif = GifEncoder::new(out);
        gif.set_repeat(Repeat::Infinite).map_err(|error| error.to_string())?;
        let mut next = start;
        let mut count = 0;
        let step = 10_000_000 / i64::from(fps);
        loop {
            let mut flags = 0;
            let mut time = 0;
            let mut sample = None;
            mf(reader.ReadSample(VIDEO, 0, None, Some(&mut flags), Some(&mut time), Some(&mut sample)))?;
            if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 || time >= end { break; }
            let Some(sample) = sample else { continue };
            if time < next { continue; }
            let buffer = mf(sample.GetBufferByIndex(0))?;
            let image = rgb_image(&buffer, &media_type, src_w, src_h)?;
            let image = image::imageops::resize(&image, width, height, image::imageops::FilterType::Triangle);
            gif.encode_frame(Frame::from_parts(image, 0, 0, Delay::from_numer_denom_ms(1000, fps)))
                .map_err(|error| error.to_string())?;
            count += 1;
            next = time + step;
        }
        if count == 0 { return Err("No video frames were found in the selected clip.".into()); }
    }
    Ok(())
}

fn rgb_image(buffer: &IMFMediaBuffer, media_type: &IMFMediaType, width: u32, height: u32) -> Result<RgbaImage, String> {
    let stride = width as usize * 4;
    let mut result = vec![0_u8; stride * height as usize];
    // SAFETY: Lock2D returns the first visible row and stride. The reader produced exactly
    // width by height pixels. For contiguous storage, verify the locked length before copying.
    unsafe {
        if let Ok(two_d) = buffer.cast::<IMF2DBuffer>() {
            let mut data = ptr::null_mut();
            let mut pitch = 0;
            mf(two_d.Lock2D(&mut data, &mut pitch))?;
            if pitch.unsigned_abs() < stride as u32 || data.is_null() {
                mf(two_d.Unlock2D())?;
                return Err("The decoded frame has an invalid pitch.".into());
            }
            for (row, pixels) in result.chunks_exact_mut(stride).enumerate() {
                pixels.copy_from_slice(slice::from_raw_parts(data.offset(row as isize * pitch as isize), stride));
            }
            mf(two_d.Unlock2D())?;
        } else {
            let mut data = ptr::null_mut();
            let mut used = 0;
            let pitch = media_type.GetUINT32(&MF_MT_DEFAULT_STRIDE).map_or(stride as i32, |n| n as i32);
            let step = pitch.unsigned_abs() as usize;
            mf(buffer.Lock(&mut data, None, Some(&mut used)))?;
            if step < stride || used as usize / step < height as usize || data.is_null() {
                mf(buffer.Unlock())?;
                return Err("The decoded frame is incomplete.".into());
            }
            for (row, pixels) in result.chunks_exact_mut(stride).enumerate() {
                let index = if pitch < 0 { height as usize - row - 1 } else { row };
                pixels.copy_from_slice(slice::from_raw_parts(data.add(index * step), stride));
            }
            mf(buffer.Unlock())?;
        }
    }
    for color in result.as_chunks_mut::<4>().0 { color.swap(0, 2); color[3] = 255; }
    RgbaImage::from_raw(width, height, result).ok_or("The decoded video frame is invalid.".into())
}
