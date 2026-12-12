import { drawAnnotation, type Annotation } from "../annotations";
import { blurPadding } from "../blurGeometry";
import type { DocumentInfo } from "./api";
import { documentImage } from "./api";
export type Region={x:number;y:number;width:number;height:number};

export function padDocumentRegion(info: DocumentInfo, region: Region, padding: number): Region {
  const x = Math.max(0, region.x - padding);
  const y = Math.max(0, region.y - padding);
  return { x, y, width: Math.min(info.width, region.x + region.width + padding) - x,
    height: Math.min(info.height, region.y + region.height + padding) - y };
}

const cache=new Map<string,{pending:Promise<HTMLImageElement>;pixels:number}>();
const PIXEL_BUDGET=8*1024*1024;
function trimImages(keep:string){
  let pixels=[...cache.values()].reduce((sum,item)=>sum+item.pixels,0);
  for(const [path,item] of cache){if(pixels<=PIXEL_BUDGET)break;if(path!==keep&&item.pixels){cache.delete(path);pixels-=item.pixels;}}
}
export function documentBitmap(path:string){
  const cached=cache.get(path);if(cached){cache.delete(path);cache.set(path,cached);return cached.pending;}
  const pending=documentImage(path).then(bytes=>new Promise<HTMLImageElement>((resolve,reject)=>{
    const url=URL.createObjectURL(new Blob([bytes],{type:"image/png"}));const img=new Image();
    img.onload=()=>{URL.revokeObjectURL(url);entry.pixels=img.naturalWidth*img.naturalHeight;if(cache.get(path)===entry)trimImages(path);resolve(img);};
    img.onerror=()=>{URL.revokeObjectURL(url);cache.delete(path);reject(new Error("Image load failed"));};img.src=url;
  })).catch(error=>{if(cache.get(path)===entry)cache.delete(path);throw error;});
  const entry={pixels:0,pending};cache.set(path,entry);return pending;
}
export async function paintDocument(canvas:HTMLCanvasElement,info:DocumentInfo,region:Region,scale:number,items:Annotation[]=[],scaleY=scale){
  canvas.width=Math.max(1,Math.ceil(region.width*scale));canvas.height=Math.max(1,Math.ceil(region.height*scaleY));
  const context=canvas.getContext("2d");
  if(!context)throw new Error("Canvas unavailable");
  const padding = blurPadding(items);
  if (padding) {
    const source = document.createElement("canvas");
    const padded = padDocumentRegion(info, region, padding);
    await paintDocument(source, info, padded, scale, [], scaleY);
    context.imageSmoothingEnabled = false;
    context.drawImage(source, Math.round((padded.x - region.x) * scale), Math.round((padded.y - region.y) * scaleY));
    paintDocumentMarks(canvas, region, scale, items, source, scaleY, padded);
    return;
  }
  const exactCopy = Math.abs(scale - 1) < 1e-6 && Math.abs(scaleY - 1) < 1e-6 && Number.isInteger(region.x) && Number.isInteger(region.y);
  context.imageSmoothingEnabled = !exactCopy;
  if (!exactCopy) context.imageSmoothingQuality = "high";
  context.fillStyle="#fff";context.fillRect(0,0,canvas.width,canvas.height);
  for(const tile of info.tiles){
    const top=Math.max(tile.y,region.y),bottom=Math.min(tile.y+tile.height,region.y+region.height);
    if(top>=bottom)continue;
    const source=await documentBitmap(tile.path);
    const first=Math.round((top-region.y)*scaleY),last=Math.round((bottom-region.y)*scaleY);
    if(last>first)context.drawImage(source,region.x,tile.sourceY+top-tile.y,region.width,bottom-top,0,first,canvas.width,last-first);
  }
  paintDocumentMarks(canvas,region,scale,items,canvas,scaleY);
}
/** Pointer updates only composite the already-painted viewport; no image IPC or decoding. */
export function paintDocumentMarks(
  canvas: HTMLCanvasElement, region: Region, scale: number, items: Annotation[],
  source = canvas, scaleY = scale, sourceRegion = region,
) {
  const context = canvas.getContext("2d");
  if (!context || !items.length) return;
  context.save();
  context.scale(1, scaleY / scale);
  context.translate(-region.x * scale, -region.y * scale);
  const offset = { x: -sourceRegion.x, y: -sourceRegion.y };
  for (const item of items) {
    drawAnnotation(context, item, scale, source, offset, scaleY);
  }
  context.restore();
}
export function clearDocumentImages(){cache.clear();}
