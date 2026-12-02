use std::{fs::File, io::Write, path::Path};
use super::document_store::{Document, Export, Info, Tile, path_string};

fn stream(path:&Path,width:u32,height:u32)->Result<png::StreamWriter<'static,File>,String>{
    let file=File::create(path).map_err(|e|e.to_string())?;
    let mut encoder=png::Encoder::new(file,width,height);
    encoder.set_color(png::ColorType::Rgba);encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header().map_err(|e|e.to_string())?.into_stream_writer().map_err(|e|e.to_string())
}

/// Encode one strip at a time. PNG's format dimensions are checked without truncating captured data.
pub(super) fn original_png(document:&Document)->Result<std::path::PathBuf,String>{
    let info=document.info();let height=u32::try_from(info.height).map_err(|_|"图片超出 PNG 格式范围，已采集的分块仍保留")?;
    let path=document.root.join("original.png");let mut writer=stream(&path,info.width,height)?;
    let mut written=0_u64;
    for tile in info.tiles {
        if tile.y!=written{return Err("长图分块位置不连续，已保留原始分块".into())}
        let image=image::open(&tile.path).map_err(|e|e.to_string())?.into_rgba8();
        let row_size=info.width as usize*4;
        let start=tile.source_y as usize*row_size;let end=start+tile.height as usize*row_size;
        let rows=image.as_raw().get(start..end).ok_or("图片分块尺寸不一致")?;
        writer.write_all(rows).map_err(|e|e.to_string())?;written+=u64::from(tile.height);
    }
    if written!=u64::from(height){return Err("长图数据尚未完成".into())}
    writer.finish().map_err(|e|e.to_string())?;Ok(path)
}

pub(super) fn begin(document:&mut Document,width:u32,height:u32)->Result<(),String>{
    if document.live||width==0||height==0||width>document.width||u64::from(height)>document.info().height{return Err("导出尺寸无效".into())}
    let path=document.root.join(format!("edited-{}.png",document.revision));
    let writer=stream(&path,width,height)?;
    document.export=Some(Export{writer,width,height,rows:0,tiles:Vec::new(),path});Ok(())
}

pub(super) fn append(document:&mut Document,bytes:&[u8])->Result<(),String>{
    let export=document.export.as_mut().ok_or("请先开始导出")?;
    let image=image::load_from_memory(bytes).map_err(|e|e.to_string())?.into_rgba8();
    if image.width()!=export.width||image.height()==0||export.rows.checked_add(image.height()).is_none_or(|rows|rows>export.height){return Err("导出分块尺寸不一致".into())}
    let path=document.root.join(format!("edited-{}-{}.png",document.revision,export.rows));
    std::fs::write(&path,bytes).map_err(|e|e.to_string())?;
    export.writer.write_all(image.as_raw()).map_err(|e|e.to_string())?;
    export.tiles.push(Tile{id:u64::from(export.rows),path:path_string(&path),y:u64::from(export.rows),source_y:0,height:image.height(),source_height:image.height()});
    export.rows+=image.height();Ok(())
}

pub(super) fn finish(document:&mut Document)->Result<Info,String>{
    let export=document.export.take().ok_or("尚未开始导出")?;
    if export.rows!=export.height{return Err("导出尚未完成，原图仍保留".into())}
    export.writer.finish().map_err(|e|e.to_string())?;
    let info=Info{width:export.width,height:u64::from(export.height),tiles:export.tiles};
    document.exported=Some((info.clone(),export.path));document.revision+=1;Ok(info)
}

#[cfg(test)]
mod tests {
    #[test]
    fn streaming_png_preserves_rows_without_one_large_bitmap(){
        let root=std::env::temp_dir().join(format!("fly-stream-{}.png",getrandom::u64().unwrap()));
        let mut stream=super::stream(&root,2,50000).unwrap();
        let row=[21,45,89,255,111,145,189,255];
        for _ in 0..50000{std::io::Write::write_all(&mut stream,&row).unwrap()}
        stream.finish().unwrap();
        let image=image::open(&root).unwrap().into_rgba8();assert_eq!(image.dimensions(),(2,50000));
        assert_eq!(image.get_pixel(0,49999).0,[21,45,89,255]);std::fs::remove_file(root).unwrap();
    }
}
