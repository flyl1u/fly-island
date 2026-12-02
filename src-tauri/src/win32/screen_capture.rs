//! One-shot RGBA desktop copy using the shared GDI fallback.
//! The caller conceals its overlay before reading the composed desktop.

pub(crate) fn opaque_rgba(bytes: &mut [u8]) {
    for pixel in bytes.as_chunks_mut::<4>().0 {
        pixel.swap(0, 2);
        // Desktop RGB is opaque; some GDI and duplication drivers leave alpha undefined.
        pixel[3] = 255;
    }
}

pub(crate) fn capture(region: (i32, i32, i32, i32)) -> Result<(u32, u32, Vec<u8>), String> {
    let width = region.2.checked_sub(region.0).filter(|n| *n > 0).ok_or("截图宽度无效")?;
    let height = region.3.checked_sub(region.1).filter(|n| *n > 0).ok_or("截图高度无效")?;
    (width as usize).checked_mul(height as usize).and_then(|n| n.checked_mul(4))
        .filter(|n| *n <= 256 * 1024 * 1024).ok_or("截图尺寸过大")?;
    let (width, height, mut pixels) = super::gdi_capture::capture_region(region)
        .map_err(|error| format!("无法读取当前桌面：{error}"))?;
    opaque_rgba(&mut pixels);
    Ok((width, height, pixels))
}

#[cfg(test)]
mod tests {
    #[test]
    fn desktop_pixels_with_undefined_alpha_remain_visible() {
        let mut pixels = [9, 24, 240, 0, 51, 100, 77, 17];
        super::opaque_rgba(&mut pixels);
        assert_eq!(pixels, [240, 24, 9, 255, 77, 100, 51, 255]);
    }

    #[test]
    fn invalid_dimensions_are_rejected_before_allocating() {
        assert!(super::capture((0, 0, 0, 1)).is_err());
        assert!(super::capture((0, 0, 32768, 32768)).is_err());
    }
}
