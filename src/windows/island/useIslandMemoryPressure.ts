import { useEffect, useState } from "react";
import { listenIslandHover, setIslandWebviewMemoryLow } from "./api";
import type { IslandMode } from "./types";

export function useIslandMemoryPressure(mode: IslandMode) {
  const [hidden, setHidden] = useState(() => document.hidden);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    let didCancel = false;
    let unlisten: (() => void) | null = null;
    void listenIslandHover(setHovered)
      .then((next) => {
        if (didCancel) next();
        else unlisten = next;
      })
      .catch((error) => console.error("Failed to observe island hover", error));
    return () => {
      didCancel = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const cursorOnIsland = hovered || Boolean(document.querySelector(".island:hover"));
    void setIslandWebviewMemoryLow(hidden || (mode === "collapsed" && !cursorOnIsland)).catch((error) => {
      console.error("Failed to set island memory pressure", error);
    });
  }, [hidden, hovered, mode]);
}
