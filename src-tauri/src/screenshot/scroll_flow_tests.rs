use super::*;
use image::Rgba;

const WIDTH: u32 = 160;
const HEIGHT: u32 = 180;

fn page(offset: u32, height: u32, fixed: bool) -> RgbaImage {
    RgbaImage::from_fn(WIDTH, height, |x, y| {
        if fixed {
            if y < 18 { return Rgba([25, 125, 45, 255]); }
            if y >= height - 16 { return Rgba([70, 130, 40, 255]); }
            if !(24..WIDTH - 24).contains(&x) {
                return if (28..34).contains(&y) || (28..34).contains(&(height - y)) {
                    Rgba([20, 45, 85, 255])
                } else { Rgba([228, 240, 247, 255]) };
            }
        }
        let row = offset + y;
        let color = (x * 19 + row * 47 + (x / 5) * (row / 7) * 31) as u8;
        Rgba([color, color.wrapping_add(71), color.wrapping_add(153), 255])
    })
}

fn assert_exact(offsets: &[(u32, i32)], fixed: bool) {
    let (start, _) = offsets[0];
    let mut previous = page(start, HEIGHT, fixed);
    let mut doc = store::tests::fixture_for(&previous);
    for &(offset, hint) in &offsets[1..] {
        sample(&mut doc, &mut previous, Ok(page(offset, HEIGHT, fixed)), hint, WIDTH / 2).unwrap();
        assert_eq!(doc.position, i64::from(offset) - i64::from(start), "viewport at {offset}");
    }
    doc.finish_static().unwrap();
    let lowest = offsets.iter().map(|&(offset, _)| offset).min().unwrap();
    let highest = offsets.iter().map(|&(offset, _)| offset).max().unwrap();
    let expected = page(lowest, HEIGHT + highest - lowest, fixed);
    let path = super::super::document_export::original_png(&doc).unwrap();
    let result = image::open(path).unwrap().into_rgba8();
    assert_eq!(result.dimensions(), expected.dimensions());
    for (row, (actual, expected)) in result.rows().zip(expected.rows()).enumerate() {
        assert!(actual.eq(expected), "pixel mismatch in row {row} for {offsets:?}");
    }
}

#[test]
fn screenshot_first_up_then_down_is_pixel_exact() {
    assert_exact(&[(180, 0), (137, 1), (98, -1), (149, 1), (207, 1)], false);
}

#[test]
fn screenshot_only_up_is_pixel_exact() {
    assert_exact(&[(180, 0), (143, -1), (111, 0), (60, -1), (20, -1)], false);
}

#[test]
fn screenshot_alternating_directions_are_pixel_exact_with_fixed_bars() {
    assert_exact(&[(180, 0), (137, -1), (184, 1), (131, 0), (192, 1), (125, -1), (166, 0)], true);
}

#[test]
fn screenshot_recovers_from_a_failed_frame_without_losing_the_upward_baseline() {
    let mut previous = page(120, HEIGHT, false);
    let mut doc = store::tests::fixture_for(&previous);
    assert!(!sample(&mut doc, &mut previous, Err("frame unavailable".into()), -1, WIDTH / 2).unwrap());
    assert_eq!(doc.position, 0);
    assert!(sample(&mut doc, &mut previous, Ok(page(75, HEIGHT, false)), -1, WIDTH / 2).unwrap());
    assert_eq!(doc.position, -45);
    assert!(doc.status.is_empty());
}
