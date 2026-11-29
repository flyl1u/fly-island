import { Check, ClipboardList, Copy, FileText, ImageIcon, Star, Trash2 } from "lucide-react";
import { clipboardItemKind } from "./kind";
import { useTranslation } from "../../i18n";
import type { ClipboardHistoryItem } from "./api";
import { ClipboardItemNote } from "./ClipboardItemNote";
import { useClipboardFileIcon } from "./useClipboardFileIcon";
import { useClipboardThumbnail } from "./useClipboardThumbnail";
import { readClipboardFile, readClipboardImage } from "./api";

const dragFileCache = new Map<string, File[]>();
function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function preloadDragFiles(item: ClipboardHistoryItem) {
  if (dragFileCache.has(item.id)) return;
  dragFileCache.set(item.id, []);
  void (async () => {
    const files: File[] = [];
    try {
      if (item.kind === "image") {
        const b64 = await readClipboardImage(item.id);
        files.push(new File([b64ToBytes(b64)], "clipboard.png", { type: "image/png" }));
      } else if (item.files?.length) {
        for (const path of item.files.slice(0, 5)) {
          const b64 = await readClipboardFile(item.id, path);
          const name = path.split(/[\\/]/).pop() ?? "file";
          files.push(new File([b64ToBytes(b64)], name));
        }
      }
    } catch { /* drag falls back to uri-list */ }
    dragFileCache.set(item.id, files);
  })();
}
import "./ClipboardHistoryItemRow.css";

export function ClipboardHistoryItemRow({
  item,
  elementRef,
  isEditingNote,
  noteDraft,
  isSavingNote,
  isConfirmingDelete,
  isCopied,
  onCopy,
  onToggleFavorite,
  onStartEditNote,
  onNoteDraftChange,
  onSaveNote,
  onCancelEditNote,
  onDelete,
  selecting,
  selected,
  onSelect,
  onPreview,
  onHover,
  onHoverLeave,
}: {
  item: ClipboardHistoryItem;
  elementRef: (node: HTMLElement | null) => void;
  isEditingNote: boolean;
  noteDraft: string;
  isSavingNote: boolean;
  isConfirmingDelete: boolean;
  isCopied: boolean;
  onCopy: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onStartEditNote: (item: ClipboardHistoryItem) => void;
  onNoteDraftChange: (value: string) => void;
  onSaveNote: (id: string) => void;
  onCancelEditNote: () => void;
  onDelete: (id: string) => void;
  selecting: boolean;
  selected: boolean;
  onSelect: (id: string) => void;
  onPreview: (item: ClipboardHistoryItem) => void;
  onHover?: (id: string, anchor: HTMLElement) => void;
  onHoverLeave?: () => void;
}) {
  const t = useTranslation();
  const itemKind = clipboardItemKind(item);
  const thumbnail = useClipboardThumbnail(item);
  const fileIcon = useClipboardFileIcon(item);

  return (
    <article className={`clipboard-item${selecting ? " clipboard-item--selecting" : ""}${selected ? " clipboard-item--selected" : ""}`}
      role="listitem" ref={elementRef} data-clipboard-id={item.id} draggable={!selecting}
      onDragStart={(event) => {
        if (selecting) { event.preventDefault(); return; }
        const dt = event.dataTransfer;
        if (itemKind === "text") { dt.setData("text/plain", item.text ?? item.preview); dt.effectAllowed = "copy"; return; }
        const cached = dragFileCache.get(item.id);
        if (cached && cached.length) { cached.forEach((f) => dt.items.add(f)); dt.effectAllowed = "copy"; return; }
        const paths = item.files ?? (item.image ? [item.image.originalPath] : []);
        if (paths.length) { dt.setData("text/uri-list", paths.map((p) => "file:///" + p.replace(/\\/g, "/")).join("\r\n")); dt.effectAllowed = "copy"; }
      }}
      onClick={() => { if (selecting) onSelect(item.id); }}>
      <button className="clipboard-item__select" type="button" role="checkbox" aria-checked={selected}
        aria-label={t.clipboard.selectItem(item.preview)} tabIndex={selecting ? 0 : -1} aria-hidden={!selecting}
        onClick={(event) => { event.stopPropagation(); onSelect(item.id); }}>
        {selected && <Check size={14} strokeWidth={1.5} absoluteStrokeWidth />}
      </button>
      <div className="clipboard-item__content"
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse" && event.buttons === 0) { preloadDragFiles(item); onHover?.(item.id, event.currentTarget); }
        }}
        onPointerLeave={onHoverLeave}>
        {itemKind === "image" ? (
          <button className="clipboard-item__thumb" type="button" aria-label={t.clipboard.imagePreview}
            onClick={(event) => { event.stopPropagation(); onPreview(item); }}>
            {thumbnail.url ? (
              <img src={thumbnail.url} alt="" />
            ) : thumbnail.failed ? (
              <ImageIcon size={15} strokeWidth={2} />
            ) : null}
          </button>
        ) : (
          <span className={`clipboard-item__text-icon${fileIcon ? " clipboard-item__text-icon--system" : ""}`}>
            {fileIcon ? <img src={fileIcon} alt="" draggable={false} />
              : itemKind === "file" ? <FileText size={14} strokeWidth={2} /> : <ClipboardList size={14} strokeWidth={2} />}
          </span>
        )}
        <button className="clipboard-item__main" type="button" onClick={(event) => {
          event.stopPropagation();
          if (selecting) onSelect(item.id); else onCopy(item.id);
        }}>
          <span className="clipboard-item__preview">{item.preview}</span>
        </button>
      </div>
      {!selecting && <ClipboardItemNote item={item} isEditingNote={isEditingNote} noteDraft={noteDraft} isSavingNote={isSavingNote}
        onNoteDraftChange={onNoteDraftChange} onSaveNote={onSaveNote} onCancelEditNote={onCancelEditNote} onStartEditNote={onStartEditNote} />}
      <div className="clipboard-item__actions" hidden={selecting}>
        <button
          className={[
            "clipboard-favorite-button",
            item.favorite ? "clipboard-favorite-button--active" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          type="button"
          aria-label={
            item.favorite
              ? t.clipboard.unfavoriteItem
              : t.clipboard.favoriteItem
          }
          aria-pressed={item.favorite}
          onClick={() => onToggleFavorite(item.id)}
        >
          <Star
            size={14}
            strokeWidth={2.3}
            fill={item.favorite ? "currentColor" : "none"}
          />
        </button>
        <button
          className={[
            "clipboard-delete-button",
            isConfirmingDelete ? "clipboard-delete-button--confirming" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          type="button"
          aria-label={t.clipboard.deleteItem}
          onClick={() => onDelete(item.id)}
          data-clipboard-confirm-control="true"
        >
          {isConfirmingDelete ? (
            <Check className="save-check-icon" size={14} strokeWidth={2.7} />
          ) : (
            <Trash2 size={14} strokeWidth={2.3} />
          )}
        </button>
        <button
          className={[
            "clipboard-copy-button",
            isCopied ? "clipboard-copy-button--copied" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          type="button"
          aria-label={t.clipboard.copyBack}
          onClick={() => onCopy(item.id)}
        >
          {isCopied ? (
            <Check className="save-check-icon" size={14} strokeWidth={2.7} />
          ) : (
            <Copy size={14} strokeWidth={2.3} />
          )}
        </button>
      </div>
    </article>
  );
}
