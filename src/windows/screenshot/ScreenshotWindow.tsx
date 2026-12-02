// 截图覆盖层：冻结画面 + 框选 + 标注 + 复制/保存/OCR。
// 状态在 useScreenshotEditor，指针交互在 useScreenshotGestures，抓屏与导出在 useScreenshotCapture。
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { dismissScreenshot, type RawFrame, type ScreenRect } from "../../features/screenshot/api";
import { isFullScreen } from "../../features/screenshot/selection";
import { hitAnnotation } from "../../features/screenshot/annotationEditing";
import { arrowEndpointCursor } from "../../features/screenshot/arrowGeometry";
import { drawAnnotation, hitText, nodePoints, redraw, type Point } from "../../features/screenshot/annotations";
import { useTranslation } from "../../i18n";
import { ScreenshotSaveDialog } from "./ScreenshotSaveDialog";
import { ScreenshotTextEditor } from "./ScreenshotTextEditor";
import { ScreenshotToolbar } from "./ScreenshotToolbar";
import { useScreenshotCapture } from "./useScreenshotCapture";
import { applyTextEdit, useScreenshotEditor, type Handle } from "./useScreenshotEditor";
import { useScreenshotGestures, windowAt } from "./useScreenshotGestures";
import { useScreenshotKeys } from "./useScreenshotKeys";
import { ScreenshotMagnifier, type ColorProbe } from "./ScreenshotMagnifier";
import { useScreenshotSettings } from "../../features/screenshot/useScreenshotSettings";
import { ScrollReadyDialog } from "./ScrollReadyDialog";
import { useScrollArm } from "./useScrollArm";
import { useToolbarDrag } from "./useToolbarDrag";
import "./ScreenshotWindow.css";
import "./ScreenshotSelection.css";
import "./ScreenshotScroll.css";

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/**
 * 工具栏贴在选区右下角；优先选区外下方，放不下就收进选区内右下角，
 * 全屏/选区顶到屏幕边则收进屏幕右下角。三种情况都保证在屏幕内可见。
 * right/bottom 用 CSS 变量交给样式表做定位。
 */
function toolbarStyle(rect: ScreenRect, barHeight: number) {
  const pinRight = Math.max(8, window.innerWidth - (rect.x + rect.width));
  const selectionBottom = rect.y + rect.height;
  const roomBelow = window.innerHeight - selectionBottom;
  // 1) 选区外右下角：下方有足够空间。紧贴选区（4px 缝隙），不留大块空白。
  if (roomBelow >= barHeight + 4) {
    return {
      "--pin-right": `${pinRight}px`,
      "--pin-bottom": `${roomBelow - barHeight - 4}px`,
    } as React.CSSProperties;
  }
  // 2) 选区内右下角：下方不够但选区自身够高，收进选区内侧。
  if (rect.height >= barHeight + 16) {
    return {
      "--pin-right": `${pinRight + 8}px`,
      "--pin-bottom": `${window.innerHeight - selectionBottom + 8}px`,
    } as React.CSSProperties;
  }
  // 3) 全屏/选区顶到屏幕边：收进屏幕右下角，保证可见。
  return {
    "--pin-right": "8px",
    "--pin-bottom": "8px",
  } as React.CSSProperties;
}

export function ScreenshotWindow() {
  const preferences = useScreenshotSettings();
  const { screenshot: t } = useTranslation();
  const editor = useScreenshotEditor();
  const gestures = useScreenshotGestures(editor);
  const backdropRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<RawFrame | null>(null);
  const probe = useRef<ColorProbe>({ text: "" });
  const windowRects = useRef<ScreenRect[]>([]);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const toolbarDrag = useToolbarDrag();
  const resetScroll = useRef<() => void>(() => {});

  const [savePng, setSavePng] = useState<string | null>(null);
  const resetEditor = editor.reset;
  const setHoverIndex = editor.setHoverIndex;
  const sessionId = useRef<number | null>(null);
  const close = useCallback((id = sessionId.current) => {
    if (id === null || sessionId.current !== id) return;
    sessionId.current = null;
    // 先清掉选区和标注：没有整屏遮罩后，剩下的冻结画面和真实桌面一样，隐藏前不会闪。
    resetEditor();
    resetScroll.current();
    setSavePng(null);
    const frame = frameRef.current;
    void dismissScreenshot(id).catch(() => {})
      .finally(() => { if (frameRef.current === frame) frameRef.current = null; });
  }, [resetEditor]);

  // 必须稳定引用：capture 内部的事件订阅 useEffect 依赖 arm，arm 又依赖这些回调。
  const handleArm = useCallback((cursor: Point, id: number) => {
    sessionId.current = id;
    resetEditor(cursor);
    resetScroll.current();
    setSavePng(null);
    setHoverIndex(windowAt(windowRects.current, cursor));
  }, [resetEditor, setHoverIndex]);
  const handlePinError = useCallback((message: string) => {
    console.error("贴图失败", message);
  }, []);

  const capture = useScreenshotCapture({
    rect: editor.rect,
    editing: editor.editing,
    canvasRef,
    backdropRef,
    frameRef,
    windowRects,
    onArm: handleArm,
    onClose: close,
    onSaveRequest: setSavePng,
    onPinError: handlePinError,
  });

  const { rect, items, draft, editing, hoverIndex } = editor;
  const scroll = useScrollArm(rect, editing ? applyTextEdit(items, editing) : items,
    capture.physicalRect, capture.scale, capture.scaleY, capture.setFailure);
  resetScroll.current = () => { scroll.reset(); toolbarDrag.reset(); };
  const adjusting = editor.dragging && (editor.drag.current?.mode === "create" || editor.drag.current?.mode === "resize");
  const picking = !rect || adjusting;
  // 关闭时 start 清空：隐藏窗口的最后一帧里不留放大镜和提示，下次显示时不会闪一下旧内容。
  const live = editor.start !== null;
  useScreenshotKeys({
    editor, capture, close, sessionId, saving: savePng !== null, closeSave: () => setSavePng(null), probe, picking,
    actions: preferences.actions, scrolling: scroll.capturing,
    escapeScroll: () => {
      if (scroll.capturing) scroll.control("edit");
      else if (scroll.armed) scroll.reset();
      else return false;
      return true;
    },
  });
  const hovered = !rect && preferences.windowSnapping ? windowRects.current[hoverIndex] : undefined;
  const highlight = rect ?? hovered;
  const fullScreen = highlight ? isFullScreen(highlight, innerWidth, innerHeight) : false;
  const shade = `M0 0H${innerWidth}V${innerHeight}H0Z`;
  const hole = highlight ? `M${highlight.x} ${highlight.y}h${highlight.width}v${highlight.height}h${-highlight.width}Z` : "";

  // 工具栏真实高度实测：写死估算值会让「贴选区外下方」的公式留出一大块空白。
  const [barHeight, setBarHeight] = useState(92);
  useLayoutEffect(() => {
    if (!rect || editor.dragging) return;
    const bar = toolbarRef.current;
    if (!bar) return;
    const measure = () => { if (bar.offsetHeight > 0) setBarHeight(bar.offsetHeight); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [rect, editor.dragging, editor.tool, editor.selected]);

  // 标注层：每次改动整块重画（撤销也就是少画最后一条）。
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const width = rect ? Math.max(1, Math.round(rect.width * capture.scale)) : 1;
    const height = rect ? Math.max(1, Math.round(rect.height * capture.scaleY)) : 1;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.setTransform(1, 0, 0, capture.scaleY / capture.scale, 0, 0);
    const source = backdropRef.current ?? undefined;
    const offset = rect ? { x: rect.x, y: rect.y } : undefined;
    // 正在编辑的那条不画：文本框已经显示它，否则会出现两行一样的字。
    const visibleItems = editing && editing.index !== null ? items.filter((_, index) => index !== editing.index) : items;
    redraw(context, visibleItems, capture.scale, source, offset, capture.scaleY);
    if (draft) drawAnnotation(context, draft, capture.scale, source, offset, capture.scaleY);
  }, [rect, items, draft, capture.scale, capture.scaleY, editing]);

  return (
    <div
      className={`screenshot-overlay${scroll.capturing ? " screenshot-scroll-live" : ""}`}
      tabIndex={-1}
      onPointerDown={(event) => gestures.onOverlayDown(event, windowRects.current)}
      onPointerMove={(event) => gestures.onOverlayMove(event, windowRects.current)}
      onPointerUp={gestures.onOverlayUp}
      onWheel={(event) => { if (!scroll.wheel(event)) gestures.onWheel(event, windowRects.current); }}
      onContextMenu={(event) => {
        event.preventDefault();
        if (savePng || scroll.capturing) return;
        // 和微信一致：有选区时右键取消选区、回到选择状态；没有选区时右键退出。
        if (rect) {
          editor.drag.current = null;
          editor.setDragging(false);
          editor.setItems([]);
          editor.setSelected(null);
          editor.setEditing(null);
          editor.setRect(null);
          scroll.reset();
          setHoverIndex(windowAt(windowRects.current, { x: event.clientX, y: event.clientY }));
        } else {
          close();
        }
      }}
    >
      <canvas ref={backdropRef} className="screenshot-backdrop" />

      {live ? (
        <svg className="screenshot-mask" aria-hidden="true">
          <path d={shade + hole} fillRule="evenodd" />
        </svg>
      ) : null}
      {capture.failure ? <p className="screenshot-failure">{capture.failure}</p> : null}

      {preferences.showMagnifier ? (
        <ScreenshotMagnifier backdropRef={backdropRef} frameRef={frameRef} scale={capture.scale} scaleY={capture.scaleY}
          active={live && picking && !savePng} start={editor.start} probe={probe} />
      ) : null}

      {highlight ? (
          <div
            className={`${rect ? "screenshot-selection" : "screenshot-hover"}${fullScreen ? " screenshot-selection-fullscreen" : ""}${highlight.y < 26 ? " screenshot-selection-top" : ""}`}
            style={{
              left: highlight.x, top: highlight.y, width: highlight.width, height: highlight.height,
              "--screenshot-line-x": `${2 / capture.scale}px`,
              "--screenshot-line-y": `${2 / capture.scaleY}px`,
            } as React.CSSProperties}
          >
            <span className="screenshot-size">
              {Math.round(highlight.width * capture.scale)} × {Math.round(highlight.height * capture.scaleY)}
            </span>
            {rect && !scroll.capturing ? <>{HANDLES.map((handle) => (
              <span key={handle} className={`screenshot-handle screenshot-handle-${handle}`} onPointerDown={gestures.startResize(handle)} />
            ))}
            {/* 四条边：拖动只改这一边，单独调宽或调高。 */}
            <span className="screenshot-edge screenshot-edge-n" onPointerDown={gestures.startResize("n")} />
            <span className="screenshot-edge screenshot-edge-s" onPointerDown={gestures.startResize("s")} />
            <span className="screenshot-edge screenshot-edge-w" onPointerDown={gestures.startResize("w")} />
            <span className="screenshot-edge screenshot-edge-e" onPointerDown={gestures.startResize("e")} />
            </> : null}
          </div>
      ) : null}

      {rect && !scroll.capturing ? (
        <>
          <canvas
            ref={canvasRef}
            className="screenshot-canvas"
            style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height, cursor: gestures.canvasCursor }}
            onPointerDown={gestures.onCanvasDown}
            onPointerMove={gestures.onCanvasMove}
            onPointerUp={gestures.onCanvasUp}
            onDoubleClick={(event) => {
              event.stopPropagation();
              const at = { x: event.nativeEvent.offsetX, y: event.nativeEvent.offsetY };
              const hit = hitText(editor.items, at);
              if (hit !== null) {
                const target = editor.items[hit];
                if (target.kind === "text") { editor.editExistingText(hit, target); return; }
              }
              if (hitAnnotation(editor.items, at) !== null) return;
              void capture.copy();
            }}
          />

          {editor.selected !== null && items[editor.selected] && nodePoints(items[editor.selected]).length > 0
            ? nodePoints(items[editor.selected]).map((node) => (
                <span
                  key={node.key}
                  className={`screenshot-node${editor.selectedItem?.kind === "arrow" ? " screenshot-node-arrow" : ""}`}
                  data-node={node.key}
                  title={editor.selectedItem?.kind === "arrow" ? t.arrowEndpointHint : t.resizeShapeHint}
                  style={{ left: rect.x + node.point.x - 5, top: rect.y + node.point.y - 5,
                    cursor: editor.selectedItem?.kind === "arrow"
                      ? arrowEndpointCursor(editor.selectedItem.from, editor.selectedItem.to) : `${node.key}-resize` }}
                  onPointerDown={gestures.startNode(node.key)}
                  onPointerMove={gestures.onNodeMove}
                  onPointerUp={() => {
                    editor.drag.current = null;
                    editor.setDragging(false);
                  }}
                />
              ))
            : null}

          <ScreenshotTextEditor editor={editor} rect={rect} />

          {/* 拖拽选区/控制点时隐藏工具栏，松手后再显示，避免挡住拖拽。 */}
          {!editor.dragging ? (
            <div ref={toolbarRef} className="screenshot-rows" style={{ ...toolbarStyle(rect, barHeight), ...toolbarDrag.style }}
              onPointerDown={(event) => {
                event.stopPropagation();
                editor.rememberTextSelection();
                // Buttons can act without taking focus; native selects and numeric inputs must still receive it.
                if (editor.editing && (event.target as HTMLElement).closest("button")) event.preventDefault();
              }}>
              <ScreenshotToolbar editor={editor} capture={capture} scroll={scroll} toolbarDrag={toolbarDrag} />
            </div>
          ) : null}
        </>
      ) : (
        !rect && preferences.showHints && live ? <p className="screenshot-hint">{t.hint}</p> : null
      )}

      {scroll.armed && rect ? (
        <ScrollReadyDialog rect={rect} backdrop={backdropRef} sx={capture.scale} sy={capture.scaleY}
          onAuto={scroll.auto} onCancel={scroll.reset} scroll={scroll} />
      ) : null}
      {savePng ? (
        <ScreenshotSaveDialog png={savePng}
          onDone={() => { setSavePng(null); close(); }}
          onClose={() => setSavePng(null)} />
      ) : null}
    </div>
  );
}
