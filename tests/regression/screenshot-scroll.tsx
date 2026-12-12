import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { I18nProvider, TRANSLATIONS } from "../../src/i18n";
import { ScreenshotWindow } from "../../src/windows/screenshot/ScreenshotWindow";
import { ScreenshotDocumentWindow } from "../../src/windows/screenshot-document/ScreenshotDocumentWindow";
import { exportImage } from "../../src/features/screenshot/scroll/exportImage";
import { paintPreview } from "../../src/features/screenshot/scroll/paintPreview";
import { paintDocument } from "../../src/features/screenshot/scroll/renderDocument";
import type { DocumentInfo } from "../../src/features/screenshot/scroll/api";
import { armScreenshot, takeFrame } from "./screenshotArm";
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
Object.defineProperty(window,"devicePixelRatio",{value:2,configurable:true});
const lang=new URLSearchParams(location.search).get("lang")==="en"?"en":"zh-CN";
localStorage.clear();localStorage.setItem("fly-island-locale",lang);mockWindows("screenshot");
const t=TRANSLATIONS[lang].screenshot,s=t.scroll;
let started:Record<string,unknown>|null=null;let exported:{width:number;height:number}|null=null;let rows=0;let chunks=0;let recognized=false;let nativeImageReads=0;let copiedImage=false;let pinnedImage=false;let closed=false;const controls:string[]=[];
let nativeScrolling=false;let rawCaptures=0;let activations=0;let dismissals=0;
const translationRequests:string[][]=[];
const source=document.createElement("canvas");source.width=740;source.height=120;
const context=source.getContext("2d")!;for(let y=0;y<120;y++){context.fillStyle=`rgb(${y},${255-y},50)`;context.fillRect(0,y,source.width,1);}
const pngSource=source.toDataURL("image/png");const path="C:/owned-native-fixture/source.png";
const info:DocumentInfo={width:80,height:60000,tiles:Array.from({length:500},(_,i)=>({id:i,path,y:i*120,sourceY:0,height:120}))};
const editorInfo:DocumentInfo={width:740,height:1679,tiles:Array.from({length:14},(_,i)=>({id:i,path,y:i*120,sourceY:0,height:Math.min(120,1679-i*120),sourceHeight:120}))};
mockIPC((command,payload)=>{const p=(payload??{}) as Record<string,unknown>;
  if(command==="screenshot_frame"){rawCaptures++;return takeFrame(payload);}
  if(command==="screenshot_fonts")return ["Microsoft YaHei","SimSun"];
  if(command==="screenshot_activate"){activations++;return null;}
  if(command==="screenshot_dismiss"){dismissals++;return null;}
  if(command==="screenshot_scroll_start"){started=p;nativeScrolling=true;return {captureId:p.captureId,width:740,height:400,revision:0,previews:[]};}
  if(command==="screenshot_scroll_control"){controls.push(String(p.action));nativeScrolling=false;return null;}
  if(command==="screenshot_document_info")return {original:editorInfo,current:editorInfo,annotations:"[]",view:"save"};
  if(command==="screenshot_document_image"){nativeImageReads++;return Uint8Array.from(atob(pngSource.split(",")[1]),c=>c.charCodeAt(0)).buffer;}
  if(command==="screenshot_document_export"){
    if(p.action==="begin"){exported={width:Number(p.width),height:Number(p.height)};rows=0;chunks=0;}
    if(p.action==="append"){const bytes=Uint8Array.from(atob(String(p.png)),c=>c.charCodeAt(0));const header=new DataView(bytes.buffer);const height=header.getUint32(20);if(height>1024)throw new Error("Oversized strip");rows+=height;chunks++;}
    if(p.action==="finish"){if(rows!==exported?.height)throw new Error("Missing rows");return {width:exported.width,height:rows,tiles:[]};}
    return null;
  }
  if(command==="screenshot_document_copy"){copiedImage=true;return null;}
  if(command==="screenshot_document_pin"){pinnedImage=true;return "pinned-image-owned";}
  if(command==="plugin:window|close"){closed=true;return null;}
  if(command==="translate_text_batch"&&Array.isArray(p.texts)){translationRequests.push(p.texts);return p.texts.map(()=>"Translated text");}
  if(command==="screenshot_document_ocr"){recognized=true;return ["First line","第二行"];}return null;
},{shouldMockEvents:true});
// Source pictures intentionally have no usable asset URL: export must use owned native PNG bytes.
HTMLElement.prototype.setPointerCapture=()=>{};
const messages:string[]=[];const check=(ok:unknown,label:string)=>messages.push(`${ok?"PASS":"FAIL"} ${label}`);
window.addEventListener("unhandledrejection",event=>{document.getElementById("results")!.textContent=[...messages,`FAIL ${event.reason?.stack??event.reason}`].join("\n");document.documentElement.dataset.testResult="failed";});
window.addEventListener("error",event=>{document.getElementById("results")!.textContent=[...messages,`FAIL ${event.error?.stack??event.message}`].join("\n");document.documentElement.dataset.testResult="failed";});
const root=createRoot(document.getElementById("root")!);
const wait=()=>new Promise(resolve=>setTimeout(resolve,40));
const arm = () => armScreenshot({ x: -innerWidth * 2, width: innerWidth * 2, height: innerHeight * 2 });
const pointer=async(target:Element,type:string,x:number,y:number)=>{if(!target)throw new Error(`Missing pointer target for ${type}; last check: ${messages[messages.length-1]}`);await act(async()=>{target.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,clientX:x,clientY:y,pointerId:1}));});};
const drag=async(target:Element,x:number,y:number,tx:number,ty:number)=>{await pointer(target,"pointerdown",x,y);await pointer(target,"pointermove",tx,ty);await pointer(target,"pointerup",tx,ty);};
const button=(label:string)=>[...document.querySelectorAll<HTMLButtonElement>("button")].find(b=>b.getAttribute("aria-label")===label||b.title===label||b.textContent?.trim()===label)!;
const click=async(label:string)=>{if(!button(label))throw new Error(`Missing button: ${label}; last check: ${messages[messages.length-1]}`);await act(async()=>{button(label).click();await wait();});};
await act(async()=>root.render(<I18nProvider><ScreenshotWindow/></I18nProvider>));
const firstCapture = await act(async()=>{const payload=await arm();await wait();return payload;});
const retainedOverlay=document.querySelector(".screenshot-overlay")!;
const bottom=innerHeight-40;
await drag(retainedOverlay,80,bottom-160,500,bottom);
check(button(t.translate).nextElementSibling===button(t.extractText)&&button(t.extractText).nextElementSibling===button(s.arm),"translation, recognition and scroll tools stay in order");
await click(s.arm);
const request=started as Record<string,unknown>|null;
check(nativeScrolling&&request?.captureId===firstCapture.id&&JSON.stringify(request.rect)===JSON.stringify([-innerWidth*2+160,(bottom-160)*2,840,320])&&Object.keys(request).sort().join(",")==="annotations,captureId,rect","click starts capture with physical bounds, without a panel or injection");
const controlsBar=document.querySelector<HTMLElement>(".screenshot-scroll-tools")!;
check(!!controlsBar&&!document.querySelector(".screenshot-scroll-ready,.screenshot-selection,.screenshot-size,.screenshot-handle"),"live overlay has no ready panel, selection frame, size badge or handles");
check([...controlsBar.querySelectorAll("button")].map(item=>item.getAttribute("aria-label")).join("|")===[s.edit,t.save,s.cancel,s.finish].join("|"),"toolbar shows only edit, save, cancel and complete in order");
check(button(s.cancel).classList.contains("screenshot-tool-cancel")&&button(s.finish).classList.contains("screenshot-tool-primary"),"cancel is red and complete is green");
check(document.querySelector(".screenshot-scroll-hint")?.textContent===s.hint,"instruction is shown above the selection");
check(controlsBar.getBoundingClientRect().bottom<=bottom-160&&[...controlsBar.querySelectorAll("button")].every(item=>{
  const box=item.getBoundingClientRect();return item.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
}),"bottom-edge selection puts a fully hit-testable toolbar above it");
const preview=()=>document.querySelector<HTMLElement>(".screenshot-scroll-preview")!;
const rightCard=preview().getBoundingClientRect();
const rightCanvas=preview().querySelector("canvas")!;
check(rightCard.left===512&&rightCard.width===140&&rightCard.bottom===bottom&&preview().children.length===1&&preview().textContent==="","right preview is 12px away, 140px wide, bottom-aligned and image-only");
check(rightCanvas.width===Math.round(rightCanvas.getBoundingClientRect().width*devicePixelRatio)&&rightCanvas.height===Math.round(rightCanvas.getBoundingClientRect().height*devicePixelRatio),
  "live preview canvas uses devicePixelRatio physical backing dimensions for crisp rendering");
await act(async()=>{await emit("screenshot-scroll-progress",{captureId:firstCapture.id,width:740,height:60000,revision:1,previews:[]});await wait();});
const tallCard=preview().getBoundingClientRect();
const tallImage=preview().querySelector("canvas")!.getBoundingClientRect();
check(tallCard.top===12&&tallCard.bottom===innerHeight-12&&tallCard.height===innerHeight-24&&tallImage.width<140&&Math.abs(tallImage.width-(740/60000)*tallImage.height)<1,"tall preview expands across available screen height proportionally without clipping or scrolling");
const readsBeforeLate=rawCaptures;
await act(async()=>{await emit("screenshot-arm",firstCapture);await wait();});
check(nativeScrolling&&rawCaptures===readsBeforeLate&&document.querySelector(".screenshot-scroll-tools")===controlsBar,"late arm cannot recapture or replace live controls");
await click(s.finish);
check(!nativeScrolling&&controls[controls.length-1]==="complete"&&document.querySelector(".screenshot-overlay")===retainedOverlay,"complete uses the clipboard-only action and retains the overlay WebView");
const capturesBeforeReopen=rawCaptures;const activationsBeforeReopen=activations;
await act(async()=>{await arm();await wait();});
const secondCapture=rawCaptures===capturesBeforeReopen+1&&activations>activationsBeforeReopen;
check(secondCapture&&document.querySelector(".screenshot-overlay")===retainedOverlay&&!document.querySelector(".screenshot-scroll-live,.screenshot-selection"),"second screenshot reuses the overlay and clears stale scrolling state");
const closesBeforeEscape=dismissals;const capturesBeforeThird=rawCaptures;const activationsBeforeThird=activations;
await act(async()=>{window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));await wait();});
check(dismissals===closesBeforeEscape+1,"the second ordinary screenshot exits through the native dismiss command");
await act(async()=>{await arm();await wait();});
const thirdCapture=rawCaptures===capturesBeforeThird+1&&activations>activationsBeforeThird;
check(thirdCapture&&document.querySelector(".screenshot-overlay")===retainedOverlay&&!document.querySelector(".screenshot-scroll-live"),"exiting the second screenshot permits a third without recreating the WebView");
if(!secondCapture||!thirdCapture)throw new Error("Reusable screenshot overlay became one-shot after long capture");
await drag(retainedOverlay,innerWidth-430,80,innerWidth-40,400);
await click(s.arm);
await act(async()=>{await emit("screenshot-scroll-progress",{captureId:firstCapture.id,width:740,height:60000,revision:1000,previews:[]});await wait();});
const leftCard=preview().getBoundingClientRect();
check(leftCard.right===innerWidth-442&&leftCard.bottom===400&&leftCard.width===140&&leftCard.height<100,"left fallback is bottom-aligned and ignores progress from a closed capture");
await act(async()=>{await emit("screenshot-scroll-progress",{captureId:Number((started as Record<string,unknown>)?.captureId),width:740,height:6000,revision:2,previews:[]});await wait();});
const upperTall=preview().getBoundingClientRect();
check(upperTall.top===12&&upperTall.bottom===innerHeight-12&&upperTall.height>=innerHeight*0.85,
  "upper-screen selection preview expands downward to occupy most of the usable screen height without overflowing");
check(document.querySelector(".screenshot-scroll-tools")!.getBoundingClientRect().top>=400,"toolbar prefers below when there is room");
await act(async()=>{retainedOverlay.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}));await wait();});
check(controls[controls.length-1]==="cancel","right-click cancels the entire capture");
await act(async()=>{await arm();await wait();});
await drag(retainedOverlay,220,0,innerWidth-220,innerHeight-1);
await click(s.arm);
const edgeTools=document.querySelector<HTMLElement>(".screenshot-scroll-tools")!.getBoundingClientRect();
check(edgeTools.right<=220&&preview().getBoundingClientRect().left===innerWidth-208,
  "a tall selection uses opposite exterior lanes rather than overlapping the selection or hiding the preview");
await click(s.cancel);
for(const [label,action] of [[s.edit,"edit"],[t.save,"save"],[s.cancel,"cancel"],[null,"cancel"]] as const){
  await act(async()=>{await arm();await wait();});
  await drag(retainedOverlay,80,80,500,400);
  await click(s.arm);
  if(label)await click(label);
  else await act(async()=>{window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));await wait();});
  check(controls[controls.length-1]===action,`scroll toolbar or Esc dispatches ${action}`);
}
const seamCanvas=document.createElement("canvas");
await paintPreview(seamCanvas,{captureId:1,width:740,height:1656,revision:0,previews:[
  {id:0,path,y:0,sourceY:31,height:930,sourceHeight:1000},{id:1,path,y:930,sourceY:0,height:83,sourceHeight:83},
  {id:2,path,y:1013,sourceY:0,height:643,sourceHeight:643}]},98,220);
const seamPixels=seamCanvas.getContext("2d")!.getImageData(60,0,1,220).data;
check(Array.from({length:220},(_,y)=>seamPixels[y*4+2]===50&&seamPixels[y*4+3]===255).every(Boolean),"fractional 740px preview strips cover every row without black or blank seams");
await act(async()=>root.render(<I18nProvider><ScreenshotDocumentWindow/></I18nProvider>));await act(wait);
check(!!document.querySelector(".screenshot-save-dialog"), "save mode directly opens the existing save panel");
await act(async()=>{window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));await wait();});
check(!!button(s.crop)&&!!button(t.toolBlur)&&!!button(t.pin)&&!!button(t.recognize),"editor exposes crop, redaction, pin and recognition controls");
const docTools=[...document.querySelectorAll<HTMLButtonElement>(".document-annotation-toolbar .screenshot-tool")];
const lum=(rgb:string)=>{const [r,g,b]=rgb.match(/\d+/g)?.map(Number)??[0,0,0];return 0.2126*r+0.7152*g+0.0722*b;};
check(docTools.length>0&&docTools.every(btn=>{
  const style=getComputedStyle(btn);
  return Math.abs(lum(style.color)-lum(style.backgroundColor))>60&&!!btn.querySelector("svg");
}),"long-screenshot editor toolbar icons have clear contrast against their button backgrounds");
const docViewport=document.querySelector<HTMLElement>(".document-canvas-viewport")!.getBoundingClientRect();
const docScrollbar=document.querySelector<HTMLInputElement>(".document-scrollbar")!;
const barBox=docScrollbar.getBoundingClientRect();
check(barBox.height>barBox.width&&barBox.left>=docViewport.right-1&&barBox.bottom<=docViewport.bottom+1&&docScrollbar.getAttribute("aria-orientation")==="vertical",
  "long-screenshot scroll bar is vertical on the right side of the canvas rather than horizontal at the bottom");
await act(async()=>{
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(docScrollbar,"200");
  docScrollbar.dispatchEvent(new Event("input",{bubbles:true}));
  await wait();
});
check(Number(docScrollbar.value)===200,"vertical side scroll bar adjusts vertical scroll position");
await act(async()=>{
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(docScrollbar,"0");
  docScrollbar.dispatchEvent(new Event("input",{bubbles:true}));
  await wait();
});
check(document.querySelector<HTMLCanvasElement>(".document-canvas-viewport canvas")!.height<2000,"long image uses a viewport canvas rather than a full bitmap");
check(nativeImageReads>0,"real file paths use native PNG bytes and origin-clean blob images, without an asset URL shortcut");
await click(t.shapeRect);const host=document.querySelector<HTMLElement>(".document-canvas-viewport")!;const rect=host.getBoundingClientRect();const image=document.querySelector<HTMLCanvasElement>(".document-canvas-viewport canvas")!.getBoundingClientRect();const z=image.width/editorInfo.width;
await drag(host,image.x+100*z,rect.y+20*z,image.x+300*z,rect.y+80*z);
await pointer(host,"pointerdown",image.x+100*z,rect.y+50*z);await pointer(host,"pointerup",image.x+100*z,rect.y+50*z);
check(document.querySelectorAll(".document-node").length===8,"long image annotations remain selected and resizable after drawing");
await act(async()=>host.dispatchEvent(new KeyboardEvent("keydown",{key:"Delete",bubbles:true})));
check(document.querySelectorAll(".document-node").length===0,"Del deletes a selected long image annotation");
for(const label of [t.shapeRect,t.shapeEllipse,t.toolArrow,t.toolPen,t.toolNumber,t.toolText,t.toolBlur])check(!!button(label),`shared screenshot tool is available: ${label}`);
await click(t.toolArrow);await drag(host,image.x+100*z,rect.y+100*z,image.x+400*z,rect.y+200*z);
await pointer(host,"pointerdown",image.x+250*z,rect.y+150*z);await pointer(host,"pointerup",image.x+250*z,rect.y+150*z);
const heads=document.querySelector<HTMLSelectElement>(`select[aria-label="${t.arrowStyle}"]`)!;
await act(async()=>{heads.value="double";heads.dispatchEvent(new Event("change",{bubbles:true}));});
check(heads.value==="double"&&heads.options.length===3,"long image uses the same single, double and no-arrow options");
const endpoint=document.querySelector<HTMLElement>('.document-node[data-node="to"]')!;const oldEndpoint=endpoint.getBoundingClientRect();
await drag(endpoint,oldEndpoint.x+4,oldEndpoint.y+4,oldEndpoint.x+44,oldEndpoint.y+24);
check(endpoint.getBoundingClientRect().x>oldEndpoint.x+30,"existing arrow endpoint direction and size remain adjustable");
await click(t.dashDashed);check(button(t.dashDashed).classList.contains("screenshot-chip-active"),"existing long image arrow shares normal screenshot line styles");
await click(t.toolText);const textOrigin=host.getBoundingClientRect();await pointer(host,"pointerdown",image.x+80*z,textOrigin.y+240*z);await pointer(host,"pointerup",image.x+80*z,textOrigin.y+240*z);
const textInput=document.querySelector<HTMLTextAreaElement>(".screenshot-text-input")!;
await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(textInput,"长图文字");textInput.dispatchEvent(new Event("input",{bubbles:true}));});
await click(t.formatBold);await click(t.formatItalic);await click(t.formatUnderline);await click(t.formatStrike);
check(textInput.style.fontWeight==="700"&&textInput.style.fontStyle==="italic"&&textInput.style.textDecoration.includes("underline")&&textInput.style.textDecoration.includes("line-through"),"inline long image text reuses normal screenshot bold, italic, underline and strike editing");
const font=document.querySelector<HTMLSelectElement>(`[aria-label="${t.fontFamilyLabel}"]`)!;
await act(async()=>{font.value="SimSun";font.dispatchEvent(new Event("change",{bubbles:true}));});
check(textInput.style.fontFamily.includes("SimSun"),"font changes apply to the active inline text input");
await act(async()=>textInput.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true})));
check(!document.querySelector(".screenshot-text-input"),"Enter commits inline text without a separate toolbar text field");
await click(t.toolText);const moveOrigin=host.getBoundingClientRect();await pointer(host,"pointerdown",image.x+95*z,moveOrigin.y+250*z);await pointer(host,"pointerup",image.x+95*z,moveOrigin.y+250*z);
await act(async()=>host.dispatchEvent(new MouseEvent("dblclick",{bubbles:true,clientX:image.x+95*z,clientY:moveOrigin.y+250*z})));
check(!!document.querySelector(".screenshot-text-input"),"existing long image text can be reopened for editing without a toolbar-induced canvas jump");
await act(async()=>document.querySelector(".screenshot-text-input")!.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true})));
await pointer(host,"pointerdown",image.x+500*z,host.getBoundingClientRect().y+400*z);await pointer(host,"pointerup",image.x+500*z,host.getBoundingClientRect().y+400*z);
check(!document.querySelector('.screenshot-textbox'),"clicking blank image space deselects text so ordinary scrolling resumes");
const zoomInput=document.querySelector<HTMLInputElement>(`footer [aria-label="${s.zoom}"]`)!;
await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(zoomInput,"62");zoomInput.dispatchEvent(new Event("input",{bubbles:true}));await wait();});
await click(s.crop);const cropImage=document.querySelector<HTMLCanvasElement>(".document-canvas-viewport canvas")!.getBoundingClientRect();const origin=host.getBoundingClientRect();
await drag(host,cropImage.x+100*.62,origin.y+120*.62,cropImage.x+500*.62,origin.y+500*.62);
check(document.querySelectorAll("[data-crop-handle]").length===8,"crop exposes eight handles after the initial drag");
const cropBox=document.querySelector<HTMLElement>(".document-crop")!;const beforeCrop=cropBox.getBoundingClientRect();
await drag(host,beforeCrop.x+beforeCrop.width/2,beforeCrop.y+beforeCrop.height/2,beforeCrop.x+beforeCrop.width/2+40*.62,beforeCrop.y+beforeCrop.height/2+20*.62);
const movedCrop=cropBox.getBoundingClientRect();check(Math.abs(movedCrop.x-beforeCrop.x-40*.62)<2,"crop selection can be moved at 62% zoom");
const se=document.querySelector<HTMLElement>('[data-crop-handle="se"]')!.getBoundingClientRect();await drag(host,se.x+4,se.y+4,se.x+4+80*.62,se.y+4+60*.62);
await click(s.applyCrop);await act(wait);
check(document.querySelector(".document-title")?.textContent?.includes("480 × 440")&&!document.querySelector(".document-crop"),"Apply crop changes visible image dimensions and removes the outside content immediately");
await click(t.copyAndClose);const croppedExport=exported as {width:number;height:number}|null;check(copiedImage&&croppedExport?.width===480&&croppedExport?.height===440,"copy exports exactly the visible applied crop");
await click(s.resetCrop);await act(wait);check(document.querySelector(".document-title")?.textContent?.includes("740 × 1679"),"restore full image keeps the original intact for further edits");
const output=await exportImage(info,{x:0,y:0,width:80,height:60000},[{kind:"mosaic",from:{x:5,y:1000},to:{x:65,y:1060},size:16}]);
check(output.height===60000&&rows===60000&&chunks===59,"export streams all rows above the browser canvas height limit without an artificial image cap");
const whole=document.createElement("canvas"),strip=document.createElement("canvas");const marks=[{kind:"mosaic" as const,from:{x:5,y:1000},to:{x:65,y:1060},size:16}];
await paintDocument(whole,info,{x:0,y:980,width:80,height:100},1,marks);await paintDocument(strip,info,{x:0,y:1008,width:80,height:64},1,marks);
const a=whole.getContext("2d")!.getImageData(10,44,1,1).data,b=strip.getContext("2d")!.getImageData(10,16,1,1).data;
check([...a].join() === [...b].join(),"mosaic cells keep the same pixels across export strip boundaries");
const blurMarks=[{kind:"gaussian" as const,points:[{x:18,y:1004},{x:60,y:1044}],brushWidth:18,size:12}];
await paintDocument(whole,info,{x:0,y:980,width:80,height:100},1,blurMarks);
await paintDocument(strip,info,{x:30,y:1024,width:30,height:48},1,blurMarks);
const wholePixel=whole.getContext("2d")!.getImageData(42,47,1,1).data;
const stripPixel=strip.getContext("2d")!.getImageData(12,3,1,1).data;
check(wholePixel.every((value,index)=>Math.abs(value-stripPixel[index])<=1),"Gaussian brush is consistent across both cropped edges and export strips");
await click(t.recognize);check(recognized&&document.querySelector("aside")?.textContent?.includes("第二行"),"OCR is available from the image editor and presents readable natural text lines");
const editResult=async(value:string)=>{await act(async()=>{
  const field=document.querySelector<HTMLTextAreaElement>(".document-results textarea")!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(field,value);
  field.dispatchEvent(new Event("input",{bubbles:true}));
});};
await editResult("Edited OCR source");await click(t.translate);
check(translationRequests[0]?.join("\n")==="Edited OCR source\n第二行","translation sends edited OCR source instead of restoring the cached recognition");
await editResult("Edited bilingual source");await click(t.translate);
check(translationRequests[1]?.join("\n")==="Edited bilingual source\n第二行"&&document.querySelector<HTMLTextAreaElement>(".document-results textarea")?.value==="Edited bilingual source","retranslation sends and retains edits made in the bilingual result");
closed=false;await click(t.pin);
check(pinnedImage&&closed,"pin creates a separate native desktop image before closing the editor");
document.getElementById("results")!.textContent=messages.join("\n");document.documentElement.dataset.testResult=messages.some(line=>line.startsWith("FAIL"))?"failed":"passed";
