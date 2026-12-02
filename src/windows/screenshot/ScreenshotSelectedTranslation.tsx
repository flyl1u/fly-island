import { useEffect, useRef, useState, type ReactNode } from "react";
import { translateText } from "../../features/translation";
import { useTranslation } from "../../i18n";
import "./ScreenshotSelectedTranslation.css";

/** One selection and request per result pane; no background translation or global mouse hook. */
export function ScreenshotSelectedTranslation({ children }: { children: ReactNode }) {
  const { screenshot: t, translator: tr } = useTranslation();
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const revision = useRef(0);
  const pending = useRef(false);
  useEffect(() => () => { revision.current++; }, []);
  const run = async () => {
    if (!selected || pending.current) return;
    const ticket = ++revision.current;
    pending.current = true; setBusy(true); setError(""); setResult("");
    try {
      const translated = await translateText(selected, "auto", { provider: "google", baseUrl: null, model: null });
      if (revision.current === ticket) setResult(translated);
    } catch (cause) {
      if (revision.current === ticket) setError(t.translateFailed(String(cause)));
    } finally {
      pending.current = false;
      if (revision.current === ticket) setBusy(false);
    }
  };
  return <div className="screenshot-selected-translation" onSelect={(event) => {
    const input = event.target;
    if (!(input instanceof HTMLTextAreaElement) || pending.current) return;
    const text = input.value.slice(input.selectionStart, input.selectionEnd).trim();
    if (text === selected) return;
    revision.current++; setSelected(text); setResult(""); setError("");
  }}>
    {selected ? <aside className="screenshot-selected-translation-result" aria-label={t.selectedTranslation}>
      <button type="button" disabled={busy} onMouseDown={(event) => event.preventDefault()} onClick={() => void run()}>
        {busy ? tr.loading : t.selectedTranslation}
      </button>
      <p>{selected}</p>
      {result ? <p role="status">{result}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
    </aside> : null}
    {children}
  </div>;
}
