//! Observe displayed pixels throughout arming, not only the final canvas.
use std::{sync::{Arc,atomic::{AtomicBool,Ordering},mpsc},thread,time::Duration};
pub(super) struct Observer{stop:Arc<AtomicBool>,worker:Option<thread::JoinHandle<(usize,f64)>>,minimum:usize}
impl Observer{
    pub(super) fn start(app:tauri::AppHandle,source:(i32,i32,i32,i32))->Self{
        let region=(source.0+430,source.1+230,source.0+510,source.1+310);
        Self::region(app,region,true,20)
    }
    pub(super) fn region(app:tauri::AppHandle,region:(i32,i32,i32,i32),allow_dim:bool,minimum:usize)->Self{
        use tauri::Manager;
        let stop=Arc::new(AtomicBool::new(false));let quit=stop.clone();let (ready,wait)=mpsc::channel();
        let worker=thread::spawn(move||{
            // A second duplication session interferes with the live scroll worker
            // on some drivers. GDI observes the displayed panel without owning DXGI.
            let mut capture=allow_dim.then(||crate::win32::desktop_duplication::Duplication::open((region.0,region.1)).unwrap());
            let mut reference:Option<Vec<u8>>=None;let mut count=0;let mut worst=0_f64;let start=std::time::Instant::now();let mut bad=0;
            while !quit.load(Ordering::Acquire){
                let (width,height,bytes)=if let Some(capture)=capture.as_mut(){
                    capture.next_frame(8,region).unwrap();
                    let Some(frame)=capture.read_region_full(region).unwrap()else{continue};
                    (frame.width,frame.height,frame.bgra)
                }else{thread::sleep(Duration::from_millis(8));crate::win32::screen_capture::capture(region).unwrap()};
                if let Some(reference)=&reference{
                    let difference=|scale:f64|bytes.iter().zip(reference).enumerate().filter(|(i,_)|i%4!=3)
                        .map(|(_,(&a,&b))|(f64::from(a)-f64::from(b)*scale).abs()).sum::<f64>()/(width*height*3) as f64;
                    // The patch can legitimately be outside the preselected window (45% shadow).
                    let error=if allow_dim{difference(1.0).min(difference(0.55))}else{difference(1.0)};
                    if error>5.0&&bad<20{
                        bad+=1;let info=app.get_webview_window("screenshot").and_then(|w|w.hwnd().ok()).map(crate::win32::capture_activation::inspect);
                        println!("FLASH at {:?} error={error:.3} reference={:?} pixel={:?} preparing={} {info:?}",start.elapsed(),&reference[..4],&bytes[..4],super::window::preparing());
                    }
                    if error>worst{worst=error;}
                    count+=1;
                }else{reference=Some(bytes);let _=ready.send(());}
            }
            (count,worst)
        });
        wait.recv_timeout(Duration::from_secs(3)).unwrap();Self{stop,worker:Some(worker),minimum}
    }
    pub(super) fn finish(mut self){
        self.stop.store(true,Ordering::Release);
        let (count,worst)=self.worker.take().unwrap().join().unwrap();
        println!("displayed transition frames: {count}, worst source-patch RGB error={worst:.3}");
        assert!(count>self.minimum,"must observe the preparation and reveal frames");
        assert!(worst<5.0,"an unexpected white/black fullscreen frame was displayed during capture: {worst:.3}");
    }
}
impl Drop for Observer{fn drop(&mut self){self.stop.store(true,Ordering::Release);if let Some(worker)=self.worker.take(){let _=worker.join();}}}
