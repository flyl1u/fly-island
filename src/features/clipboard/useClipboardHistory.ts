import { useCallback, useEffect, useRef, useState } from "react";
import { refreshWhenVisible } from "../../lib/refreshWhenVisible";
import { deleteClipboardItems, copyClipboardItem, deleteClipboardItem, getClipboardHistory, listenClipboardHistoryChanged, listenClipboardHistoryShortcut, setClipboardItemNote, toggleClipboardFavorite, type ClipboardHistorySnapshot } from "./api";
import { DEFAULT_CLIPBOARD_HISTORY } from "./settings";

/** Clipboard history snapshot, its item actions, and the native change and shortcut listeners. */
export function useClipboardHistory(onShortcut?: () => void) {
  const [clipboardHistory, setClipboardHistory] =
    useState<ClipboardHistorySnapshot>(DEFAULT_CLIPBOARD_HISTORY);
  // Prevents an earlier slower read/mutation response from overwriting a newer snapshot.
  const snapshotSeqRef = useRef(0);
  const applySnapshot = useCallback((seq: number, snapshot: ClipboardHistorySnapshot) => {
    if (seq === snapshotSeqRef.current) setClipboardHistory(snapshot);
  }, []);

  const refreshClipboardHistory = useCallback(async () => {
    const seq = ++snapshotSeqRef.current;
    try {
      const snapshot = await getClipboardHistory();
      applySnapshot(seq, snapshot);
    } catch (error) {
      console.error("Failed to read clipboard history", error);
    }
  }, [applySnapshot]);

  const copyClipboardHistoryItem = useCallback(async (id: string) => {
    const seq = ++snapshotSeqRef.current;
    try {
      const snapshot = await copyClipboardItem(id);
      applySnapshot(seq, snapshot);
      return true;
    } catch (error) {
      console.error("Failed to copy clipboard history item", error);
      return false;
    }
  }, [applySnapshot]);

  const toggleClipboardHistoryFavorite = useCallback(async (id: string) => {
    const seq = ++snapshotSeqRef.current;
    try {
      const snapshot = await toggleClipboardFavorite(id);
      applySnapshot(seq, snapshot);
    } catch (error) {
      console.error("Failed to toggle clipboard history favorite", error);
    }
  }, [applySnapshot]);

  const updateClipboardHistoryItemNote = useCallback(
    async (id: string, note: string) => {
      const seq = ++snapshotSeqRef.current;
      try {
        const snapshot = await setClipboardItemNote(id, note);
        applySnapshot(seq, snapshot);
        return true;
      } catch (error) {
        console.error("Failed to update clipboard history item note", error);
        return false;
      }
    },
    [applySnapshot],
  );

  const deleteClipboardHistoryItem = useCallback(async (id: string) => {
    const seq = ++snapshotSeqRef.current;
    try {
      const snapshot = await deleteClipboardItem(id);
      applySnapshot(seq, snapshot);
    } catch (error) {
      console.error("Failed to delete clipboard history item", error);
    }
  }, [applySnapshot]);

  const deleteClipboardHistoryItems = useCallback(async (ids: string[]) => {
    const seq = ++snapshotSeqRef.current;
    try {
      const snapshot = await deleteClipboardItems(ids);
      applySnapshot(seq, snapshot);
      return true;
    } catch (error) {
      console.error("Failed to delete clipboard history items", error);
      return false;
    }
  }, [applySnapshot]);

  const onShortcutRef = useRef(onShortcut);
  onShortcutRef.current = onShortcut;
  const shortcutEnabledRef = useRef(clipboardHistory.settings.shortcutEnabled);
  shortcutEnabledRef.current = clipboardHistory.settings.shortcutEnabled;
  const hasShortcutHandler = Boolean(onShortcut);

  useEffect(() => {
    void refreshClipboardHistory();
    const stopVisibilityRefresh = refreshWhenVisible(refreshClipboardHistory);

    let didCancel = false;
    let unlistenChanges: (() => void) | null = null;
    let unlistenShortcut: (() => void) | null = null;

    void listenClipboardHistoryChanged(() => {
      void refreshClipboardHistory();
    })
      .then((nextUnlisten) => {
        if (didCancel) {
          nextUnlisten();
        } else {
          unlistenChanges = nextUnlisten;
        }
      })
      .catch((error) => {
        console.error("Failed to listen for clipboard history changes", error);
      });

    if (hasShortcutHandler) void listenClipboardHistoryShortcut(() => {
      if (shortcutEnabledRef.current) {
        onShortcutRef.current?.();
      }
    })
      .then((nextUnlisten) => {
        if (didCancel) {
          nextUnlisten();
        } else {
          unlistenShortcut = nextUnlisten;
        }
      })
      .catch((error) => {
        console.error("Failed to listen for clipboard history shortcut", error);
      });

    return () => {
      didCancel = true;
      unlistenChanges?.();
      unlistenShortcut?.();
      stopVisibilityRefresh();
    };
  }, [hasShortcutHandler, refreshClipboardHistory]);

  return {
    clipboardHistory,
    copyClipboardHistoryItem,
    toggleClipboardHistoryFavorite,
    updateClipboardHistoryItemNote,
    deleteClipboardHistoryItem,
    deleteClipboardHistoryItems,
  };
}
