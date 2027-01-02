import { useEffect, useRef, useState, type ClipboardEvent, type MouseEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Pin, X } from "lucide-react";
import { useTranslation } from "../../i18n";
import { fitDisplaySize } from "../../features/screenshot/imageQuality";
import { ScreenshotTooltips } from "../screenshot/ScreenshotTooltips";
import { confusablesFor } from "../../features/screenshot/confusables";
import { populateOcrEditor, readOcrEditorText, readSelectedOcrText } from "./ocrEditorText";
import { useOcrDocument } from "./useOcrDocument";
import "./ScreenshotOcrWindow.css";

export function ScreenshotOcrWindow() {
  const { screenshot: t } = useTranslation();
  const doc = useOcrDocument();
  const [hovered, setHovered] = useState<number | null>(null);
  const [topmost, setTopmost] = useState(true);
  const [hasText, setHasText] = useState(false);
  const [paneSize, setPaneSize] = useState({ width: 1, height: 1 });
  const [charMenu, setCharMenu] = useState<{ x: number; y: number; span: HTMLElement; options: string[] } | null>(null);
  const imagePaneRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const populated = useRef(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") doc.close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doc]);

  useEffect(() => {
    const pane = imagePaneRef.current;
    if (!pane) return;
    const update = () => setPaneSize({ width: pane.clientWidth || 1, height: pane.clientHeight || 1 });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(pane);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || doc.busy || populated.current) return;
    if (doc.rows.length === 0) {
      setHasText(false);
      return;
    }
    populated.current = true;
    populateOcrEditor(editor, doc.rows.map((line, id) => ({ ...line, id })));
    setHasText(true);
  }, [doc.busy, doc.rows]);

  const pad = paneSize.height < 180 ? 12 : 32;
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const frameFit = fitDisplaySize(
    doc.natural.width,
    doc.natural.height,
    Math.max(1, paneSize.width - pad),
    Math.max(1, paneSize.height - pad),
    dpr,
  );
  const frameWidth = frameFit.width;
  const frameHeight = frameFit.height;

  const windowAction = (action: () => Promise<void>) => void action().catch((cause) => doc.setError(String(cause)));

  const handleEditorHover = (event: MouseEvent<HTMLDivElement>) => {
    const row = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-ocr-line]");
    if (!row) {
      setHovered(null);
      return;
    }
    const id = Number(row.dataset.ocrLine);
    setHovered(Number.isFinite(id) ? id : null);
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    const plain = event.clipboardData.getData("text/plain");
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(plain);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    setHasText(readOcrEditorText(editorRef.current).length > 0);
  };

  const handleCopy = () => {
    const selected = readSelectedOcrText(editorRef.current);
    const content = selected || readOcrEditorText(editorRef.current);
    if (content) void doc.copy(content);
  };

  const handleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    const span = (event.target as HTMLElement | null)?.closest<HTMLElement>(".shot-ocr-char");
    const options = span ? confusablesFor(span.textContent ?? "") : [];
    if (!span || options.length === 0) return;
    event.preventDefault();
    setCharMenu({ x: event.clientX, y: event.clientY, span, options });
  };

  useEffect(() => {
    if (!charMenu) return;
    const close = () => setCharMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [charMenu]);

  return (
    <main className="shot-ocr">
      <ScreenshotTooltips>
        <header className="shot-ocr-title" data-tauri-drag-region>
          <span className="shot-ocr-title-text" data-tauri-drag-region>{t.extractText}</span>
          <div className="shot-ocr-window-actions">
            <button
              type="button"
              className="shot-ocr-win-btn"
              aria-label={t.pinMenuAlwaysOnTop}
              data-tooltip={t.pinMenuAlwaysOnTop}
              aria-pressed={topmost}
              onClick={() => windowAction(async () => {
                await getCurrentWindow().setAlwaysOnTop(!topmost);
                setTopmost(!topmost);
              })}
            >
              <Pin size={15} />
            </button>
            <button
              type="button"
              className="shot-ocr-win-btn"
              aria-label={t.minimizeWindow}
              data-tooltip={t.minimizeWindow}
              onClick={() => windowAction(() => getCurrentWindow().minimize())}
            >
              <Minus size={15} />
            </button>
            <button
              type="button"
              className="shot-ocr-win-btn shot-ocr-win-close"
              aria-label={t.close}
              data-tooltip={t.close}
              onClick={doc.close}
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {doc.error ? <p role="alert" className="shot-ocr-error">{doc.error}</p> : null}

        <div className="shot-ocr-body">
          <section className="shot-ocr-image-pane" ref={imagePaneRef} aria-label={t.originalImage}>
            <div className="shot-ocr-image-frame" style={{ width: frameWidth, height: frameHeight }}>
              {doc.src ? (
                <img
                  src={doc.src}
                  alt={t.originalImage}
                  draggable={false}
                  style={{ imageRendering: frameFit.isNative ? "pixelated" : undefined }}
                  onLoad={(event) => {
                    doc.setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight });
                    doc.reveal();
                  }}
                  onError={() => {
                    doc.setError(t.imageLoadFailed);
                    doc.reveal();
                  }}
                />
              ) : null}
              {doc.natural.width > 1 && doc.lines.map((line) => (
                <span
                  key={line.id}
                  data-source-line={line.id}
                  className={`shot-ocr-source-line${hovered === line.id ? " active" : ""}`}
                  style={{
                    left: `${(line.x / doc.natural.width) * 100}%`,
                    top: `${(line.y / doc.natural.height) * 100}%`,
                    width: `${(line.width / doc.natural.width) * 100}%`,
                    height: `${(line.height / doc.natural.height) * 100}%`,
                  }}
                  onMouseEnter={() => setHovered(line.id)}
                  onMouseLeave={() => setHovered(null)}
                />
              ))}
            </div>
          </section>

          <section className="shot-ocr-text-pane" aria-label={t.ocrResult}>
            <div className="shot-ocr-text-scroll">
              {doc.busy ? (
                <p className="shot-ocr-status" role="status">{t.ocrLoading}</p>
              ) : doc.rows.length === 0 ? (
                <p className="shot-ocr-status">{t.nothingFound}</p>
              ) : (
                <div
                  ref={editorRef}
                  className="shot-ocr-editor"
                  role="textbox"
                  aria-multiline="true"
                  aria-label={t.ocrResult}
                  contentEditable
                  suppressContentEditableWarning
                  spellCheck={false}
                  onInput={() => setHasText(readOcrEditorText(editorRef.current).length > 0)}
                  onPaste={handlePaste}
                  onContextMenu={handleContextMenu}
                  onMouseMove={handleEditorHover}
                  onMouseLeave={() => setHovered(null)}
                />
              )}
            </div>
            <footer className="shot-ocr-footer">
              <button
                type="button"
                className={`shot-ocr-copy-btn${doc.copied ? " copied" : ""}`}
                disabled={doc.busy || !hasText}
                onMouseDown={(event) => event.preventDefault()}
                onClick={handleCopy}
              >
                {doc.copied ? t.copied : t.copyOcr}
              </button>
            </footer>
          </section>
        </div>
        {charMenu ? (
          <div className="shot-ocr-char-menu" role="menu" style={{ left: Math.max(4, charMenu.x), top: Math.max(4, charMenu.y) }}
            onPointerDown={(event) => event.stopPropagation()}>
            {charMenu.options.map((option) => (
              <button key={option} type="button" role="menuitem" onClick={() => {
                charMenu.span.textContent = option;
                setCharMenu(null);
                setHasText(readOcrEditorText(editorRef.current).length > 0);
              }}>{option}</button>
            ))}
          </div>
        ) : null}
      </ScreenshotTooltips>
    </main>
  );
}
