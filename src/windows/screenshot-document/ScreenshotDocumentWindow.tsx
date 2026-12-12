import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Crop, Download, Languages, Pencil, ScanText, X } from "lucide-react";
import { useTranslation } from "../../i18n";
import { TOOL_SHORTCUTS } from "../../features/screenshot/toolShortcuts";
import { useScreenshotSettings } from "../../features/screenshot/useScreenshotSettings";
import { buildShortcutFromEvent } from "../../features/clipboard/shortcut";
import { applyTextEdit, useScreenshotEditor } from "../screenshot/useScreenshotEditor";
import { ScreenshotToolbar } from "../screenshot/ScreenshotToolbar";
import { useDocumentCrop } from "./useDocumentCrop";
import { useDocumentActions } from "./useDocumentActions";
import { DocumentResults } from "./DocumentResults";
import { DocumentCanvas } from "./DocumentCanvas";
import { ScreenshotSaveDialog } from "../screenshot/ScreenshotSaveDialog";
import { DocumentSavePreview } from "./DocumentSavePreview";
import "../screenshot/ScreenshotWindow.css";
import "./ScreenshotDocumentWindow.css";
export function ScreenshotDocumentWindow(){
  const {screenshot:t}=useTranslation(),s=t.scroll,preferences=useScreenshotSettings();
  const editor=useScreenshotEditor(),crop=useDocumentCrop(editor),actions=useDocumentActions(editor,crop.crop);
  const {snapshot,pinned,busy,error}=actions;const [zoom,setZoom]=useState(.7);const fitted=useRef(false);
  useEffect(()=>{if(snapshot&&!fitted.current){fitted.current=true;const nativeZoom=1/Math.max(1,window.devicePixelRatio||1);setZoom(Math.min(nativeZoom,Math.max(.01,(innerWidth-70)/snapshot.original.width)));}},[snapshot]);
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (event: KeyboardEvent) => {
    if(actions.saveOpen){if(event.key==='Escape'){event.preventDefault();actions.setSaveOpen(false);}return;}
    if(event.target instanceof HTMLElement&&event.target.closest("input,textarea,[contenteditable=true]")){
      if(event.target.matches(".screenshot-text-input")&&buildShortcutFromEvent(event)===preferences.actions.undo){event.preventDefault();editor.undo();}return;}
    if(event.key==="Escape"){event.preventDefault();if(editor.editing)editor.setEditing(null);else if(crop.active)crop.cancel();else actions.capture.close();return;}
    if(crop.active&&event.key==="Enter"){event.preventDefault();crop.apply();return;}
    if((event.key==="Delete"||event.key==="Backspace")&&editor.selected!==null){event.preventDefault();editor.setItems(items=>items.filter((_,index)=>index!==editor.selected));editor.setSelected(null);return;}
    const pressed=buildShortcutFromEvent(event);const binding=Object.entries(preferences.actions).find(([,value])=>value&&value===pressed)?.[0];
    if(binding){const commands:Record<string,()=>void>={undo:editor.undo,
      save:actions.capture.save,copy:()=>{void actions.capture.copy();},pin:actions.capture.pin,recognize:()=>{void actions.capture.recognize();},translate:()=>{void actions.capture.translateInline();}};
      if(commands[binding]){event.preventDefault();commands[binding]();return;}}
    const tool=TOOL_SHORTCUTS[event.key.toLowerCase()];if(!event.ctrlKey&&!event.altKey&&!event.metaKey&&tool){event.preventDefault();crop.cancel();editor.setSelected(null);editor.setTool(tool);}
  };
  useEffect(()=>{const key=(event:KeyboardEvent)=>keyHandlerRef.current(event);window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[]);
  const visible=pinned?snapshot?.current:crop.crop??snapshot?.original;
  return <div className={`document-window${pinned?" document-pinned":""}`}>
    <header className="document-title"><strong onPointerDown={()=>void getCurrentWindow().startDragging()}>{pinned?s.pin:s.edit} · {visible?.width??0} × {visible?.height??0} px</strong>
      {pinned?<><button onClick={()=>actions.setPinned(false)}><Pencil size={17}/>{s.edit}</button>
        <button disabled={busy} title={t.recognize} aria-label={t.recognize} onClick={()=>void actions.capture.recognize()}><ScanText size={17}/>{s.ocr}</button>
        <button disabled={busy} title={t.translate} aria-label={t.translate} onClick={()=>void actions.capture.translateInline()}><Languages size={17}/></button>
        <button disabled={busy} title={t.save} aria-label={t.save} onClick={actions.capture.save}><Download size={17}/></button>
        <button disabled={busy} title={t.copyAndClose} aria-label={t.copyAndClose} onClick={()=>void actions.capture.copy()}><Copy size={17}/></button>
      </>:<button className={crop.active?"active":""} title={s.crop} aria-label={s.crop} onClick={crop.enable}><Crop size={18}/>{s.crop}</button>}
      <button title={s.close} aria-label={s.close} onClick={()=>void getCurrentWindow().close()}><X size={18}/></button></header>
    {!pinned?<><div className="document-annotation-toolbar">
      <ScreenshotToolbar editor={editor} capture={actions.capture} onToolChange={crop.cancel} hideToolSelection={crop.active}/></div>
      {crop.active||crop.crop?<div className="document-crop-tools">
        {crop.active?<button disabled={!crop.draft||crop.draft.width<1||crop.draft.height<1} onClick={crop.apply}>{s.applyCrop}</button>:null}
        <button onClick={crop.reset}>{s.resetCrop}</button>{crop.active?<small>{s.cropHint}</small>:null}</div>:null}</>:null}
    <main className="document-body">{snapshot?<DocumentCanvas info={pinned?snapshot.current:snapshot.original} editor={editor} crop={crop} zoom={zoom} onZoom={setZoom} pinned={pinned} onCopy={()=>void actions.capture.copy()}/>:null}
      <DocumentResults actions={actions}/></main>
    <footer><span role="status">{busy?`${s.busy} ${actions.progress}%`:error==="overlap"?s.overlap:error==="end"?s.end:error}</span><label>{s.zoom}<input aria-label={s.zoom} type="number" min={1} max={800} value={Math.round(zoom*100)} onChange={e=>setZoom(Math.min(8,Math.max(.01,Number(e.target.value)/100)))}/>%</label></footer>
    {actions.saveOpen&&snapshot?<ScreenshotSaveDialog source={{width:crop.crop?.width??snapshot.original.width,height:crop.crop?.height??snapshot.original.height,
      preview:<DocumentSavePreview info={snapshot.original} region={crop.crop??{x:0,y:0,width:snapshot.original.width,height:snapshot.original.height}} items={editor.editing?applyTextEdit(editor.items,editor.editing):editor.items}/>,save:actions.saveTo}}
      onDone={()=>actions.setSaveOpen(false)} onClose={()=>actions.setSaveOpen(false)}/>:null}
  </div>;
}
