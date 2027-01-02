//! Reassemble bounded overlapping bands so text crossing capture/export seams is recognized once.
use super::{document_store::Info, ocr_engine::Line};
pub(super) fn recognize_progress(info:&Info,dir:Option<&std::path::Path>,mut progress:impl FnMut(&[String],u64,u64))->Result<Vec<String>,String>{
    bands(info.height,|top,bottom|{
        let mut band=image::RgbaImage::new(info.width,(bottom-top) as u32);
        for tile in &info.tiles {
            let from=top.max(tile.y);let to=bottom.min(tile.y+u64::from(tile.height));if from>=to{continue;}
            let source=image::open(&tile.path).map_err(|e|e.to_string())?.into_rgba8();
            let crop=image::imageops::crop_imm(&source,0,tile.source_y+(from-tile.y) as u32,info.width,(to-from) as u32).to_image();
            image::imageops::replace(&mut band,&crop,0,(from-top) as i64);
        }
        Ok(band)
    },|band|recognize_band(band,dir),|lines,completed,total|{
        let text:Vec<_>=lines.iter().map(|line|line.text.clone()).collect();progress(&text,completed,total);
    }).map(|lines|lines.into_iter().map(|line|line.text).collect())
}

/// A pinned long PNG is already decoded once. Keep its OCR at original resolution
/// instead of stretching the whole document into the detector's 2048-pixel input.
pub(super) fn recognize_bitmap(image:&image::RgbaImage,dir:Option<&std::path::Path>)->Result<Vec<Line>,String>{
    bands(u64::from(image.height()),|top,bottom|Ok(image::imageops::crop_imm(image,0,top as u32,image.width(),(bottom-top) as u32).to_image()),
        |band|recognize_band(band,dir),|_,_,_|{})
}
fn recognize_band(band:&image::RgbaImage,dir:Option<&std::path::Path>)->Result<Vec<Line>,String>{
    use image::ImageEncoder;
    let mut bytes=Vec::new();image::codecs::png::PngEncoder::new_with_quality(&mut bytes,image::codecs::png::CompressionType::Fast,image::codecs::png::FilterType::Adaptive)
        .write_image(band.as_raw(),band.width(),band.height(),image::ExtendedColorType::Rgba8).map_err(|e|e.to_string())?;
    if let Some(dir)=dir{super::ocr_engine::recognize_lines(&bytes,dir)}
    else{super::ocr::recognize_lines(&bytes).map(|lines|lines.into_iter().map(|line|Line{text:line.text,x:line.x,y:line.y,width:line.width,height:line.height,char_xs:line.char_xs}).collect())}
}
fn bands(height:u64,mut load:impl FnMut(u64,u64)->Result<image::RgbaImage,String>,mut recognize:impl FnMut(&image::RgbaImage)->Result<Vec<Line>,String>,mut progress:impl FnMut(&[Line],u64,u64))->Result<Vec<Line>,String>{
    let mut result=Vec::new();let mut start=0;
    while start<height{
        let end=(start+1024).min(height);let top=start.saturating_sub(128);let bottom=(end+128).min(height);
        for mut line in recognize(&load(top,bottom)?)?{
            let center=top+line.y.max(0) as u64+line.height.max(0) as u64/2;
            if center>=start&&center<end{line.y=i32::try_from(top+line.y.max(0) as u64).map_err(|_|"文字位置超出格式范围")?;result.push(line);}
        }
        start=end;progress(&result,start,height);
    }Ok(result)
}

#[cfg(test)]
mod tests{
    #[test]
    fn overlapping_bands_keep_original_coordinates_and_each_line_once(){
        let targets=[0i32,1018,1024,2047,2250];let mut completed=Vec::new();
        let lines=super::bands(2300,|top,bottom|Ok(image::RgbaImage::from_pixel(4,(bottom-top) as u32,image::Rgba([top as u8,(top>>8) as u8,0,255]))),|band|{
            let p=band.get_pixel(0,0);let top=i32::from(p[0])+i32::from(p[1])*256;
            Ok(targets.iter().filter(|&&y|y>=top&&y+10<top+band.height() as i32).map(|&y|super::Line{text:y.to_string(),x:12,y:y-top,width:80,height:10,char_xs:Vec::new()}).collect())
        },|_,done,_|completed.push(done)).unwrap();
        assert_eq!(lines.iter().map(|line|line.y).collect::<Vec<_>>(),targets);
        assert!(lines.iter().all(|line|line.x==12&&line.width==80&&line.height==10));
        assert_eq!(completed,[1024,2048,2300]);
    }
    #[test]
    #[ignore="Local long PNG and model resources; private images never enter the repository"]
    fn replay_local_pinned_article(){
        let path=std::env::var_os("FLY_PIN_OCR_IMAGE").expect("local PNG path");let dir=std::path::PathBuf::from(std::env::var_os("FLY_PIN_OCR_ENGINE").expect("local model directory"));
        let source=image::open(path).unwrap().into_rgba8();let started=std::time::Instant::now();
        let lines=super::recognize_bitmap(&source,Some(&dir)).unwrap();
        println!("pinned article OCR: {} lines, {:?}",lines.len(),started.elapsed());
        assert!(lines.len()>70,"whole-image squeezing previously returned only one character");
        assert!(lines.iter().any(|line|line.text.contains("天宫")));
        assert!(lines.iter().any(|line|line.y>4000&&line.text.contains("中国")));
        assert!(lines.iter().all(|line|line.y>=0&&(line.y as u32)<source.height()));
    }
}
