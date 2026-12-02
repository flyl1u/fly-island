//! Fast, bounded viewport encoding; capture must not wait for maximum PNG compression.
use image::{codecs::png::{CompressionType,FilterType,PngEncoder},ImageEncoder,RgbaImage};
use std::io::Write;
pub(super) fn save(frame:&RgbaImage,path:&std::path::Path)->Result<(),String>{
    let file=std::fs::File::create(path).map_err(|e|e.to_string())?;let mut writer=std::io::BufWriter::new(file);
    PngEncoder::new_with_quality(&mut writer,CompressionType::Fast,FilterType::Adaptive)
        .write_image(frame.as_raw(),frame.width(),frame.height(),image::ExtendedColorType::Rgba8).map_err(|e|e.to_string())?;
    writer.flush().map_err(|e|e.to_string())
}
