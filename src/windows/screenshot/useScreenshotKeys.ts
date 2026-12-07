// 截图覆盖层的键盘：Esc 逐级退出、Ctrl+A 全屏、Ctrl+C 复制色值或截图、工具单键。
// Esc 另有原生热键转发（WebView 没拿到键盘焦点时也能退出），两条路走同一个处理。
import { useEffect, useRef } from "react";
import { copyScreenshotText, onScreenshotEscape } from "../../features/screenshot/api";
import { buildShortcutFromEvent } from "../../features/clipboard/shortcut";
import { CAPTURE_ACTIONS, type ScreenshotSettings } from "../../features/screenshot/storage";
import { TOOL_SHORTCUTS } from "../../features/screenshot/toolShortcuts";
import type { CaptureState } from "./useScreenshotCapture";
import type { EditorState } from "./useScreenshotEditor";
import type { ColorProbe } from "./ScreenshotMagnifier";

type Options = {
  editor: EditorState;
  capture: CaptureState;
  close: (id?: number) => void;
  sessionId: React.RefObject<number | null>;
  actions: ScreenshotSettings["actions"];
  escapeScroll: () => boolean;
  scrolling: boolean;
  recordingPrepared?: boolean;
  saving: boolean;
  closeSave: () => void;
  probe: React.RefObject<ColorProbe>;
  /** 还未选区时 Ctrl+C 复制色值而不是截图。 */
  picking: boolean;
};

const TEXT_TARGET = 'textarea, input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), [contenteditable=true]';

export function useScreenshotKeys(options: Options) {
  // 监听只装一次，处理时读最新的状态。
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    const escape = (id?: number) => {
      const { editor, close, saving, closeSave, sessionId, escapeScroll } = latest.current;
      if (sessionId.current === null || (id != null && id !== sessionId.current)) return;
      if (saving) { closeSave(); return; }
      // 编辑时先取消编辑；否则单次 Esc 结束截图。
      if (editor.editing) { editor.setEditing(null); return; }
      if (!escapeScroll()) close(id);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const { editor, capture, close, saving, probe, picking, sessionId, actions, scrolling } = latest.current;
      const id = sessionId.current;
      if (id === null) return;
      const target = event.target;
      if (event.key === "Escape") {
        if (document.fullscreenElement) return;
        event.preventDefault();
        if (!event.repeat) escape();
        return;
      }
      if (saving || scrolling) return;
      const pressed = buildShortcutFromEvent(event);
      if (target instanceof HTMLElement && target.closest(TEXT_TARGET)) {
        if (target.matches(".screenshot-text-input") && pressed === actions.undo) {
          event.preventDefault();
          editor.undo();
        }
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && !pressed && editor.selected !== null && !editor.editing) {
        event.preventDefault();
        const index = editor.selected;
        editor.setItems((list) => list.filter((_, position) => position !== index));
        editor.setSelected(null);
        return;
      }
      if (target instanceof HTMLElement && target.closest("select")) return;
      const key = event.key.toLowerCase();
      const command = event.ctrlKey || event.metaKey;
      if (command && key === "a" && !event.altKey && !event.shiftKey && !editor.editing) {
        event.preventDefault();
        editor.drag.current = null;
        editor.setDragging(false);
        editor.clearAnnotations();
        editor.setSelected(null);
        editor.setHoverIndex(-1);
        editor.setSelectionSource("snap");
        editor.setRect({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight });
        return;
      }
      if (command && key === "c" && !event.altKey && !event.shiftKey && !editor.editing && picking) {
        event.preventDefault();
        const text = probe.current.text;
        if (text) void copyScreenshotText(text).then(() => close(id)).catch((error) => {
          if (sessionId.current === id) capture.setFailure(String(error));
        });
        return;
      }
      if (latest.current.recordingPrepared) return;
      const action = CAPTURE_ACTIONS.find((name) => actions[name] === pressed);
      if (action && !editor.editing) {
        event.preventDefault();
        if (event.repeat) return;
        if (action === "undo") editor.undo();
        else if (action === "copy") void capture.copy();
        else if (action === "save") capture.save();
        else if (action === "pin") capture.pin();
        else if (action === "recognize") void capture.recognize();
        else void capture.translateInline();
        return;
      }
      if (!editor.editing && !command && !event.altKey && !event.shiftKey && TOOL_SHORTCUTS[key]) {
        event.preventDefault();
        editor.setSelected(null);
        editor.setTool(TOOL_SHORTCUTS[key]);
        return;
      }
      if (event.key === "Enter" && !editor.editing) {
        event.preventDefault();
        if (editor.tool === "text" && editor.rect) {
          editor.startNewText({ x: editor.rect.width / 2 - 30, y: editor.rect.height / 2 - 12 });
        } else {
          void capture.copy();
        }
      } else if (event.shiftKey && !command && !event.altKey && key === "c" && !editor.editing) {
        event.preventDefault();
        void capture.recognizeAndCopy();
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
