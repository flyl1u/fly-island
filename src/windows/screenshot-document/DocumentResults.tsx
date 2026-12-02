import { X } from "lucide-react";
import { copyScreenshotText } from "../../features/screenshot/api";
import { TranslationLanguageSelects } from "../../features/translation";
import { useTranslation } from "../../i18n";
import type { useDocumentActions } from "./useDocumentActions";
import { ScreenshotTextLine } from "../screenshot/ScreenshotTextLine";
export function DocumentResults({actions}:{actions:ReturnType<typeof useDocumentActions>}){
  const {screenshot:t}=useTranslation();if(!actions.rows)return null;
  const translated=actions.rows.some(row=>row.translated!==undefined);
  return <aside className="document-results"><nav>
    {translated?<TranslationLanguageSelects direction={actions.direction} disabled={actions.busy} onChange={actions.setDirection}/>:null}
    {translated?<button disabled={actions.busy} onClick={()=>void actions.run("translate")}>{t.translate}</button>:null}
    <button onClick={()=>void copyScreenshotText(actions.rows!.map(row=>[row.text,row.translated].filter(Boolean).join("\n")).join("\n\n")).catch(e=>actions.setError(String(e)))}>{translated?t.copyBilingual:t.scroll.copy}</button>
    <button aria-label={t.scroll.close} onClick={()=>actions.setRows(null)}><X size={16}/></button></nav>
    {actions.rows.map((row,index)=><section key={index}><ScreenshotTextLine value={row.text} ariaLabel={`${t.ocrLine} ${index+1}`}
      onChange={text=>actions.setRows(current=>current?.map((item,at)=>at===index?{...item,text}:item)??null)}/>
      {row.translated!==undefined?<p>{row.error||row.translated}</p>:null}</section>)}
  </aside>;
}
