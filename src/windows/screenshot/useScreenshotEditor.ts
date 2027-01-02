import type { ArrowHeads } from "../../features/screenshot/arrowGeometry";
// 截图覆盖层的状态：工具样式、选区、标注列表、文字编辑态，以及由此派生的尺寸。
// 指针交互在 useScreenshotGestures 里，抓屏与导出在 useScreenshotCapture 里。
import { useCallback, useRef, useState, type SetStateAction } from "react";
import {
  COLORS,
  measureHeight,
  measureText,
  type Annotation,
  type Dash,
  type NumberStyle,
  type Point,
  type Shape,
  type Tool,
} from "../../features/screenshot/annotations";
import type { AspectPreset } from "../../features/screenshot/aspectRatio";
import { DEFAULT_BLUR_SIZE, type BlurEffect, type BlurMode } from "../../features/screenshot/blurGeometry";
import type { ScreenRect } from "../../features/screenshot/api";
import { FALLBACK_FONTS } from "./useScreenshotCapture";
import { patchAnnotation, type AnnotationStylePatch } from "../../features/screenshot/annotationEditing";

import { useAnnotationHistory } from "./useAnnotationHistory";

export type TextFormat = { bold: boolean; italic: boolean; underline: boolean; strike: boolean };
type BlurSettings = { effect: BlurEffect; mode: BlurMode; sizes: Record<BlurEffect, number>; brushWidth: number; solidColor: string };

export type Editing = {
  index: number | null;
  at: Point;
  value: string;
  size: number;
  font: string;
  angle: number;
  color: string;
} & TextFormat;

import type { Handle } from "../../features/screenshot/selection";
export type { Handle };

export type Drag =
  | { mode: "create"; from: Point; selection?: ScreenRect }
  | { mode: "move"; from: Point; origin: ScreenRect }
  | { mode: "resize"; handle: Handle; from: Point; origin: ScreenRect }
  | { mode: "draw" }
  | { mode: "text"; index: number; from: Point; origin: Point }
  | { mode: "annotation"; index: number; from: Point; origin: Annotation }
  | { mode: "node"; index: number; key: string; from: Point; origin: Annotation };

export type EditorState = ReturnType<typeof useScreenshotEditor>;
export type SelectionSource = "snap" | "drag";

/** 选区最小的边长（CSS 像素）：再小就当没选。 */
export const MIN_SELECTION = 4;

/** Shared by inline editing and long-image export, including an uncommitted text input. */
export function applyTextEdit(list:Annotation[],state:Editing):Annotation[]{
  const text=state.value.trim();
  if(!text)return state.index===null?list:list.filter((_,index)=>index!==state.index);
  const item:Extract<Annotation,{kind:"text"}>={kind:"text",at:state.at,text,size:state.size,font:state.font,
    color:state.color,bold:state.bold,italic:state.italic,underline:state.underline,strike:state.strike,angle:state.angle,
    w:measureText(text,state.size,state.font,state.bold,state.italic),h:measureHeight(text,state.size)};
  return state.index===null?[...list,item]:list.map((old,index)=>index===state.index?item:old);
}

export function useScreenshotEditor() {
  const [tool, setToolState] = useState<Tool>("move");
  const [shape, setShape] = useState<Shape>("rect");
  const [dash, setDashState] = useState<Dash>("solid");
  const [filled, setFilled] = useState(false);
  const [arrowHeads, setArrowHeads] = useState<ArrowHeads>("single");
  const [strokeWidth, setStrokeWidthState] = useState(3);
  const [textSize, setTextSize] = useState(20);
  const [textFont, setTextFont] = useState(FALLBACK_FONTS[0]);
  const [textFormat, setTextFormat] = useState<TextFormat>({ bold: false, italic: false, underline: false, strike: false });
  const [numberStyle, setNumberStyle] = useState<NumberStyle>("arabic");
  const [numberSize, setNumberSize] = useState(28);
  const [blur, setBlur] = useState<BlurSettings>({ effect: "mosaic", mode: "rectangle", sizes: { ...DEFAULT_BLUR_SIZE }, brushWidth: 32, solidColor: "#FFFFFF" });
  const [color, setColorState] = useState(COLORS[0]);
  const [aspect, setAspect] = useState<AspectPreset>("free");
  const [polyCursor, setPolyCursor] = useState<Point | null>(null);
  const [editingNote, setEditingNote] = useState<number | null>(null);
  // Stroke style is remembered separately per stroke tool during this app run.
  const strokeStyles = useRef<Record<string, { color: string; width: number; dash: Dash }>>({});
  const [rect, setRect] = useState<ScreenRect | null>(null);
  const [selectionSource, setSelectionSource] = useState<SelectionSource>("snap");
  const history = useAnnotationHistory(applyTextEdit);
  const { items, setItems, editing, setEditing, beginChange, endChange,
    reset: resetHistory, commitText: commitHistoryText, undo: undoHistory } = history;
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [hoverIndex, setHoverIndex] = useState(-1);
  /** 冻结时刻光标在覆盖层里的位置：放大镜和候选窗口不等鼠标移动就能显示。 */
  const [start, setStart] = useState<Point | null>(null);
  /** 正在拖选区/拖控制点：工具栏要藏起来，松手再显示，避免挡住拖拽。 */
  const [dragging, updateDragging] = useState(false);
  const setDragging = useCallback((value: boolean) => {
    if (value) beginChange(); else endChange();
    updateDragging(value);
  }, [beginChange, endChange]);

  const textInputRef = useRef<HTMLTextAreaElement | null>(null);
  const textSelection = useRef<{ start: number; end: number; direction: "forward" | "backward" | "none" } | null>(null);
  const rememberTextSelection = () => {
    const input = textInputRef.current;
    if (input && document.activeElement === input) {
      textSelection.current = { start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection };
    }
  };
  const restoreTextSelection = () => {
    const input = textInputRef.current;
    const range = textSelection.current;
    requestAnimationFrame(() => {
      if (!input || textInputRef.current !== input) return;
      input.focus({ preventScroll: true });
      if (range) input.setSelectionRange(range.start, range.end, range.direction);
    });
  };
  const drag = useRef<Drag | null>(null);
  const pendingSnap = useRef<ScreenRect | null>(null);
  const rotateCenter = useRef<Point | null>(null);
  const textResize = useRef<{ from: Point; center: Point; size: number } | null>(null);

  /** 新的冻结帧、取消、导出之后都把标注层清干净；工具也回到移动，不记忆上一次选的工具。 */
  const reset = useCallback((cursor: Point | null = null) => {
    setToolState("move");
    setRect(null);
    setSelectionSource("snap");
    resetHistory();
    setDraft(null);
    setPolyCursor(null);
    setEditingNote(null);
    setSelected(null);
    setHoverIndex(-1);
    setStart(cursor);
    setDragging(false);
    drag.current = null;
    pendingSnap.current = null;
    textSelection.current = null;
  }, [resetHistory, setDragging]);

  const addItems = useCallback((extra: Annotation[]) => setItems((list) => [...list, ...extra]), [setItems]);

  const setTool: (next: SetStateAction<Tool>) => void = (next) => {
    const value = typeof next === "function" ? next(tool) : next;
    strokeStyles.current[tool] = { color, width: strokeWidth, dash };
    const saved = strokeStyles.current[value];
    if (saved && value !== "blur") { setColorState(saved.color); setStrokeWidthState(saved.width); setDashState(saved.dash); }
    setToolState(value);
  };
  const setColor = (value: SetStateAction<string>) => {
    const next = typeof value === "function" ? value(color) : value;
    strokeStyles.current[tool] = { color: next, width: strokeWidth, dash };
    setColorState(next);
  };
  const setStrokeWidth = (value: SetStateAction<number>) => {
    const next = typeof value === "function" ? value(strokeWidth) : value;
    strokeStyles.current[tool] = { color, width: next, dash };
    setStrokeWidthState(next);
  };
  const setDash = (value: SetStateAction<Dash>) => {
    const next = typeof value === "function" ? value(dash) : value;
    strokeStyles.current[tool] = { color, width: strokeWidth, dash: next };
    setDashState(next);
  };

  const finishPolyline = useCallback(() => {
    if (!draft || draft.kind !== "polyline") return;
    if (draft.points.length >= 2) setItems((list) => [...list, draft]);
    setDraft(null);
    setPolyCursor(null);
  }, [draft, setItems]);

  const clearAll = useCallback(() => {
    beginChange(); setItems(() => []); setEditing(null); endChange();
  }, [beginChange, setItems, setEditing, endChange]);

  const commitText = useCallback((state: Editing) => {
    commitHistoryText(state);
  }, [commitHistoryText]);

  const undo = () => {
    undoHistory(); setDraft(null); setSelected(null); updateDragging(false);
    drag.current = null; rotateCenter.current = null; textResize.current = null;
  };

  /** 改文字属性：编辑中就改编辑态，否则改选中的那条文字。 */
  const patchText = useCallback(
    (patch: Record<string, unknown>) => {
      if (editing) {
        setEditing({ ...editing, ...patch } as Editing);
        return;
      }
      if (selected === null) return;
      setItems((list) =>
        list.map((item, index) => {
          if (index !== selected || item.kind !== "text") return item;
          const next = { ...item, ...patch } as typeof item;
          const size = next.size;
          return { ...next, w: measureText(next.text, size, next.font, next.bold, next.italic), h: measureHeight(next.text, size) };
        }),
      );
    },
    [editing, selected, setEditing, setItems],
  );

  /** 点已有的文字：带着它当前的样式进入编辑。 */
  const editExistingText = (index: number, target: Extract<Annotation, { kind: "text" }>) => {
    textSelection.current = null;
    setEditing({
      index,
      at: target.at,
      value: target.text,
      size: target.size,
      font: target.font,
      angle: target.angle ?? 0,
      color: target.color,
      bold: target.bold ?? false,
      italic: target.italic ?? false,
      underline: target.underline ?? false,
      strike: target.strike ?? false,
    });
  };

  /** 点空白：在这一点上新建一条文字。 */
  const startNewText = (at: Point) => {
    textSelection.current = null;
    setEditing({ index: null, at, value: "", size: textSize, font: textFont, angle: 0, color, ...textFormat });
  };

  const selectedItem = selected === null ? null : items[selected];
  const patchSelected = (patch: AnnotationStylePatch) => {
    if (selected === null) return;
    setItems((list) => list.map((item, index) => index === selected ? patchAnnotation(item, patch) : item));
  };
  const selectedText = selectedItem && selectedItem.kind === "text" ? selectedItem : null;
  const editWidth = editing ? measureText(editing.value, editing.size, editing.font, editing.bold, editing.italic) : 0;
  const editHeight = measureHeight(editing?.value ?? "", editing?.size ?? 20);
  const textBox = editing
    ? { x: editing.at.x, y: editing.at.y, w: editWidth, h: editHeight, angle: editing.angle }
    : selectedText
      ? {
          x: selectedText.at.x,
          y: selectedText.at.y,
          w: selectedText.w ?? measureText(selectedText.text, selectedText.size, selectedText.font, selectedText.bold, selectedText.italic),
          h: selectedText.h ?? measureHeight(selectedText.text, selectedText.size),
          angle: selectedText.angle ?? 0,
        }
      : null;

  return {
    tool,
    setTool,
    shape,
    setShape,
    dash,
    setDash,
    arrowHeads,
    setArrowHeads,
    filled,
    setFilled,
    selectedItem,
    patchSelected,
    strokeWidth,
    setStrokeWidth,
    textSize,
    setTextSize,
    textFont,
    setTextFont,
    textFormat,
    setTextFormat,
    numberStyle,
    setNumberStyle,
    numberSize,
    setNumberSize,
    blur,
    setBlur,
    color,
    setColor,
    rect,
    setRect,
    selectionSource,
    setSelectionSource,
    items,
    setItems,
    clearAnnotations: resetHistory,
    clearAll,
    undo,
    canUndo: history.canUndo,
    beginChange,
    endChange,
    finishPolyline,
    polyCursor,
    setPolyCursor,
    editingNote,
    setEditingNote,
    aspect,
    setAspect,
    draft,
    setDraft,
    editing,
    setEditing,
    selected,
    setSelected,
    hoverIndex,
    setHoverIndex,
    start,
    dragging,
    setDragging,
    selectedText,
    textBox,
    editWidth,
    editHeight,
    textInputRef,
    rememberTextSelection,
    restoreTextSelection,
    textResize,
    rotateCenter,
    drag,
    pendingSnap,
    reset,
    addItems,
    commitText,
    patchText,
    editExistingText,
    startNewText,
  };
}
