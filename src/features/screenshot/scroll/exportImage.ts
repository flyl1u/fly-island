import type { Annotation } from "../annotations";
import { loadScreenshotSettings } from "../storage";
import { drawWatermark } from "../watermark";
import { ensureWatermarkImage } from "../watermarkImage";
import { exportDocument, type DocumentInfo } from "./api";
import { paintDocument, type Region } from "./renderDocument";
/** Strip export avoids the browser's maximum canvas height and full-image RGBA allocation. */
export async function exportImage(info:DocumentInfo,crop:Region,items:Annotation[],watermark=false){
  const region={x:Math.round(crop.x),y:Math.round(crop.y),width:Math.round(crop.width),height:Math.round(crop.height)};
  const settings=loadScreenshotSettings();
  const applyWatermark=watermark&&settings.watermarkEnabled;
  const image=applyWatermark?await ensureWatermarkImage(settings):null;
  await exportDocument("begin",region.width,region.height);
  const canvas=document.createElement("canvas");
  for(let row=0;row<region.height;row+=1024){
    const height=Math.min(1024,region.height-row);
    const strip={...region,y:region.y+row,height};
    await paintDocument(canvas,info,strip,1,items);
    if(applyWatermark){
      const context=canvas.getContext("2d");
      if(context)drawWatermark(context,canvas.width,canvas.height,settings,{image,view:{offsetX:strip.x-region.x,offsetY:strip.y-region.y,fullWidth:region.width,fullHeight:region.height}});
    }
    const png=canvas.toDataURL("image/png").split(",")[1];await exportDocument("append",undefined,undefined,png);
  }
  const exported=await exportDocument("finish");if(!exported)throw new Error("Export incomplete");return exported;
}
