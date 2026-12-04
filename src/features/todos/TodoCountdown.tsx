import { useEffect, useState } from "react";
import { useTranslation } from "../../i18n";
import { formatTodoCountdown, remainingTodoSeconds } from "./timer";
import "./TodoCountdown.css";

/** `warning`: the round is past its reminder, so the time shows red until it ends. */
export function TodoCountdown({ endsAt, warning = false, active = true }: { endsAt: number; warning?: boolean; active?: boolean }) {
  const t = useTranslation();
  const [seconds, setSeconds] = useState(() => remainingTodoSeconds(endsAt, Date.now()));
  useEffect(() => {
    const tick = () => setSeconds(remainingTodoSeconds(endsAt, Date.now()));
    tick();
    if (!active) return;
    let interval: number | undefined;
    const sync = () => {
      window.clearInterval(interval);
      interval = undefined;
      tick();
      if (!document.hidden) interval = window.setInterval(tick, 250);
    };
    sync();
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [active, endsAt]);
  const text = formatTodoCountdown(seconds);
  return <span className={warning ? "todo-countdown todo-countdown--warning" : "todo-countdown"} role="timer" aria-live="off" aria-label={t.todo.remainingTime(text)}>{text}</span>;
}
