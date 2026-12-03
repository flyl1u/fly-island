import type { Progress } from "./api";
import { documentBitmap } from "./renderDocument";
export async function paintPreview(canvas:HTMLCanvasElement,progress:Progress,width:number,height:number){
  const scale=height/progress.height;
  canvas.width=width;canvas.height=height;
  const context=canvas.getContext("2d");if(!context)return;
  context.imageSmoothingEnabled=true;
  context.imageSmoothingQuality="high";
  context.fillStyle="#fff";context.fillRect(0,0,width,height);
  for(const tile of progress.previews){
    const start=Math.round(tile.y*scale),end=Math.round((tile.y+tile.height)*scale);
    if(end<=start)continue;
    const bitmap=await documentBitmap(tile.path);
    const ratio=bitmap.naturalHeight/(tile.sourceHeight??(tile.sourceY+tile.height));
    context.drawImage(bitmap,0,tile.sourceY*ratio,bitmap.naturalWidth,tile.height*ratio,0,start,width,end-start);
  }
}
