import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { hitAnnotation } from "../../features/screenshot/annotationEditing";
import { hitText, nodePoints } from "../../features/screenshot/annotations";
import { blurPadding, MAX_BLUR_SIZE } from "../../features/screenshot/blurGeometry";
import { arrowEndpointCursor } from "../../features/screenshot/arrowGeometry";
import { cropHit, cropNodes } from "../../features/screenshot/scroll/cropGeometry";
import { padDocumentRegion, paintDocument, paintDocumentMarks, type Region } from "../../features/screenshot/scroll/renderDocument";
import type { DocumentInfo } from "../../features/screenshot/scroll/api";
import type { EditorState } from "../screenshot/useScreenshotEditor";
import { useScreenshotGestures } from "../screenshot/useScreenshotGestures";
import { ScreenshotTextEditor } from "../screenshot/ScreenshotTextEditor";
import type { useDocumentCrop } from "./useDocumentCrop";
type Props={info:DocumentInfo;editor:EditorState;crop:ReturnType<typeof useDocumentCrop>;zoom:number;onZoom:(zoom:number)=>void;pinned:boolean;onCopy:()=>void};
export function DocumentCanvas({info,editor,crop,zoom,onZoom,pinned,onCopy}:Props){
  const canvas=useRef<HTMLCanvasElement>(null),host=useRef<HTMLDivElement>(null);
  const backdrop=useRef<{canvas:HTMLCanvasElement;regionKey:string;sourceRegion:Region}|null>(null),redraw=useRef(()=>{});
  const [viewport,setViewport]=useState({width:800,height:600}),[error,setError]=useState("");
  const [scroll,setScroll]=useState({key:"",x:0,y:0});const [cropCursor,setCropCursor]=useState("crosshair");
  const pan=useRef<{x:number;y:number;left:number;top:number}|null>(null);
  const full:Region={x:0,y:0,width:info.width,height:info.height};
  const bounds=pinned||crop.active?full:crop.crop??full;
  const key=`${bounds.x}:${bounds.y}:${bounds.width}:${bounds.height}:${crop.active}`;
  const maxX=Math.max(0,bounds.width-viewport.width/zoom),maxY=Math.max(0,bounds.height-viewport.height/zoom);
  const x=scroll.key===key?Math.min(scroll.x,maxX):0,y=scroll.key===key?Math.min(scroll.y,maxY):0;
  const dpr=Math.max(1,window.devicePixelRatio||1);
  const left=Math.round(Math.max(0,(viewport.width-bounds.width*zoom)/2)*dpr)/dpr;
  const origin={x:bounds.x+x,y:bounds.y+y};
  const at=(event:{clientX:number;clientY:number})=>{const box=host.current!.getBoundingClientRect();return{
    x:Math.max(bounds.x,Math.min(bounds.x+bounds.width,origin.x+(event.clientX-box.left-left)/zoom)),
    y:Math.max(bounds.y,Math.min(bounds.y+bounds.height,origin.y+(event.clientY-box.top)/zoom))};};
  const gestures=useScreenshotGestures(editor,at);
  const cssWidth=Math.min((bounds.width-x)*zoom,viewport.width),cssHeight=Math.min((bounds.height-y)*zoom,viewport.height);
  const pixelWidth=Math.max(1,Math.round(cssWidth*dpr)),pixelHeight=Math.max(1,Math.round(cssHeight*dpr));
  const region:Region={x:origin.x,y:origin.y,width:Math.min(bounds.width-x,viewport.width/zoom),height:Math.min(bounds.height-y,viewport.height/zoom)};
  const scale=zoom*dpr;
  const padding=pinned?0:Math.max(MAX_BLUR_SIZE*3,blurPadding(editor.items));
  const regionKey=`${region.x}:${region.y}:${region.width}:${region.height}:${scale}:${padding}`;
  redraw.current=()=>{const target=canvas.current,base=backdrop.current;if(!target||!base||base.regionKey!==regionKey)return;
    if(target.width!==pixelWidth)target.width=pixelWidth;if(target.height!==pixelHeight)target.height=pixelHeight;
    const context=target.getContext("2d");if(!context)return;
    context.clearRect(0,0,pixelWidth,pixelHeight);
    context.imageSmoothingEnabled=false;
    context.drawImage(base.canvas,Math.round((base.sourceRegion.x-region.x)*scale),Math.round((base.sourceRegion.y-region.y)*scale));
    if(!pinned)paintDocumentMarks(target,region,scale,[...editor.items.filter((_,index)=>index!==editor.editing?.index),...(editor.draft?[editor.draft]:[])],base.canvas,scale,base.sourceRegion);
  };
  useEffect(()=>{if(!host.current)return;const resize=new ResizeObserver(([entry])=>setViewport({width:Math.max(1,entry.contentRect.width),height:Math.max(1,entry.contentRect.height)}));resize.observe(host.current);return()=>resize.disconnect();},[]);
  useEffect(()=>{let valid=true;const target=canvas.current;if(!target)return;const offscreen=document.createElement("canvas");
    const region:Region={x:origin.x,y:origin.y,width:Math.min(bounds.width-x,viewport.width/zoom),height:Math.min(bounds.height-y,viewport.height/zoom)};
    const sourceRegion=padDocumentRegion(info,region,padding);
    void paintDocument(offscreen,info,sourceRegion,scale).then(()=>{
      if(!valid)return;backdrop.current={canvas:offscreen,regionKey,sourceRegion};redraw.current();setError("");
    }).catch(e=>{if(valid)setError(String(e));});return()=>{valid=false;};
  },[info,origin.x,origin.y,bounds.width,bounds.height,x,y,zoom,viewport,padding,scale,regionKey]);
  useLayoutEffect(()=>{redraw.current();},[editor.items,editor.draft,editor.editing?.index,pinned]);
  const draft=crop.draft;
  return <div className="document-canvas-wrap"><div ref={host} className="document-canvas-viewport" style={{cursor:pinned?"default":crop.active?cropCursor:gestures.canvasCursor}}
    onWheel={event=>{event.preventDefault();if(event.ctrlKey)onZoom(Math.max(.01,Math.min(8,zoom*(event.deltaY<0?1.1:1/1.1))));
      else if(editor.selected!==null&&!pinned&&!crop.active)gestures.onWheel(event,[]);
      else setScroll({key,x:Math.max(0,Math.min(maxX,x+(event.shiftKey?event.deltaY:event.deltaX)/zoom)),y:Math.max(0,Math.min(maxY,y+(event.shiftKey?0:event.deltaY)/zoom))});}}
    onPointerDown={event=>{if(pinned||event.button!==0||(event.target as HTMLElement).closest(".screenshot-text-input,[data-textbox]"))return;const point=at(event);
      if(crop.active){event.currentTarget.setPointerCapture(event.pointerId);crop.down(point,10/zoom,full);return;}
      if(editor.tool==="move"&&!editor.editing&&hitAnnotation(editor.items,point)===null){editor.setSelected(null);pan.current={x:event.clientX,y:event.clientY,left:x,top:y};event.currentTarget.setPointerCapture(event.pointerId);return;}
      gestures.onCanvasDown(event);}}
    onPointerMove={event=>{if(pinned)return;
      if(crop.active){const point=at(event),handle=draft?cropHit(draft,point,10/zoom):null;setCropCursor(handle?handle==="move"?"move":`${handle}-resize`:"crosshair");crop.move(point);return;}
      const p=pan.current;if(p){setScroll({key,x:Math.max(0,Math.min(maxX,p.left-(event.clientX-p.x)/zoom)),y:Math.max(0,Math.min(maxY,p.top-(event.clientY-p.y)/zoom))});return;}
      gestures.onCanvasMove(event);}}
    onPointerUp={()=>{crop.up();pan.current=null;gestures.onCanvasUp();}} onPointerCancel={()=>{crop.up();pan.current=null;gestures.onCanvasUp();}}
    onDoubleClick={event=>{if(pinned||(event.target as HTMLElement).closest(".screenshot-text-input"))return;if(crop.active){crop.apply();return;}const point=at(event),hit=hitText(editor.items,point);if(hit!==null){const text=editor.items[hit];if(text.kind==="text")editor.editExistingText(hit,text);}
      else if(hitAnnotation(editor.items,point)===null)onCopy();}}>
      <canvas ref={canvas} style={{position:"absolute",left,top:0,width:pixelWidth/dpr,height:pixelHeight/dpr,imageRendering:"pixelated",cursor:"inherit"}}/>
      {!pinned&&crop.active&&draft?<><div className="document-crop" style={{left:left+(draft.x-origin.x)*zoom,top:(draft.y-origin.y)*zoom,width:draft.width*zoom,height:draft.height*zoom}}>
        <span className="document-crop-size">{Math.round(draft.width)} × {Math.round(draft.height)} px</span></div>
        {cropNodes(draft).map(node=><i key={node.key} className="document-node document-crop-node" data-crop-handle={node.key} style={{left:left+(node.point.x-origin.x)*zoom-4,top:(node.point.y-origin.y)*zoom-4}}/>)}</>:null}
      {!pinned&&!crop.active&&editor.selectedItem?nodePoints(editor.selectedItem).map(node=><i key={node.key} className="document-node" data-node={node.key}
        style={{left:left+(node.point.x-origin.x)*zoom-4,top:(node.point.y-origin.y)*zoom-4,cursor:editor.selectedItem?.kind==="arrow"?arrowEndpointCursor(editor.selectedItem.from,editor.selectedItem.to):`${node.key}-resize`}}
        onPointerDown={gestures.startNode(node.key)} onPointerMove={gestures.onNodeMove} onPointerUp={e=>{e.stopPropagation();editor.drag.current=null;editor.setDragging(false);}}/>):null}
      {!pinned&&!crop.active?<div className="document-text-layer" style={{left,transform:`scale(${zoom}) translate(${-origin.x}px,${-origin.y}px)`,"--document-zoom":zoom} as CSSProperties}>
        <ScreenshotTextEditor editor={editor} rect={full} point={at}/></div>:null}
      {error?<p role="alert">{error}</p>:null}
    </div><input className="document-scrollbar" aria-label="↕" aria-orientation="vertical" type="range" min={0} max={maxY||1} value={y} step={1} disabled={maxY<=0} onChange={e=>setScroll({key,x,y:Number(e.target.value)})}/></div>;
}
