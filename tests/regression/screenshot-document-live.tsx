import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act,StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC,mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { I18nProvider,TRANSLATIONS } from "../../src/i18n";
import { ScreenshotDocumentWindow } from "../../src/windows/screenshot-document/ScreenshotDocumentWindow";
import { ScrollPreview } from "../../src/windows/screenshot/ScrollPreview";
import { clearDocumentImages,paintDocument } from "../../src/features/screenshot/scroll/renderDocument";
import type { DocumentInfo,Progress } from "../../src/features/screenshot/scroll/api";
import "../../src/windows/screenshot/ScreenshotScrollOverlay.css";
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
Object.defineProperty(window,"devicePixelRatio",{value:1,configurable:true});
const t=TRANSLATIONS["zh-CN"].screenshot;
localStorage.clear();localStorage.setItem("fly-island-locale","zh-CN");localStorage.setItem("fly-island-translation-settings",JSON.stringify({provider:"siliconflow"}));/* batches of 2,400 chars, unlike MyMemory */mockWindows("screenshot-document-owned");
HTMLElement.prototype.setPointerCapture=()=>{};
const result:string[]=[];const check=(ok:unknown,label:string)=>result.push(`${ok?"PASS":"FAIL"} ${label}`);
const finish=()=>{document.getElementById("results")!.textContent=result.join("\n");document.documentElement.dataset.testResult=result.some(v=>v.startsWith("FAIL"))?"failed":"passed";};
window.addEventListener("unhandledrejection",e=>{result.push(`FAIL ${e.reason?.stack??e.reason}`);finish();});
window.addEventListener("error",e=>{result.push(`FAIL ${e.error?.stack??e.message}`);finish();});
const pause=(ms=40)=>new Promise(resolve=>setTimeout(resolve,ms));
const until=async(predicate:()=>boolean)=>{for(let i=0;i<160&&!predicate();i++)await act(async()=>{await pause();});if(!predicate())throw new Error(`Timed out after ${result[result.length-1]}`);};
const root=createRoot(document.getElementById("root")!);
let reads=0,exports=0,ocrCalls=0,translations=0,pinned=false,closed=false,failTranslation=false;
const directions:string[]=[];
const bytes=new Map<string,ArrayBuffer>();
for(let i=0;i<70;i++){
  const canvas=document.createElement("canvas");canvas.width=740;canvas.height=80;const c=canvas.getContext("2d")!;
  c.fillStyle=`rgb(${20+i*3},40,80)`;c.fillRect(0,0,740,80);
  for(let x=0;x<740;x+=8){c.fillStyle="#123";c.fillRect(x,0,3,80);}
  bytes.set(`tile-${i}`,Uint8Array.from(atob(canvas.toDataURL().split(",")[1]),v=>v.charCodeAt(0)).buffer);
}
const info:DocumentInfo={width:740,height:5600,tiles:Array.from({length:70},(_,i)=>({id:i,path:`tile-${i}`,y:i*80,sourceY:0,height:80,sourceHeight:80}))};
let releaseOcr:(()=>void)|null=null;
mockIPC(async(command,payload)=>{
  const p=(payload??{}) as Record<string,unknown>;
  if(command==="screenshot_document_info")return {original:info,current:info,annotations:"[]",view:"edit"};
  if(command==="screenshot_fonts")return ["Microsoft YaHei"];
  if(command==="screenshot_document_image"){reads++;await pause(20);return bytes.get(String(p.path))!;}
  if(command==="screenshot_document_export"){exports++;throw new Error("Unmodified original should not be exported");}
  if(command==="screenshot_document_ocr"){
    ocrCalls++;
    await emit("screenshot-document-recognition",{lines:["Partial first band"],completed:1024,total:5600,requestId:p.requestId});
    await new Promise<void>(resolve=>{releaseOcr=resolve;});
    return Array.from({length:100},(_,i)=>`Natural line ${i}: 中文文字 English words.`);
  }
  if(command==="translate_text"||command==="translate_text_batch"){
    translations++;directions.push(String(p.direction));await pause(20);if(failTranslation)throw new Error("Owned provider failure");
    return Array.isArray(p.texts)?p.texts.map(text=>`Translated ${text}`):`Translated ${p.text}`;
  }
  if(command==="screenshot_document_pin"){pinned=true;return "pinned-image-owned";}
  if(command==="plugin:window|close"){closed=true;return null;}
  return null;
},{shouldMockEvents:true});
const render=async(node:Parameters<typeof root.render>[0])=>{await act(async()=>{root.render(node);await pause();});};
const button=(label:string)=>[...document.querySelectorAll<HTMLButtonElement>("button")].find(b=>b.title===label||b.getAttribute("aria-label")===label||b.textContent===label)!;
const click=async(label:string)=>{await act(async()=>{button(label).click();await pause();});};
const event=async(target:Element,type:string,x:number,y:number)=>{await act(async()=>target.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,pointerId:1,clientX:x,clientY:y})));};
const pixels=()=>document.querySelector<HTMLCanvasElement>(".document-canvas-viewport canvas")!.toDataURL();
await render(<StrictMode><I18nProvider><ScreenshotDocumentWindow/></I18nProvider></StrictMode>);
await until(()=>{const c=document.querySelector<HTMLCanvasElement>(".document-canvas-viewport canvas");return !!c&&c.getContext("2d")!.getImageData(10,10,1,1).data[3]===255;});
const initialReads=reads;check(initialReads>6,"initial viewport decodes more than six distinct delayed strip paths");
const host=document.querySelector<HTMLElement>(".document-canvas-viewport")!,box=host.getBoundingClientRect();
const image=document.querySelector<HTMLCanvasElement>(".document-canvas-viewport canvas")!.getBoundingClientRect();
let gestureReads=0,toolRow=0;
for(const tool of [t.shapeRect,t.toolArrow,t.toolPen,t.toolMosaic]){
  await click(tool);await act(async()=>{await pause(250);});const before=pixels(),beforeReads=reads;
  const top=box.y+40+toolRow++*100;
  await event(host,"pointerdown",image.x+90,top);
  await event(host,"pointermove",image.x+340,top+70);
  check(pixels()!==before,`${tool}: visible live pixels before pointerup without waiting for an image promise`);
  await event(host,"pointerup",image.x+340,top+70);
  gestureReads+=reads-beforeReads;
}
check(gestureReads===0,"drawing four tools reuses the background without any extra PNG IPC or decoding");
await click(t.toolMosaic);await act(async()=>{await pause(250);});
const moveReads=reads;
await event(host,"pointerdown",image.x+200,box.y+370);const beforeMove=pixels();
await event(host,"pointermove",image.x+240,box.y+410);
check(pixels()!==beforeMove,"moving an existing mosaic updates pixels during the drag");
await event(host,"pointerup",image.x+240,box.y+410);
const resizeNode=document.querySelector<HTMLElement>('.document-node[data-node="se"]')!.getBoundingClientRect();
await event(document.querySelector('.document-node[data-node="se"]')!,"pointerdown",resizeNode.x+4,resizeNode.y+4);const beforeResize=pixels();
await event(document.querySelector('.document-node[data-node="se"]')!,"pointermove",resizeNode.x+54,resizeNode.y+34);
check(pixels()!==beforeResize&&reads===moveReads,"resizing an existing mosaic updates immediately without decoding strips");
await event(document.querySelector('.document-node[data-node="se"]')!,"pointerup",resizeNode.x+54,resizeNode.y+34);
// Fresh editor has no modifications: OCR must bypass expensive full-image export.
await click(t.undo);
check(pixels()===beforeResize,"long-image toolbar undo restores the previous size rather than deleting the mosaic");
await act(async()=>host.dispatchEvent(new KeyboardEvent("keydown",{key:"z",ctrlKey:true,bubbles:true})));
check(pixels()===beforeMove,"long-image keyboard undo restores the previous position as a separate step");
await render(<div/>);await render(<StrictMode><I18nProvider><ScreenshotDocumentWindow/></I18nProvider></StrictMode>);
await click(t.recognize);await until(()=>!!document.querySelector("aside")?.textContent?.includes("Partial first band"));
check(exports===0&&ocrCalls===1&&!!document.querySelector('[role="status"]')?.textContent?.includes("18%"),"first OCR band is readable while the rest is still running, without exporting the original");
await act(async()=>{releaseOcr!();await pause();});
await until(()=>document.querySelectorAll("aside textarea").length===100);
await click(t.translate);
const translationDone=()=>document.querySelector<HTMLSelectElement>(".document-results .translation-language-selects select")?.disabled===false;
await until(()=>translations>0&&translationDone());
check(ocrCalls===1&&exports===0&&translations<5&&translations>1&&document.querySelector("aside")?.textContent?.includes("Translated Natural line 99"),
  "translation reuses OCR and maps all 100 lines back from a few batches");
const [sourceLanguage,targetLanguage]=document.querySelectorAll<HTMLSelectElement>(".document-results .translation-language-selects select");
await act(async()=>{sourceLanguage.value="fr";sourceLanguage.dispatchEvent(new Event("change",{bubbles:true}));});
await act(async()=>{targetLanguage.value="ja";targetLanguage.dispatchEvent(new Event("change",{bubbles:true}));});
const beforeFailure=translations;
failTranslation=true;await click(t.translate);await until(()=>translations>beforeFailure&&translationDone());
check(sourceLanguage.value==="fr"&&targetLanguage.value==="ja"&&directions[directions.length-1]==="fr/ja","long-image translation preserves the mainline source and target language choices");
check(document.querySelector("aside")?.textContent?.includes("Owned provider failure"),"translation failure replaces pending text and releases busy state");
await click(t.pin);
await until(() => pinned && closed);
check(pinned && closed, "native desktop pin succeeds before closing the document window");
// Fractional zoom with tiny independent strips must not expose white background rows.
const tiny={width:740,height:700,tiles:Array.from({length:100},(_,i)=>({id:i,path:"tile-0",y:i*7,sourceY:0,height:7}))};
const joined=document.createElement("canvas");await paintDocument(joined,tiny,{x:0,y:0,width:740,height:700},.62);
const column=joined.getContext("2d")!.getImageData(20,0,1,joined.height).data;
check(Array.from({length:joined.height},(_,y)=>column[y*4]<250&&column[y*4+3]===255).every(Boolean),"62% editor zoom covers every row across 100 fractional strip seams");
clearDocumentImages();
const progress=(count:number):Progress=>({captureId:1,width:740,height:count*80,revision:count,previews:info.tiles.slice(0,count)});
const preview=(count:number)=><StrictMode><ScrollPreview progress={progress(count)} placement={{left:20,bottom:10,width:140,maxHeight:100}}/></StrictMode>;
const pixel=(edge:"top"|"bottom")=>{
  const canvas=document.querySelector<HTMLCanvasElement>(".screenshot-scroll-preview canvas")!;
  return canvas.getContext("2d")!.getImageData(4,edge==="top"?0:canvas.height-1,1,1).data[0];
};
await render(preview(30));
await render(preview(50));
await render(preview(60));
const previewHost=document.querySelector<HTMLElement>(".screenshot-scroll-preview")!;
await until(()=>pixel("bottom")>100&&pixel("bottom")<240);
check(previewHost.getBoundingClientRect().height===100&&previewHost.scrollTop===0,"growing preview remains a fixed-height overview without a scrollbar");
const earlierTail=pixel("bottom");
await render(preview(70));
await until(()=>pixel("bottom")>earlierTail&&pixel("bottom")<240);
check(pixel("top")<100&&pixel("bottom")>earlierTail,"delayed tiles still paint early content and the newly captured tail together");
finish();
