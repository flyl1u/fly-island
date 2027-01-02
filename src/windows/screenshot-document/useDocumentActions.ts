import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { screenshotFonts } from "../../features/screenshot/api";
import type { Annotation } from "../../features/screenshot/annotations";
import { documentInfo, recognizeDocument, onDocumentRecognition, exportDocument, pinDocument, saveDocumentTo, copyDocument, type Snapshot } from "../../features/screenshot/scroll/api";
import { resolveInlineTranslationDirection } from "../../features/screenshot/inlineTranslation";
import { exportImage } from "../../features/screenshot/scroll/exportImage";
import { positionAnnotations } from "../../features/screenshot/scroll/scaleAnnotations";
import { clearDocumentImages, type Region } from "../../features/screenshot/scroll/renderDocument";
import { translateImageLines } from "../../features/screenshot/translation";
import { loadSettings, translateText, translateTextBatch, type Direction } from "../../features/translation";
import { loadScreenshotSettings } from "../../features/screenshot/storage";
import { applyTextEdit, type EditorState } from "../screenshot/useScreenshotEditor";
import { FALLBACK_FONTS } from "../screenshot/useScreenshotCapture";
import type { ToolbarCapture } from "../screenshot/ScreenshotToolbar";
import type { ImageSaveOptions } from "../screenshot/ScreenshotSaveDialog";
import { useTranslation } from "../../i18n";
export type DocumentResult={text:string;translated?:string;error?:string|null};
export function useDocumentActions(editor:EditorState,crop:Region|null){
  const {screenshot:t}=useTranslation();
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null),[pinned,setPinned]=useState(false),[busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null),[rows,setRows]=useState<DocumentResult[]|null>(null);
  const [direction,setDirection]=useState<Direction>(()=>loadSettings().direction),[fonts,setFonts]=useState(FALLBACK_FONTS);
  const [progress,setProgress]=useState(0);
  const [saveOpen,setSaveOpen]=useState(false);
  const active=useRef(false),initialized=useRef(false),generation=useRef(0);
  const recognitionOff=useRef<(()=>void)|null>(null);
  const prepared=useRef<string|null>(null),recognized=useRef<{key:string;lines:string[]}|null>(null);const {setItems}=editor;
  const cancel=useCallback(()=>{generation.current++;recognitionOff.current?.();recognitionOff.current=null;},[]);
  useEffect(()=>{let alive=true;void documentInfo().then(value=>{
    if(!alive)return;setSnapshot(value);setError(value.status??"");
    try{const parsed:unknown=JSON.parse(value.annotations);if(Array.isArray(parsed)){
      const items=positionAnnotations(parsed as Annotation[],value.initialHeight??value.original.height,value.original.height,value.offsetY??0,value.header??0,value.footer??0,value.motion??undefined,value.staticSplit??undefined);
      setItems(items);
    }}catch{/* An empty annotation list is valid. */}
  }).catch(e=>{if(alive)setError(String(e));});
    void screenshotFonts().then(value=>{if(alive&&value.length)setFonts(value);}).catch(()=>{});
    return()=>{alive=false;cancel();clearDocumentImages();};
  },[setItems,cancel]);
  const prepare=async(withWatermark:boolean)=>{
    if(!snapshot)throw new Error(t.imageLoadFailed);
    const items=editor.editing?applyTextEdit(editor.items,editor.editing):editor.items;
    const applyWatermark=withWatermark&&loadScreenshotSettings().watermarkEnabled;
    const key=JSON.stringify([crop,items,applyWatermark]);
    if(prepared.current!==key){
      const current=!applyWatermark&&!crop&&!items.length?(prepared.current===null?snapshot.original:await exportDocument("original")):
        await exportImage(snapshot.original,crop??{x:0,y:0,width:snapshot.original.width,height:snapshot.original.height},items,applyWatermark);
      if(current)setSnapshot({...snapshot,current});prepared.current=key;
    }
    return key;
  };
  const saveTo=async(path:string,options:ImageSaveOptions)=>{
    if(!snapshot||active.current)throw new Error(t.scroll.busy);active.current=true;setBusy(true);setError(null);
    try{await prepare(true);await saveDocumentTo(path,options);}finally{active.current=false;setBusy(false);}
  };
  const run=async(action:"save"|"ocr"|"pin"|"copy"|"translate")=>{
    if(action==='save'){if(snapshot&&!active.current)setSaveOpen(true);return;}
    if(!snapshot||active.current)return;active.current=true;setBusy(true);setError(null);const token=++generation.current;
    try{
      setProgress(0);
      const key=await prepare(action==="copy"||action==="pin");
      if(generation.current!==token)return;
      if(action==="copy"){await copyDocument();await getCurrentWindow().close();}
      else if(action==="pin"){await pinDocument();await getCurrentWindow().close();}
      else{
        const reuseRecognition=recognized.current?.key===key;
        let text=reuseRecognition?recognized.current!.lines:null;
        if(!text){
          setRows([]);
          const unlisten=await onDocumentRecognition(value=>{
            if(generation.current!==token||value.requestId!==token)return;
            setRows(value.lines.map(text=>({text})));setProgress(value.total>0?Math.round(value.completed/value.total*100):0);
          });
          if(generation.current!==token){unlisten();return;}recognitionOff.current=unlisten;
          try{text=await recognizeDocument(token);}finally{if(recognitionOff.current===unlisten){unlisten();recognitionOff.current=null;}}
          recognized.current={key,lines:text};
        }
        if(generation.current!==token)return;
        if(action==="ocr")setRows(text.map(text=>({text})));
        else{
          const blocks = (reuseRecognition && rows ? rows.map(row => row.text) : text).map(text => ({ text, translated: "" }));
          const language = direction === "auto" || direction === "auto/auto"
            ? resolveInlineTranslationDirection(direction, blocks.map(row => row.text).join("\n")) : direction;
          const settings = loadSettings();
          const service = { provider: settings.provider, baseUrl: settings.provider === "custom" ? settings.customBaseUrl : null,
            model: settings.models[settings.provider] ?? null };
          const total = blocks.filter(row => row.text.trim()).length;
          let completed = 0;
          setProgress(0);
          setRows(blocks);
          await translateImageLines(blocks, service.provider, {
            batch: texts => translateTextBatch(texts, language, service), single: text => translateText(text, language, service),
          }, batch => {
            completed += batch.length;
            setProgress(total > 0 ? Math.round(completed / total * 100) : 100);
            setRows(current => {
              if (!current) return null;
              const updated = [...current];
              for (const { index, result } of batch) {
                if (updated[index]?.text === result.text) updated[index] = result;
              }
              return updated;
            });
          },()=>generation.current!==token);
        }
      }
    }catch(e){if(generation.current===token)setError(String(e));}finally{active.current=false;if(generation.current===token)setBusy(false);}
  };
  useEffect(()=>{if(snapshot&&!initialized.current){initialized.current=true;if(snapshot.view==="save")setSaveOpen(true);}},[snapshot]);
  const capture:ToolbarCapture={fonts,ocrBusy:busy,setFailure:setError,
    recognize:()=>run("ocr"),translateInline:()=>run("translate"),pin:()=>{void run("pin");},save:()=>{void run("save");},copy:()=>run("copy"),close:()=>{void getCurrentWindow().close();}};
  return {snapshot,pinned,setPinned,busy,progress,error,setError,rows,setRows,direction,setDirection,run,capture,saveOpen,setSaveOpen,saveTo};
}
