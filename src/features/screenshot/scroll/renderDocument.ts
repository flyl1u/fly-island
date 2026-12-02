import { drawAnnotation, type Annotation } from "../annotations";
import type { DocumentInfo } from "./api";
import { documentImage } from "./api";
export type Region={x:number;y:number;width:number;height:number};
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
  const context=canvas.getContext("2d",{willReadFrequently:items.some(item=>item.kind==="mosaic")});
  if(!context)throw new Error("Canvas unavailable");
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
export function paintDocumentMarks(canvas:HTMLCanvasElement,region:Region,scale:number,items:Annotation[],source:HTMLCanvasElement=canvas,scaleY=scale){
  const context=canvas.getContext("2d");if(!context)return;
  // Mosaic samples the source before other marks; cell alignment is in document coordinates.
  const pixels=items.some(item=>item.kind==="mosaic")?source.getContext("2d")?.getImageData(0,0,source.width,source.height):null;
  for(const item of items){
    if(item.kind!=="mosaic"){
      context.save();context.scale(1,scaleY/scale);context.translate(-region.x*scale,-region.y*scale);drawAnnotation(context,item,scale);context.restore();continue;
    }
    if(!pixels)continue;
    const left=Math.min(item.from.x,item.to.x),top=Math.min(item.from.y,item.to.y),right=Math.max(item.from.x,item.to.x),bottom=Math.max(item.from.y,item.to.y);
    const grain=Math.max(4,item.size);
    for(let y=top+Math.max(0,Math.floor((region.y-top)/grain))*grain;y<Math.min(bottom,region.y+region.height);y+=grain){
      for(let x=left+Math.max(0,Math.floor((region.x-left)/grain))*grain;x<Math.min(right,region.x+region.width);x+=grain){
        const px=Math.min(pixels.width-1,Math.max(0,Math.round((x+grain/2-region.x)*scale))),py=Math.min(pixels.height-1,Math.max(0,Math.round((y+grain/2-region.y)*scaleY)));
        const i=(py*pixels.width+px)*4;context.fillStyle=`rgb(${pixels.data[i]},${pixels.data[i+1]},${pixels.data[i+2]})`;
        context.fillRect((Math.max(left,x)-region.x)*scale,(Math.max(top,y)-region.y)*scaleY,Math.min(grain,right-x)*scale,Math.min(grain,bottom-y)*scaleY);
      }
    }
  }
}
export function clearDocumentImages(){cache.clear();}
