import type { Progress } from "./api";
import { documentBitmap } from "./renderDocument";
/** One viewport bitmap, with shared integer edges, avoids fractional DOM gaps between strips. */
export async function paintPreview(canvas:HTMLCanvasElement,progress:Progress,top:number,height:number){
  const scale=128/progress.width;
  canvas.width=128;canvas.height=Math.max(1,Math.ceil(height));
  const context=canvas.getContext("2d");if(!context)return;
  context.fillStyle="#fff";context.fillRect(0,0,128,canvas.height);
  for(const tile of progress.previews){
    const start=Math.round(tile.y*scale),end=Math.round((tile.y+tile.height)*scale);
    if(end<=top||start>=top+height||end<=start)continue;
    const bitmap=await documentBitmap(tile.path);
    const ratio=bitmap.naturalHeight/(tile.sourceHeight??(tile.sourceY+tile.height));
    context.drawImage(bitmap,0,tile.sourceY*ratio,bitmap.naturalWidth,tile.height*ratio,0,start-top,128,end-start);
  }
}
