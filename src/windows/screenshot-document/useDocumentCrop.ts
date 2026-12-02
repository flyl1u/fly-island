import { useRef, useState } from "react";
import type { Point } from "../../features/screenshot/annotations";
import type { Region } from "../../features/screenshot/scroll/renderDocument";
import { cropBetween, cropHit, transformCrop, type CropHandle } from "../../features/screenshot/scroll/cropGeometry";
import type { EditorState } from "../screenshot/useScreenshotEditor";
export function useDocumentCrop(editor:EditorState){
  const [active,setActive]=useState(false),[crop,setCrop]=useState<Region|null>(null),[draft,setDraft]=useState<Region|null>(null);
  const drag=useRef<{at:Point;origin:Region;handle:CropHandle|"move"|null;bounds:Region}|null>(null);
  const cancel=()=>{setActive(false);setDraft(null);drag.current=null;};
  return {active,crop,draft,cancel,
    enable:()=>{if(editor.editing)editor.commitText(editor.editing);editor.setSelected(null);editor.setTool("move");setDraft(crop);setActive(true);},
    reset:()=>{setCrop(null);setDraft(null);},
    apply:()=>{if(!draft||draft.width<1||draft.height<1)return;const x=Math.round(draft.x),y=Math.round(draft.y);setCrop({x,y,width:Math.max(1,Math.round(draft.x+draft.width)-x),height:Math.max(1,Math.round(draft.y+draft.height)-y)});cancel();},
    down:(at:Point,tolerance:number,bounds:Region)=>{const handle=draft?cropHit(draft,at,tolerance):null;const origin=draft??cropBetween(at,at);drag.current={at,origin,handle,bounds};if(!handle)setDraft(cropBetween(at,at));},
    move:(at:Point)=>{const d=drag.current;if(d)setDraft(d.handle?transformCrop(d.origin,d.handle,at.x-d.at.x,at.y-d.at.y,d.bounds):cropBetween(d.at,at));},
    up:()=>{drag.current=null;},
  };
}
