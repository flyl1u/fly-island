import { useEffect, useState } from "react";
import { nextMinuteDelay } from "./model";

/** Ticks at each whole minute while `active` is true; keeps ticking isolated in leaf components. */
export function useMinuteNow(active: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    let timer = 0;
    const update = () => {
      window.clearTimeout(timer);
      setNow(new Date());
      timer = window.setTimeout(update, nextMinuteDelay(Date.now()));
    };
    update();
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [active]);
  return now;
}
