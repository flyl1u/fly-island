import { useCallback, useEffect, useRef } from "react";
import { LOCAL_PANEL_PREVIEW_EVENT, PANEL_PREVIEW_STORAGE_KEY } from "../settings/storage";
import { parsePanelPreview, PREVIEW_IDLE_MS } from "../settings/panelPreview";
import { listenIslandHover } from "./api";
import { panelPreviewPage, previewTarget, shouldRestorePreview, type PreviewSnapshot } from "./panelPreviewPlan";
import type { useIslandNavigation } from "./useIslandNavigation";

type PreviewOptions = {
  navigation: ReturnType<typeof useIslandNavigation>;
  quiet: boolean;
  hasMessagePreview: boolean;
};

/** A settings preview borrows navigation until it rests or the user takes over. */
export function usePanelPreview(options: PreviewOptions) {
  const latest = useRef(options);
  latest.current = options;
  const session = useRef<{ original: PreviewSnapshot; target: PreviewSnapshot; inline: boolean } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const hovering = useRef(false);
  const finish = useCallback((restore: boolean) => {
    const ended = session.current;
    if (!ended) return;
    session.current = null;
    window.clearTimeout(timer.current);
    const { navigation, quiet, hasMessagePreview } = latest.current;
    const canRestore = restore && shouldRestorePreview(ended.target, navigation, {
      hovering: !ended.inline && (hovering.current || Boolean(document.querySelector(".island:hover"))),
      interacted: false,
      blocked: quiet || hasMessagePreview,
    });
    navigation.setPreviewRequest(null);
    if (canRestore) navigation.applyPreviewState(ended.original);
  }, []);

  useEffect(() => {
    if (options.quiet || options.hasMessagePreview) finish(false);
  }, [finish, options.quiet, options.hasMessagePreview]);

  useEffect(() => {
    const takeOver = () => finish(false);
    const showPreview = (stored: string | null, inline = false) => {
      const request = parsePanelPreview(stored);
      const { navigation, quiet, hasMessagePreview } = latest.current;
      if (!request || quiet || hasMessagePreview || (inline && panelPreviewPage(request.mode))) return;
      // Preserve the first state across repeated changes and changes of preview mode.
      const original = session.current?.original ?? {
        mode: navigation.mode, page: navigation.page, isTucked: navigation.isTucked,
        retractsAfterPeek: navigation.retractsAfterPeek, peekRetractDelayMs: navigation.peekRetractDelayMs,
      };
      const target = previewTarget(request.mode, navigation);
      session.current = { original, target, inline: inline && original.page === "settings" };
      navigation.setPreviewRequest(request);
      navigation.applyPreviewState(target);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => finish(true), PREVIEW_IDLE_MS);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === PANEL_PREVIEW_STORAGE_KEY) showPreview(event.newValue);
    };
    const onLocal = (event: Event) => {
      if (event instanceof CustomEvent && typeof event.detail === "string") showPreview(event.detail, true);
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(LOCAL_PANEL_PREVIEW_EVENT, onLocal);
    window.addEventListener("pointerdown", takeOver, true);
    window.addEventListener("keydown", takeOver, true);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(LOCAL_PANEL_PREVIEW_EVENT, onLocal);
      window.removeEventListener("pointerdown", takeOver, true);
      window.removeEventListener("keydown", takeOver, true);
      window.clearTimeout(timer.current);
    };
  }, [finish]);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listenIslandHover((inside) => {
      hovering.current = inside;
      if (inside && !session.current?.inline) finish(false);
    }).then((next) => {
      if (cancelled) next();
      else unlisten = next;
    }).catch((error) => console.error("Failed to listen for preview hover", error));
    return () => { cancelled = true; unlisten?.(); };
  }, [finish]);
}
