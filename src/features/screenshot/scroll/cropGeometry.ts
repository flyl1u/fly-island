import type { Point } from "../annotations";
import type { Region } from "./renderDocument";
export type CropHandle="nw"|"n"|"ne"|"e"|"se"|"s"|"sw"|"w";
export function cropNodes(rect:Region){
  const x=rect.x,y=rect.y,r=x+rect.width,b=y+rect.height,cx=(x+r)/2,cy=(y+b)/2;
  return [{key:"nw",point:{x,y}},{key:"n",point:{x:cx,y}},{key:"ne",point:{x:r,y}},
    {key:"e",point:{x:r,y:cy}},{key:"se",point:{x:r,y:b}},{key:"s",point:{x:cx,y:b}},
    {key:"sw",point:{x,y:b}},{key:"w",point:{x,y:cy}}] as {key:CropHandle;point:Point}[];
}
export function cropHit(rect:Region,at:Point,tolerance:number):CropHandle|"move"|null{
  const node=cropNodes(rect).find(n=>Math.hypot(at.x-n.point.x,at.y-n.point.y)<=tolerance);
  if(node)return node.key;
  return at.x>=rect.x&&at.y>=rect.y&&at.x<=rect.x+rect.width&&at.y<=rect.y+rect.height?"move":null;
}
export function transformCrop(rect:Region,handle:CropHandle|"move",dx:number,dy:number,bounds:Region):Region{
  const maxX=bounds.x+bounds.width,maxY=bounds.y+bounds.height;
  if(handle==="move")return {...rect,x:Math.min(maxX-rect.width,Math.max(bounds.x,rect.x+dx)),y:Math.min(maxY-rect.height,Math.max(bounds.y,rect.y+dy))};
  let left=rect.x,top=rect.y,right=left+rect.width,bottom=top+rect.height;
  if(handle.includes("w"))left=Math.max(bounds.x,Math.min(right-1,left+dx));
  if(handle.includes("e"))right=Math.min(maxX,Math.max(left+1,right+dx));
  if(handle.includes("n"))top=Math.max(bounds.y,Math.min(bottom-1,top+dy));
  if(handle.includes("s"))bottom=Math.min(maxY,Math.max(top+1,bottom+dy));
  return {x:left,y:top,width:right-left,height:bottom-top};
}
export function cropBetween(a:Point,b:Point):Region{return{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)};}
