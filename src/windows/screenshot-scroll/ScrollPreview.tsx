import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Progress } from "../../features/screenshot/scroll/api";
import { paintPreview } from "../../features/screenshot/scroll/paintPreview";
import { clearDocumentImages } from "../../features/screenshot/scroll/renderDocument";
type InitialPreview={source:HTMLCanvasElement|null;rect:{x:number;y:number;width:number;height:number};sx:number;sy:number};
export function ScrollPreview({progress,initial}:{progress:Progress|null;initial?:InitialPreview}){
  const host=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null);
  const [viewport,setViewport]=useState({top:0,height:260});
  const following=useRef(true),alive=useRef(true),running=useRef(false),frame=useRef(0);
  const pending=useRef<{progress:Progress;top:number;height:number}|null>(null);
  const schedule=useRef(()=>{});
  schedule.current=()=>{if(running.current||frame.current||!alive.current)return;frame.current=requestAnimationFrame(()=>{
    frame.current=0;const request=pending.current;if(!request)return;pending.current=null;running.current=true;
    const buffer=document.createElement("canvas");
    void paintPreview(buffer,request.progress,request.top,request.height).then(()=>{if(!alive.current||!canvas.current)return;
      canvas.current.width=buffer.width;canvas.current.height=buffer.height;canvas.current.getContext("2d")?.drawImage(buffer,0,0);
    }).catch(()=>{}).finally(()=>{running.current=false;if(pending.current)schedule.current();});
  });};
  const initialHeight=initial?Math.round(initial.rect.height*initial.sy*128/(initial.rect.width*initial.sx)):0;
  const height=progress?Math.round(progress.height*128/progress.width):initialHeight;
  useLayoutEffect(()=>{
    if(progress||!initial?.source||!canvas.current)return;
    const target=canvas.current,context=target.getContext('2d');if(!context)return;
    target.width=128;target.height=Math.max(1,viewport.height);
    context.fillStyle='#fff';context.fillRect(0,0,target.width,target.height);
    const {rect,sx,sy,source}=initial;
    context.drawImage(source,rect.x*sx,rect.y*sy,rect.width*sx,rect.height*sy,0,0,128,initialHeight);
  },[initial,initialHeight,progress,viewport.height]);
  useEffect(()=>{const el=host.current;if(!el)return;const resize=new ResizeObserver(()=>setViewport(v=>({...v,height:el.clientHeight})));resize.observe(el);return()=>resize.disconnect();},[]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;cancelAnimationFrame(frame.current);frame.current=0;pending.current=null;clearDocumentImages();};},[]);
  useLayoutEffect(()=>{const el=host.current;if(!el||!following.current)return;el.scrollTop=progress?.edge==="top"?0:Math.max(0,height-el.clientHeight);
    setViewport({top:el.scrollTop,height:el.clientHeight});},[height,progress?.edge]);
  useEffect(()=>{if(progress?.previews.length){pending.current={progress,top:viewport.top,height:viewport.height};schedule.current();}},[progress,viewport]);
  return <div ref={host} className="scroll-controller-preview" onScroll={e=>{const el=e.currentTarget;following.current=progress?.edge==="top"?el.scrollTop<4:el.scrollHeight-el.scrollTop-el.clientHeight<4;setViewport({top:el.scrollTop,height:el.clientHeight});}}>
    <div style={{height:Math.max(height,viewport.height),width:128,position:"relative",flexShrink:0}}><canvas ref={canvas} style={{position:"sticky",top:0,width:128,maxHeight:viewport.height}}/></div>
  </div>;
}
