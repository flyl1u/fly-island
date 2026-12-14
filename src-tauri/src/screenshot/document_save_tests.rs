use super::*;
use super::super::document_store::Tile;
struct Fixture {root:PathBuf,info:Info,original:RgbaImage}
impl Fixture {
    fn new(width:u32,height:u32)->Self{
        let root=std::env::temp_dir().join(format!("fly-image-save-test-{}",getrandom::u64().unwrap()));std::fs::create_dir(&root).unwrap();
        let original=RgbaImage::from_fn(width,height,|x,y|Rgba([(x*17+y*13) as u8,(x*9+y*19) as u8,(x*71+y*43) as u8,255]));
        let mut tiles=Vec::new();let mut y=0;let mut id=0;
        while y<height{let count=(if height>1000{2048}else{7+id as u32%9}).min(height-y);let path=root.join(format!("capture-{id}.png"));
            let mut strip=RgbaImage::new(width,count+2);
            image::imageops::replace(&mut strip,&image::imageops::crop_imm(&original,0,y,width,count).to_image(),0,1);
            strip.save(&path).unwrap();tiles.push(Tile{id,path:path.to_string_lossy().into_owned(),y:u64::from(y),source_y:1,height:count,source_height:count+2});y+=count;id+=1;
        }
        Self{root,info:Info{width,height:u64::from(height),tiles},original}
    }
}
impl Drop for Fixture{fn drop(&mut self){std::fs::remove_dir_all(&self.root).unwrap();}}
#[test]
fn png_keeps_exact_pixels_across_irregular_tile_boundaries(){
    let fixture=Fixture::new(23,71);let target=fixture.root.join("saved.png");
    save(&fixture.info,&target,None,None,None).unwrap();
    assert_eq!(image::open(target).unwrap().into_rgba8(),fixture.original);
    assert_eq!(fixture.info.width,23);assert_eq!(fixture.info.height,71);
}
#[test]
fn resize_changes_only_the_saved_output_and_uses_eight_output_rows(){
    let fixture=Fixture::new(23,71);let target=fixture.root.join("scaled.png");
    save(&fixture.info,&target,Some(46),Some(142),None).unwrap();
    let resized=image::open(target).unwrap().into_rgba8();assert_eq!(resized.dimensions(),(46,142));
    assert_eq!(resized.get_pixel(0,0),fixture.original.get_pixel(0,0));
    let raster=Raster::new(&fixture.info,46,142).unwrap();for y in 0..142{raster.get_pixel(20,y);assert_eq!(raster.band.borrow().pixels.len(),46*8*4);assert!(raster.band.borrow().source.rows.len()<=MAX_CACHED_ROWS);assert!(raster.band.borrow().source.scaled_rows.len()<=MAX_CACHED_ROWS);}
    assert_eq!(fixture.info.height,71);
}
#[test]
fn jpeg_uses_requested_dimensions_encoding_and_quality(){
    let fixture=Fixture::new(65,67);let low=fixture.root.join("low.jpg");let high=fixture.root.join("high.jpg");
    save(&fixture.info,&low,Some(32),Some(34),Some(15)).unwrap();save(&fixture.info,&high,Some(32),Some(34),Some(95)).unwrap();
    assert_eq!(image::open(&high).unwrap().dimensions(),(32,34));
    assert_eq!(&std::fs::read(&high).unwrap()[..2],&[0xff,0xd8]);assert!(std::fs::metadata(high).unwrap().len()>std::fs::metadata(low).unwrap().len());
}
#[test]
fn long_png_has_no_browser_height_limit_and_errors_preserve_existing_file(){
    let fixture=Fixture::new(2,70000);let target=fixture.root.join("long.png");save(&fixture.info,&target,None,None,None).unwrap();assert_eq!(image::open(&target).unwrap().dimensions(),(2,70000));
    let wrong=fixture.root.join("preserved.jpg");std::fs::write(&wrong,b"original contents").unwrap();
    assert!(save(&fixture.info,&wrong,None,None,None).is_err());assert_eq!(std::fs::read(&wrong).unwrap(),b"original contents");
    assert!(save(&fixture.info,Path::new("relative.png"),None,None,None).is_err());
    let mut broken=fixture.info.clone();broken.tiles[0].path="missing-owned-tile.png".into();
    assert!(save(&broken,&wrong,Some(20),Some(20),None).is_err());assert_eq!(std::fs::read(&wrong).unwrap(),b"original contents");
}
