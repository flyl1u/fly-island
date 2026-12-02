import { useRef, useState, type RefObject } from "react";
import { ArrowDown, Check, Pause, Pin, ScanText, GripHorizontal, X } from "lucide-react";
import type { ScreenRect } from "../../features/screenshot/api";
import { useTranslation } from "../../i18n";
import { ScrollPreview } from "../screenshot-scroll/ScrollPreview";
import type { useScrollArm } from "./useScrollArm";
import "../screenshot-scroll/ScreenshotScrollWindow.css";
export function ScrollReadyDialog({rect,backdrop,sx,sy,onAuto,onCancel,scroll}:{rect:ScreenRect;backdrop:RefObject<HTMLCanvasElement|null>;sx:number;sy:number;onAuto:()=>void;onCancel:()=>void;scroll:ReturnType<typeof useScrollArm>}){
  const {screenshot:{scroll:t}}=useTranslation();const panel=useRef<HTMLDivElement>(null);
  const [position,setPosition]=useState<{x:number;y:number}|null>(null);
  const drag=useRef<{x:number;y:number;left:number;top:number;width:number;height:number}|null>(null);
  // Use the full panel height, including the actions, before its HWND is clipped.
  const panelWidth=Math.min(220,innerWidth-16),panelHeight=Math.min(480,innerHeight-16);
  const preferredLeft=position?.x??(rect.x+rect.width+panelWidth+16<innerWidth?rect.x+rect.width+8:rect.x-panelWidth-8);
  const left=scroll.capturing&&scroll.panelPosition?scroll.panelPosition.x:Math.max(8,Math.min(innerWidth-panelWidth-8,preferredLeft));
  const top=scroll.capturing&&scroll.panelPosition?scroll.panelPosition.y:Math.max(8,Math.min(innerHeight-panelHeight-8,position?.y??rect.y));
  return <div ref={panel} className="screenshot-scroll-ready scroll-controller" role="dialog" aria-label={t.title} style={{left,top}} onPointerDown={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}>
    <header onPointerDown={e=>{e.preventDefault();if(scroll.capturing){scroll.drag();return;}const box=panel.current!.getBoundingClientRect();drag.current={x:e.clientX,y:e.clientY,left:box.left,top:box.top,width:box.width,height:box.height};e.currentTarget.setPointerCapture(e.pointerId);}}
      onPointerMove={e=>{const d=drag.current;if(d)setPosition({x:Math.max(0,Math.min(innerWidth-d.width,d.left+e.clientX-d.x)),y:Math.max(0,Math.min(innerHeight-d.height,d.top+e.clientY-d.y))});}}
      onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}><GripHorizontal size={16}/><strong>{t.title}</strong></header>
    <b>{scroll.progress?.width??Math.round(rect.width*sx)} × {scroll.progress?.height??Math.round(rect.height*sy)} px</b>
    <ScrollPreview progress={scroll.progress} initial={{source:backdrop.current,rect,sx,sy}}/>
    <p role="status">{scroll.capturing?(scroll.progress?.status==='overlap'?t.overlap:scroll.progress?.status==='end'?t.end:scroll.progress?.status==='pointer'?t.pointerPaused:scroll.progress?.status??''):t.ready}</p>
    <button disabled={scroll.busy} onClick={onAuto}>{scroll.progress?.automatic?<Pause size={16}/>:<ArrowDown size={16}/>} {scroll.progress?.automatic?t.pause:t.automatic}</button>
    <button className="scroll-controller-finish" disabled={scroll.busy} onClick={()=>scroll.control('edit')}><Check size={17}/>{t.finish}</button>
    <div className="scroll-controller-actions"><button disabled={scroll.busy} onClick={()=>scroll.control('pin')}><Pin size={16}/>{t.pin}</button><button disabled={scroll.busy} onClick={()=>scroll.control('ocr')}><ScanText size={16}/>{t.ocr}</button></div>
    <button disabled={scroll.busy} onClick={()=>scroll.capturing?scroll.control('cancel'):onCancel()}><X size={16}/>{t.cancel}</button>
  </div>;
}
