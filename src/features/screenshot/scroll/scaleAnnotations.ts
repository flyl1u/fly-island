import type { Annotation, Point } from "../annotations";
import { isBlur } from "../blurGeometry.ts";
export function scaleAnnotations(items:Annotation[],sx:number,sy:number):Annotation[]{
  const point=(p:Point)=>({x:p.x*sx,y:p.y*sy});
  return items.map(item=>{
    if(item.kind==="pen"||item.kind==="polyline")return {...item,points:item.points.map(point),width:item.width*sx};
    if(item.kind==="text")return {...item,at:point(item.at),size:item.size*sy,w:item.w===undefined?undefined:item.w*sx,h:item.h===undefined?undefined:item.h*sy};
    if(item.kind==="number")return {...item,at:point(item.at),size:item.size*sx};
    if(isBlur(item)){
      const size=item.size*sx;
      return "points" in item
        ? {...item,size,points:item.points.map(point),brushWidth:item.brushWidth*sx}
        : {...item,size,from:point(item.from),to:point(item.to)};
    }
    return {...item,from:point(item.from),to:point(item.to),width:item.width*sx};
  });
}
/** Existing marks follow their original content when upward capture prepends new pixels. */
export function positionAnnotations(items:Annotation[],frameHeight:number,height:number,offset:number,header:number,footer:number,motion?:{left:number;right:number},split=header+(frameHeight-header-footer)/2):Annotation[]{
  const point=(p:Point)=>{
    const fixed=motion&&(p.x<motion.left||p.x>=motion.right);
    return {...p,y:p.y<header?p.y:p.y>=frameHeight-footer?p.y+height-frameHeight:fixed?(p.y<split?p.y:p.y+height-frameHeight):p.y+offset};
  };
  return items.map(item=>"from" in item?{...item,from:point(item.from),to:point(item.to)}:"points" in item?{...item,points:item.points.map(point)}:{...item,at:point(item.at)});
}
