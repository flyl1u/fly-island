import { useEffect, useRef } from "react";
import { listenIslandHover, setIslandWebviewMemoryLow } from "./api";
import type { IslandMode } from "./types";

export function useIslandMemoryPressure(mode: IslandMode) {
  const modeRef = useRef(mode);
  const hiddenRef = useRef(document.hidden);
  const hoveredRef = useRef(false);
  const lastLowRef = useRef<boolean | null>(null);

  const sync = useRef(() => {
    const cursorOnIsland = hoveredRef.current || Boolean(document.querySelector(".island:hover"));
    const low = hiddenRef.current || (modeRef.current === "collapsed" && !cursorOnIsland);
    if (lastLowRef.current === low) return;
    lastLowRef.current = low;
    void setIslandWebviewMemoryLow(low).catch((error) => {
      console.error("Failed to set island memory pressure", error);
    });
  });

  useEffect(() => {
    modeRef.current = mode;
    sync.current();
  }, [mode]);

  useEffect(() => {
    const update = () => {
      hiddenRef.current = document.hidden;
      sync.current();
    };
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    let didCancel = false;
    let unlisten: (() => void) | null = null;
    void listenIslandHover((inside) => {
      hoveredRef.current = inside;
      sync.current();
    })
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
}
