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

export function formatTodosAsMarkdown(todos: TodoItem[]) {
  return withoutUpdateTodo(todos)
    .map((todo) => `- [${todo.completed ? "x" : " "}] ${todo.title}`)
    .join("\n");
}

/** The format written before NOTE_MARKER existed; used to recognise unchanged legacy files. */
export function formatLegacyTodoDocumentAsMarkdown(todos: TodoItem[], dailyNote: string) {
  const todoMarkdown = formatTodosAsMarkdown(todos);
  const dailyMarkdown = dailyNote.trimEnd();

  if (todoMarkdown && dailyMarkdown) {
    return `${todoMarkdown}\n\n${dailyMarkdown}`;
  }

  return todoMarkdown || dailyMarkdown;
}

function noteNeedsMarker(dailyMarkdown: string) {
  const firstLine = dailyMarkdown.split(/\r?\n/).find((line) => line.trim());
  return firstLine !== undefined
    && (/^\s*[-*+](?:\s|$)/.test(firstLine) || firstLine.trim() === NOTE_MARKER);
}

export function formatTodoDocumentAsMarkdown(todos: TodoItem[], dailyNote: string) {
  const dailyMarkdown = dailyNote.trimEnd();
  const note = noteNeedsMarker(dailyMarkdown) ? `${NOTE_MARKER}\n${dailyMarkdown}` : dailyMarkdown;
  return formatLegacyTodoDocumentAsMarkdown(todos, note);
}
