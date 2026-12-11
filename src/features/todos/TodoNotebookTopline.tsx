import { CalendarClock, History } from "lucide-react";
import { useTranslation } from "../../i18n";
import { TodoViewSwitch, type TodoView } from "./TodoViewSwitch";
import type { TodoPageMode } from "./types";

/** The view switch on the left; on the right only the controls of the open view. */
export function TodoNotebookTopline({
  pageMode,
  scheduledCount,
  completed,
  total,
  noteHistoryCount = 0,
  showingNoteHistory = false,
  onToggleNoteHistory,
  onSelectView,
  onShowToday,
  onShowUpcoming,
}: {
  pageMode: TodoPageMode;
  scheduledCount: number;
  completed: number;
  total: number;
  noteHistoryCount?: number;
  showingNoteHistory?: boolean;
  onToggleNoteHistory?: () => void;
  onSelectView: (view: TodoView) => void;
  onShowToday: () => void;
  onShowUpcoming: () => void;
}) {
  const t = useTranslation();
  const isUpcomingMode = pageMode === "upcoming";

  return (
    <div className="todo-notebook__topline">
      <div className="todo-notebook__title-group">
        <TodoViewSwitch pageMode={pageMode} onSelect={onSelectView} />
      </div>
      {(pageMode === "daily" || pageMode === "noteHistory") && onToggleNoteHistory && (
        <div className="todo-notebook__title-group">
          <button
            className={`todo-note-history-toggle${showingNoteHistory ? " todo-note-history-toggle--active" : ""}`}
            type="button"
            aria-pressed={showingNoteHistory}
            aria-label={showingNoteHistory ? t.notebook.backToDailyNote : t.notebook.openNoteHistory}
            onClick={onToggleNoteHistory}
          >
            <History size={13} strokeWidth={2.2} aria-hidden="true" />
            <span>{showingNoteHistory ? t.notebook.backToDailyNote : t.notebook.noteHistory}</span>
            {!showingNoteHistory && noteHistoryCount > 0 && (
              <span className="todo-note-history-toggle__count">{noteHistoryCount}</span>
            )}
          </button>
        </div>
      )}
      {(pageMode === "today" || isUpcomingMode) && (
        <div className="todo-notebook__title-group">
          {(isUpcomingMode || scheduledCount > 0) && (
            <button
              className={`todo-page-toggle todo-page-toggle--count${isUpcomingMode ? " todo-page-toggle--active" : ""}`}
              type="button"
              aria-label={isUpcomingMode ? t.notebook.backToTasks : t.notebook.showUpcoming(scheduledCount)}
              onClick={isUpcomingMode ? onShowToday : onShowUpcoming}
            >
              <CalendarClock size={14} strokeWidth={2.2} />
              <span className="todo-page-toggle__count">{scheduledCount}</span>
            </button>
          )}
          {isUpcomingMode ? (
            <span className="todo-notebook__count">{t.notebook.scheduledCount(scheduledCount)}</span>
          ) : (
            <div className="todo-notebook__progress">
              <progress
                aria-label={t.notebook.progress}
                aria-valuetext={t.notebook.doneOf(completed, total)}
                value={completed}
                max={Math.max(1, total)}
              />
              <span aria-hidden="true">{completed}/{total}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
