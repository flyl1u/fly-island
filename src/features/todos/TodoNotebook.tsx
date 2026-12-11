import { useMemo, useState } from "react";
import { useTranslation } from "../../i18n";
import { collectCalendarNotes, collectCalendarTodos, collectNoteHistory } from "./calendar";
import { DailyNoteHistory } from "./DailyNoteHistory";
import { TodoCalendar } from "./TodoCalendar";
import { ScheduledTodoList } from "./ScheduledTodoList";
import { TodoNotebookTasks } from "./TodoNotebookTasks";
import { TodoNotebookTopline } from "./TodoNotebookTopline";
import type { ScheduledTodo, TodoArchive, TodoItem, TodoPageMode } from "./types";
import type { TodoDuration, TodoDurations, TodoTimer } from "./timer";
import { withoutUpdateTodo } from "./updateTodo";
import "./TodoNotebook.css";

export function TodoNotebook({
  todos,
  dailyNote,
  draft,
  activeTodoId,
  activeTodoIds,
  timer,
  timers,
  durations,
  onDurationChange,
  todoTimerEnabled = false,
  timerReminder = false,
  scheduledReminders = false,
  reminderTitles = [],
  onListHeightChange,
  currentDate,
  pageMode,
  archives,
  enableTodoReorder,
  scrollStartRows,
  draftDate,
  scheduledTodos,
  onDraftChange,
  onDraftDateChange,
  onAddTodo,
  onShowUpcoming,
  onShowCalendar,
  onAddTodoForDay,
  onDeleteScheduledTodo,
  onToggleTodo,
  onUpdateTodo,
  onStartTodo,
  onDeleteTodo,
  onReorderTodo,
  onShowDaily,
  onShowNoteHistory,
  onShowToday,
  onDailyNoteChange,
  onUpdateArchivedNote,
}: {
  todos: TodoItem[];
  dailyNote: string;
  draft: string;
  activeTodoId: string | null;
  activeTodoIds?: string[];
  timer?: TodoTimer | null;
  timers?: TodoTimer[];
  durations?: TodoDurations;
  onDurationChange?: (id: string, minutes: number) => void;
  todoTimerEnabled?: boolean;
  /** The setter also asks how long before the end to remind (todoTimerReminder). */
  timerReminder?: boolean;
  scheduledReminders?: boolean;
  reminderTitles?: string[];
  onListHeightChange?: (height: number) => void;
  currentDate: string;
  pageMode: TodoPageMode;
  archives: TodoArchive[];
  enableTodoReorder: boolean;
  /** Rows shown before the list scrolls; the island grows to fit this many. */
  scrollStartRows: number;
  /** Day the next todo is for, or null for the list's own day. */
  draftDate: string | null;
  scheduledTodos: ScheduledTodo[];
  onDraftChange: (value: string) => void;
  onDraftDateChange: (date: string | null) => void;
  onAddTodo: (time?: string) => void;
  onShowUpcoming: () => void;
  onShowCalendar: () => void;
  /** Adds to today's list, or schedules for a later day. */
  onAddTodoForDay: (title: string, date: string, time?: string) => void;
  onDeleteScheduledTodo: (id: string) => void;
  onToggleTodo: (id: string) => void;
  onUpdateTodo: (id: string, title: string) => void;
  onStartTodo: (id: string, duration?: TodoDuration, remindMinutes?: number) => void;
  onDeleteTodo: (id: string) => void;
  onReorderTodo: (sourceId: string, index: number) => void;
  onShowDaily: () => void;
  onShowNoteHistory?: () => void;
  onShowToday: () => void;
  onDailyNoteChange: (value: string) => void;
  onUpdateArchivedNote?: (date: string, value: string) => void;
}) {
  const t = useTranslation();
  const [editingNoteDate, setEditingNoteDate] = useState<string | null>(null);
  const noteHistoryOpen = pageMode === "noteHistory";
  const noteHistory = useMemo(
    () => pageMode === "daily" || noteHistoryOpen ? collectNoteHistory(archives, currentDate, noteHistoryOpen ? editingNoteDate : null) : [],
    [archives, currentDate, editingNoteDate, noteHistoryOpen, pageMode],
  );
  const calendarTodos = useMemo(
    () => pageMode === "calendar" ? collectCalendarTodos({ archives, todos, currentDate, scheduledTodos }) : null,
    [archives, currentDate, pageMode, scheduledTodos, todos],
  );
  const calendarNotes = useMemo(
    () => pageMode === "calendar" ? collectCalendarNotes({ archives, dailyNote, currentDate }) : undefined,
    [archives, currentDate, dailyNote, pageMode],
  );
  const tasks = withoutUpdateTodo(todos);
  const completed = tasks.filter((todo) => todo.completed).length;

  return (
    <section className={`todo-notebook todo-notebook--${pageMode}`} aria-label={t.notebook.sectionLabel}>
      <TodoNotebookTopline
        pageMode={pageMode}
        scheduledCount={scheduledTodos.length}
        completed={completed}
        total={tasks.length}
        noteHistoryCount={noteHistory.length}
        showingNoteHistory={noteHistoryOpen}
        onToggleNoteHistory={onShowNoteHistory ? () => {
          setEditingNoteDate(null);
          if (noteHistoryOpen) onShowDaily();
          else onShowNoteHistory();
        } : undefined}
        onSelectView={(view) => {
          setEditingNoteDate(null);
          ({ today: onShowToday, daily: onShowDaily, calendar: onShowCalendar })[view]();
        }}
        onShowToday={onShowToday}
        onShowUpcoming={onShowUpcoming}
      />

      {pageMode === "today" && (
        <TodoNotebookTasks
          displayedTodos={todos}
          draft={draft}
          draftDate={draftDate}
          currentDate={currentDate}
          activeTodoId={activeTodoId}
          activeTodoIds={activeTodoIds}
          timer={timer}
          timers={timers}
          durations={durations}
          onDurationChange={onDurationChange}
          todoTimerEnabled={todoTimerEnabled}
          timerReminder={timerReminder}
          scheduledReminders={scheduledReminders}
          reminderTitles={reminderTitles}
          onListHeightChange={onListHeightChange}
          enableTodoReorder={enableTodoReorder}
          scrollStartRows={scrollStartRows}
          onDraftChange={onDraftChange}
          onDraftDateChange={onDraftDateChange}
          onAddTodo={onAddTodo}
          onToggleTodo={onToggleTodo}
          onUpdateTodo={onUpdateTodo}
          onStartTodo={onStartTodo}
          onDeleteTodo={onDeleteTodo}
          onReorderTodo={onReorderTodo}
        />
      )}

      {pageMode === "daily" ? (
        <textarea
          className="daily-note"
          value={dailyNote}
          placeholder={t.notebook.dailyPlaceholder}
          aria-label={t.notebook.dailyNoteLabel}
          spellCheck={false}
          onChange={(event) => onDailyNoteChange(event.currentTarget.value)}
        />
      ) : noteHistoryOpen ? (
        <DailyNoteHistory
          entries={noteHistory}
          today={currentDate}
          editingDate={editingNoteDate}
          onEditingDateChange={setEditingNoteDate}
          onUpdateNote={onUpdateArchivedNote}
        />
      ) : pageMode === "upcoming" ? (
        <ScheduledTodoList todos={scheduledTodos} onDelete={onDeleteScheduledTodo} showReminders={scheduledReminders} />
      ) : calendarTodos ? (
        <TodoCalendar
          today={currentDate}
          dayTodos={calendarTodos}
          dayNotes={calendarNotes}
          scheduledReminders={scheduledReminders}
          onAddTodoForDay={onAddTodoForDay}
          onDeleteScheduled={onDeleteScheduledTodo}
        />
      ) : null}
    </section>
  );
}
