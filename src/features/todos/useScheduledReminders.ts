import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { pendingReminders } from "./scheduledReminder";
import type { TodoItem } from "./types";

export function useScheduledReminders(
  todos: TodoItem[],
  enabled: boolean,
  setTodos: Dispatch<SetStateAction<TodoItem[]>>,
  notify: (titles: string[]) => void,
) {
  const fired = useRef(new Set<string>());
  useEffect(() => {
    for (const id of fired.current) {
      if (!todos.some((todo) => todo.id === id && todo.remindAt !== undefined)) fired.current.delete(id);
    }
    if (!enabled || !todos.some((todo) => todo.remindAt !== undefined && !todo.completed)) return;
    let timer: number | undefined;
    const check = () => {
      window.clearTimeout(timer);
      const now = Date.now();
      const pending = pendingReminders(todos, fired.current);
      const due = pending.filter((todo) => todo.at <= now);
      if (due.length > 0) {
        const ids = new Set(due.map(({ id }) => id));
        ids.forEach((id) => fired.current.add(id));
        setTodos((current) => current.map((todo) => ids.has(todo.id) ? { ...todo, remindAt: undefined } : todo));
        notify(due.map(({ title }) => title));
      }
      const next = pending.reduce((earliest, { at }) => at > now ? Math.min(earliest, at) : earliest, Infinity);
      if (Number.isFinite(next)) {
        // A suspended PC or a clock change can make the browser's timer run late.
        timer = window.setTimeout(check, Math.min(60_000, next - now));
      }
    };
    check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [enabled, notify, setTodos, todos]);
}
