use super::*;
fn page(offset: u32) -> RgbaImage {
    RgbaImage::from_fn(240, 320, |x, y| {
        let y = if !(24..296).contains(&y) { y } else { y + offset };
        let v = ((x * 17 + y * 31 + (x / 11) * (y / 7) * 13) % 233) as u8;
        image::Rgba([v, v.wrapping_add(41), v.wrapping_add(87), 255])
    })
}
#[test]
fn downward_and_upward_registration_recovers_exact_offsets() {
    let a = page(0); let b = page(53); let c = page(19);
    assert_eq!(register(&a, &b, 1, None), Match::Shift(53));
    assert_eq!(register(&b, &c, -1, Some((24,24))), Match::Shift(-34));
    assert_eq!(stationary_bands(&a,&b), (24,24));
}
#[test]
fn a_stale_downward_hint_does_not_discard_an_upward_frame() {
    assert_eq!(register(&page(86), &page(33), 1, None), Match::Shift(-53));
}
#[test]
fn every_pixel_shift_remainder_is_recovered_in_both_directions() {
    let base = page(120);
    for shift in [37i32, 38, 39, 40, -37, -38, -39, -40] {
        let next = page((120 + shift) as u32);
        assert_eq!(register(&base, &next, shift.signum(), None), Match::Shift(shift), "hinted shift {shift}");
        assert_eq!(register(&base, &next, 0, None), Match::Shift(shift), "unhinted shift {shift}");
        assert_eq!(register(&base, &next, -shift.signum(), None), Match::Shift(shift), "stale-hint shift {shift}");
    }
}
#[test]
fn still_content_and_repeated_scrolls_do_not_append_rows() {
    let a=page(120);
    assert_eq!(register(&a,&a,1,None),Match::Still);
    assert_eq!(register(&a,&page(87),-1,None),Match::Shift(-33));
}
#[test]
fn unrelated_frames_and_ambiguous_blank_pages_are_not_guessed() {
    let a=page(0);
    let b=RgbaImage::from_pixel(240,320,image::Rgba([255,255,255,255]));
    assert_eq!(register(&a,&b,1,None),Match::Uncertain);
}
fn fixed_panes(offset:u32)->RgbaImage{
    RgbaImage::from_fn(600,320,|x,y|{
        if !(24..296).contains(&y){return image::Rgba([210,210,210,255])}
        if !(180..420).contains(&x){return if x%23<8&&y%29<9{image::Rgba([40,40,40,255])}else{image::Rgba([246,248,250,255])}}
        let y=y+offset;let value=((x*17+y*31+(x/11)*(y/7)*13)%233) as u8;
        image::Rgba([value,value.wrapping_add(41),value.wrapping_add(87),255])
    })
}
#[test]
fn fixed_sidebars_cannot_vote_for_a_false_stitch_offset(){
    let a=fixed_panes(0);let b=fixed_panes(53);let c=fixed_panes(19);
    assert_eq!(register_at(&a,&b,1,None,300),Match::Shift(53));
    assert_eq!(register_at(&b,&c,-1,Some((24,24)),300),Match::Shift(-34));
    let area=motion(&a,&b,300).unwrap();assert!(area.left>=170&&area.right<=430);
}
#[test]
fn caption_activation_does_not_make_fixed_sidebars_part_of_the_scrolling_body(){
    let a=fixed_panes(0);let mut b=fixed_panes(53);
    for y in 0..20{for x in 0..b.width(){b.put_pixel(x,y,image::Rgba([74,54,34,255]));}}
    assert_eq!(register_at(&a,&b,0,None,300),Match::Shift(53));
    let area=motion(&a,&b,300).unwrap();assert!(area.left>=170&&area.right<=430&&area.top>=20,"{area:?}");
}
#[test]
fn sparse_text_on_white_keeps_its_real_offset_between_fixed_panes(){
    let text=|offset:u32|RgbaImage::from_fn(600,420,|x,y|{
        if !(180..420).contains(&x){return if x%23<6&&y%29<9{image::Rgba([35,35,35,255])}else{image::Rgba([248,248,248,255])}}
        if !(32..388).contains(&y){return image::Rgba([235,235,235,255])}
        let row=y-32+offset;let line=row/25;let column=x-180;let length=90+(line*37)%140;
        let glyph=column/9;let code=(line*73+glyph*19+7)%251;
        let ink=column<length&&(5..19).contains(&(row%25))&&((code>>(column%7))&1==1)&&column%9<7;
        if ink{image::Rgba([30,30,30,255])}else{image::Rgba([255,255,255,255])}
    });
    let a=text(0);let b=text(53);let c=text(19);
    assert_eq!(register_at(&a,&b,1,None,300),Match::Shift(53));
    assert_eq!(register_at(&b,&c,-1,Some((32,32)),300),Match::Shift(-34));
}

#[test]
fn full_size_sparse_article_registration_latency(){
    let scene=|offset:u32|RgbaImage::from_fn(926,972,|x,y|{
        if !(50..892).contains(&y){return image::Rgba([230,230,230,255])}
        let row=y+offset;let line=row/90;let col=x/8;let code=(line*73+col*19+7)%251;
        if (40..880).contains(&x)&&(12..30).contains(&(row%90))&&x%8<6&&((code>>(x%7))&1==1){image::Rgba([24,24,24,255])}else{image::Rgba([255,255,255,255])}
    });
    let a=scene(0);let b=scene(37);let started=std::time::Instant::now();
    assert_eq!(register_at(&a,&b,1,None,460),Match::Shift(37));
    println!("926x972 sparse article match: {:?}",started.elapsed());
    if !cfg!(debug_assertions){assert!(started.elapsed()<std::time::Duration::from_millis(100),"registration must fit an interactive capture frame");}
}

#[test]
fn localized_cursor_halo_does_not_outweigh_sparse_text_lines(){
    let scene=|offset:u32|RgbaImage::from_fn(800,650,|x,y|{
        let mut color=if !(40..580).contains(&y){[235u8,235,235,255]}else{
            let row=y-40+offset;let line=row/128;let col=x/9;let code=(line*73+col*19+7)%251;
            if (24..710).contains(&x)&&(35..53).contains(&(row%128))&&x%9<7&&((code>>(x%7))&1==1){[24,24,24,255]}else{[255,255,255,255]}
        };
        let radius=((x as f64-36.0).powi(2)+(y as f64-132.0).powi(2)).sqrt();
        if radius<54.0{let alpha=(1.0-radius/54.0)*0.4;for (i,tint) in [44.0,112.0,240.0].into_iter().enumerate(){color[i]=(f64::from(color[i])*(1.0-alpha)+tint*alpha).round() as u8;}}
        image::Rgba(color)
    });
    let mut previous=scene(0);let mut position=0i32;
    for target in [3,7,40,100,0,17,80,220]{let current=scene(target);let shift=target as i32-position;
        assert_eq!(register_at(&previous,&current,shift.signum(),None,400),Match::Shift(shift),"cursor halo at offset {target}");previous=current;position=target as i32;
    }
}

#[test]
#[ignore="Local desktop article samples, never committed or uploaded"]
fn replay_wechat_article_pair(){
    let dir=std::path::PathBuf::from(std::env::var_os("FLY_SCROLL_REPLAY_DIR").expect("provide local article sample directory"));
    let a=image::open(dir.join("before.png")).unwrap().into_rgba8();let b=image::open(dir.join("after.png")).unwrap().into_rgba8();
    assert_eq!(register(&a,&b,1,None),Match::Shift(200));
    assert_eq!(register(&b,&a,-1,None),Match::Shift(-200));
}

#[test]
fn animated_banner_does_not_stop_the_surrounding_article(){
    let scene=|offset:u32,phase:u32|RgbaImage::from_fn(800,800,|x,y|{
        if !(40..730).contains(&y){return image::Rgba([225,225,225,255])}
        let row=y-40+offset;
        if (100..250).contains(&row){let v=((x*31+row*17+phase*73)%239) as u8;return image::Rgba([v,v.wrapping_add(40),v.wrapping_add(80),255])}
        let line=row/70;let code=(line*73+(x/9)*19+7)%251;
        if (35..750).contains(&x)&&(12..30).contains(&(row%70))&&x%9<7&&((code>>(x%7))&1==1){image::Rgba([24,24,24,255])}else{image::Rgba([255,255,255,255])}
    });
    let a=scene(0,0);let b=scene(100,1);
    assert_eq!(register(&a,&scene(0,1),0,None),Match::Still,"an animation alone must never grow the document");
    assert_eq!(register(&a,&b,1,None),Match::Shift(100));
    assert_eq!(register(&b,&a,-1,None),Match::Shift(-100));
    assert_eq!(register(&a,&b,0,None),Match::Shift(100));
    assert_eq!(register(&b,&a,0,None),Match::Shift(-100));
    let c=scene(43,1);
    assert_eq!(register(&a,&c,1,None),Match::Shift(43));
    assert_eq!(register(&c,&a,-1,None),Match::Shift(-43));
    assert_eq!(register(&c,&a,1,None),Match::Shift(-43));
}

#[test]
#[ignore="Optional private desktop frames stay outside the repository"]
fn replay_local_pair(){
    let dir=std::path::PathBuf::from(std::env::var_os("FLY_SCROLL_LOCAL_PAIR").expect("local sample directory"));
    let a=image::open(dir.join("0000-previous.png")).unwrap().into_rgba8();let b=image::open(dir.join("0000-current.png")).unwrap().into_rgba8();
    assert_eq!(register(&a,&b,1,None),Match::Shift(100));
    assert_eq!(register(&b,&a,-1,None),Match::Shift(-100));
}

#[test]
#[ignore="Read-only local capture diagnostic; private pixels stay outside the repository"]
fn inspect_live_capture_pair(){
    let config:serde_json::Value=serde_json::from_str(&std::env::var("FLY_SCROLL_CAPTURE_PROBE").expect("local probe config")).unwrap();
    let a=image::open(config["before"].as_str().unwrap()).unwrap().into_rgba8();
    let rect=config["rect"].as_array().unwrap();let rect=(rect[0].as_i64().unwrap() as i32,rect[1].as_i64().unwrap() as i32,rect[2].as_i64().unwrap() as i32,rect[3].as_i64().unwrap() as i32);
    let folder=std::path::PathBuf::from(config["folder"].as_str().unwrap());std::fs::create_dir_all(&folder).unwrap();
    let (width, height, rgba) = super::super::capture::capture_screen(rect).unwrap();
    let b = RgbaImage::from_raw(width, height, rgba).unwrap();
    b.save(folder.join("gdi.png")).unwrap();
    let area = motion(&a, &b, a.width() / 2);
    println!("gdi: area={area:?}, down={:?}, both={:?}", register(&a, &b, 1, None), register(&a, &b, 0, None));
    if let Some(area) = area {
        let probes = super::super::scroll_samples::Samples::new(&a, &b, area);
        println!("gdi: score100={:?}, zero={:?}", probes.score(100, false), probes.score(0, false));
    }
}
