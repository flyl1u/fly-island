import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { IslandPage } from "./types";

const FADE_MS = 150;

export function usePageDrawer(expanded: boolean, exists: boolean, page: IslandPage, wasDragged: () => boolean) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const keyboardOpen = useRef(false);
  const focusFirst = useCallback(() => {
    popupRef.current?.querySelector<HTMLButtonElement>("[data-reorder-id]")?.focus();
  }, []);
  const close = useCallback((returnFocus = false) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);
  const toggle = (keyboard: boolean) => {
    if (open) close(keyboard);
    else {
      keyboardOpen.current = keyboard;
      setMounted(true);
      setOpen(true);
    }
  };
  useLayoutEffect(() => {
    if (open && keyboardOpen.current) focusFirst();
  }, [open, focusFirst]);
  useEffect(() => {
    if (expanded && exists) return;
    setOpen(false); setMounted(false);
  }, [expanded, exists]);
  useEffect(() => { setOpen(false); }, [page]);
  useEffect(() => {
    if (open || !mounted) return;
    const timer = window.setTimeout(() => setMounted(false), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);
  useEffect(() => {
    if (!open) return;
    // Click rather than pointerdown: starting a drag outside the grid must keep it open.
    const outside = (event: MouseEvent) => {
      if (wasDragged() || !(event.target instanceof Node)) return;
      if (!popupRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation(); // Do not also collapse the island.
      close(true);
    };
    document.addEventListener("click", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("click", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open, close, wasDragged]);
  return { open: open && expanded && exists, mounted: mounted && expanded && exists, triggerRef, popupRef, toggle, close, focusFirst };
}
