// 保存图像弹窗：预览 + 保存位置/文件名/格式/尺寸 + 系统保存对话框入口。
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { join, downloadDir } from "@tauri-apps/api/path";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { FolderOpen, FolderX, ImageDown, LockKeyhole, UnlockKeyhole, RotateCcw, X } from "lucide-react";
import { saveScreenshotPng, saveScreenshotPngTo } from "../../features/screenshot/api";
import { useTranslation } from "../../i18n";
import "./ScreenshotSaveDialog.css";
import { imageScaleSize } from "../../features/screenshot/imageResize";
import { updateScreenshotSettings, useScreenshotSettings } from "../../features/screenshot/useScreenshotSettings";
import { ScreenshotResizePreview } from "./ScreenshotResizePreview";
import { ScreenshotTooltips } from "./ScreenshotTooltips";

export type ImageSaveOptions = { width:number; height:number; format:"png"|"jpg"; quality:number };
type Props = {
  /** 标注合成后的 PNG（base64，无 data URI 前缀）。 */
  png?: string;
  source?:{width:number;height:number;preview:ReactNode;save:(path:string,options:ImageSaveOptions)=>Promise<void>};
  onDone: (path: string) => void;
  onClose: () => void;
};

const FORMATS = ["png", "jpg"] as const;
type Format = (typeof FORMATS)[number];

/** data URI 交给浏览器解码，尺寸从图片本身读。 */
function usePngSize(png?: string) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if(!png)return;
    const image = new Image();
    image.onload = () => setSize({ width: image.naturalWidth, height: image.naturalHeight });
    image.src = `data:image/png;base64,${png}`;
  }, [png]);
  return size;
}

export function ScreenshotSaveDialog({ png, source, onDone, onClose }: Props) {
  const { screenshot: t } = useTranslation();
  const pngSize = usePngSize(png);
  const original = source??pngSize;
  const stamp = useMemo(() => {
    const now = new Date();
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  }, []);
  const [name, setName] = useState(`FlyIsland_${stamp}`);
  const [format, setFormat] = useState<Format>("png");
  const [quality, setQuality] = useState(95);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [locked, setLocked] = useState(true);
  const [folder, setFolder] = useState("");
  // 保存位置：优先用设置里记住的文件夹；没有记住时才回落到用户下载目录
  // （Windows 上通常是 C:\Users\<用户>\Downloads）。
  const rememberedFolder = useScreenshotSettings().saveFolder;
  useEffect(() => {
    if (rememberedFolder) { setFolder(rememberedFolder); return; }
    void downloadDir().then((path) => setFolder((current) => current || path)).catch(() => {});
  }, [rememberedFolder]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const resizeRef = useRef<HTMLDivElement | null>(null);
  const scalePercent = original.width ? width / original.width * 100 : 100;
  const resizeTo = (percent: number) => {
    if (!original.width || !original.height) return;
    const scale=Math.max(.05,Math.min(4,percent/100));
    const next = source?{width:Math.max(1,Math.round(original.width*scale)),height:Math.max(1,Math.round(original.height*scale))}:imageScaleSize(original.width, original.height, percent);
    setWidth(next.width); setHeight(next.height);
  };
  const wheelResize = (delta: number) => resizeTo(scalePercent * (delta < 0 ? 1.1 : 1 / 1.1));
  const wheelRef = useRef(wheelResize); wheelRef.current = wheelResize;
  useEffect(() => {
    const target = resizeRef.current;
    if (!target) return;
    const resize = (event: WheelEvent) => { event.preventDefault(); if (event.deltaY) wheelRef.current(event.deltaY); };
    target.addEventListener("wheel", resize, { passive: false });
    return () => target.removeEventListener("wheel", resize);
  }, []);

  const seededOriginalRef = useRef<string | null>(null);
  useEffect(() => {
    if (!original.width || !original.height) return;
    const key = `${original.width}x${original.height}`;
    if (seededOriginalRef.current === key) return;
    seededOriginalRef.current = key;
    setWidth(original.width);
    setHeight(original.height);
  }, [original.width, original.height]);

  const validName = !!name.trim() && !/[<>:"/\\|?*\x00-\x1f]/.test(name) && !/[. ]$/.test(name) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name);
  const validSize = Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0
    && (source?width<=2_147_483_647&&height<=2_147_483_647:width <= 16384 && height <= 16384 && width * height <= 64_000_000)
    && (format==='png'||(width<=65535&&height<=65535));
  const estimate = `${Math.max(1, Math.round((png?png.length*3/4*(width&&original.width?width*height/(original.width*original.height):1):width*height*(format==='png'?.5:.06+quality/500))/1024))} KB`;

  const pickFolder = async () => {
    const picked = await openDialog({ title: t.saveChooseFolder, directory: true, multiple: false });
    if (!picked) return;
    setFolder(String(picked));
    // 「选择文件夹」即视为改默认位置：写进设置，下次截图不再从下载目录开始。
    if (!updateScreenshotSettings({ saveFolder: String(picked) })) setError(t.saveFolderRememberFailed);
  };
  const forgetFolder = () => {
    if (!updateScreenshotSettings({ saveFolder: null })) setError(t.saveFolderRememberFailed);
    void downloadDir().then(setFolder).catch(() => {});
  };

  const writeImage = async (path: string, resize = true) => {
    setBusy(true);
    setError("");
    try {
      if(source){await source.save(path,{width,height,format,quality});onDone(path);return;}
      if (!png) throw new Error(t.imageLoadFailed);
      const resized = resize && width && height && (width !== original.width || height !== original.height);
      const saved = path
        ? await saveScreenshotPngTo(
            png,
            path,
            format === "jpg" ? quality : undefined,
            resized ? width : undefined,
            resized ? height : undefined,
          )
        : await saveScreenshotPng(png);
      onDone(saved);
    } catch (cause) {
      setError(t.saveFailed(String(cause)));
    } finally {
      setBusy(false);
    }
  };

  const onQuickSave = () => void (async () => {
    if (!validName) { setError(t.invalidFileName); return; }
    // 记住的文件夹直接落盘，不再每次弹系统对话框；只有拿不到目录时才回退到对话框。
    if (folder) { await writeImage(await join(folder, `${name}.${format}`)); return; }
    const path = await saveDialog({ title: t.saveTitle,
      defaultPath: `${name}.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (path) await writeImage(path);
  })().catch((cause) => setError(t.saveFailed(String(cause))));
  const onSystemDialog = async () => {
    const path = await saveDialog({
      title: t.saveTitle,
      defaultPath: folder ? await join(folder, `${name}.${format}`) : `${name}.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (path) void writeImage(String(path));
  };

  const onWidth = (value: number) => {
    setWidth(value);
    if (locked && original.width) setHeight(Math.max(1, Math.round(value * original.height / original.width)));
  };
  const onHeight = (value: number) => {
    setHeight(value);
    if (locked && original.height) setWidth(Math.max(1, Math.round(value * original.width / original.height)));
  };

  return (
    <div className="screenshot-save-mask" onPointerDown={(event) => event.stopPropagation()}><ScreenshotTooltips>
      <div className="screenshot-save-dialog" role="dialog" aria-label={t.saveTitle} aria-modal="true">
        <header className="screenshot-save-head">
          <span>{t.saveTitle}</span>
          <button type="button" className="screenshot-save-close" aria-label={t.close} onClick={onClose}><X size={16} /></button>
        </header>
        <div className="screenshot-save-body">
          <ScreenshotResizePreview png={png} width={width} height={height} original={original} label={t.resizeWheelHint} onWheel={wheelResize}>{source?.preview}</ScreenshotResizePreview>
          <div className="screenshot-save-settings">
            <label className="screenshot-save-field">
              <span>{t.saveLocation}</span>
              <span className="screenshot-save-folder">
                <input value={folder} placeholder={t.downloads} readOnly title={folder}
                  onPointerDown={(event) => event.stopPropagation()} />
                <button type="button" aria-label={t.saveChooseFolder} title={t.saveFolderRememberHint}
                  onClick={() => void pickFolder().catch((cause) => setError(t.saveFailed(String(cause))))}><FolderOpen size={15} /></button>
                {rememberedFolder ? <button type="button" aria-label={t.saveFolderReset} title={t.saveFolderReset}
                  onClick={forgetFolder}><FolderX size={15} /></button> : null}
              </span>
              {rememberedFolder ? <small>{t.saveFolderRemembered}</small> : null}
            </label>
            <label className="screenshot-save-field">
              <span>{t.saveFileName}</span>
              <span className="screenshot-save-name">
                <input value={name} onChange={(event) => setName(event.target.value)}
                  onPointerDown={(event) => event.stopPropagation()} />
                <select value={format} onChange={(event) => setFormat(event.target.value as Format)} aria-label={t.saveFormat}>
                  {FORMATS.map((item) => <option key={item} value={item}>.{item}</option>)}
                </select>
              </span>
            </label>
            <div className="screenshot-save-field" ref={resizeRef}>
              <span>{t.saveResize}</span>
              <label className="screenshot-save-scale">{Math.round(scalePercent)}%
                <input type="range" min={5} max={400} value={scalePercent} aria-label={t.imageScaleLabel}
                  onChange={(event) => resizeTo(Number(event.target.value))} />
              </label>
              <div className="screenshot-save-size">
                <label>W <input type="number" aria-label={t.saveWidth} min={1} value={width || ""} onChange={(event) => onWidth(Number(event.target.value))}
                  onPointerDown={(event) => event.stopPropagation()} /></label>
                <span>×</span>
                <label>H <input type="number" aria-label={t.saveHeight} min={1} value={height || ""} onChange={(event) => onHeight(Number(event.target.value))}
                  onPointerDown={(event) => event.stopPropagation()} /></label>
                <button type="button" className={locked ? "locked" : ""} onClick={() => setLocked((value) => !value)} aria-label={t.lockAspect}>
                  {locked ? <LockKeyhole size={14} /> : <UnlockKeyhole size={14} />}
                </button>
                <button type="button" onClick={() => { setWidth(original.width); setHeight(original.height); }} aria-label={t.resetSize}><RotateCcw size={14} /></button>
              </div>
              <small>{t.originalSize} {original.width} × {original.height} px</small>
              <small>{t.resizeWheelHint}</small>
            </div>
            {format==='jpg'?<label className="screenshot-save-field">{t.saveQuality} {quality}%<input aria-label={t.saveQuality} type="range" min={1} max={100} value={quality} onChange={e=>setQuality(Number(e.target.value))}/></label>:null}
            {format==='jpg'&&(width>65535||height>65535)?<small role="alert">{t.saveJpegLimit}</small>:null}
            <p className="screenshot-save-estimate">{t.saveEstimate}：<b>{estimate}</b></p>
            {error ? <p className="screenshot-save-error" role="alert">{error}</p> : null}
            <button type="button" className="screenshot-save-primary" disabled={busy || !validSize || !validName} onClick={onQuickSave}>
              <ImageDown size={16} />{t.save}
            </button>
            <button type="button" className="screenshot-save-system" disabled={busy || !validSize} onClick={() => void onSystemDialog().catch((cause) => setError(t.saveFailed(String(cause))))}>
              {t.saveUseDialog}
            </button>
          </div>
        </div>
      </div>
    </ScreenshotTooltips></div>
  );
}
