import { useCallback, useRef, useState, type SetStateAction } from "react";
import type { Annotation } from "../../features/screenshot/annotations";
import type { Editing } from "./useScreenshotEditor";

type Snapshot = { items: Annotation[]; editing: Editing | null };
type Materialize = (items: Annotation[], editing: Editing) => Annotation[];
const LIMIT = 100;

/** Only lightweight annotation data is retained; a pointer gesture occupies one entry. */
export function useAnnotationHistory(materialize: Materialize) {
  const [state, render] = useState<Snapshot>({ items: [], editing: null });
  const current = useRef(state), past = useRef<Snapshot[]>([]), group = useRef<Snapshot | null>(null);
  const changed = useCallback((before: Snapshot, after: Snapshot) => {
    const document = (value: Snapshot) => value.editing ? materialize(value.items, value.editing) : value.items;
    return JSON.stringify(document(before)) !== JSON.stringify(document(after));
  }, [materialize]);
  const retain = useCallback((before: Snapshot) => {
    past.current.push(before);
    if (past.current.length > LIMIT) past.current.shift();
  }, []);
  const update = useCallback((next: Snapshot) => {
    if (!group.current && changed(current.current, next)) retain(current.current);
    current.current = next; render(next);
  }, [changed, retain]);
  const setItems = useCallback((value: SetStateAction<Annotation[]>) => {
    const before = current.current;
    update({ ...before, items: typeof value === "function" ? value(before.items) : value });
  }, [update]);
  const setEditing = useCallback((value: SetStateAction<Editing | null>) => {
    const before = current.current;
    update({ ...before, editing: typeof value === "function" ? value(before.editing) : value });
  }, [update]);
  const beginChange = useCallback(() => { group.current ??= current.current; }, []);
  const endChange = useCallback(() => {
    const before = group.current; group.current = null;
    if (before && changed(before, current.current)) {
      retain(before);
      render({ ...current.current });
    }
  }, [changed, retain]);
  const commitText = useCallback((editing: Editing) => {
    // Moving the same visible text from its input to the canvas is not an extra edit.
    update({ items: materialize(current.current.items, editing), editing: null });
  }, [materialize, update]);
  const undo = useCallback(() => {
    endChange();
    const before = past.current.pop();
    if (!before) return;
    current.current = before; render(before);
  }, [endChange]);
  const reset = useCallback(() => {
    past.current = []; group.current = null;
    const empty = { items: [], editing: null };
    current.current = empty; render(empty);
  }, []);
  return { ...state, canUndo: past.current.length > 0, setItems, setEditing, beginChange, endChange, commitText, undo, reset };
}
