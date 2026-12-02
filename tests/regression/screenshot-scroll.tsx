import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { I18nProvider, TRANSLATIONS } from "../../src/i18n";
import { ScreenshotWindow } from "../../src/windows/screenshot/ScreenshotWindow";
import { ScreenshotScrollWindow } from "../../src/windows/screenshot-scroll/ScreenshotScrollWindow";
import { ScreenshotDocumentWindow } from "../../src/windows/screenshot-document/ScreenshotDocumentWindow";
import { exportImage } from "../../src/features/screenshot/scroll/exportImage";
import { paintPreview } from "../../src/features/screenshot/scroll/paintPreview";
import { paintDocument } from "../../src/features/screenshot/scroll/renderDocument";
import type { DocumentInfo } from "../../src/features/screenshot/scroll/api";
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
Object.defineProperty(window,"devicePixelRatio",{value:1,configurable:true});
const lang=new URLSearchParams(location.search).get("lang")==="en"?"en":"zh-CN";
localStorage.clear();localStorage.setItem("fly-island-locale",lang);mockWindows("screenshot");
const t=TRANSLATIONS[lang].screenshot,s=t.scroll;
let started:Record<string,unknown>|null=null;let exported:{width:number;height:number}|null=null;let rows=0;let chunks=0;let recognized=false;let nativeImageReads=0;let copiedImage=false;let pinnedImage=false;let closed=false;const controls:string[]=[];
let nativeScrolling=false;let rawCaptures=0;let activations=0;let dismissals=0;
const translationRequests:string[]=[];
const source=document.createElement("canvas");source.width=740;source.height=120;
const context=source.getContext("2d")!;for(let y=0;y<120;y++){context.fillStyle=`rgb(${y},${255-y},50)`;context.fillRect(0,y,source.width,1);}
const pngSource=source.toDataURL("image/png");const path="C:/owned-native-fixture/source.png";
const info:DocumentInfo={width:80,height:60000,tiles:Array.from({length:500},(_,i)=>({id:i,path,y:i*120,sourceY:0,height:120}))};
const editorInfo:DocumentInfo={width:740,height:1679,tiles:Array.from({length:14},(_,i)=>({id:i,path,y:i*120,sourceY:0,height:Math.min(120,1679-i*120),sourceHeight:120}))};
mockIPC((command,payload)=>{const p=(payload??{}) as Record<string,unknown>;
  if(command==="screenshot_window_rect")return [-innerWidth*2,0,innerWidth*2,innerHeight*2];
  if(command==="screenshot_raw"){rawCaptures++;const frame=new ArrayBuffer(8+innerWidth*innerHeight*16);const view=new DataView(frame);view.setUint32(0,innerWidth*2,true);view.setUint32(4,innerHeight*2,true);new Uint8Array(frame,8).fill(255);return frame;}
  if(command==="screenshot_windows")return [];
  if(command==="screenshot_fonts")return ["Microsoft YaHei","SimSun"];
  if(command==="screenshot_activate"){activations++;return null;}
  if(command==="screenshot_dismiss"){dismissals++;return null;}
  if(command==="screenshot_scroll_active")return nativeScrolling;
  if(command==="screenshot_scroll_start"){started=p;nativeScrolling=true;return null;}
  if(command==="screenshot_scroll_control"){controls.push(String(p.action));if(["edit","pin","ocr","cancel"].includes(String(p.action)))nativeScrolling=false;return {width:740,height:2000,automatic:p.action==="auto",status:"",previews:[]};}
  if(command==="screenshot_document_info")return {original:editorInfo,current:editorInfo,annotations:"[]",view:"edit"};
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
  if(command==="translate_text"){translationRequests.push(String(p.text));return "Translated text";}
  if(command==="screenshot_document_ocr"){recognized=true;return ["First line","第二行"];}return null;
},{shouldMockEvents:true});
// Source pictures intentionally have no usable asset URL: export must use owned native PNG bytes.
HTMLElement.prototype.setPointerCapture=()=>{};
const messages:string[]=[];const check=(ok:unknown,label:string)=>messages.push(`${ok?"PASS":"FAIL"} ${label}`);
window.addEventListener("unhandledrejection",event=>{document.getElementById("results")!.textContent=[...messages,`FAIL ${event.reason?.stack??event.reason}`].join("\n");document.documentElement.dataset.testResult="failed";});
window.addEventListener("error",event=>{document.getElementById("results")!.textContent=[...messages,`FAIL ${event.error?.stack??event.message}`].join("\n");document.documentElement.dataset.testResult="failed";});
const root=createRoot(document.getElementById("root")!);
const wait=()=>new Promise(resolve=>setTimeout(resolve,40));
const pointer=async(target:Element,type:string,x:number,y:number)=>{if(!target)throw new Error(`Missing pointer target for ${type}; last check: ${messages[messages.length-1]}`);await act(async()=>{target.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,clientX:x,clientY:y,pointerId:1}));});};
const drag=async(target:Element,x:number,y:number,tx:number,ty:number)=>{await pointer(target,"pointerdown",x,y);await pointer(target,"pointermove",tx,ty);await pointer(target,"pointerup",tx,ty);};
const button=(label:string)=>[...document.querySelectorAll<HTMLButtonElement>("button")].find(b=>b.getAttribute("aria-label")===label||b.title===label||b.textContent?.trim()===label)!;
const click=async(label:string)=>{if(!button(label))throw new Error(`Missing button: ${label}; last check: ${messages[messages.length-1]}`);await act(async()=>{button(label).click();await wait();});};
await act(async()=>root.render(<I18nProvider><ScreenshotWindow/></I18nProvider>));
await act(async()=>{await emit("screenshot-arm");await wait();});
await drag(document.querySelector(".screenshot-overlay")!,80,innerHeight-200,500,innerHeight-40);
await click(s.arm);
const edgePanel=document.querySelector<HTMLElement>('.screenshot-scroll-ready')!;
const edgeBox=edgePanel.getBoundingClientRect();
const preparedCanvas=edgePanel.querySelector('canvas');const preparedFinish=button(s.finish);const finishBox=preparedFinish.getBoundingClientRect();
check(!!preparedFinish&&!!button(s.pin)&&!!button(s.ocr)&&edgePanel.querySelector('strong')?.textContent===s.title,"ready mode already uses the final title, preview and complete action layout");
check(edgeBox.bottom<=innerHeight-8&&edgeBox.right<=innerWidth-8,"bottom-edge selection keeps the complete ready panel inside the screen");
check([...edgePanel.querySelectorAll('button')].every(b=>{const r=b.getBoundingClientRect();return r.bottom<=innerHeight&&b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),"all ready-panel actions are visible and hit-testable near the bottom edge");
await act(async()=>{document.querySelector('.screenshot-canvas')!.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,clientX:100,clientY:innerHeight-100,deltaY:100}));await wait();});
check(document.querySelector('.screenshot-scroll-ready')===edgePanel&&!!button(s.finish)&&button(s.finish).getBoundingClientRect().bottom<=innerHeight,"first manual wheel retains the same visible panel with a reachable finish action");
check(edgePanel.querySelector('canvas')===preparedCanvas&&button(s.finish)===preparedFinish,"first wheel retains the same preview canvas and finish button without remounting");
check(edgePanel.getBoundingClientRect().x===edgeBox.x&&edgePanel.getBoundingClientRect().y===edgeBox.y&&preparedFinish.getBoundingClientRect().y===finishBox.y,"ready-to-live transition keeps panel and action positions instead of jumping to the screen corner");
const retainedOverlay=document.querySelector('.screenshot-overlay');const readsBeforeLate=rawCaptures;
await act(async()=>{await emit('screenshot-arm');await wait();});
check(nativeScrolling&&rawCaptures===readsBeforeLate&&document.querySelector('.screenshot-scroll-ready')===edgePanel&&!!document.querySelector('.screenshot-scroll-live'),"a late ordinary-capture arm event cannot recapture or clear active scrolling controls");
await click(s.finish);
check(!nativeScrolling&&controls.includes('edit')&&document.querySelector('.screenshot-overlay')===retainedOverlay,"native finish keeps the reusable overlay mounted when opening the separate image editor");
const capturesBeforeReopen=rawCaptures;const activationsBeforeReopen=activations;
await act(async()=>{await emit('screenshot-arm');await wait();});
const secondCapture=rawCaptures===capturesBeforeReopen+1&&activations>activationsBeforeReopen;
check(secondCapture&&document.querySelector('.screenshot-overlay')===retainedOverlay&&!document.querySelector('.screenshot-scroll-live')&&!document.querySelector('.screenshot-scroll-ready')&&!document.querySelector('.screenshot-selection'),"finishing long capture allows the second screenshot on the same mounted overlay and resets stale scrolling state");
const closesBeforeEscape=dismissals;const capturesBeforeThird=rawCaptures;const activationsBeforeThird=activations;
await act(async()=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await wait();});
check(dismissals===closesBeforeEscape+1,"the second ordinary screenshot exits through the native dismiss command");
await act(async()=>{await emit('screenshot-arm');await wait();});
const thirdCapture=rawCaptures===capturesBeforeThird+1&&activations>activationsBeforeThird;
check(thirdCapture&&document.querySelector('.screenshot-overlay')===retainedOverlay&&!document.querySelector('.screenshot-scroll-live'),"exiting the second screenshot permits a third screenshot without recreating the WebView");
if(!secondCapture||!thirdCapture)throw new Error('Reusable screenshot overlay became one-shot after long capture');
started=null;controls.length=0;
await drag(document.querySelector(".screenshot-overlay")!,80,80,500,400);
check(button(t.translate).nextElementSibling===button(s.arm),"scrolling capture is immediately after screenshot translation");
await click(s.arm);check(!!document.querySelector('[role="dialog"].screenshot-scroll-ready canvas'),"long capture remains armed and adjustable before first wheel");
await act(async()=>document.querySelector('.screenshot-scroll-ready')!.dispatchEvent(new WheelEvent('wheel',{bubbles:true,clientX:100,clientY:100,deltaY:100})));
check(started===null,"scrolling the ready dialog never starts capture when it overlaps the selected area");
await drag(document.querySelector(".screenshot-handle-se")!,500,400,540,430);
check(document.querySelector<HTMLElement>(".screenshot-selection")?.style.width==="460px","armed selection still supports resizing");
const readyPanel=document.querySelector(".screenshot-scroll-ready");const readyBounds=readyPanel!.getBoundingClientRect();
const grip=button(s.drag);const bounds=grip.getBoundingClientRect();await drag(grip,bounds.x+5,bounds.y+5,200,200);
check(document.querySelector<HTMLElement>(".screenshot-rows")?.style.left!=="","toolbar grip sets a draggable position without moving selection");
await act(async()=>{document.querySelector(".screenshot-canvas")!.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,clientX:100,clientY:100,deltaY:-100}));await wait();});
check(document.querySelector(".screenshot-scroll-ready")===readyPanel&&readyPanel!.getBoundingClientRect().height===readyBounds.height,"first wheel reuses the same panel element and height without creating another dialog");
check(controls.includes('status')&&readyPanel?.querySelector('b')?.textContent==='740 × 2000 px',"panel recovers current dimensions even when no progress event arrives during startup");
await click(s.automatic);await click(s.pause);
check(controls.slice(-2).join(',')==='auto,pause',"the original panel directly controls auto-scroll and pause after capture begins");
const request=started as Record<string,unknown>|null;
check(request?.delta===120&&JSON.stringify(request?.rect)===JSON.stringify([-innerWidth*2+160,160,920,700]),"first upward wheel starts one native session using physical coordinates at 200% scale");
check(JSON.stringify(request?.point)===JSON.stringify([-innerWidth*2+200,200]),"first wheel keeps the actual target pane rather than the selection center");
await act(async()=>root.render(<I18nProvider><ScreenshotScrollWindow/></I18nProvider>));await act(wait);
await click(s.automatic);await click(s.pause);await click(s.finish);
check(controls.includes("auto")&&controls.includes("pause")&&controls.includes("edit"),"secondary toolbar has an explicit finish button that opens editing after capture");
const seamCanvas=document.createElement("canvas");
await paintPreview(seamCanvas,{width:740,height:1656,automatic:false,status:"",previews:[
  {id:0,path,y:0,sourceY:31,height:930,sourceHeight:1000},{id:1,path,y:930,sourceY:0,height:83,sourceHeight:83},
  {id:2,path,y:1013,sourceY:0,height:643,sourceHeight:643}]},0,220);
const seamPixels=seamCanvas.getContext("2d")!.getImageData(60,0,1,220).data;
check(Array.from({length:220},(_,y)=>seamPixels[y*4+2]===50&&seamPixels[y*4+3]===255).every(Boolean),"fractional 740px preview strips cover every row without black or blank seams");
await act(async()=>root.render(<I18nProvider><ScreenshotDocumentWindow/></I18nProvider>));await act(wait);
check(!!button(s.crop)&&!!button(t.toolMosaic)&&!!button(t.pin)&&!!button(t.recognize),"editor exposes crop, redaction, pin and recognition controls");
check(document.querySelector<HTMLCanvasElement>(".document-canvas-viewport canvas")!.height<2000,"long image uses a viewport canvas rather than a full bitmap");
check(nativeImageReads>0,"real file paths use native PNG bytes and origin-clean blob images, without an asset URL shortcut");
await click(t.toolShape);const host=document.querySelector<HTMLElement>(".document-canvas-viewport")!;const rect=host.getBoundingClientRect();const image=document.querySelector<HTMLCanvasElement>(".document-canvas-viewport canvas")!.getBoundingClientRect();
await drag(host,image.x+100,rect.y+20,image.x+300,rect.y+80);
await pointer(host,"pointerdown",image.x+100,rect.y+50);await pointer(host,"pointerup",image.x+100,rect.y+50);
check(document.querySelectorAll(".document-node").length===8,"long image annotations remain selected and resizable after drawing");
await act(async()=>host.dispatchEvent(new KeyboardEvent("keydown",{key:"Delete",bubbles:true})));
check(document.querySelectorAll(".document-node").length===0,"Del deletes a selected long image annotation");
for(const label of [t.toolMove,t.toolShape,t.toolArrow,t.toolPen,t.toolNumber,t.toolText,t.toolMosaic])check(!!button(label),`shared screenshot tool is available: ${label}`);
await click(t.toolArrow);await drag(host,image.x+100,rect.y+100,image.x+400,rect.y+200);
await pointer(host,"pointerdown",image.x+250,rect.y+150);await pointer(host,"pointerup",image.x+250,rect.y+150);
const heads=document.querySelector<HTMLSelectElement>(`[aria-label="${t.arrowStyle}"]`)!;
await act(async()=>{heads.value="double";heads.dispatchEvent(new Event("change",{bubbles:true}));});
check(heads.value==="double"&&heads.options.length===3,"long image uses the same single, double and no-arrow options");
const endpoint=document.querySelector<HTMLElement>('.document-node[data-node="to"]')!;const oldEndpoint=endpoint.getBoundingClientRect();
await drag(endpoint,oldEndpoint.x+4,oldEndpoint.y+4,oldEndpoint.x+44,oldEndpoint.y+24);
check(endpoint.getBoundingClientRect().x>oldEndpoint.x+30,"existing arrow endpoint direction and size remain adjustable");
await click(t.dashDashed);check(button(t.dashDashed).classList.contains("screenshot-chip-active"),"existing long image arrow shares normal screenshot line styles");
await click(t.toolText);const textOrigin=host.getBoundingClientRect();await pointer(host,"pointerdown",image.x+80,textOrigin.y+240);await pointer(host,"pointerup",image.x+80,textOrigin.y+240);
const textInput=document.querySelector<HTMLTextAreaElement>(".screenshot-text-input")!;
await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(textInput,"长图文字");textInput.dispatchEvent(new Event("input",{bubbles:true}));});
await click(t.formatBold);await click(t.formatItalic);await click(t.formatUnderline);await click(t.formatStrike);
check(textInput.style.fontWeight==="700"&&textInput.style.fontStyle==="italic"&&textInput.style.textDecoration.includes("underline")&&textInput.style.textDecoration.includes("line-through"),"inline long image text reuses normal screenshot bold, italic, underline and strike editing");
const font=document.querySelector<HTMLSelectElement>(`[aria-label="${t.fontFamilyLabel}"]`)!;
await act(async()=>{font.value="SimSun";font.dispatchEvent(new Event("change",{bubbles:true}));});
check(textInput.style.fontFamily.includes("SimSun"),"font changes apply to the active inline text input");
await act(async()=>textInput.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true})));
check(!document.querySelector(".screenshot-text-input"),"Enter commits inline text without a separate toolbar text field");
await click(t.toolMove);const moveOrigin=host.getBoundingClientRect();await pointer(host,"pointerdown",image.x+95,moveOrigin.y+250);await pointer(host,"pointerup",image.x+95,moveOrigin.y+250);
await act(async()=>host.dispatchEvent(new MouseEvent("dblclick",{bubbles:true,clientX:image.x+95,clientY:moveOrigin.y+250})));
check(!!document.querySelector(".screenshot-text-input"),"existing long image text can be reopened for editing without a toolbar-induced canvas jump");
await act(async()=>document.querySelector(".screenshot-text-input")!.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true})));
await pointer(host,"pointerdown",image.x+500,host.getBoundingClientRect().y+400);await pointer(host,"pointerup",image.x+500,host.getBoundingClientRect().y+400);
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
await click(t.recognize);check(recognized&&document.querySelector("aside")?.textContent?.includes("第二行"),"OCR is available from the image editor and presents readable natural text lines");
const editResult=async(value:string)=>{await act(async()=>{
  const field=document.querySelector<HTMLTextAreaElement>(".document-results textarea")!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(field,value);
  field.dispatchEvent(new Event("input",{bubbles:true}));
});};
await editResult("Edited OCR source");await click(t.translate);
check(translationRequests[translationRequests.length-1]==="Edited OCR source\n第二行","translation sends edited OCR source instead of restoring the cached recognition");
await editResult("Edited bilingual source");await click(t.translate);
check(translationRequests[translationRequests.length-1]==="Edited bilingual source"&&document.querySelector<HTMLTextAreaElement>(".document-results textarea")?.value==="Edited bilingual source","retranslation sends and retains edits made in the bilingual result");
closed=false;await click(t.pin);
check(pinnedImage&&closed,"pin creates a separate native desktop image before closing the editor");
document.getElementById("results")!.textContent=messages.join("\n");document.documentElement.dataset.testResult=messages.some(line=>line.startsWith("FAIL"))?"failed":"passed";
