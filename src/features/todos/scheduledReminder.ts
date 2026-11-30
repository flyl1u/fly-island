import type { TodoItem } from "./types";

export function normalizeReminderAt(value: unknown): { remindAt?: number } {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 8_640_000_000_000_000
    ? { remindAt: value }
    : {};
}

export function reminderAt(date: string, time: string | undefined): number | undefined {
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return undefined;
  return normalizeReminderAt(new Date(`${date}T${time}:00`).getTime()).remindAt;
}

export function pendingReminders(todos: TodoItem[], fired: ReadonlySet<string>) {
  return todos.flatMap((todo) => !todo.completed && todo.remindAt !== undefined && !fired.has(todo.id)
    ? [{ id: todo.id, title: todo.title, at: todo.remindAt }]
    : []);
}
