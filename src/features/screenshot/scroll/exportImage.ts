import type { Annotation } from "../annotations";
import { exportDocument, type DocumentInfo } from "./api";
import { paintDocument, type Region } from "./renderDocument";
/** Strip export avoids the browser's maximum canvas height and full-image RGBA allocation. */
export async function exportImage(info:DocumentInfo,crop:Region,items:Annotation[]){
  const region={x:Math.round(crop.x),y:Math.round(crop.y),width:Math.round(crop.width),height:Math.round(crop.height)};
  await exportDocument("begin",region.width,region.height);
  const canvas=document.createElement("canvas");
  for(let row=0;row<region.height;row+=1024){
    const height=Math.min(1024,region.height-row);
    await paintDocument(canvas,info,{...region,y:region.y+row,height},1,items);
    const png=canvas.toDataURL("image/png").split(",")[1];await exportDocument("append",undefined,undefined,png);
  }
  const exported=await exportDocument("finish");if(!exported)throw new Error("Export incomplete");return exported;
}
