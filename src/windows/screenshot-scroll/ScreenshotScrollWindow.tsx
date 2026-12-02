import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ArrowDown, Check, GripHorizontal, Pause, Pin, ScanText, X } from "lucide-react";
import { controlScroll, onScrollProgress, type Progress } from "../../features/screenshot/scroll/api";
import { ScrollPreview } from "./ScrollPreview";
import { useTranslation } from "../../i18n";
import "./ScreenshotScrollWindow.css";
export function ScreenshotScrollWindow(){
  const {screenshot:{scroll:t}}=useTranslation();const [progress,setProgress]=useState<Progress|null>(null);const [error,setError]=useState("");
  const [finishing,setFinishing]=useState(false);
  const act=(action:string)=>{if(["edit","pin","ocr","cancel"].includes(action))setFinishing(true);void controlScroll(action).then(setProgress).catch(e=>{setError(String(e));setFinishing(false);});};
  useEffect(()=>{let active=true;let off:(()=>void)|undefined;
    void onScrollProgress(value=>{if(active)setProgress(value);}).then(unlisten=>{if(active)off=unlisten;else unlisten();});
    void controlScroll("status").then(value=>{if(active)setProgress(value);}).catch(e=>{if(active)setError(String(e));});
    return()=>{active=false;off?.();};},[]);
  return <div className="scroll-controller">
    <header onPointerDown={()=>void getCurrentWindow().startDragging()}><GripHorizontal size={16}/><strong>{t.title}</strong></header>
    <b>{progress?.width??0} × {progress?.height??0} px</b>
    <button onClick={()=>act(progress?.automatic?"pause":"auto")}>{progress?.automatic?<Pause size={16}/>:<ArrowDown size={16}/>} {progress?.automatic?t.pause:t.automatic}</button>
    <ScrollPreview progress={progress}/>
    <p role="status">{error||(progress?.status==="end"?t.end:progress?.status==="overlap"?t.overlap:progress?.status)}</p>
    <button className="scroll-controller-finish" disabled={finishing} title={t.finishHint} onClick={()=>act("edit")}><Check size={17}/>{finishing?t.busy:t.finish}</button>
    <small>{t.finishHint}</small>
    <div className="scroll-controller-actions"><button disabled={finishing} title={t.pin} onClick={()=>act("pin")}><Pin size={16}/>{t.pin}</button><button disabled={finishing} title={t.ocr} onClick={()=>act("ocr")}><ScanText size={16}/>{t.ocr}</button><button disabled={finishing} onClick={()=>act("cancel")}><X size={16}/>{t.cancel}</button></div>
  </div>;
}
