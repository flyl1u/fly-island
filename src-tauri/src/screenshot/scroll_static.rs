//! Extend fixed panes by inserting their background in the middle, without repeating their text.
use image::{Rgba,RgbaImage};
use super::scroll_match::Motion;
pub(super) fn backgrounds(frame:&RgbaImage,area:Motion)->Vec<Rgba<u8>>{
    (0..frame.width()).map(|x|{
        let mut colors=std::collections::HashMap::<u32,(usize,Rgba<u8>)>::new();
        for y in (area.top..area.bottom).step_by(4){
            // The representative must be the actual dominant colour. Taking the
            // first pixel of a quantized bin spreads a faint cursor/antialias tint
            // across an entire extended sidebar even though almost all rows are white.
            let p=*frame.get_pixel(x,y);let key=(u32::from(p[0])<<16)|(u32::from(p[1])<<8)|u32::from(p[2]);
            colors.entry(key).or_insert((0,p)).0+=1;
        }
        colors.into_values().max_by_key(|(count,_)|*count).map_or(Rgba([255,255,255,255]),|(_,pixel)|pixel)
    }).collect()
}

pub(super) fn blank_sides(frame:&mut RgbaImage,area:Motion,background:&[Rgba<u8>]){
    for y in 0..frame.height(){for x in (0..area.left).chain(area.right..frame.width()){frame.put_pixel(x,y,background[x as usize]);}}
}
/// Prefer a shared page gap, so a video/photo fitting one viewport is taken from
/// a single frame instead of being cut again on every tiny wheel increment.
pub(super) fn seam(frame:&RgbaImage,area:Option<Motion>,position:i64,header:u32,low:i64,high:i64)->i64{
    let center=low+(high-low)/2;let Some(area)=area else{return center};
    let flat=|global:i64|{
        let y=global-position+i64::from(header);if y<1||y+1>=i64::from(frame.height()){return false}
        let mut min=[255u8;3];let mut max=[0u8;3];
        for row in y-1..=y+1{for col in 0..64{let x=area.left+col*(area.right-area.left)/64;let p=frame.get_pixel(x,row as u32);
            for c in 0..3{min[c]=min[c].min(p[c]);max[c]=max[c].max(p[c]);}
        }}
        (0..3).all(|c|max[c]-min[c]<=6)
    };
    for distance in 0..high-low{for candidate in [center-distance,center+distance]{
        if candidate>low&&candidate<high&&flat(candidate){return candidate}
    }}center
}
pub(super) fn split(frame:&RgbaImage,area:Motion,background:&[Rgba<u8>])->u32{
    let center=area.top+(area.bottom-area.top)/2;let mut best=(f64::INFINITY,center,1.0);
    for y in area.top..area.bottom.saturating_sub(2){
        let mut ink=0;let mut count=0;
        for row in y..y+3{for x in (0..area.left).chain(area.right..frame.width()).step_by(3){
            let pixel=frame.get_pixel(x,row);let bg=background[x as usize];count+=1;
            if (0..3).any(|channel|pixel[channel].abs_diff(bg[channel])>24){ink+=1;}
        }}
        let density=if count==0{0.0}else{f64::from(ink)/f64::from(count)};
        let score=density*1000.0+f64::from(y.abs_diff(center))/f64::from(frame.height());
        if score<best.0{best=(score,y,density);}
    }
    if best.2>0.05{area.bottom}else{best.1}
}
pub(super) struct Layout<'a>{pub area:Motion,pub top:&'a RgbaImage,pub bottom:&'a RgbaImage,pub background:&'a [Rgba<u8>],pub height:u64,pub split:u32}
pub(super) fn paint(frame:&mut RgbaImage,source_y:u32,height:u32,y:u64,layout:&Layout<'_>){
    let split=u64::from(layout.split);
    let gap=layout.height-u64::from(layout.top.height());
    for row in source_y..source_y+height{
        let global=y+u64::from(row-source_y);
        for x in (0..layout.area.left).chain(layout.area.right..frame.width()){
            let pixel=if global<split{*layout.top.get_pixel(x,global as u32)}
                else if global>=split+gap{*layout.bottom.get_pixel(x,(global-gap) as u32)}
                else{layout.background[x as usize]};
            frame.put_pixel(x,row,pixel);
        }
    }
}

#[cfg(test)]
mod tests{
    #[test]
    fn isolated_tinted_pixel_cannot_colour_an_extended_background(){
        let mut frame=image::RgbaImage::from_pixel(4,100,image::Rgba([255,255,255,255]));
        frame.put_pixel(1,0,image::Rgba([254,254,255,255]));
        let area=super::Motion{left:1,right:3,top:0,bottom:100};
        assert_eq!(super::backgrounds(&frame,area),vec![image::Rgba([255,255,255,255]);4]);
    }
}
