//! Match only the scrolling pane. Unchanged sidebars must not vote for a vertical offset.
use image::RgbaImage;
#[derive(Clone,Copy,Debug,PartialEq)]
pub(super) enum Match{Still,Shift(i32),Uncertain}
#[derive(Clone,Copy,Debug,serde::Serialize)]
pub(super) struct Motion{pub left:u32,pub right:u32,pub top:u32,pub bottom:u32}
fn difference(a:&RgbaImage,ax:u32,ay:u32,b:&RgbaImage,bx:u32,by:u32)->f64{
    let p=a.get_pixel(ax,ay);let q=b.get_pixel(bx,by);
    (0..3).map(|c|f64::from(p[c].abs_diff(q[c]))).sum::<f64>()/3.0
}
fn row_error(a:&RgbaImage,ay:u32,b:&RgbaImage,by:u32,left:u32,right:u32)->f64{
    let count=(right-left).clamp(1,64);
    (0..count).map(|i|{let x=left+(u64::from(i)*u64::from(right-left)/u64::from(count)) as u32;difference(a,x,ay,b,x,by)}).sum::<f64>()/f64::from(count)
}
fn edge_style_bands(a:&RgbaImage,b:&RgbaImage)->(u32,u32){
    // Activating a native window repaints its whole caption. That thin full-width
    // stripe must not join otherwise fixed sidebars to the scrolling body.
    let broad=|y| (0..64).filter(|&c|{let x=c*(a.width()-1)/63;difference(a,x,y,b,x,y)>18.0}).count()>=48;
    let band=|bottom:bool|{
        let limit=(a.height()/5).max(1);let mut seen=false;let mut end=0;
        for n in 0..limit{let y=if bottom{a.height()-1-n}else{n};
            if broad(y){seen=true;end=n+1;}else if seen||n>=4{return end}
        }
        // A large changed picture reaching the edge is content, not caption styling.
        0
    };
    (band(false),band(true))
}
fn columns(a:&RgbaImage,b:&RgbaImage,anchor:u32)->Option<(u32,u32)>{
    let mut groups=Vec::new();let mut start=None;let mut last=0;let mut weight=0;
    let (top,bottom)=edge_style_bands(a,b);
    for x in (0..a.width()).step_by(3){
        let active=(top..a.height()-bottom).step_by(3).filter(|&y|difference(a,x,y,b,x,y)>18.0).count();
        if active>=5{
            if start.is_some()&&x-last>30{groups.push((start.take()?,last+3,weight));weight=0;}
            start.get_or_insert(x);last=x;weight+=active;
        }
    }
    if let Some(start)=start{groups.push((start,last+3,weight));}
    groups.into_iter().filter(|(left,right,_)|right-left>=15).max_by_key(|(left,right,weight)|{
        let distance=if anchor<*left{left-anchor}else{anchor.saturating_sub(*right)};
        *weight*1000/(100+distance as usize)
    }).map(|(left,right,_)|(left.saturating_sub(2),(right+2).min(a.width())))
}
pub(super) fn motion(a:&RgbaImage,b:&RgbaImage,anchor:u32)->Option<Motion>{
    let (left,right)=columns(a,b,anchor)?;
    let (edge_top,edge_bottom)=edge_style_bands(a,b);
    let changing=|y|{let count=(right-left).clamp(1,64);let changed=(0..count).filter(|&i|{let x=left+i*(right-left)/count;difference(a,x,y,b,x,y)>8.0}).count();
        changed>=(count as usize/16).max(2)&&row_error(a,y,b,y,left,right)>0.8};
    let top=(edge_top..a.height()-edge_bottom).find(|&y|changing(y))?;
    let bottom=(edge_top..a.height()-edge_bottom).rev().find(|&y|changing(y))?.saturating_add(1);
    Some(Motion{left,right,top,bottom})
}
fn edge(image:&RgbaImage,x:u32,y:u32)->f64{
    let nx=(x+2).min(image.width()-1);let ny=(y+1).min(image.height()-1);
    difference(image,x,y,image,nx,y).max(difference(image,x,y,image,x,ny))
}
pub(super) fn moving_area(a:&RgbaImage,b:&RgbaImage,anchor:u32,shift:i32)->Option<Motion>{
    let mut area=motion(a,b,anchor)?;
    let low=(area.top as i32).max(area.top as i32-shift);let high=(area.bottom as i32).min(area.bottom as i32-shift);
    let compatible=|x:u32|{
        let mut error=0.0;let mut count=0;
        for y in (low..high).step_by(2){let py=(y+shift) as u32;let value=difference(a,x,py,b,x,y as u32);
            if value>12.0||edge(a,x,py)>12.0||edge(b,x,y as u32)>12.0{error+=value;count+=1;}}
        count<4||error/f64::from(count)<12.0
    };
    // Repeating words and blank margins still belong to the moving pane; fixed ink stops expansion.
    while area.left>0&&compatible(area.left-1){area.left-=1;}
    while area.right<a.width()&&compatible(area.right){area.right+=1;}
    Some(area)
}
fn stationary_article_outside(a:&RgbaImage,b:&RgbaImage,area:Motion)->bool{
    // Motion detection deliberately crops to changed pixels. If only a GIF
    // animates, that crop contains no stationary article text to disprove a fake
    // scroll. Check textured central rows outside it, excluding fixed edge bars.
    let mut strips=vec![(0usize,0usize);a.height() as usize/48+1];
    for y in (a.height()/5..a.height()*4/5).step_by(2){
        if (area.top..area.bottom).contains(&y){continue}
        for col in 0..64{let x=area.left+col*(area.right-area.left)/64;
            if edge(a,x,y)>12.0||edge(b,x,y)>12.0{
                let entry=&mut strips[y as usize/48];entry.0+=1;
                if difference(a,x,y,b,x,y)<2.0{entry.1+=1;}
            }
        }
    }
    strips.iter().filter(|&&(all,same)|all>=16&&same*100>=all*99).count()>=3
}
pub(super) fn register_at(a:&RgbaImage,b:&RgbaImage,direction:i32,bands:Option<(u32,u32)>,anchor:u32)->Match{
    if a.dimensions()!=b.dimensions()||a.height()<40||a.width()<4{return Match::Uncertain}
    if a==b{return Match::Still}
    let Some(mut area)=motion(a,b,anchor)else{return if a==b{Match::Still}else{Match::Uncertain}};
    if stationary_article_outside(a,b,area){return Match::Still}
    if let Some((top,bottom))=bands{area.top=top;area.bottom=a.height()-bottom;}
    let samples=super::scroll_samples::Samples::new(a,b,area);
    let extent=area.bottom.saturating_sub(area.top+24) as i32;
    let preferred=score_offsets(&samples,direction,extent);
    if direction!=0&&preferred==Match::Uncertain{score_offsets(&samples,-direction.signum(),extent)}else{preferred}
}
fn score_offsets(samples:&super::scroll_samples::Samples,direction:i32,extent:i32)->Match{
    let signs:&[i32]=if direction==0{&[1,-1]}else if direction>0{&[1]}else{&[-1]};
    let mut strips=samples.strip_buffer();
    let mut coarse:Vec<_>=signs.iter().flat_map(|sign|(1..=extent).map(move|n|n*sign))
        .filter_map(|n|samples.score_into(n,true,&mut strips).map(|score|(score,n))).collect();
    coarse.sort_by(|a,b|a.0.total_cmp(&b.0));
    let mut seeds=Vec::new();for &(_,n) in &coarse{if seeds.iter().all(|old:&i32|(*old-n).abs()>7){seeds.push(n);}
        if seeds.len()==8{break}}
    let mut offsets:std::collections::BTreeSet<_>=signs.iter().flat_map(|sign|(1..=8.min(extent)).map(move|n|n*sign)).collect();
    // Animated content can change with no scrolling at all. It must compete
    // against a stationary alignment, rather than forcing a nonzero offset.
    offsets.insert(0);
    for n in seeds{for near in (n.abs()-3).max(1)..=(n.abs()+3).min(extent){offsets.insert(near*n.signum());}}
    let mut candidates:Vec<_>=offsets.into_iter().filter_map(|n|samples.score_into(n,false,&mut strips).map(|score|(score,n))).collect();
    candidates.sort_by(|a,b|a.0.total_cmp(&b.0));
    let Some(&(best,shift))=candidates.first()else{return Match::Uncertain};
    if best>=9.0{return Match::Uncertain}
    let ambiguity=if best<0.1{0.05}else{0.5};
    if candidates.iter().any(|&(value,other)|(other-shift).abs()>6&&value<best+ambiguity){return Match::Uncertain}
    if shift==0{Match::Still}else{Match::Shift(shift)}
}
#[cfg(test)]
pub(super) fn register(a:&RgbaImage,b:&RgbaImage,direction:i32,bands:Option<(u32,u32)>)->Match{
    register_at(a,b,direction,bands,a.width()/2)
}
#[cfg(test)]
pub(super) fn stationary_bands(a:&RgbaImage,b:&RgbaImage)->(u32,u32){
    let limit=a.height()/3;let (left,right)=columns(a,b,a.width()/2).unwrap_or((0,a.width()));
    let top=(0..limit).take_while(|&y|row_error(a,y,b,y,left,right)<0.8).count() as u32;
    let bottom=(0..limit).take_while(|&i|{let y=a.height()-i-1;row_error(a,y,b,y,left,right)<0.8}).count() as u32;
    (top,bottom)
}
#[cfg(test)]
#[path="scroll_match_tests.rs"]
mod tests;
