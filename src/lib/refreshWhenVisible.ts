/** Reload a snapshot on return, since its change events may have arrived while JS was suspended. */
export function refreshWhenVisible(refresh: () => void) {
  const onChange = () => {
    if (!document.hidden) refresh();
  };
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}
