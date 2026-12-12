import { useEffect,useRef,useState } from "react";
import type { Annotation } from "../../features/screenshot/annotations";
import type { DocumentInfo } from "../../features/screenshot/scroll/api";
import { paintDocument,type Region } from "../../features/screenshot/scroll/renderDocument";
/** Render original pixels for the visible area, never enlarge the 128 px capture thumbnail. */
export function DocumentSavePreview({info,region,items}:{info:DocumentInfo;region:Region;items:Annotation[]}){
  const ref=useRef<HTMLCanvasElement>(null);const [error,setError]=useState("");
  useEffect(()=>{
    const target=ref.current,content=target?.parentElement,host=content?.closest<HTMLElement>('.screenshot-save-preview');
    if(!target||!content||!host)return;
    let alive=true,running=false,pending=false,frame=0;
    const draw=async()=>{
      if(running)return;running=true;
      try{while(alive&&pending){
        pending=false;
        const box=content.getBoundingClientRect(),viewport=host.getBoundingClientRect();
        if(box.width<=0||box.height<=0)continue;
        const left=Math.max(0,viewport.left+host.clientLeft-box.left),top=Math.max(0,viewport.top+host.clientTop-box.top);
        const width=Math.min(box.width-left,viewport.left+host.clientLeft+host.clientWidth-box.left-left);
        const height=Math.min(box.height-top,viewport.top+host.clientTop+host.clientHeight-box.top-top);
        if(width<=0||height<=0)continue;
        const sx=box.width/region.width,sy=box.height/region.height,dpr=devicePixelRatio||1;
        const visible={x:region.x+left/sx,y:region.y+top/sy,width:width/sx,height:height/sy};
        const canvas=document.createElement('canvas');
        await paintDocument(canvas,info,visible,sx*dpr,items,sy*dpr);
        if(!alive)return;
        target.width=canvas.width;target.height=canvas.height;
        Object.assign(target.style,{left:`${left}px`,top:`${top}px`,width:`${width}px`,height:`${height}px`});
        const targetCtx = target.getContext('2d');
        if (targetCtx) { targetCtx.imageSmoothingEnabled = false; targetCtx.drawImage(canvas, 0, 0); }
        setError("");
      }}catch(cause){if(alive)setError(String(cause));}
      finally{running=false;}
    };
    const schedule=()=>{pending=true;cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{void draw();});};
    const resize=new ResizeObserver(schedule);resize.observe(content);resize.observe(host);
    host.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule);schedule();
    return()=>{alive=false;cancelAnimationFrame(frame);resize.disconnect();host.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule);};
  },[info,region,items]);
  return <><canvas ref={ref} style={{position:'absolute',boxShadow:'none',imageRendering:'pixelated'}}/>{error?<span role="alert">{error}</span>:null}</>;
}
