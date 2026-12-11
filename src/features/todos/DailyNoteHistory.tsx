import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, Pencil } from "lucide-react";
import { useTranslation } from "../../i18n";
import { dayHeading, relativeDay, type NoteHistoryEntry } from "./calendar";
import "./DailyNoteHistory.css";

/** Chronological list of archived daily notes, newest first, with inline editing and one-click copy. */
export function DailyNoteHistory({
  entries,
  today,
  editingDate = null,
  onEditingDateChange,
  onUpdateNote,
}: {
  entries: NoteHistoryEntry[];
  today: string;
  editingDate?: string | null;
  onEditingDateChange?: (date: string | null) => void;
  onUpdateNote?: (date: string, note: string) => void;
}) {
  const t = useTranslation();
  const [copiedDate, setCopiedDate] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.style.height = "auto";
    editor.style.height = `${editor.scrollHeight}px`;
  }, [editingDate, entries]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editingDate || !editor) return;
    editor.focus();
    const end = editor.value.length;
    editor.setSelectionRange(end, end);
  }, [editingDate]);

  if (entries.length === 0) {
    return <p className="daily-note-history__empty">{t.notebook.noNoteHistory}</p>;
  }

  const copy = (entry: NoteHistoryEntry) => {
    void navigator.clipboard?.writeText(entry.note).catch(() => {});
    setCopiedDate(entry.date);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setCopiedDate(null);
      timerRef.current = null;
    }, 1500);
  };

  const canEdit = Boolean(onUpdateNote && onEditingDateChange);

  return (
    <div className="daily-note-history" role="list" aria-label={t.notebook.noteHistory}>
      {entries.map((entry) => {
        const heading = dayHeading(entry.date, today, t.notebook);
        const relative = relativeDay(entry.date, today);
        const copied = copiedDate === entry.date;
        const editing = canEdit && editingDate === entry.date;
        return (
          <article key={entry.date} className={`daily-note-history__item${editing ? " daily-note-history__item--editing" : ""}`} role="listitem" data-date={entry.date}>
            <header className="daily-note-history__header">
              <div className="daily-note-history__date-group">
                <span className="daily-note-history__heading">{heading}</span>
                {relative && <time className="daily-note-history__date" dateTime={entry.date}>{entry.date}</time>}
              </div>
              <div className="daily-note-history__actions">
                {canEdit && (
                  <button
                    type="button"
                    className={`daily-note-history__action${editing ? " daily-note-history__action--active" : ""}`}
                    aria-label={editing ? t.notebook.doneEditingNote : t.notebook.editNote}
                    title={editing ? t.notebook.doneEditingNote : t.notebook.editNote}
                    onMouseDown={(event) => {
                      if (editing) event.preventDefault();
                    }}
                    onClick={() => onEditingDateChange?.(editing ? null : entry.date)}
                  >
                    {editing ? <Check size={13} strokeWidth={2.2} aria-hidden="true" /> : <Pencil size={12.5} strokeWidth={2} aria-hidden="true" />}
                  </button>
                )}
                <button
                  type="button"
                  className={`daily-note-history__action${copied ? " daily-note-history__action--active" : ""}`}
                  aria-label={copied ? t.notebook.copiedNote : t.notebook.copyNote}
                  title={copied ? t.notebook.copiedNote : t.notebook.copyNote}
                  onClick={() => copy(entry)}
                >
                  {copied ? <Check size={13} strokeWidth={2.2} aria-hidden="true" /> : <Copy size={13} strokeWidth={2} aria-hidden="true" />}
                </button>
              </div>
            </header>
            {editing ? (
              <textarea
                ref={editorRef}
                className="daily-note-history__editor"
                value={entry.note}
                aria-label={`${heading} ${t.notebook.dayNoteLabel}`}
                spellCheck={false}
                rows={Math.max(2, entry.note.split("\n").length)}
                onChange={(event) => onUpdateNote?.(entry.date, event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    onEditingDateChange?.(null);
                  }
                }}
                onBlur={() => onEditingDateChange?.(null)}
              />
            ) : (
              <p
                className={`daily-note-history__text${canEdit ? " daily-note-history__text--editable" : ""}`}
                onClick={canEdit ? () => onEditingDateChange?.(entry.date) : undefined}
              >
                {entry.note}
              </p>
            )}
          </article>
        );
      })}
    </div>
  );
}
