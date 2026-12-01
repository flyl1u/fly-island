// 截图覆盖层的键盘：Esc 逐级退出、Ctrl+A 全屏、Ctrl+C 复制色值或截图、工具单键。
// Esc 另有原生热键转发（WebView 没拿到键盘焦点时也能退出），两条路走同一个处理。
import { useEffect, useRef } from "react";
import { copyScreenshotText, onScreenshotEscape } from "../../features/screenshot/api";
import type { Tool } from "../../features/screenshot/annotations";
import type { CaptureState } from "./useScreenshotCapture";
import type { EditorState } from "./useScreenshotEditor";
import type { ColorProbe } from "./ScreenshotMagnifier";

/** 工具的单键快捷键。 */
const SHORTCUTS: Record<string, Tool> = {
  v: "move",
  r: "shape",
  a: "arrow",
  p: "pen",
  n: "number",
  t: "text",
  m: "mosaic",
};

type Options = {
  editor: EditorState;
  capture: CaptureState;
  close: () => void;
  saving: boolean;
  closeSave: () => void;
  probe: React.RefObject<ColorProbe>;
  /** 放大镜正在显示：Ctrl+C 复制色值而不是截图。 */
  picking: boolean;
};

const TEXT_TARGET = 'textarea, input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), [contenteditable=true]';

export function useScreenshotKeys(options: Options) {
  // 监听只装一次，处理时读最新的状态。
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    const escape = () => {
      const { editor, close, saving, closeSave } = latest.current;
      if (saving) { closeSave(); return; }
      // 编辑时先取消编辑；否则单次 Esc 结束截图。
      if (editor.editing) { editor.setEditing(null); return; }
      close();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const { editor, capture, close, saving, probe, picking } = latest.current;
      const target = event.target;
      if (event.key === "Escape") { event.preventDefault(); escape(); return; }
      if (saving) return;
      if (target instanceof HTMLElement && target.closest(TEXT_TARGET)) return;
      if ((event.key === "Delete" || event.key === "Backspace") && editor.selected !== null && !editor.editing) {
        event.preventDefault();
        const index = editor.selected;
        editor.setItems((list) => list.filter((_, position) => position !== index));
        editor.setSelected(null);
        return;
      }
      if (target instanceof HTMLElement && target.closest("select")) return;
      const key = event.key.toLowerCase();
      const command = event.ctrlKey || event.metaKey;
      if (command && key === "a" && !editor.editing) {
        event.preventDefault();
        editor.drag.current = null;
        editor.setDragging(false);
        editor.setItems([]);
        editor.setSelected(null);
        editor.setHoverIndex(-1);
        editor.setRect({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight });
        return;
      }
      if (command && key === "c" && !editor.editing) {
        event.preventDefault();
        if (picking) {
          const text = probe.current.text;
          if (text) void copyScreenshotText(text).then(close).catch((error) => capture.setFailure(String(error)));
        } else if (editor.rect) {
          void capture.copy();
        }
        return;
      }
      if (command && key === "q") { event.preventDefault(); void capture.translateInline(); return; }
      if (!editor.editing && !command && !event.altKey && SHORTCUTS[key]) {
        event.preventDefault();
        editor.setSelected(null);
        editor.setTool(SHORTCUTS[key]);
        return;
      }
      if (event.key === "Enter" && !editor.editing) {
        event.preventDefault();
        if (editor.tool === "text" && editor.rect) {
          editor.startNewText({ x: editor.rect.width / 2 - 30, y: editor.rect.height / 2 - 12 });
        } else {
          void capture.copy();
        }
      } else if (event.shiftKey && key === "c" && !editor.editing) {
        event.preventDefault();
        void capture.recognizeAndCopy();
      } else if (command && key === "z" && !editor.editing) {
        event.preventDefault();
        editor.setSelected(null);
        editor.setItems((value) => value.slice(0, -1));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    let disposeEscape: (() => void) | undefined;
    let cancelled = false;
    void onScreenshotEscape(escape).then((off) => { if (cancelled) off(); else disposeEscape = off; }).catch(() => {});
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKeyDown);
      disposeEscape?.();
    };
  }, []);
}
