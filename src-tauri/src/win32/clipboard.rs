//! Clipboard change notifications and compatibility with classic Windows bitmaps.

use std::{borrow::Cow, io::Cursor};

use arboard::ImageData;
use clipboard_win::{formats::{CF_DIB, CF_DIBV5}, raw};
use image::{codecs::bmp::BmpDecoder, DynamicImage, ImageDecoder};

use windows::{
    core::Result,
    Win32::{
        Foundation::HWND,
        System::DataExchange::{AddClipboardFormatListener, RemoveClipboardFormatListener},
    },
};

/// Sends `WM_CLIPBOARDUPDATE` to `window` whenever the clipboard changes.
pub(crate) fn add_format_listener(window: HWND) -> Result<()> {
    // SAFETY: takes the HWND by value and fails for invalid windows.
    unsafe { AddClipboardFormatListener(window) }
}

pub(crate) fn remove_format_listener(window: HWND) -> Result<()> {
    // SAFETY: takes the HWND by value; fails harmlessly if not registered.
    unsafe { RemoveClipboardFormatListener(window) }
}

const MAX_BITMAP_BYTES: u64 = 128 * 1024 * 1024;

/// Some screenshot tools put a classic CF_DIB bitmap on the clipboard; arboard only reads
/// PNG and CF_DIBV5 on Windows. Try DIB also when a producer exposes a broken PNG flavor.
pub(crate) fn read_bitmap() -> Option<ImageData<'static>> {
    for format in [CF_DIBV5, CF_DIB] {
        let data = (|| {
            let _clipboard = clipboard_win::Clipboard::new_attempts(5).ok()?;
            let size = raw::size(format)?.get();
            if size as u64 > MAX_BITMAP_BYTES { return None; }
            let mut data = vec![0; size];
            let read = raw::get(format, &mut data).ok()?;
            data.truncate(read);
            Some(data)
        })();
        if let Some(image) = data.as_deref().and_then(decode_bitmap) {
            return Some(image);
        }
    }
    None
}

fn decode_bitmap(data: &[u8]) -> Option<ImageData<'static>> {
    let decoder = BmpDecoder::new_without_file_header(Cursor::new(data)).ok()?;
    let (width, height) = decoder.dimensions();
    if u64::from(width).checked_mul(u64::from(height))?.checked_mul(4)? > MAX_BITMAP_BYTES {
        return None;
    }
    let pixels = DynamicImage::from_decoder(decoder).ok()?.into_rgba8();
    Some(ImageData { width: width as usize, height: height as usize, bytes: Cow::Owned(pixels.into_raw()) })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{codecs::bmp::BmpEncoder, ExtendedColorType};

    #[test]
    fn screenshot_bitmap_without_file_header_is_read_as_rgba() {
        let mut bmp = Vec::new();
        BmpEncoder::new(&mut bmp).encode(&[164, 95, 55], 1, 1, ExtendedColorType::Rgb8).unwrap();
        let image = decode_bitmap(&bmp[14..]).unwrap();
        assert_eq!((image.width, image.height), (1, 1));
        assert_eq!(image.bytes.as_ref(), [164, 95, 55, 255]);
        assert!(decode_bitmap(&bmp[14..18]).is_none());
    }
}

