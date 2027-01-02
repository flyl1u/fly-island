// 截图覆盖层：冻结画面 + 框选 + 标注 + 复制/保存/OCR。
// 状态在 useScreenshotEditor，指针交互在 useScreenshotGestures，抓屏与导出在 useScreenshotCapture。
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { currentMonitor, type Monitor } from "@tauri-apps/api/window";
import { dismissScreenshot, type ArmPayload, type RawFrame, type ScreenRect } from "../../features/screenshot/api";
import { isFullScreen, colorAt, formatColor } from "../../features/screenshot/selection";
import { cropPhysicalRect } from "../../features/screenshot/imageQuality";
import { arrowEndpointCursor } from "../../features/screenshot/arrowGeometry";
import { drawAnnotation, nodePoints, redraw, type Point } from "../../features/screenshot/annotations";
import { lastRegionFor, rememberLastRegion } from "../../features/screenshot/lastRegion";

import { useLocale, useTranslation } from "../../i18n";
import { recordingText } from "../../i18n/sections/settings/recording";
import { RecordingPanel } from "./RecordingPanel";
import { useScreenRecording } from "./useScreenRecording";
import { ScreenshotSaveDialog } from "./ScreenshotSaveDialog";
import { ScreenshotTextEditor } from "./ScreenshotTextEditor";
import { ScreenshotToolbar } from "./ScreenshotToolbar";
import { useScreenshotCapture } from "./useScreenshotCapture";
import { applyTextEdit, useScreenshotEditor, type Handle } from "./useScreenshotEditor";
import { useScreenshotGestures, windowAt } from "./useScreenshotGestures";
import { useScreenshotKeys } from "./useScreenshotKeys";
import { ScreenshotMagnifier, type ColorProbe } from "./ScreenshotMagnifier";
import { useScreenshotSettings } from "../../features/screenshot/useScreenshotSettings";
import { ScreenshotScrollOverlay } from "./ScreenshotScrollOverlay";
import { scrollOverlayPlacement } from "./scrollOverlayPlacement";
import { useScrollCapture } from "./useScrollCapture";
import { useToolbarDrag } from "./useToolbarDrag";
import { ScreenshotSelectionBar } from "./ScreenshotSelectionBar";
import { ScreenshotNoteInput } from "./ScreenshotNoteInput";
import { clampToViewport, monitorWorkArea } from "./toolbarPlacement";
import "./ScreenshotWindow.css";
import "./ScreenshotSelection.css";

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export function ScreenshotWindow() {
  const preferences = useScreenshotSettings();
  const { screenshot: t } = useTranslation();
  const recording = useScreenRecording();
  const resetRecording = recording.reset;
  const recordingLive = recording.starting || recording.status !== null;
  const recordingCopy = recordingText(useLocale().locale);
  const editor = useScreenshotEditor();
  const backdropRef = useRef<HTMLCanvasElement | null>(null);
  const translationCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<RawFrame | null>(null);
  const probe = useRef<ColorProbe>({ text: "" });
  const windowRects = useRef<ScreenRect[]>([]);
  const childRects = useRef<ScreenRect[][]>([]);
  const lastHoverKey = useRef("");
  const savedRectRef = useRef<ScreenRect | null>(null);
  const [pickingCover, setPickingCover] = useState(false);
  const [copyTick, setCopyTick] = useState(0);
  const [hoverCandidates, setHoverCandidates] = useState<ScreenRect[]>([]);
  const failureRef = useRef<HTMLParagraphElement>(null);
  const resetScroll = useRef<() => void>(() => {});
  const resetTranslation = useRef<() => void>(() => {});
  const hoverPointRef = useRef<(point: Point) => void>(() => {});

  const [savePng, setSavePng] = useState<string | null>(null);
  const [monitor, setMonitor] = useState<Monitor | null>(null);
  const toolbarDrag = useToolbarDrag();
  const resetToolbarDrag = toolbarDrag.reset;
  const resetEditor = editor.reset;
  const setHoverIndex = editor.setHoverIndex;
  const sessionId = useRef<number | null>(null);
  const close = useCallback((id = sessionId.current) => {
    if (id === null || sessionId.current !== id) return;
    sessionId.current = null;
    // 先清掉选区和标注：没有整屏遮罩后，剩下的冻结画面和真实桌面一样，隐藏前不会闪。
    resetEditor();
    resetToolbarDrag();
    resetScroll.current();
    resetRecording();
    resetTranslation.current();
    setSavePng(null);
    setPickingCover(false);
    const frame = frameRef.current;
    void dismissScreenshot(id).catch(() => {})
      .finally(() => { if (frameRef.current === frame) frameRef.current = null; });
  }, [resetEditor, resetRecording, resetToolbarDrag]);
  // 必须稳定引用：capture 内部的事件订阅 useEffect 依赖 arm，arm 又依赖这些回调。
  const handleArm = useCallback((cursor: Point, id: number, payload: ArmPayload) => {
    sessionId.current = id;
    resetRecording(payload);
    setMonitor(null);
    void currentMonitor().then((value) => {
      if (sessionId.current === id) setMonitor(value);
    }).catch(() => {});
    resetEditor(cursor);
    lastHoverKey.current = "";
    setHoverCandidates([]);
    resetToolbarDrag();
    resetScroll.current();
    setSavePng(null);
    setHoverIndex(-1);
    hoverPointRef.current(cursor);
  }, [resetEditor, resetRecording, resetToolbarDrag, setHoverIndex]);
  const handlePinError = useCallback((message: string) => {
    console.error("贴图失败", message);
  }, []);
  const rectRef = useRef<ScreenRect | null>(null);
  rectRef.current = editor.rect;
  const capture = useScreenshotCapture({
    rect: editor.rect,
    editing: editor.editing,
    canvasRef,
    translationCanvasRef,
    backdropRef,
    frameRef,
    windowRects,
    childRects,
    onArm: handleArm,
    onClose: close,
    onSaveRequest: (png) => { savedRectRef.current = rectRef.current; setSavePng(png); },
    onPinError: handlePinError,
  });
  resetTranslation.current = capture.resetTranslation;
  const { copy: copyCapture, candidatesAt } = capture;
  const onHoverPoint = (point: Point) => {
    const list = candidatesAt(point);
    const key = list.map((r) => `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}`).join("|");
    if (key === lastHoverKey.current) return;
    lastHoverKey.current = key;
    setHoverCandidates(list);
    setHoverIndex(list.length ? 0 : -1);
  };
  hoverPointRef.current = onHoverPoint;
  const gestures = useScreenshotGestures(editor, undefined, {
    copy: () => setCopyTick((value) => value + 1),
    allWindows: () => windowRects.current,
    onHoverPoint,
    onPickCover: (point) => {
      if (!pickingCover) return false;
      const frame = frameRef.current;
      if (frame) {
        const rgb = colorAt(frame.data, frame.width, frame.height, point.x * capture.scale, point.y * capture.scaleY);
        const hex = formatColor(rgb, "hex");
        editor.setBlur((value) => ({ ...value, solidColor: hex }));
        editor.patchSelected({ solidColor: hex });
      }
      setPickingCover(false);
      return true;
    },
  });
  const { rect, items, draft, editing, hoverIndex, polyCursor } = editor;
  const workArea = useMemo(() => monitorWorkArea(monitor, capture.scale, capture.scaleY), [monitor, capture.scale, capture.scaleY]);
  const scroll = useScrollCapture(sessionId, capture.physicalRect, capture.scale, capture.scaleY, capture.setFailure, close);
  const scrollLayout = rect && scrollOverlayPlacement(rect, { width: innerWidth, height: innerHeight }, workArea);
  const startScroll = () => {
    if (!rect || !scrollLayout?.toolbar) { capture.setFailure(t.scroll.noRoom); return; }
    const annotations = editing ? applyTextEdit(items, editing) : items;
    if (editing) editor.commitText(editing);
    void scroll.start(rect, annotations);
  };
  resetScroll.current = scroll.reset;
  const adjusting = editor.dragging && (editor.drag.current?.mode === "create" || editor.drag.current?.mode === "resize");
  const picking = !rect || adjusting;
  // 关闭时 start 清空：隐藏窗口的最后一帧里不留放大镜和提示，下次显示时不会闪一下旧内容。
  const live = editor.start !== null;
  useScreenshotKeys({
    editor, capture, close, sessionId, saving: savePng !== null, closeSave: () => setSavePng(null), probe, picking: !rect,
    actions: preferences.actions, scrolling: scroll.capturing || recordingLive, recordingPrepared: recording.armed,
    pickingCover, cancelCoverPick: () => setPickingCover(false),
    candidateCount: () => (preferences.windowSnapping ? hoverCandidates.length : 0),
    escapeScroll: () => {
      if (recordingLive) {
        if (recording.status?.phase === "error") close();
        return true;
      }
      if (recording.armed && rect) { recording.back(); return true; }
      if (!scroll.capturing) return false;
      scroll.control("cancel");
      return true;
    },
  });
  const hovered = !rect && preferences.windowSnapping
    ? (hoverCandidates[hoverIndex] ?? windowRects.current[hoverIndex]) : undefined;
  const noteEntry = editor.editingNote !== null ? items[editor.editingNote] : null;
  const noteItem = noteEntry?.kind === "number" ? noteEntry : null;
  const highlight = rect ?? hovered;
  const fullScreen = highlight ? isFullScreen(highlight, innerWidth, innerHeight) : false;
  const shade = `M0 0H${innerWidth}V${innerHeight}H0Z`;
  const hole = highlight ? `M${highlight.x} ${highlight.y}h${highlight.width}v${highlight.height}h${-highlight.width}Z` : "";

  const { failure, setFailure } = capture;
  useEffect(() => {
    if (!failure) return;
    const timer = window.setTimeout(() => setFailure(null), 3000);
    return () => window.clearTimeout(timer);
  }, [failure, setFailure]);
  useLayoutEffect(() => {
    const toast = failureRef.current;
    if (!toast) return;
    if (!highlight) {
      toast.style.left = toast.style.top = toast.style.transform = "";
      return;
    }
    const { offsetWidth, offsetHeight } = toast;
    const above = highlight.y - offsetHeight - 8;
    const top = above >= 0 ? above : highlight.y + 24;
    toast.style.left = `${clampToViewport(highlight.x + (highlight.width - offsetWidth) / 2, offsetWidth, innerWidth)}px`;
    toast.style.top = `${clampToViewport(top, offsetHeight, innerHeight)}px`;
    toast.style.transform = "none";
  }, [failure, highlight]);

  // 标注层：每次改动整块重画（撤销也就是少画最后一条）。
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const source = backdropRef.current ?? undefined;
    const crop = rect && source
      ? cropPhysicalRect(rect, capture.scale, capture.scaleY, source.width, source.height)
      : null;
    const width = crop ? crop.width : rect ? Math.max(1, Math.round(rect.width * capture.scale)) : 1;
    const height = crop ? crop.height : rect ? Math.max(1, Math.round(rect.height * capture.scaleY)) : 1;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.setTransform(1, 0, 0, capture.scaleY / capture.scale, 0, 0);
    const offset = rect ? { x: rect.x, y: rect.y } : undefined;
    // 正在编辑的那条不画：文本框已经显示它，否则会出现两行一样的字。
    const visibleItems = editing && editing.index !== null ? items.filter((_, index) => index !== editing.index) : items;
    redraw(context, visibleItems, capture.scale, source, offset, capture.scaleY);
    const previewDraft = draft?.kind === "polyline" && polyCursor ? { ...draft, points: [...draft.points, polyCursor] } : draft;
    if (previewDraft) drawAnnotation(context, previewDraft, capture.scale, source, offset, capture.scaleY);
  }, [rect, items, draft, polyCursor, capture.scale, capture.scaleY, editing]);

  // Runs after the canvas draw effect above so double-click rollback copies clean pixels.
  useEffect(() => {
    if (copyTick > 0) void copyCapture();
  }, [copyTick, copyCapture]);

  return (
    <div
      className={`screenshot-overlay${scroll.capturing ? " screenshot-scroll-live" : ""}`}
      tabIndex={-1}
      onPointerDown={scroll.capturing || recordingLive ? undefined : (event) => gestures.onOverlayDown(event, hoverCandidates.length ? hoverCandidates : windowRects.current)}
      onPointerMove={scroll.capturing || recordingLive ? undefined : (event) => gestures.onOverlayMove(event, hoverCandidates)}
      onPointerUp={scroll.capturing || recordingLive ? undefined : gestures.onOverlayUp}
      onPointerCancel={scroll.capturing || recordingLive ? undefined : gestures.onOverlayUp}
      onWheel={scroll.capturing || recordingLive ? undefined : (event) => gestures.onWheel(event, hoverCandidates.length ? hoverCandidates : windowRects.current)}
      onContextMenu={(event) => {
        event.preventDefault();
        if (scroll.capturing) { scroll.control("cancel"); return; }
        if (savePng || recordingLive) return;
        if (recording.armed && rect) { recording.back(); return; }
        // 和微信一致：有选区时右键取消选区、回到选择状态；没有选区时右键退出。
        if (rect) {
          editor.drag.current = null;
          editor.setDragging(false);
          editor.clearAnnotations();
          editor.setSelected(null);
          editor.setRect(null);
          editor.setSelectionSource("snap");
          resetToolbarDrag();
          scroll.reset();
          setHoverIndex(windowAt(windowRects.current, { x: event.clientX, y: event.clientY }));
        } else {
          close();
        }
      }}
    >
      <canvas ref={backdropRef} className="screenshot-backdrop" />

      {live && !recordingLive ? (
        <svg className="screenshot-mask" aria-hidden="true">
          <path d={shade + hole} fillRule="evenodd" />
        </svg>
      ) : null}
      {live && failure ? <p ref={failureRef} role="status" className="screenshot-failure">{failure}</p> : null}

      {preferences.showMagnifier ? (
        <ScreenshotMagnifier backdropRef={backdropRef} frameRef={frameRef} scale={capture.scale} scaleY={capture.scaleY}
          active={live && picking && !savePng && !recordingLive} start={editor.start} probe={probe} />
      ) : null}

      {highlight && !scroll.capturing && !recordingLive ? (
          <div
            className={`${rect ? "screenshot-selection" : "screenshot-hover"}${fullScreen ? " screenshot-selection-fullscreen" : ""}${highlight.y < 20 ? " screenshot-selection-top" : ""}`}
            style={{
              left: highlight.x, top: highlight.y, width: highlight.width, height: highlight.height,
              "--screenshot-line-x": `${Math.max(2, Math.round(1.5 * capture.scale)) / capture.scale}px`,
              "--screenshot-line-y": `${Math.max(2, Math.round(1.5 * capture.scaleY)) / capture.scaleY}px`,
              "--screenshot-edge-left": `${Math.max(0, 3 - highlight.x)}px`,
              "--screenshot-edge-top": `${Math.max(0, 3 - highlight.y)}px`,
              "--screenshot-edge-right": `${Math.max(0, highlight.x + highlight.width - innerWidth + 3)}px`,
              "--screenshot-edge-bottom": `${Math.max(0, highlight.y + highlight.height - innerHeight + 3)}px`,
            } as React.CSSProperties}
          >
            <span className="screenshot-size">
              {backdropRef.current
                ? (() => {
                    const box = cropPhysicalRect(highlight, capture.scale, capture.scaleY, backdropRef.current.width, backdropRef.current.height);
                    return `${box.width} x ${box.height}`;
                  })()
                : `${Math.round(highlight.width * capture.scale)} x ${Math.round(highlight.height * capture.scaleY)}`}
            </span>
            {rect ? <>{HANDLES.map((handle) => (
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

      {rect && !scroll.capturing && !recordingLive ? (
        <>
          <canvas
            ref={translationCanvasRef}
            className="screenshot-translation-canvas"
            style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
          />
          <canvas
            ref={canvasRef}
            className="screenshot-canvas"
            style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height, cursor: gestures.canvasCursor }}
            onPointerDown={gestures.onCanvasDown}
            onPointerMove={gestures.onCanvasMove}
            onPointerUp={gestures.onCanvasUp}
            onPointerCancel={gestures.onCanvasUp}
            onDoubleClick={gestures.onCanvasDoubleClick}
          />

          {noteItem ? <ScreenshotNoteInput rect={rect} item={noteItem} onClose={() => editor.setEditingNote(null)}
            onCommit={(label) => { const index = editor.editingNote; editor.setItems((list) => list.map((entry, position) =>
              position === index && entry.kind === "number" ? { ...entry, label: label || undefined } : entry)); }} /> : null}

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
                  onPointerCancel={() => {
                    editor.drag.current = null;
                    editor.setDragging(false);
                  }}
                />
              ))
            : null}

          <ScreenshotTextEditor editor={editor} rect={rect} />

          {/* 拖拽选区/控制点时隐藏工具栏，松手后再显示，避免挡住拖拽。 */}
          {!editor.dragging && !recording.armed ? (
            <ScreenshotToolbar editor={editor} capture={capture} scroll={startScroll} selection={rect} workArea={workArea}
              toolbarDrag={toolbarDrag} onPickCoverColor={() => setPickingCover(true)}
              recording={preferences.recordingEnabled ? () => { editor.setEditing(null); editor.setTool("move"); recording.setArmed(true); } : undefined} />
          ) : null}
        </>
      ) : (
        !rect && preferences.showHints && live ? (
          <p className="screenshot-hint">{pickingCover ? t.solidPickHint : recording.intent ? recordingCopy.selectRegion : t.hint}</p>
        ) : null
      )}

      {live && !scroll.capturing && !recordingLive ? (
        <ScreenshotSelectionBar start={editor.start} aspect={editor.aspect} onAspect={editor.setAspect}
          crosshair={preferences.showCrosshair && (!rect || adjusting) && !savePng} showBar={!rect && !pickingCover && !recording.armed}
          canRepeat={Boolean(lastRegionFor({ width: innerWidth, height: innerHeight }))}
          onRepeat={() => { const saved = lastRegionFor({ width: innerWidth, height: innerHeight });
            if (saved) { editor.setRect(saved); editor.setSelectionSource("drag"); setHoverIndex(-1); } }} />
      ) : null}

      {recording.armed && rect && !scroll.capturing && <RecordingPanel recording={recording} rect={rect}
        pixels={capture.physicalRect(rect)} draggingSelection={editor.dragging} close={close} />}
      {scroll.capturing && scrollLayout && <ScreenshotScrollOverlay layout={scrollLayout} scroll={scroll} />}
      {savePng ? (
        <ScreenshotSaveDialog png={savePng}
          onDone={() => {
            if (savedRectRef.current) rememberLastRegion(savedRectRef.current, { width: innerWidth, height: innerHeight });
            setSavePng(null); close();
          }}
          onClose={() => setSavePng(null)} />
      ) : null}
    </div>
  );
}
