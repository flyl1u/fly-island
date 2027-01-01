// 截图覆盖层的指针交互：拉选区、拖控制点、在标注层上画/选/拖/缩放。
// 状态全部来自 useScreenshotEditor，这里只有「指针进来之后做什么」。
import { useRef, useState } from "react";
import { fitScreenSelection } from "../../features/screenshot/geometry";
import { aspectValue, fitAspectInside, rectWithAspect } from "../../features/screenshot/aspectRatio";
import { ensureMinimum, moveSelection, rectFromPoints, resizeSelection } from "../../features/screenshot/selection";
import { nextNumberValue, hitText, type Point } from "../../features/screenshot/annotations";
import { isBlur, MAX_BLUR_SIZE } from "../../features/screenshot/blurGeometry";
import { hitAnnotation, moveAnnotation, resizeAnnotation, wheelAnnotation } from "../../features/screenshot/annotationEditing";
import type { ScreenRect } from "../../features/screenshot/api";
import { applyTextEdit, MIN_SELECTION, type EditorState, type Handle } from "./useScreenshotEditor";

/** 指针相对元素左上角的坐标（标注坐标就是选区内 CSS 像素）。 */
function local(event: React.PointerEvent): Point {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return { x: event.clientX - box.left, y: event.clientY - box.top };
}

const contains = (rect: ScreenRect, x: number, y: number) =>
  x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;

/** 鼠标下最上层的候选窗口（列表按 z 序排，整屏在最后）。 */
export function windowAt(windowRects: ScreenRect[], point: Point): number {
  return windowRects.findIndex((item) => contains(item, point.x, point.y));
}

export type GestureHooks = {
  onHoverPoint?: (point: Point) => void;
  copy?: () => void;
  onPickCover?: (point: Point) => boolean;
  allWindows?: () => ScreenRect[];
};

export function useScreenshotGestures(editor: EditorState, point?: (event: { clientX: number; clientY: number }) => Point, hooks?: GestureHooks) {
  const canvasPoint = point ?? local;
  const screenPoint = point ?? ((event) => ({ x: event.clientX, y: event.clientY }));
  const [canvasCursor, setCanvasCursor] = useState("crosshair");
  const blankBefore = useRef<{ items: EditorState["items"]; tool: EditorState["tool"] } | null>(null);
  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
  const usingBlurBrush = editor.tool === "blur" && editor.blur.mode === "brush";

  const onOverlayDown = (event: React.PointerEvent<HTMLElement>, windowRects: ScreenRect[]) => {
    if (hooks?.onPickCover?.({ x: event.clientX, y: event.clientY })) {
      event.stopPropagation();
      return;
    }
    const target = event.target as HTMLElement;
    // 点旋转手柄、框体控制点、或文本框内部都不应该提交
    if (target.dataset.rotate || target.dataset.handle || target.dataset.textbox) return;
    if (target.closest(".screenshot-text-input, .screenshot-toolbar-shell, .screenshot-save-mask")) return;
    if (editor.editing) {
      editor.commitText(editor.editing);
      return;
    }
    if (event.button !== 0 || editor.rect) return;
    const hovered = windowRects[editor.hoverIndex];
    const all = hooks?.allWindows?.() ?? windowRects;
    const containing = windowAt(all, { x: event.clientX, y: event.clientY });
    editor.pendingSnap.current = hovered && contains(hovered, event.clientX, event.clientY)
      ? hovered : all[containing] ?? null;
    editor.setSelectionSource("snap");
    editor.drag.current = { mode: "create", from: { x: event.clientX, y: event.clientY } };
    editor.setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onOverlayMove = (event: React.PointerEvent<HTMLElement>, windowRects: ScreenRect[]) => {
    const current = editor.drag.current;
    const { width, height } = viewport();
    if (!current) {
      if (!editor.rect) {
        if (hooks?.onHoverPoint) hooks.onHoverPoint({ x: event.clientX, y: event.clientY });
        else editor.setHoverIndex(windowAt(windowRects, { x: event.clientX, y: event.clientY }));
      }
      return;
    }
    const dx = event.clientX - ("from" in current ? current.from.x : 0);
    const dy = event.clientY - ("from" in current ? current.from.y : 0);
    if (current.mode === "create") {
      // 按下后先不出框：抖动几个像素仍算单击，单击选中鼠标下的窗口。
      if (!current.selection && Math.abs(dx) < MIN_SELECTION && Math.abs(dy) < MIN_SELECTION) return;
      editor.setSelectionSource("drag");
      editor.setHoverIndex(-1);
      const ratio = aspectValue(editor.aspect);
      current.selection = ratio
        ? rectWithAspect(current.from, { x: event.clientX, y: event.clientY }, ratio, width, height)
        : rectFromPoints(current.from, { x: event.clientX, y: event.clientY }, width, height);
      editor.setRect(current.selection);
    } else if (current.mode === "move") {
      editor.setRect(moveSelection(current.origin, dx, dy, width, height));
    } else if (current.mode === "resize") {
      editor.setRect(resizeSelection(current.origin, current.handle, dx, dy, width, height));
    }
  };

  const onOverlayUp = () => {
    const current = editor.drag.current;
    editor.drag.current = null;
    editor.setDragging(false);
    if (!current) return;
    const { width, height } = viewport();
    if (current.mode === "create") {
      const snap = editor.pendingSnap.current;
      editor.pendingSnap.current = null;
      editor.setHoverIndex(-1);
      const value = current.selection;
      const dragged = value && value.width >= MIN_SELECTION && value.height >= MIN_SELECTION;
      const ratio = aspectValue(editor.aspect);
      editor.setSelectionSource(dragged ? "drag" : "snap");
      editor.setRect(dragged ? fitScreenSelection(value, width, height)
        : snap && ratio ? fitAspectInside(snap, ratio, width, height) : snap);
    } else if (current.mode === "move" || current.mode === "resize") {
      // 缩放时翻转到极限也保留选区，只把它撑回最小尺寸。
      editor.setRect((value) => value ? fitScreenSelection(ensureMinimum(value, MIN_SELECTION, width, height), width, height) : value);
    }
  };

  const onCanvasDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const at = canvasPoint(event);
    event.stopPropagation();
    const textTool = editor.tool === "text";
    let items = editor.items;
    if (editor.editing) {
      if (textTool) items = applyTextEdit(items, editor.editing);
      editor.commitText(editor.editing);
      if (!textTool) return;
    }
    const hit = usingBlurBrush ? null : hitAnnotation(items, at);
    const target = hit === null ? null : items[hit];
    if (textTool && (!target || target.kind === "text")) {
      // The browser's pointer focus would otherwise take focus back from the editor we just opened.
      event.preventDefault();
      editor.setSelected(null);
      if (hit !== null && target?.kind === "text") editor.editExistingText(hit, target);
      else editor.startNewText(at);
      return;
    }
    if (hooks?.onPickCover?.({ x: event.clientX, y: event.clientY })) {
      event.stopPropagation();
      return;
    }
    blankBefore.current = hit === null ? { items: editor.items, tool: editor.tool } : null;
    if (hit !== null) {
      setCanvasCursor("grabbing");
      editor.setSelected(hit);
      editor.drag.current = { mode: "annotation", index: hit, from: at, origin: items[hit] };
      editor.setDragging(true);
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    setCanvasCursor(editor.tool === "move" ? "move" : "crosshair");
    editor.setSelected(null);
    if (editor.tool === "move") {
      if (point) return;
      if (!editor.rect) return;
      editor.drag.current = { mode: "move", from: { x: event.clientX, y: event.clientY }, origin: editor.rect };
      editor.setDragging(true);
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (editor.tool === "polyline") {
      if (editor.draft?.kind === "polyline") {
        const last = editor.draft.points[editor.draft.points.length - 1];
        if (!last || Math.hypot(at.x - last.x, at.y - last.y) >= 5) {
          editor.setDraft({ ...editor.draft, points: [...editor.draft.points, at] });
        }
      } else {
        editor.setDraft({ kind: "polyline", color: editor.color, width: editor.strokeWidth, dash: editor.dash, points: [at] });
      }
      editor.setPolyCursor(at);
      return;
    }
    editor.drag.current = { mode: "draw" };
    editor.setDragging(true);
    const style = { color: editor.color, width: editor.strokeWidth, dash: editor.dash };
    if (editor.tool === "pen") editor.setDraft({ kind: "pen", ...style, points: [at] });
    else if (editor.tool === "number") {
      editor.setItems((value) => [
        ...value,
        { kind: "number", color: editor.color, size: editor.numberSize, at, value: nextNumberValue(value, editor.numberStyle), style: editor.numberStyle },
      ]);
      editor.drag.current = null;
      editor.setDragging(false);
    } else if (editor.tool === "blur") {
      const { effect, sizes, mode, brushWidth, solidColor } = editor.blur;
      const style = { kind: effect, size: sizes[effect], ...(effect === "solid" ? { color: solidColor } : {}) };
      editor.setDraft(mode === "brush" ? { ...style, points: [at], brushWidth } : { ...style, from: at, to: at });
    }
    else if (editor.tool === "arrow") editor.setDraft({ kind: "arrow", ...style, heads: editor.arrowHeads, from: at, to: at });
    else if (editor.tool === "line") editor.setDraft({ kind: "line", ...style, from: at, to: at });
    else editor.setDraft({ kind: editor.shape, ...style, filled: editor.filled, from: at, to: at });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onCanvasMove = (event: React.PointerEvent<HTMLElement>) => {
    if (editor.tool === "polyline" && editor.draft?.kind === "polyline") {
      const at = canvasPoint(event);
      editor.setPolyCursor(at);
      setCanvasCursor("crosshair");
      return;
    }
    const current = editor.drag.current;
    if (!current) {
      setCanvasCursor(editor.tool === "move" || (!usingBlurBrush && hitAnnotation(editor.items, canvasPoint(event)) !== null)
        ? "move" : editor.tool === "text" ? "text" : "crosshair");
      return;
    }
    if (current.mode === "annotation") {
      const at = canvasPoint(event);
      editor.setItems((list) => list.map((item, index) => index === current.index
        ? moveAnnotation(current.origin, at.x - current.from.x, at.y - current.from.y) : item));
      return;
    }
    if (current.mode === "text") {
      const at = canvasPoint(event);
      editor.setItems((list) =>
        list.map((item, index) =>
          index === current.index && item.kind === "text"
            ? { ...item, at: { x: current.origin.x + at.x - current.from.x, y: current.origin.y + at.y - current.from.y } }
            : item,
        ),
      );
      return;
    }
    if (current.mode !== "draw") return;
    const at = canvasPoint(event);
    editor.setDraft((value) => {
      if (!value) return value;
      if ("points" in value) {
        // 按住 Shift：不管之前怎么画，直接拉成起点到当前点的直线。
        if (event.shiftKey && value.points.length > 0) return { ...value, points: [value.points[0], at] };
        return { ...value, points: [...value.points, at] };
      }
      if (value.kind === "text" || value.kind === "number") return value;
      return { ...value, to: at };
    });
  };

  const onCanvasUp = () => {
    setCanvasCursor(editor.selected !== null ? "move" : "crosshair");
    const current = editor.drag.current;
    editor.drag.current = null;
    editor.setDragging(false);
    if (!current) return;
    if (current.mode === "text") {
      // 单击只选中（显示框线可拖），双击才进文字编辑；保留框线拖动能力。
      return;
    }
    if (current.mode !== "draw") return;
    const committed = editor.draft;
    if (committed && (!isBlur(committed) || "points" in committed ||
      (committed.from.x !== committed.to.x && committed.from.y !== committed.to.y))) {
      editor.setItems((list) => [...list, committed]);
    }
    editor.setDraft(null);
  };

  /** Double-click: finish an in-progress polyline, or complete & copy when on blank space (undoing the click's stray mark). */
  const onCanvasDoubleClick = (event: React.MouseEvent<HTMLElement>) => {
    event.stopPropagation();
    if (editor.editing) return;
    const box = event.currentTarget.getBoundingClientRect();
    const at = { x: event.clientX - box.left, y: event.clientY - box.top };
    if (editor.draft?.kind === "polyline") {
      editor.finishPolyline();
      blankBefore.current = null;
      return;
    }
    const textIndex = hitText(editor.items, at);
    if (textIndex !== null) {
      const target = editor.items[textIndex];
      if (target.kind === "text") editor.editExistingText(textIndex, target);
      return;
    }
    const hit = hitAnnotation(editor.items, at);
    const before = blankBefore.current;
    blankBefore.current = null;
    const addedOnFirstClick = before !== null && editor.items.length !== before.items.length;
    if (hit !== null && !addedOnFirstClick) {
      if (editor.items[hit]?.kind === "number") editor.setEditingNote(hit);
      return;
    }
    if (addedOnFirstClick && before) {
      editor.setItems(before.items);
      editor.setSelected(null);
    }
    // Copy runs after the next render, once the canvas has redrawn without the rolled-back mark.
    hooks?.copy?.();
  };

  const startMove = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !editor.rect) return;
    event.stopPropagation();
    editor.drag.current = { mode: "move", from: { x: event.clientX, y: event.clientY }, origin: editor.rect };
    editor.setDragging(true);
    // 控制点只有几像素：不锁指针，鼠标一移出事件就丢了，拖拽会「拖不动」。
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  /** 八个控制点和四条边都用它：角点同时改宽高，边只改宽或只改高。 */
  const startResize = (handle: Handle) => (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !editor.rect) return;
    event.stopPropagation();
    editor.drag.current = { mode: "resize", handle, from: { x: event.clientX, y: event.clientY }, origin: editor.rect };
    editor.setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onWheel = (event: React.WheelEvent<HTMLElement>, windowRects: ScreenRect[]) => {
    if (event.target instanceof Element && event.target.closest(".screenshot-toolbar-shell, .screenshot-save-mask, .screenshot-text-input")) return;
    if (editor.editing || !event.deltaY) return;
    event.preventDefault();
    const step = event.deltaY < 0 ? 1 : -1;
    if (editor.selected !== null) {
      if (editor.selectedItem?.kind === "text") {
        editor.patchText({ size: Math.max(8, Math.min(160, editor.selectedItem.size + step * 2)) });
        return;
      }
      editor.setItems((list) => list.map((item, index) => index === editor.selected ? wheelAnnotation(item, event.deltaY) : item));
      return;
    }
    if (!editor.rect) {
      const total = windowRects.length;
      if (total === 0) return;
      editor.setHoverIndex((value) => (value < 0 ? 0 : (value + step + total) % total));
      return;
    }
    if (editor.tool === "shape" || editor.tool === "arrow" || editor.tool === "pen" || editor.tool === "line" || editor.tool === "polyline") {
      editor.setStrokeWidth((value) => Math.max(1, Math.min(24, value + step)));
    } else if (editor.tool === "blur") {
      editor.setBlur((value) => {
        const min = value.effect === "mosaic" ? 4 : 2;
        const size = Math.max(min, Math.min(MAX_BLUR_SIZE, value.sizes[value.effect] + step * 2));
        return { ...value, sizes: { ...value.sizes, [value.effect]: size } };
      });
    } else if (editor.tool === "text") {
      editor.setTextSize((value) => Math.max(8, Math.min(160, value + step * 2)));
    } else if (editor.tool === "number") {
      editor.setNumberSize((value) => Math.max(12, Math.min(120, value + step * 2)));
    }
  };

  const startNode = (key: string) => (event: React.PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0 || editor.selected === null || !editor.selectedItem) return;
    event.stopPropagation();
    editor.drag.current = { mode: "node", index: editor.selected, key,
      from: screenPoint(event), origin: editor.selectedItem };
    editor.setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onNodeMove = (event: React.PointerEvent<HTMLSpanElement>) => {
    const current = editor.drag.current;
    if (!current || current.mode !== "node") return;
    const at = screenPoint(event);
    const dx = at.x - current.from.x;
    const dy = at.y - current.from.y;
    editor.setItems((list) =>
      list.map((item, index) => {
        if (index !== current.index) return item;
        return resizeAnnotation(current.origin, current.key, dx, dy);
      }),
    );
  };

  return {
    onOverlayDown,
    onOverlayMove,
    onOverlayUp,
    onCanvasDown,
    onCanvasMove,
    onCanvasUp,
    startMove,
    startResize,
    onWheel,
    canvasCursor,
    onNodeMove,
    startNode,
    onCanvasDoubleClick,
  };
}
