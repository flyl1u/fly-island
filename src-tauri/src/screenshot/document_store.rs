//! Long documents are strips on disk. No single bitmap grows with the capture length.
use std::{collections::HashMap, path::PathBuf, sync::{Arc, Mutex, OnceLock}};
use image::RgbaImage;
use tauri::{AppHandle, Manager};

#[derive(Clone, serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct Tile { pub id: u64, pub path: String, pub y: u64, pub source_y: u32, pub height: u32, pub source_height:u32 }
#[derive(Clone, serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct Info { pub width: u32, pub height: u64, pub tiles: Vec<Tile> }
#[derive(Clone)]
pub(super) struct Piece { pub path: PathBuf, pub y: i64, pub source_y: u32, pub height: u32, pub id: u64, pub source_height:u32 }
pub(super) struct Export {
    pub writer: png::StreamWriter<'static, std::fs::File>, pub width: u32, pub height: u32, pub rows: u32,
    pub tiles: Vec<Tile>, pub path: PathBuf,
}
pub(super) struct Document {
    pub id: String, pub root: PathBuf, pub base: PathBuf, pub width: u32, pub frame_height: u32,
    pub initial: PathBuf, pub pieces: Vec<Piece>, pub top: u32, pub bottom: u32,
    pub minimum: i64, pub maximum: i64, pub position: i64, pub next: u64,
    pub live: bool, pub status: String, pub revision: u64,
    pub export: Option<Export>, pub exported: Option<(Info, PathBuf)>, pub annotations: String, pub view: String,
    pub motion:Option<super::scroll_match::Motion>,pub background:Vec<image::Rgba<u8>>,pub static_finished:bool,pub static_split:Option<u32>,
}
impl Document {
    pub fn info(&self) -> Info {
        let mut tiles=Vec::new();
        if self.top>0 { tiles.push(Tile{id:0,path:path_string(&if self.motion.is_some(){self.root.join("edge-top.png")}else{self.initial.clone()}),y:0,source_y:0,height:self.top,source_height:self.frame_height}); }
        let mut pieces=self.pieces.clone(); pieces.sort_by_key(|piece|piece.y);
        for piece in pieces { tiles.push(Tile{id:piece.id,path:path_string(&piece.path),y:(piece.y-self.minimum) as u64+u64::from(self.top),source_y:piece.source_y,height:piece.height,source_height:piece.source_height}); }
        let height=(self.maximum-self.minimum) as u64+u64::from(self.top+self.bottom);
        if self.bottom>0 { tiles.push(Tile{id:u64::MAX,path:path_string(&if self.motion.is_some(){self.root.join("edge-bottom.png")}else{self.initial.clone()}),y:height-u64::from(self.bottom),source_y:self.frame_height-self.bottom,height:self.bottom,source_height:self.frame_height}); }
        Info{width:self.width,height,tiles}
    }
    #[cfg(test)]
    pub fn establish_bands(&mut self, top:u32,bottom:u32) {
        self.top=top;self.bottom=bottom; self.maximum=i64::from(self.frame_height-top-bottom);
        self.pieces[0].source_y=top;self.pieces[0].height=self.frame_height-top-bottom;
    }
    pub fn observe_motion(&mut self,previous:&RgbaImage,current:&RgbaImage,anchor:u32,shift:i32){
        if let Some(area)=super::scroll_match::moving_area(previous,current,anchor,shift){
            if let Some(existing)=self.motion.as_mut(){existing.left=existing.left.min(area.left);existing.right=existing.right.max(area.right);}
            else{self.background=super::scroll_static::backgrounds(previous,area);self.motion=Some(area);}
        }
    }
    pub fn finish_static(&mut self)->Result<(),String>{
        let Some(area)=self.motion else{return Ok(())};if self.static_finished{return Ok(())}
        let top=image::open(self.root.join("edge-top.png")).map_err(|e|e.to_string())?.into_rgba8();
        let bottom=image::open(self.root.join("edge-bottom.png")).map_err(|e|e.to_string())?.into_rgba8();
        let split=super::scroll_static::split(&top,area,&self.background);self.static_split=Some(split);
        let height=self.info().height;let layout=super::scroll_static::Layout{area,top:&top,bottom:&bottom,background:&self.background,height,split};
        for piece in &self.pieces{
            let mut strip=image::open(&piece.path).map_err(|e|e.to_string())?.into_rgba8();
            super::scroll_static::paint(&mut strip,piece.source_y,piece.height,(piece.y-self.minimum) as u64+u64::from(self.top),&layout);
            super::document_pixels::save(&strip,&piece.path)?;
            write_thumbnail(&strip,&self.root.join(format!("preview-{}.png",piece.id)))?;
        }
        self.static_finished=true;Ok(())
    }
    pub fn append(&mut self, frame:&RgbaImage, shift:i32)->Result<bool,String> {
        let position=self.position.checked_add(i64::from(shift)).ok_or("页面位置超出格式范围")?;
        let body=i64::from(self.frame_height-self.top-self.bottom);
        let end=position.checked_add(body).ok_or("图片长度超出格式范围")?;
        if shift.unsigned_abs()>=body as u32{return Err("页面滚动超过可对齐范围，请回滚一点后继续".into())}
        let down=end>self.maximum;let up=position<self.minimum;
        if !down&&!up{self.position=position;return Ok(false)}
        // Replace the overlap tail/head so sticky bars occur only once.
        let stored=if down{self.maximum-body}else{self.minimum};
        let (top,bottom)=self.motion.map_or((0,body),|area|(i64::from(area.top.saturating_sub(self.top)),i64::from(area.bottom.saturating_sub(self.top))));
        let low=(position+top).max(stored+top);let high=(position+bottom).min(stored+bottom);
        if high<=low{return Err("页面重叠不足，请回滚一点后继续".into())}
        let seam=super::scroll_static::seam(frame,self.motion,position,self.top,low,high);
        let (start,source_y,height)=if down{(seam,(seam-position) as u32+self.top,(end-seam) as u32)}
            else{(position,self.top,(seam-position) as u32)};
        let id=self.next;self.next+=1;
        let path=self.root.join(format!("capture-{id}.png"));
        let strip=image::imageops::crop_imm(frame,0,source_y,self.width,height).to_image();
        super::document_pixels::save(&strip,&path)?;
        let mut preview=strip;
        if let Some(area)=self.motion{super::scroll_static::blank_sides(&mut preview,area,&self.background);}
        write_thumbnail(&preview,&self.root.join(format!("preview-{id}.png")))?;
        let mut removed=Vec::new();
        self.pieces.retain_mut(|piece|{
            let end=piece.y+i64::from(piece.height);
            if (down&&piece.y>=seam)||(up&&end<=seam){removed.push((piece.path.clone(),piece.id));return false}
            if down{piece.height=piece.height.min((seam-piece.y).max(0) as u32);}
            else if piece.y<seam{let trim=(seam-piece.y) as u32;piece.source_y+=trim;piece.height-=trim;piece.y=seam;}
            true
        });
        // An in-flight preview may still reference the previous revision. Keep its
        // tiny thumbnail until this session is dropped; full-size strips are freed.
        for (old,_) in removed{if old!=self.initial{let _=std::fs::remove_file(old);}}
        // A previous overlap tail can shrink to a few rows. Persist only those rows:
        // otherwise editing a viewport would repeatedly decode many half-screen PNGs.
        for piece in &mut self.pieces{if piece.height<piece.source_height/2{
            let source=image::open(&piece.path).map_err(|e|e.to_string())?.into_rgba8();
            let compact=image::imageops::crop_imm(&source,0,piece.source_y,self.width,piece.height).to_image();
            let compact_id=self.next;self.next+=1;let compact_path=self.root.join(format!("capture-{compact_id}.png"));
            super::document_pixels::save(&compact,&compact_path)?;
            let mut preview=compact;if let Some(area)=self.motion{super::scroll_static::blank_sides(&mut preview,area,&self.background);}
            write_thumbnail(&preview,&self.root.join(format!("preview-{compact_id}.png")))?;
            if piece.path!=self.initial{let _=std::fs::remove_file(&piece.path);}
            piece.path=compact_path;piece.id=compact_id;piece.source_y=0;piece.source_height=piece.height;
        }}
        if up{super::document_pixels::save(frame,&self.root.join("edge-top.png"))?;}
        if down{super::document_pixels::save(frame,&self.root.join("edge-bottom.png"))?;}
        self.pieces.push(Piece{path,y:start,source_y:0,height,id,source_height:height});
        self.position=position;self.minimum=self.minimum.min(position);self.maximum=self.maximum.max(end);self.revision+=1;
        Ok(true)
    }
}
impl Drop for Document {
    fn drop(&mut self) {
        self.export.take();
        // Only this generated, canonical child of the application's cache can be removed.
        if self.root.file_name().and_then(|name|name.to_str())==Some(self.id.as_str())
            && self.root.canonicalize().ok().and_then(|path|path.parent().map(|path|path.to_path_buf()))==self.base.canonicalize().ok() {
            let _=std::fs::remove_dir_all(&self.root);
        }
    }
}
pub(super) type Shared = Arc<Mutex<Document>>;
static STORE:OnceLock<Mutex<HashMap<String,Shared>>>=OnceLock::new();
fn store()->&'static Mutex<HashMap<String,Shared>>{STORE.get_or_init(||Mutex::new(HashMap::new()))}
pub(super) fn path_string(path:&std::path::Path)->String{path.to_string_lossy().replace('\\',"/")}
/// Wide enough to keep the 140 CSS px live preview sharp up to 300% DPI without upscaling.
const PREVIEW_MAX_WIDTH: u32 = 480;

fn write_thumbnail(frame:&RgbaImage,path:&std::path::Path)->Result<(),String>{
    if frame.width() <= PREVIEW_MAX_WIDTH {
        return super::document_pixels::save(frame, path);
    }
    let height=(u64::from(frame.height())*u64::from(PREVIEW_MAX_WIDTH)/u64::from(frame.width())).max(1) as u32;
    let resized = image::imageops::resize(frame, PREVIEW_MAX_WIDTH, height, image::imageops::FilterType::Lanczos3);
    super::document_pixels::save(&resized, path)
}
pub(super) fn get(id:&str)->Result<Shared,String>{store().lock().map_err(|e|e.to_string())?.get(id).cloned().ok_or_else(||"长截图已关闭".into())}
pub(super) fn from_window(window:&tauri::WebviewWindow)->Result<Shared,String>{
    if window.label()=="screenshot"{return get(&super::scroll_capture::active_id()?)}
    let id=window.label().strip_prefix("screenshot-document-").ok_or("无效的长截图窗口")?;
    get(id)
}
pub(super) fn remove(id:&str){let _=store().lock().map(|mut entries|entries.remove(id));}
pub(super) fn create_static(app:&AppHandle,frame:&RgbaImage)->Result<Shared,String>{
    create_with(app,frame,"[]".into(),false)
}
pub(super) fn create(app:&AppHandle,frame:&RgbaImage,annotations:String)->Result<Shared,String>{
    create_with(app,frame,annotations,true)
}
fn create_with(app:&AppHandle,frame:&RgbaImage,annotations:String,live:bool)->Result<Shared,String>{
    let mut random=[0;16];getrandom::fill(&mut random).map_err(|e|e.to_string())?;
    let id=format!("{:032x}",u128::from_le_bytes(random));
    let base=app.path().app_cache_dir().map_err(|e|e.to_string())?.join("screenshot-documents");
    std::fs::create_dir_all(&base).map_err(|e|e.to_string())?;
    let root=base.join(&id);std::fs::create_dir(&root).map_err(|e|e.to_string())?;
    let initial=root.join("capture-1.png");
    let document=Arc::new(Mutex::new(Document{id:id.clone(),root,base,width:frame.width(),frame_height:frame.height(),initial:initial.clone(),
        pieces:vec![Piece{path:initial,y:0,source_y:0,height:frame.height(),id:1,source_height:frame.height()}],top:0,bottom:0,minimum:0,maximum:i64::from(frame.height()),position:0,next:2,
        live,status:String::new(),revision:0,export:None,exported:None,annotations,view:"edit".into(),motion:None,background:Vec::new(),static_finished:false,static_split:None}));
    {let doc=document.lock().map_err(|e|e.to_string())?;super::document_pixels::save(frame,&doc.initial)?;write_thumbnail(frame,&doc.root.join("preview-1.png"))?;}
    {let doc=document.lock().map_err(|e|e.to_string())?;for name in ["edge-top.png","edge-bottom.png"]{std::fs::copy(&doc.initial,doc.root.join(name)).map_err(|e|e.to_string())?;}}
    store().lock().map_err(|e|e.to_string())?.insert(id,document.clone());Ok(document)
}

#[cfg(test)]
#[path="document_store_tests.rs"]
pub(super) mod tests;
