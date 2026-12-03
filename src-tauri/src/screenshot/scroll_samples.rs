//! Cache probe pixels and edges once, rather than rereading image neighbourhoods for every offset.
use image::RgbaImage;
use super::scroll_match::Motion;
pub(super) struct Samples{a:Vec<([u8;3],bool)>,b:Vec<([u8;3],bool)>,blocked:Vec<bool>,area:Motion}
fn difference(a:[u8;3],b:[u8;3])->f64{(0..3).map(|i|f64::from(a[i].abs_diff(b[i]))).sum::<f64>()/3.0}
impl Samples{
    pub fn new(a:&RgbaImage,b:&RgbaImage,area:Motion)->Self{
        let pixels=|image:&RgbaImage|{let mut out=Vec::with_capacity(image.height() as usize*64);
            for y in 0..image.height(){for col in 0..64{let x=area.left+(col*(area.right-area.left))/64;
                let p=image.get_pixel(x,y).0;let rgb=[p[0],p[1],p[2]];
                let right=image.get_pixel((x+2).min(image.width()-1),y).0;let below=image.get_pixel(x,(y+1).min(image.height()-1)).0;
                out.push((rgb,difference(rgb,[right[0],right[1],right[2]])>12.0||difference(rgb,[below[0],below[1],below[2]])>12.0));
            }}out};
        let pa=pixels(a);let pb=pixels(b);
        let blocked=stationary_marks(&pa,&pb,area.right-area.left);
        Self{a:pa,b:pb,blocked,area}
    }
    pub fn strip_buffer(&self) -> Vec<(f64, usize, usize)> {
        vec![(0.0, 0usize, 0usize); self.a.len() / 64 / 48 + 1]
    }
    #[cfg(test)]
    pub fn score(&self, shift: i32, coarse: bool) -> Option<f64> {
        let mut strips = self.strip_buffer();
        self.score_into(shift, coarse, &mut strips)
    }
    pub fn score_into(&self, shift: i32, coarse: bool, strips: &mut [(f64, usize, usize)]) -> Option<f64> {
        let low=(self.area.top as i32).max(self.area.top as i32-shift);let high=(self.area.bottom as i32).min(self.area.bottom as i32-shift);
        if high-low<((self.area.bottom-self.area.top)/5).max(24) as i32{return None}
        let mut total=0.0;let mut evidence=0;let mut rows=0;
        strips.fill((0.0, 0, 0));
        // Unchanged rows also contain evidence against a wrong offset (white gaps and glyph interiors).
        // Dense final verification avoids 1px drift from sampling only changed glyph edges.
        for y in (low..high).step_by(if coarse{((high-low)/80).max(1) as usize}else{1}){
            let mut count=0;
            for col in (0..64).step_by(if coarse{2}else{1}){let ai=(y+shift) as usize*64+col;let bi=y as usize*64+col;
                if self.blocked[ai]||self.blocked[bi]{continue}
                let (a,ae)=self.a[ai];let (b,be)=self.b[bi];let d=difference(a,b);
                // A cursor halo can affect a few probes on otherwise blank rows.
                // Weight evidence pixels equally;
                // equal weighting per row lets that halo outweigh whole text lines.
                if d>12.0||ae||be{total+=d;count+=1;let strip=&mut strips[y as usize/48];strip.0+=d;strip.1+=1;}}
            if count>0{rows+=1;evidence+=count;strips[y as usize/48].2+=1;}
        }
        let (min_rows, min_evidence) = if coarse { (2, 12) } else { (6, 40) };
        if rows < min_rows || evidence < min_evidence { return None }
        // Sparse text has few edge rows. Dropping the worst 10% can discard every
        // row disproving a 1px-wrong alignment and accumulate drift over a long image.
        // A short accidental match in repeated paragraphs needs cleaner evidence
        // than a match spanning most of the viewport. Do not reward cropped-away errors.
        let ordinary=total/f64::from(evidence);
        // A GIF, video or lazy-loaded photo can change while the surrounding article
        // moves correctly. Require several independently aligned, textured strips;
        // blank rows never count as agreement. Keep the ordinary dense score for
        // sparse scenes instead of discarding their few contradictory glyph rows.
        let textured:Vec<_>=strips.iter().filter(|(_,n,r)|*n>=8&&*r>=2).collect();
        let good:Vec<_>=textured.iter().filter(|(e,n,_)|e/(*n as f64)<2.5).collect();
        let count:usize=good.iter().map(|(_,n,_)|*n).sum();
        let robust=if good.len()>=3&&good.len()*3>=textured.len()&&count>=80{
            let error:f64=good.iter().map(|(e,_,_)|*e).sum();
            error/count as f64+4.0*(1.0-good.len() as f64/textured.len() as f64)
        }else{f64::INFINITY};
        Some(ordinary.min(robust)*f64::from(self.area.bottom-self.area.top)/f64::from(high-low))
    }
}

/// Small stationary coloured marks (cursor spotlights, touch indicators) are screen overlays,
/// not page ink. Preserve large photographic regions and never mask a substantial part of a frame.
fn stationary_marks(a:&[([u8;3],bool)],b:&[([u8;3],bool)],width:u32)->Vec<bool>{
    let h=a.len()/64;let mut pending:Vec<_>=a.iter().zip(b).map(|((p,_),(q,_))|{
        let chroma=p.iter().max().copied().unwrap_or(0)-p.iter().min().copied().unwrap_or(0);
        chroma>12&&difference(*p,*q)<5.0
    }).collect();let mut marks=vec![false;a.len()];
    for seed in 0..a.len(){if !pending[seed]{continue}pending[seed]=false;
        let mut group=vec![seed];let mut read=0;let (mut left,mut right,mut top,mut bottom)=(seed%64,seed%64,seed/64,seed/64);
        while read<group.len(){let at=group[read];read+=1;let (x,y)=(at%64,at/64);
            left=left.min(x);right=right.max(x);top=top.min(y);bottom=bottom.max(y);
            for (nx,ny) in [(x.saturating_sub(1),y),((x+1).min(63),y),(x,y.saturating_sub(1)),(x,(y+1).min(h-1))]{
                let next=ny*64+nx;if pending[next]{pending[next]=false;group.push(next);}
            }
        }
        if group.len()>=12&&(right-left+1) as u64*u64::from(width)<=160*64&&bottom-top<180{
            for at in group{marks[at]=true;}
        }
    }
    let mut sums=vec![0u32;(h+1)*65];
    for y in 0..h{let mut row=0;for x in 0..64{row+=u32::from(marks[y*64+x]);sums[(y+1)*65+x+1]=sums[y*65+x+1]+row;}}
    let mut blocked=vec![false;a.len()];let mut count=0;
    for y in 0..h{for x in 0usize..64{let (l,r,t,b)=(x.saturating_sub(2),(x+3).min(64),y.saturating_sub(24),(y+25).min(h));
        if sums[b*65+r]+sums[t*65+l]>sums[t*65+r]+sums[b*65+l]{blocked[y*64+x]=true;count+=1;}
    }}
    if count>a.len()/10{blocked.fill(false);}blocked
}
