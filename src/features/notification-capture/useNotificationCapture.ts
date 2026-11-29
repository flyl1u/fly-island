import { useEffect, useRef, useState } from "react";
import { getCaptured, listenCaptureChanged, type Captured } from "./api";
import type { MessagePreview } from "../messages/messagePreview";
import { playCaptureSound } from "./captureSound";

export function useNotificationCapture(canPreview: boolean, previewSeconds: number) {
  const [items, setItems] = useState<Captured[]>([]);
  const [receivedAt, setReceivedAt] = useState(0);
  const lastPlayed = useRef<string | null>(null);
  useEffect(() => {
    let off: (() => void) | undefined; let cancelled = false;
    const load = () => { void getCaptured(false).then((list) => { if (cancelled) return; setItems(list); if (list[0]) { setReceivedAt(list[0].createdAt); if (list[0].id !== lastPlayed.current && Date.now() - list[0].createdAt < previewSeconds * 1000) { lastPlayed.current = list[0].id; void playCaptureSound(list[0].appId); } } }).catch(() => {}); };
    load();
    void listenCaptureChanged(load).then((u) => { off = u; });
    return () => { cancelled = true; off?.(); };
  }, [previewSeconds]);
  const newest = items[0] ?? null;
  const fresh = newest && Date.now() - newest.createdAt < previewSeconds * 1000 ? newest : null;
  const preview: MessagePreview | null = canPreview && fresh ? { source: "capture", title: fresh.title || fresh.appId, body: fresh.body, receivedAt: fresh.createdAt } : null;
  return { preview, previewReceivedAt: receivedAt, items };
}