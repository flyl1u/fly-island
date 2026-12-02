import type { Annotation } from "../annotations";
import { exportDocument, type DocumentInfo } from "./api";
import { paintDocument, type Region } from "./renderDocument";
/** Strip export avoids the browser's maximum canvas height and full-image RGBA allocation. */
export async function exportImage(info:DocumentInfo,crop:Region,items:Annotation[]){
  const region={x:Math.round(crop.x),y:Math.round(crop.y),width:Math.round(crop.width),height:Math.round(crop.height)};
  await exportDocument("begin",region.width,region.height);
  const canvas=document.createElement("canvas");
  const output=document.createElement("canvas");
  const padding=Math.ceil(Math.max(0,...items.filter(item=>item.kind==="mosaic").map(item=>item.size)));
  for(let row=0;row<region.height;row+=1024){
    const height=Math.min(1024,region.height-row),top=Math.max(0,region.y+row-padding),bottom=Math.min(info.height,region.y+row+height+padding);
    await paintDocument(canvas,info,{x:region.x,y:top,width:region.width,height:bottom-top},1,items);
    output.width=region.width;output.height=height;output.getContext("2d")!.drawImage(canvas,0,region.y+row-top,region.width,height,0,0,region.width,height);
    const png=output.toDataURL("image/png").split(",")[1];await exportDocument("append",undefined,undefined,png);
  }
  const exported=await exportDocument("finish");if(!exported)throw new Error("Export incomplete");return exported;
}
