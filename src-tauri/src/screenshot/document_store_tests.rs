use super::*;
fn fixture()->Document{
    fixture_for(&RgbaImage::from_pixel(64,100,image::Rgba([11,22,33,255])))
}
pub(in crate::screenshot) fn fixture_for(frame: &RgbaImage) -> Document {
    let id=format!("test-{}",getrandom::u64().unwrap());let base=std::env::temp_dir().join("fly-document-tests");let root=base.join(&id);
    std::fs::create_dir_all(&root).unwrap();let initial=root.join("capture-1.png");
    let (width, height) = frame.dimensions();
    frame.save(&initial).unwrap();
    for name in ["edge-top.png", "edge-bottom.png"] { frame.save(root.join(name)).unwrap(); }
    Document{id,base,root,width,frame_height:height,initial:initial.clone(),pieces:vec![Piece{path:initial,y:0,source_y:0,height,id:1,source_height:height}],
        top:0,bottom:0,minimum:0,maximum:i64::from(height),position:0,next:2,live:false,status:String::new(),revision:0,export:None,exported:None,annotations:"[]".into(),view:"edit".into(),motion:None,background:Vec::new(),static_finished:false,static_split:None}
}
#[test]
fn bidirectional_scroll_only_appends_new_rows_and_keeps_bands_once(){
    let mut doc=fixture();doc.establish_bands(10,10);let image=image::RgbaImage::from_pixel(64,100,image::Rgba([44,55,66,255]));
    assert!(doc.append(&image,30).unwrap());assert_eq!(doc.info().height,130);
    assert!(!doc.append(&image,-20).unwrap());assert_eq!(doc.info().height,130);
    assert!(doc.append(&image,-25).unwrap());assert_eq!(doc.info().height,145);
    assert!(!doc.append(&image,45).unwrap());assert_eq!(doc.info().height,145);
    let info=doc.info();let mut row=0;for tile in info.tiles{assert_eq!(tile.y,row);row+=u64::from(tile.height);}assert_eq!(row,145);
    let path=super::super::document_export::original_png(&doc).unwrap();let output=image::open(path).unwrap();assert_eq!(output.height(),145);
    let root=doc.root.clone();drop(doc);assert!(!root.exists());
}
#[test]
fn failed_alignment_preserves_position_and_previous_data(){
    let mut doc=fixture();let image=image::RgbaImage::new(64,100);
    assert!(doc.append(&image,200).is_err());assert_eq!(doc.position,0);assert_eq!(doc.info().height,100);
}

#[test]
fn first_upward_capture_keeps_the_fixed_header_once() {
    let scene = |offset: u32| RgbaImage::from_fn(64, 100, |x, y| {
        if y < 12 { return image::Rgba([15, 20, 25, 255]); }
        let row = y + offset;
        let color = ((x * 23 + row * 59 + (x / 3) * (row / 7) * 13) % 211) as u8;
        image::Rgba([color, color, color, 255])
    });
    let mut doc = fixture();
    let first = scene(51);
    let next = scene(15);
    first.save(&doc.initial).unwrap();
    for name in ["edge-top.png", "edge-bottom.png"] { first.save(doc.root.join(name)).unwrap(); }
    doc.observe_motion(&first, &next, 32, -36);
    doc.append(&next, -36).unwrap();
    doc.finish_static().unwrap();
    let output = image::open(super::super::document_export::original_png(&doc).unwrap()).unwrap().into_rgba8();
    let expected = RgbaImage::from_fn(64, 136, |x, y| {
        if y < 100 { *next.get_pixel(x, y) } else { *first.get_pixel(x, y - 36) }
    });
    assert_eq!(output.dimensions(), expected.dimensions());
    for (row, (actual, expected)) in output.rows().zip(expected.rows()).enumerate() {
        assert!(actual.eq(expected), "row {row}");
    }
}
#[test]
fn stationary_panes_gain_background_between_original_top_and_bottom_instead_of_repeated_text(){
    let scene=|offset:u32|image::RgbaImage::from_fn(64,100,|x,y|{
        if !(10..90).contains(&y){return image::Rgba([210,210,210,255])}
        if x<20{return if (20..26).contains(&y){image::Rgba([10,10,10,255])}else{image::Rgba([230,235,240,255])}}
        if x>=44{return if (70..76).contains(&y){image::Rgba([20,20,20,255])}else{image::Rgba([255,255,255,255])}}
        image::Rgba([((y+offset)%200) as u8,80,120,255])
    });
    let mut doc=fixture();let first=scene(0);first.save(&doc.initial).unwrap();
    for name in ["edge-top.png","edge-bottom.png"]{first.save(doc.root.join(name)).unwrap();}
    let area=super::super::scroll_match::Motion{left:20,right:44,top:10,bottom:90};
    doc.establish_bands(10,10);doc.background=super::super::scroll_static::backgrounds(&first,area);doc.motion=Some(area);
    doc.append(&scene(40),40).unwrap();doc.append(&scene(80),40).unwrap();doc.finish_static().unwrap();
    let path=super::super::document_export::original_png(&doc).unwrap();let output=image::open(path).unwrap().into_rgba8();
    assert_eq!(output.dimensions(),(64,180));
    assert_eq!(output.get_pixel(2,22).0,[10,10,10,255]);
    assert_eq!(output.get_pixel(2,102).0,[230,235,240,255]);
    assert_eq!(output.get_pixel(60,112).0,[255,255,255,255]);
    assert_eq!(output.get_pixel(60,152).0,[20,20,20,255]);
    assert_eq!(output.get_pixel(30,145).0,[145,80,120,255]);
}

fn article(offset:i32)->RgbaImage{
    RgbaImage::from_fn(320,420,|x,y|{
        if y<40{return image::Rgba([225,225,225,255])}
        if y>=340{
            let ink=y==340||((18..35).contains(&x)&&(358..382).contains(&y))||((70..295).contains(&x)&&(374..389).contains(&y)&&x%9<5);
            return if ink{image::Rgba([160,25,25,255])}else{image::Rgba([255,255,255,255])}
        }
        article_pixel(x,y as i32-40+offset)
    })
}
fn article_pixel(x:u32,y:i32)->image::Rgba<u8>{
    let line=y.div_euclid(80);let row=y.rem_euclid(80);let column=x.saturating_sub(36);let code=(line*73+(column/8) as i32*19+7).rem_euclid(251);
    let ink=(36..290).contains(&x)&&(10..24).contains(&row)&&column%8<6&&(code>>(column%7))&1==1;
    if ink{image::Rgba([24,24,24,255])}else{image::Rgba([255,255,255,255])}
}
#[test]
fn sparse_article_micro_scrolls_preserve_every_row_and_include_sticky_footer_only_once(){
    let mut doc=fixture();let first=article(0);doc.width=320;doc.frame_height=420;doc.maximum=420;
    doc.pieces[0].height=420;doc.pieces[0].source_height=420;first.save(&doc.initial).unwrap();
    for name in ["edge-top.png","edge-bottom.png"]{first.save(doc.root.join(name)).unwrap();}
    let first_footer=article(0);let mut previous=first;let mut position=0;let mut minimum=0;let mut maximum=0;
    for next in [2i32,7,15,40,90,160,240,200,260,180,300,180,40,-40,20]{
        let current=article(next);let delta=next-position;
        if delta.abs()>=280{continue}
        let began=std::time::Instant::now();
        assert_eq!(super::super::scroll_match::register_at(&previous,&current,delta.signum(),None,160),super::super::scroll_match::Match::Shift(delta),"offset {position} -> {next}");
        println!("sparse registration {}x{} delta={delta}: {:?}",current.width(),current.height(),began.elapsed());
        doc.observe_motion(&previous,&current,160,delta);doc.append(&current,delta).unwrap();
        minimum=minimum.min(next);maximum=maximum.max(next);
        let output=super::super::document_export::original_png(&doc).unwrap();let actual=image::open(output).unwrap().into_rgba8();
        assert_eq!(actual.height(),(420+maximum-minimum) as u32);
        for y in 0..actual.height(){for x in 0..320{
            let expected=if y<40{image::Rgba([225,225,225,255])}else if y>=actual.height()-80{*first_footer.get_pixel(x,y-(actual.height()-420))}else{article_pixel(x,y as i32-40+minimum)};
            assert_eq!(*actual.get_pixel(x,y),expected,"missing/duplicated content at {x},{y}, scroll offset {next}");
        }}
        previous=current;position=next;
    }
    doc.finish_static().unwrap();let path=super::super::document_export::original_png(&doc).unwrap();let output=image::open(path).unwrap().into_rgba8();
    assert_eq!((0..output.height()).filter(|&y|output.get_pixel(20,y).0==[160,25,25,255]).count(),25,"sticky footer must occur only once after final processing");
    assert!(doc.pieces.iter().map(|p|u64::from(p.source_height)).sum::<u64>()<=doc.info().height+u64::from(doc.frame_height)*2,"retained image pixels must stay proportional to content, not capture count");
}

#[test]
fn animated_photo_is_not_cut_into_different_frames_by_micro_scrolls(){
    let scene=|offset:i32,phase:u8|RgbaImage::from_fn(320,420,|x,y|{
        let global=y as i32+offset;
        if (80..290).contains(&global)&&(20..300).contains(&x){image::Rgba([phase,(x%180) as u8,(global%180) as u8,255])}
        else{article_pixel(x,global)}
    });
    let mut doc=fixture();let first=scene(0,1);doc.width=320;doc.frame_height=420;doc.maximum=420;
    doc.pieces[0].height=420;doc.pieces[0].source_height=420;first.save(&doc.initial).unwrap();
    doc.motion=Some(super::super::scroll_match::Motion{left:0,right:320,top:0,bottom:420});
    doc.background=vec![image::Rgba([255,255,255,255]);320];
    for offset in (5..=300).step_by(5){doc.append(&scene(offset,(offset/5+1) as u8),5).unwrap();}
    let path=super::super::document_export::original_png(&doc).unwrap();let output=image::open(path).unwrap().into_rgba8();
    let phase=output.get_pixel(100,80)[0];
    for y in 80..290{for x in 20..300{assert_eq!(output.get_pixel(x,y).0,[phase,(x%180) as u8,(y%180) as u8,255],"photo was split at {x},{y}");}}
}

#[test]
fn preview_thumbnails_stay_sharp_without_upscaling_narrow_captures() {
    let dir = std::env::temp_dir().join(format!("fly-preview-thumb-{}", getrandom::u64().unwrap()));
    std::fs::create_dir_all(&dir).unwrap();

    let wide = RgbaImage::from_pixel(1200, 600, image::Rgba([10, 20, 30, 255]));
    let wide_path = dir.join("wide.png");
    write_thumbnail(&wide, &wide_path).unwrap();
    let wide_out = image::open(&wide_path).unwrap();
    assert_eq!((wide_out.width(), wide_out.height()), (PREVIEW_MAX_WIDTH, 240));

    let narrow = RgbaImage::from_pixel(240, 120, image::Rgba([40, 50, 60, 255]));
    let narrow_path = dir.join("narrow.png");
    write_thumbnail(&narrow, &narrow_path).unwrap();
    let narrow_out = image::open(&narrow_path).unwrap();
    assert_eq!((narrow_out.width(), narrow_out.height()), (240, 120));

    let _ = std::fs::remove_dir_all(&dir);
}
