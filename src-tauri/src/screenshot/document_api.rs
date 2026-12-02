//! Commands are scoped to the caller's own document, never a supplied source path.
use tauri::WebviewWindow;
use super::{document_store as store, document_export as export};
const RECOGNITION_EVENT:&str="screenshot-document-recognition";

#[tauri::command]
pub(crate) async fn screenshot_document_image(window:WebviewWindow,path:String)->Result<tauri::ipc::Response,String>{
    let shared=store::from_window(&window)?;
    tauri::async_runtime::spawn_blocking(move||{
        let doc=shared.lock().map_err(|e|e.to_string())?;
        let requested=std::path::Path::new(&path);
        let preview=requested.parent().is_some_and(|parent|parent==doc.root)&&requested.file_name().and_then(|name|name.to_str())
            .is_some_and(|name|name.strip_prefix("preview-").and_then(|v|v.strip_suffix(".png")).is_some_and(|id|id.parse::<u64>().is_ok()));
        let known=preview||doc.info().tiles.iter().any(|tile|tile.path==path||tile.path.replace("/capture-","/preview-")==path)||doc.exported.as_ref().is_some_and(|(info,_)|info.tiles.iter().any(|tile|tile.path==path));
        if !known{return Err("图片不属于当前长截图".into())}
        drop(doc);
        std::fs::read(path).map(tauri::ipc::Response::new).map_err(|e|e.to_string())
    }).await.map_err(|e|e.to_string())?
}

#[derive(serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct Snapshot {original:store::Info,current:store::Info,annotations:String,view:String,status:String,initial_height:u32,offset_y:i64,header:u32,footer:u32,motion:Option<super::scroll_match::Motion>,static_split:Option<u32>}
#[tauri::command]
pub(crate) fn screenshot_document_info(window:WebviewWindow)->Result<Snapshot,String>{
    let shared=store::from_window(&window)?;let doc=shared.lock().map_err(|e|e.to_string())?;
    Ok(Snapshot{original:doc.info(),current:doc.exported.as_ref().map(|(info,_)|info.clone()).unwrap_or_else(||doc.info()),annotations:doc.annotations.clone(),view:doc.view.clone(),status:doc.status.clone(),initial_height:doc.frame_height,offset_y:-doc.minimum,header:doc.motion.map_or(doc.top,|area|area.top),footer:doc.motion.map_or(doc.bottom,|area|doc.frame_height-area.bottom),motion:doc.motion,static_split:doc.static_split})
}
#[tauri::command]
pub(crate) async fn screenshot_document_export(window:WebviewWindow,action:String,width:Option<u32>,height:Option<u32>,png:Option<String>)->Result<Option<store::Info>,String>{
    let shared=store::from_window(&window)?;
    tauri::async_runtime::spawn_blocking(move||{
        let mut doc=shared.lock().map_err(|e|e.to_string())?;
        match action.as_str(){
            "begin"=>{export::begin(&mut doc,width.ok_or("缺少宽度")?,height.ok_or("缺少高度")?)?;Ok(None)},
            "append"=>{use base64::Engine as _;let bytes=base64::engine::general_purpose::STANDARD.decode(png.ok_or("缺少图片分块")?).map_err(|e|e.to_string())?;export::append(&mut doc,&bytes)?;Ok(None)},
            "finish"=>export::finish(&mut doc).map(Some),
            "original"=>{doc.export=None;doc.exported=None;Ok(Some(doc.info()))},
            _=>Err("不支持的导出操作".into())
        }
    }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
pub(crate) async fn screenshot_document_save(window:WebviewWindow,target:String,width:Option<u32>,height:Option<u32>,quality:Option<u8>)->Result<(),String>{
    let shared=store::from_window(&window)?;
    tauri::async_runtime::spawn_blocking(move||{
        let doc=shared.lock().map_err(|e|e.to_string())?;
        if doc.live{return Err("请先结束滚动采集".into())}
        let info=doc.exported.as_ref().map(|(info,_)|info.clone()).unwrap_or_else(||doc.info());
        let target=std::path::PathBuf::from(target);
        if target.starts_with(&doc.root){return Err("请选择截图缓存目录以外的保存位置".into());}drop(doc);
        super::document_save::save(&info,&target,width,height,quality)
    }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
pub(crate) async fn screenshot_document_copy(window:WebviewWindow)->Result<(),String>{
    let shared=store::from_window(&window)?;
    tauri::async_runtime::spawn_blocking(move||{
        let doc=shared.lock().map_err(|e|e.to_string())?;
        if doc.live{return Err("请先结束滚动采集".into())}
        let path=if let Some((_,path))=&doc.exported{path.clone()}else{export::original_png(&doc)?};
        let bytes=std::fs::read(path).map_err(|e|e.to_string())?;
        super::capture::copy_png_to_clipboard(&bytes)
    }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
pub(crate) async fn screenshot_document_ocr(app:tauri::AppHandle,window:WebviewWindow,request_id:Option<u64>)->Result<Vec<String>,String>{
    super::runtime::require_enabled()?;
    let shared=store::from_window(&window)?;let dir=super::resolve_engine_dir(&app);
    tauri::async_runtime::spawn_blocking(move||{
        let doc=shared.lock().map_err(|e|e.to_string())?;
        if doc.live{return Err("请先结束滚动采集".into())}
        let info=doc.exported.as_ref().map(|(info,_)|info.clone()).unwrap_or_else(||doc.info());drop(doc);
        super::document_ocr::recognize_progress(&info,dir.as_deref(),|lines,completed,total|{
            use tauri::Emitter;
            let _=window.emit(RECOGNITION_EVENT,serde_json::json!({"lines":lines,"completed":completed,"total":total,"requestId":request_id.unwrap_or(0)}));
        })
    }).await.map_err(|e|e.to_string())?
}

#[tauri::command]
pub(crate) async fn screenshot_document_pin(app:tauri::AppHandle,window:WebviewWindow)->Result<String,String>{
    super::runtime::require_enabled()?;let shared=store::from_window(&window)?;
    let png=tauri::async_runtime::spawn_blocking(move||{
        use base64::Engine as _;
        let doc=shared.lock().map_err(|e|e.to_string())?;
        if doc.live{return Err("请先结束滚动采集".into())}
        let path=if let Some((_,path))=&doc.exported{path.clone()}else{export::original_png(&doc)?};
        std::fs::read(path).map(|bytes|base64::engine::general_purpose::STANDARD.encode(bytes)).map_err(|e|e.to_string())
    }).await.map_err(|e|e.to_string())??;
    super::screenshot_pin_image(app,png,None,None,None,window).await
}
