//! A separate process, so activation tests cannot accidentally share an input queue with the source.
use std::{io::{BufRead,BufReader},process::{Child,Command,Stdio},time::Duration};
use tauri::{WebviewUrl,WebviewWindowBuilder};
pub(super) struct Source{child:Child,pub hwnd:isize,pub region:(i32,i32,i32,i32),pub scale:f64}
impl Source{pub fn focus_once(&self){
    let (x,y,right,bottom)=self.region;
    assert!(crate::win32::capture_activation::click_test_source(self.hwnd,self.child.id(),(x+right)/2,(y+bottom)/2));
    std::thread::sleep(Duration::from_millis(60));
}}
impl Drop for Source{fn drop(&mut self){let _=self.child.kill();let _=self.child.wait();}}
impl Source {
    pub fn wheel(&self, x: i32, y: i32, delta: i32) {
        assert!(crate::win32::capture_activation::wheel_test_source(self.hwnd, self.child.id(), x, y, delta));
    }
}
pub(super) fn spawn()->Source{
    let mut child=Command::new(std::env::current_exe().unwrap()).args(["screenshot::scroll_source_tests::foreign_scroll_source","--exact","--ignored","--nocapture"])
        .env("FLY_ISLAND_OWNED_SCROLL_SOURCE","1").stdout(Stdio::piped()).stderr(Stdio::null()).spawn().unwrap();
    let output=child.stdout.take().unwrap();
    for line in BufReader::new(output).lines(){let line=line.unwrap();if let Some(data)=line.strip_prefix("SCROLL_SOURCE="){
        let data:serde_json::Value=serde_json::from_str(data).unwrap();let v=data.as_array().unwrap();
        return Source{child,hwnd:v[0].as_i64().unwrap() as isize,region:(v[1].as_i64().unwrap() as i32,v[2].as_i64().unwrap() as i32,v[3].as_i64().unwrap() as i32,v[4].as_i64().unwrap() as i32),scale:v[5].as_f64().unwrap()};
    }}let _=child.kill();let _=child.wait();panic!("owned source process did not start")
}
#[test]
#[ignore="Helper process started only by the desktop integration test"]
fn foreign_scroll_source(){
    if std::env::var("FLY_ISLAND_OWNED_SCROLL_SOURCE").ok().as_deref()!=Some("1"){return;}
    let mut context=tauri::generate_context!();context.config_mut().app.windows.clear();context.config_mut().identifier="com.flyisland.scroll-source".into();
    let app=tauri::Builder::default().any_thread().setup(|app|{
        let monitor=app.primary_monitor()?.unwrap();let scale=monitor.scale_factor();let size=monitor.size();
        let width=1000.0f64.min(f64::from(size.width)/scale*0.85);let height=650.0f64.min(f64::from(size.height)/scale*0.80);
        let source=WebviewWindowBuilder::new(app,"owned-source",WebviewUrl::External("about:blank".parse()?))
            .additional_browser_args(crate::webview_options::BROWSER_ARGS)
            .title("Fly Island isolated scrolling source")
            .inner_size(width,height).center().always_on_top(true).visible(true).build()?;
        std::thread::spawn(move||{
            std::thread::sleep(Duration::from_millis(500));
            super::scroll_desktop_tests::evaluate(&source,r#"(()=>{document.body.style='margin:0;overflow:hidden;font:16px Arial;background:white';document.body.innerHTML='<header style="position:fixed;inset:0 0 auto;height:40px;background:#ddd">Fixed header</header><aside style="position:fixed;left:0;top:40px;bottom:40px;width:180px;background:#edf0f5">FIXED SIDEBAR<br>Projects<br>Chats<br>Files<br>History</aside><main id="pane" style="position:fixed;left:180px;right:180px;top:40px;bottom:40px;overflow-y:auto;overflow-x:hidden"><canvas id="page" width="1200" height="8000"></canvas></main><aside style="position:fixed;right:0;top:40px;bottom:40px;width:180px;background:white">FIXED FILES<br>LICENSE<br>Photos<br>Notes<br>Downloads</aside><footer style="position:fixed;inset:auto 0 0;height:40px;background:#ddd">Fixed footer</footer>';let c=document.getElementById('page').getContext('2d');for(let y=0;y<8000;y+=8){for(let x=0;x<1200;x+=13){let v=(x*17+y*31+Math.floor(x/11)*Math.floor(y/7)*13)%233;c.fillStyle=`rgb(${v},${(v+41)%255},${(v+87)%255})`;c.fillRect(x,y,13,8);}c.fillStyle='black';c.font='14px Arial';c.fillText('Row '+y,100,y+8);}return true;})()"#);
            std::thread::sleep(Duration::from_millis(200));let p=source.inner_position().unwrap();let s=source.inner_size().unwrap();
            println!("SCROLL_SOURCE={}",serde_json::json!([source.hwnd().unwrap().0 as isize,p.x,p.y,p.x+s.width as i32,p.y+s.height as i32,source.scale_factor().unwrap()]));
        });Ok(())
    }).build(context).unwrap();app.run_return(|_,_|{});
}
