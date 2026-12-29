import type { TodoItem } from "./types";
import { withoutUpdateTodo } from "./updateTodo.ts";

export function getTodoSignature(date: string, todos: TodoItem[], dailyNote: string) {
  return JSON.stringify({
    date,
    todos: withoutUpdateTodo(todos).map((todo) => ({
      title: todo.title,
      completed: todo.completed,
    })),
    dailyNote,
  });
}

/** Marks where the daily note starts when its first line would otherwise parse as a task. */
export const NOTE_MARKER = "<!-- fly-island:note -->";

export function isSyncMarkerOrFragment(line: string) {
  return line.startsWith("<!-- fly-island:") && NOTE_MARKER.startsWith(line);
}

export function formatTodosAsMarkdown(todos: TodoItem[]) {
  return withoutUpdateTodo(todos)
    .map((todo) => `- [${todo.completed ? "x" : " "}] ${todo.title}`)
    .join("\n");
}

/** Keep one-way exports and comparisons with pre-marker files byte compatible. */
export function formatTodoDocumentAsMarkdown(todos: TodoItem[], dailyNote: string) {
  const todoMarkdown = formatTodosAsMarkdown(todos);
  const dailyMarkdown = dailyNote.trimEnd();

  if (todoMarkdown && dailyMarkdown) {
    return `${todoMarkdown}\n\n${dailyMarkdown}`;
  }

  return todoMarkdown || dailyMarkdown;
}

export function noteNeedsMarker(dailyMarkdown: string) {
  const firstLine = dailyMarkdown.trimStart().split(/[\r\n]/, 1)[0];
  return /^[-*+](?:\s|$)/.test(firstLine) || isSyncMarkerOrFragment(firstLine.trimEnd());
}

export function formatSyncedTodoDocument(todos: TodoItem[], dailyNote: string) {
  const dailyMarkdown = dailyNote.trimEnd();
  const note = noteNeedsMarker(dailyMarkdown) ? `${NOTE_MARKER}\n${dailyMarkdown}` : dailyMarkdown;
  return formatTodoDocumentAsMarkdown(todos, note);
}
