import { useCallback, useEffect, useRef, useState, type WheelEvent } from "react";
import type { ScreenRect } from "../../features/screenshot/api";
import type { Annotation } from "../../features/screenshot/annotations";
import { startScroll,controlScroll,onScrollProgress,dragScrollPanel,type Progress } from "../../features/screenshot/scroll/api";
import { scaleAnnotations } from "../../features/screenshot/scroll/scaleAnnotations";
export function useScrollArm(rect:ScreenRect|null,items:Annotation[],physical:(rect:ScreenRect)=>number[],sx:number,sy:number,onError:(message:string)=>void){
  const [armed,setArmed]=useState(false),[capturing,setCapturing]=useState(false),[busy,setBusy]=useState(false),[progress,setProgress]=useState<Progress|null>(null);
  const pending=useRef(false);
  const panelPosition=useRef<{x:number;y:number}|null>(null);
  const subscription=useRef<Promise<()=>void>|null>(null);
  const reset=useCallback(()=>{setArmed(false);setCapturing(false);setBusy(false);setProgress(null);pending.current=false;panelPosition.current=null;},[]);
  useEffect(()=>{let active=true;let off:(()=>void)|undefined;
    const listening=onScrollProgress(value=>{if(active)setProgress(value);});subscription.current=listening;
    void listening.then(unlisten=>{if(active)off=unlisten;else unlisten();});
    return()=>{active=false;off?.();if(subscription.current===listening)subscription.current=null;};},[]);
  const panelRect=()=>{const box=document.querySelector('.screenshot-scroll-ready')?.getBoundingClientRect();return box?physical({x:box.x,y:box.y,width:box.width,height:box.height}):undefined;};
  const start=async(delta:number,automatic=false,point?:number[])=>{
    if(!rect||pending.current)return false;const box=document.querySelector('.screenshot-scroll-ready')?.getBoundingClientRect();
    const panel=panelRect();panelPosition.current=box?{x:box.x,y:box.y}:null;pending.current=true;setCapturing(true);setBusy(true);
    try{await subscription.current;await startScroll(physical(rect),delta,automatic,scaleAnnotations(items,sx,sy),point,panel);
      setProgress(await controlScroll('status'));return true;}
    catch(error){setCapturing(false);onError(String(error));return false;}finally{pending.current=false;setBusy(false);}
  };
  const control=(action:string)=>{if(pending.current)return;
    if(!capturing){if(action==='cancel'){setArmed(false);return;}
      void start(0).then(started=>{if(!started)return;setBusy(true);void controlScroll(action).then(setProgress).catch(e=>{setBusy(false);onError(String(e));});});return;}
    if(['edit','pin','ocr','cancel'].includes(action))setBusy(true);
    void controlScroll(action).then(setProgress).catch(e=>{setBusy(false);onError(String(e));});};
  return {armed,capturing,busy,progress,control,reset,panelPosition:panelPosition.current,arm:()=>setArmed(value=>!value),auto:()=>capturing?control(progress?.automatic?'pause':'auto'):void start(0,true),
    drag:()=>{if(capturing&&!busy)void dragScrollPanel().catch(onError);},
    wheel:(event:WheelEvent)=>{if(capturing||!armed||!rect||event.clientX<rect.x||event.clientX>rect.x+rect.width||event.clientY<rect.y||event.clientY>rect.y+rect.height)return false;
      event.preventDefault();event.stopPropagation();void start(event.deltaY<0?120:-120,false,physical({x:event.clientX,y:event.clientY,width:1,height:1}).slice(0,2));return true;}};
}
