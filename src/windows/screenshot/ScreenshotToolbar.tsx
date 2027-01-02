import { useLayoutEffect, useRef } from "react";
import { GripVertical } from "lucide-react";
import type { ScreenRect } from "../../features/screenshot/api";
import type { Shape, Tool } from "../../features/screenshot/annotations";
import { isBlur } from "../../features/screenshot/blurGeometry";
import { useScreenshotSettings } from "../../features/screenshot/useScreenshotSettings";
import { useTranslation } from "../../i18n";
import { ScreenshotToolbarProperties } from "./ScreenshotToolbarProperties";
import { ScreenshotTooltips } from "./ScreenshotTooltips";
import { ToolbarIcon, type ToolbarIconName } from "./toolbarIcons";
import { clampToViewport, placeToolbar, placeToolbarPanel } from "./toolbarPlacement";
import type { CaptureState } from "./useScreenshotCapture";
import type { EditorState } from "./useScreenshotEditor";
import type { ToolbarDragState } from "./useToolbarDrag";
import "./ScreenshotToolbar.css";

const TOOLS = [
  { tool: "shape", shape: "rect", label: "shapeRect", icon: "rect" },
  { tool: "shape", shape: "ellipse", label: "shapeEllipse", icon: "ellipse" },
  { tool: "arrow", label: "toolArrow", icon: "arrow" },
  { tool: "line", label: "toolLine", icon: "line" },
  { tool: "polyline", label: "toolPolyline", icon: "polyline" },
  { tool: "pen", label: "toolPen", icon: "pen" },
  { tool: "number", label: "toolNumber", icon: "number" },
  { tool: "blur", label: "toolBlur", icon: "mosaic" },
  { tool: "text", label: "toolText", icon: "text" },
] as const;

export type ToolbarCapture = Pick<CaptureState, "fonts" | "recognize" | "translateInline" | "ocrBusy" | "pin" |
  "save" | "close" | "copy" | "setFailure"> & {
  translationActive?: boolean;
  translationBusy?: boolean;
};

type ToolbarProps = {
  editor: EditorState;
  capture: ToolbarCapture;
  scroll?: () => void;
  recording?: () => void;
  selection?: ScreenRect;
  workArea?: ScreenRect | null;
  toolbarDrag?: ToolbarDragState;
  onToolChange?: () => void;
  hideToolSelection?: boolean;
  onPickCoverColor?: () => void;
};

function ToolButton({ icon, label, title = label, active, loading, disabled, onClick, className = "" }: {
  icon: ToolbarIconName; label: string; title?: string; active?: boolean; loading?: boolean; disabled?: boolean;
  onClick: () => void; className?: string;
}) {
  return <button type="button" className={`screenshot-tool${active ? " screenshot-tool-active" : ""} ${className}`}
    aria-label={label} data-tooltip={title} aria-pressed={active} aria-busy={loading || undefined} disabled={disabled} onClick={onClick}>
    {loading ? <span className="screenshot-tool-spinner" aria-hidden="true" /> : <ToolbarIcon name={icon} />}
  </button>;
}

function Separator() {
  return <span className="screenshot-tool-separator" aria-hidden="true" />;
}

export function ScreenshotToolbar({ editor, capture, scroll, recording, selection, workArea = null, toolbarDrag, onToolChange, hideToolSelection, onPickCoverColor }: ToolbarProps) {
  const { screenshot: t } = useTranslation();
  const { actions, scrollEnabled } = useScreenshotSettings();
  const shellRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const selected = editor.selectedItem;
  const selectedShape = selected?.kind === "rect" || selected?.kind === "ellipse" ? selected.kind : null;
  const shape = selectedShape ?? editor.shape;
  const selectedTool: Tool | null = !selected ? null : selected.kind === "rect" || selected.kind === "ellipse" ? "shape" : isBlur(selected) ? "blur" : selected.kind;
  const optionTool = hideToolSelection ? "move" : editor.editing ? "text" : selectedTool ?? editor.tool;
  const showScroll = !!scroll && scrollEnabled;
  const { selectionSource } = editor;
  const manualPosition = toolbarDrag?.position ?? null;
  const recognizeLabel = selection ? t.extractText : t.recognize;
  const pinLabel = selection ? t.pinToDesktop : t.pin;
  const completeLabel = selection ? t.complete : t.copyAndClose;

  useLayoutEffect(() => {
    const shell = shellRef.current, row = rowRef.current;
    if (!selection || !shell || !row) return;
    const panel = shell.querySelector<HTMLElement>(".screenshot-properties");
    const update = () => {
      const width = row.offsetWidth, height = row.offsetHeight;
      const active = row.querySelector<HTMLElement>("[aria-pressed=true]");
      const anchor = active ? active.offsetLeft + active.offsetWidth / 2 : width / 2;
      const panelWidth = panel?.offsetWidth ?? 0, panelHeight = panel?.offsetHeight ?? 0;
      const viewport = { width: innerWidth, height: innerHeight };
      const placed = placeToolbar(selection, selectionSource, { width, height }, viewport, workArea);
      const left = manualPosition ? clampToViewport(manualPosition.x, width, innerWidth) : placed.left;
      const top = manualPosition ? clampToViewport(manualPosition.y, height, innerHeight) : placed.top;
      const side = manualPosition ? "below" : placed.side;
      const panelSide = placeToolbarPanel(side, panelHeight, top, innerHeight - top - height);
      const panelLeft = clampToViewport(left + anchor - panelWidth / 2, panelWidth, innerWidth);

      shell.style.left = `${left}px`;
      shell.style.top = `${top}px`;
      shell.style.setProperty("--property-left", `${panelLeft - left}px`);
      shell.style.setProperty("--property-anchor", `${left + anchor - panelLeft}px`);
      shell.dataset.propertySide = panelSide;
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(row);
    if (panel) observer.observe(panel);
    window.addEventListener("resize", update);
    return () => { observer.disconnect(); window.removeEventListener("resize", update); };
  }, [selection, selectionSource, workArea, optionTool, shape, showScroll, manualPosition]);

  const chooseTool = (tool: Tool, nextShape?: Shape) => {
    onToolChange?.();
    if (editor.editing) editor.commitText(editor.editing);
    if (tool === optionTool && (!nextShape || nextShape === shape)) {
      editor.setSelected(null);
      editor.setTool("move");
      return;
    }
    if (nextShape) editor.setShape(nextShape);
    if (nextShape && selectedShape) editor.patchSelected({ shape: nextShape });
    else editor.setSelected(null);
    editor.setTool(tool);
  };

  return <div ref={shellRef} className="screenshot-toolbar-shell" data-floating={selection ? "" : undefined}
    data-dragging={toolbarDrag?.dragging ? "" : undefined}
    onPointerDown={(event) => {
      if (selection) event.stopPropagation();
      editor.rememberTextSelection();
      if (editor.editing && (event.target as Element).closest("button")) event.preventDefault();
    }}>
    <ScreenshotTooltips>
      <div
        ref={rowRef}
        className="screenshot-toolbar screenshot-surface"
        onPointerDown={toolbarDrag?.down}
        onPointerMove={toolbarDrag?.move}
        onPointerUp={toolbarDrag?.up}
        onPointerCancel={toolbarDrag?.up}
        onLostPointerCapture={toolbarDrag?.up}
      >
        {toolbarDrag ? (
          <span className="screenshot-toolbar-grip" data-toolbar-drag="" data-tooltip={t.scroll.drag} aria-label={t.scroll.drag}>
            <GripVertical size={15} aria-hidden="true" />
          </span>
        ) : null}
        {TOOLS.map((item) => {
          const nextShape = "shape" in item ? item.shape : undefined;
          return <ToolButton key={item.icon} icon={item.icon} label={t[item.label]}
            active={optionTool === item.tool && (!nextShape || nextShape === shape)} onClick={() => chooseTool(item.tool, nextShape)} />;
        })}
        <Separator />
        <ToolButton icon="translate" label={t.translate} title={t.translateHint.replace("Ctrl+Q", actions.translate)}
          active={capture.translationActive} loading={capture.translationBusy} onClick={() => void capture.translateInline()} />
        <ToolButton icon="recognize" label={recognizeLabel} title={`${recognizeLabel} (${actions.recognize})`} onClick={() => void capture.recognize()} />
        {showScroll && <ToolButton icon="scroll" label={t.scroll.arm} onClick={scroll} />}
        {recording && <ToolButton icon="recording" label={t.plugin.recording} onClick={recording} />}
        <Separator />
        <ToolButton icon="undo" label={t.undo} title={t.undoHint.replace("Ctrl+Z", actions.undo)} disabled={!editor.canUndo} onClick={editor.undo} />
        <ToolButton icon="save" label={t.save} title={`${t.save} (${actions.save})`} onClick={capture.save} />
        <ToolButton icon="pin" label={pinLabel} title={`${t.pinHint.replace(/^[^\n]+/, pinLabel)} (${actions.pin})`} onClick={capture.pin} />
        <Separator />
        <ToolButton icon="cancel" label={t.cancel} title={t.cancelHint} className="screenshot-tool-cancel" onClick={capture.close} />
        <ToolButton icon="done" label={completeLabel} title={`${completeLabel}\n${t.copyHint} / ${actions.copy}`}
          className="screenshot-tool-primary" onClick={() => void capture.copy()} />
      </div>

      {optionTool !== "move" && <ScreenshotToolbarProperties editor={editor} fonts={capture.fonts} tool={optionTool} onPickCoverColor={onPickCoverColor} />}
    </ScreenshotTooltips>
  </div>;
}
