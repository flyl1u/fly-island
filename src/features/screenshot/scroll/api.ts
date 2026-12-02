import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Annotation } from "../annotations";

// Rust: screenshot/document_store.rs Info and Tile; scroll_capture.rs Progress.
export type Tile = { id:number; path:string; y:number; sourceY:number; height:number; sourceHeight?:number };
export type DocumentInfo = { width:number; height:number; tiles:Tile[] };
export type Progress = { width:number; height:number; automatic:boolean; status:string; previews:Tile[]; edge?:"top"|"bottom" };
export type Snapshot = { original:DocumentInfo; current:DocumentInfo; annotations:string; view:string; status?:string; initialHeight?:number;offsetY?:number;header?:number;footer?:number;motion?:{left:number;right:number}|null;staticSplit?:number|null };
const PROGRESS_EVENT="screenshot-scroll-progress";
const RECOGNITION_EVENT="screenshot-document-recognition";
export function documentImage(path:string){return invoke<ArrayBuffer>("screenshot_document_image",{path});}
export function startScroll(rect:number[],delta:number,automatic:boolean,annotations:Annotation[],point?:number[],panel?:number[]){
  return invoke<void>("screenshot_scroll_start",{rect,delta,automatic,point,panel,annotations:JSON.stringify(annotations)});
}
export function controlScroll(action:string){return invoke<Progress>("screenshot_scroll_control",{action});}
export function scrollActive(){return invoke<boolean>("screenshot_scroll_active");}
export function onScrollProgress(callback:(progress:Progress)=>void){return listen<Progress>(PROGRESS_EVENT,event=>callback(event.payload));}
export function documentInfo(){return invoke<Snapshot>("screenshot_document_info");}
export function exportDocument(action:string,width?:number,height?:number,png?:string){
  return invoke<DocumentInfo|null>("screenshot_document_export",{action,width,height,png});
}
export function saveDocumentTo(target:string,options:{width:number;height:number;quality:number}){
  return invoke<void>("screenshot_document_save",{target,...options});
}
export function recognizeDocument(requestId?:number){return invoke<string[]>("screenshot_document_ocr",{requestId});}
export function pinDocument(){return invoke<string>("screenshot_document_pin");}
export type RecognitionProgress={lines:string[];completed:number;total:number;requestId:number};
export function onDocumentRecognition(callback:(progress:RecognitionProgress)=>void){return listen<RecognitionProgress>(RECOGNITION_EVENT,event=>callback(event.payload));}

export function copyDocument(){return invoke<void>("screenshot_document_copy");}

export function resizeScrollPanel(rect:number[]){return invoke<void>("screenshot_scroll_panel",{rect});}
export function dragScrollPanel(){return getCurrentWindow().startDragging();}
