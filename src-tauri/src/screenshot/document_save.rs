//! Save a tiled document using one decoded tile, two source rows and eight output rows.
use std::{cell::RefCell,fs::{File,OpenOptions},io::{BufWriter,Write},path::{Path,PathBuf},sync::Arc};
use image::{GenericImageView,Rgba,RgbaImage};
use super::document_store::Info;

struct Rows {info:Info,tile:Option<(usize,RgbaImage)>,rows:Vec<(u32,Arc<Vec<u8>>)>}
impl Rows {
    fn row(&mut self,y:u32)->Result<Arc<Vec<u8>>,String>{
        if let Some((_,row))=self.rows.iter().find(|(at,_)|*at==y){return Ok(row.clone());}
        let (index,tile)=self.info.tiles.iter().enumerate().find(|(_,tile)|u64::from(y)>=tile.y&&u64::from(y)<tile.y+u64::from(tile.height)).ok_or("长图缺少像素行")?;
        if !self.tile.as_ref().is_some_and(|(at,_)|*at==index){
            self.tile=Some((index,image::open(&tile.path).map_err(|e|e.to_string())?.into_rgba8()));
        }
        let image=&self.tile.as_ref().ok_or("长图分块不可用")?.1;
        let source_y=tile.source_y+(u64::from(y)-tile.y) as u32;
        if image.width()!=self.info.width||source_y>=image.height(){return Err("长图分块尺寸不一致".into());}
        let stride=self.info.width as usize*4;let begin=source_y as usize*stride;
        let row=Arc::new(image.as_raw()[begin..begin+stride].to_vec());
        if self.rows.len()==2{self.rows.remove(0);}self.rows.push((y,row.clone()));Ok(row)
    }
}
struct Band {source:Rows,top:u32,pixels:Vec<u8>,error:Option<String>}
struct Raster {width:u32,height:u32,source_height:u32,band:RefCell<Band>}
impl Raster {
    fn new(info:&Info,width:u32,height:u32)->Result<Self,String>{
        if width==0||height==0||info.width==0||info.height==0{return Err("图片尺寸必须大于零".into());}
        let source_height=u32::try_from(info.height).map_err(|_|"原图高度超出格式范围")?;
        let length=(width as usize).checked_mul(8*4).ok_or("图片宽度超出可用内存范围")?;
        let mut pixels=Vec::new();pixels.try_reserve_exact(length).map_err(|e|e.to_string())?;pixels.resize(length,0);
        Ok(Self{width,height,source_height,band:RefCell::new(Band{source:Rows{info:info.clone(),tile:None,rows:Vec::new()},top:u32::MAX,pixels,error:None})})
    }
    fn fill(&self,band:&mut Band,top:u32)->Result<(),String>{
        let source_width=band.source.info.width;
        for row in 0..8.min(self.height-top){
            if self.width==source_width&&self.height==self.source_height{
                let pixels=band.source.row(top+row)?;let begin=row as usize*self.width as usize*4;
                band.pixels[begin..begin+pixels.len()].copy_from_slice(&pixels);continue;
            }
            let source_y=((f64::from(top+row)+0.5)*f64::from(self.source_height)/f64::from(self.height)-0.5).clamp(0.0,f64::from(self.source_height-1));
            let y0=source_y.floor() as u32;let fy=source_y-f64::from(y0);
            let a=band.source.row(y0)?;let b=band.source.row((y0+1).min(self.source_height-1))?;
            for x in 0..self.width{
                let source_x=((f64::from(x)+0.5)*f64::from(source_width)/f64::from(self.width)-0.5).clamp(0.0,f64::from(source_width-1));
                let x0=source_x.floor() as usize;let x1=(x0+1).min(source_width as usize-1);let fx=source_x-x0 as f64;
                let index=(row as usize*self.width as usize+x as usize)*4;
                for channel in 0..4{
                    let first=f64::from(a[x0*4+channel])*(1.0-fx)+f64::from(a[x1*4+channel])*fx;
                    let second=f64::from(b[x0*4+channel])*(1.0-fx)+f64::from(b[x1*4+channel])*fx;
                    band.pixels[index+channel]=(first*(1.0-fy)+second*fy).round() as u8;
                }
            }
        }
        band.top=top;Ok(())
    }
    fn png(&self,file:File)->Result<(),String>{
        let mut encoder=png::Encoder::new(BufWriter::new(file),self.width,self.height);
        encoder.set_color(png::ColorType::Rgba);encoder.set_depth(png::BitDepth::Eight);
        let mut writer=encoder.write_header().map_err(|e|e.to_string())?.into_stream_writer().map_err(|e|e.to_string())?;
        let mut band=self.band.borrow_mut();
        for top in (0..self.height).step_by(8){self.fill(&mut band,top)?;let count=8.min(self.height-top) as usize*self.width as usize*4;writer.write_all(&band.pixels[..count]).map_err(|e|e.to_string())?;}
        writer.finish().map_err(|e|e.to_string())
    }
    fn jpeg(&self,file:File,quality:u8)->Result<(),String>{
        let mut writer=BufWriter::new(file);
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut writer,quality).encode_image(self).map_err(|e|e.to_string())?;
        if let Some(error)=self.band.borrow_mut().error.take(){return Err(error);}
        writer.flush().map_err(|e|e.to_string())
    }
}
impl GenericImageView for Raster {
    type Pixel=Rgba<u8>;
    fn dimensions(&self)->(u32,u32){(self.width,self.height)}
    fn get_pixel(&self,x:u32,y:u32)->Self::Pixel{
        let mut band=self.band.borrow_mut();let top=y/8*8;
        if band.top!=top{if let Err(error)=self.fill(&mut band,top){band.error=Some(error);band.top=top;}}
        if band.error.is_some(){return Rgba([255;4]);}
        let i=((y-top) as usize*self.width as usize+x as usize)*4;let alpha=u16::from(band.pixels[i+3]);
        // JPEG has no alpha channel; composite transparent pixels on white.
        let mut pixel=[255;4];
        for (channel,value) in pixel.iter_mut().take(3).enumerate(){*value=((u16::from(band.pixels[i+channel])*alpha+255*(255-alpha)+127)/255) as u8;}
        Rgba(pixel)
    }
}
struct Temporary(PathBuf);
impl Drop for Temporary{fn drop(&mut self){let _=std::fs::remove_file(&self.0);}}
pub(super) fn save(info:&Info,target:&Path,width:Option<u32>,height:Option<u32>,quality:Option<u8>)->Result<(),String>{
    if !target.is_absolute(){return Err("请选择完整的保存路径".into());}
    let extension=target.extension().and_then(|value|value.to_str()).unwrap_or("").to_ascii_lowercase();
    if !matches!(extension.as_str(),"png"|"jpg"|"jpeg"){return Err("只支持 PNG 或 JPG 格式".into());}
    let width=width.unwrap_or(info.width);let height=height.unwrap_or(u32::try_from(info.height).map_err(|_|"原图高度超出格式范围")?);
    if extension!="png"&&(width>65535||height>65535){return Err("JPEG 的宽高不能超过 65535 像素，请选择 PNG 或缩小尺寸".into());}
    let image=Raster::new(info,width,height)?;
    let parent=target.parent().ok_or("保存目录无效")?;std::fs::create_dir_all(parent).map_err(|e|e.to_string())?;
    let temporary_path=parent.join(format!(".fly-island-save-{}.tmp",getrandom::u64().map_err(|e|e.to_string())?));
    let file=OpenOptions::new().write(true).create_new(true).open(&temporary_path).map_err(|e|e.to_string())?;let temporary=Temporary(temporary_path);
    if extension=="png"{image.png(file)?;}else{image.jpeg(file,quality.unwrap_or(90).clamp(1,100))?;}
    std::fs::rename(&temporary.0,target).map_err(|e|e.to_string())
}

#[cfg(test)]
#[path="document_save_tests.rs"]
mod tests;
