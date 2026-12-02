//! Input cadence is independent of image matching, encoding and preview updates.
use std::sync::{Arc,atomic::{AtomicBool,Ordering}};
pub(super) struct AutoScroll{active:Arc<AtomicBool>,stop:Arc<AtomicBool>,thread:Option<std::thread::JoinHandle<()>>,region:(i32,i32,i32,i32),point:(i32,i32),target:isize}
impl AutoScroll{
    pub fn new(region:(i32,i32,i32,i32),point:(i32,i32),target:isize,pause:impl Fn()+Send+'static)->Self{
        let active=Arc::new(AtomicBool::new(false));let stop=Arc::new(AtomicBool::new(false));let (running,quit)=(active.clone(),stop.clone());
        let thread=std::thread::spawn(move||{while !quit.load(Ordering::Acquire){
            if !running.load(Ordering::Acquire){std::thread::park();continue;}
            if !crate::win32::scroll_panel::inside(region){running.store(false,Ordering::Release);pause();continue;}
            if crate::win32::scroll_input::wheel(target,point.0,point.1,-24).is_err(){running.store(false,Ordering::Release);pause();continue;}
            std::thread::park_timeout(std::time::Duration::from_millis(50));
        }});
        Self{active,stop,thread:Some(thread),region,point,target}
    }
    pub fn set(&self,enabled:bool)->Result<(),String>{
        if enabled{crate::win32::scroll_input::focus_target(self.target);crate::win32::scroll_panel::move_inside(self.region,self.point)?;}
        self.active.store(enabled,Ordering::Release);if let Some(thread)=&self.thread{thread.thread().unpark();}Ok(())
    }
}
impl Drop for AutoScroll{fn drop(&mut self){self.stop.store(true,Ordering::Release);if let Some(thread)=self.thread.take(){thread.thread().unpark();let _=thread.join();}}}
