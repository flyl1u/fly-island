import { useEffect, useState } from "react";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { useTranslation } from "../../i18n";
import "./AgentReplyMarkerSettings.css";
import { getReplyMarkerState, setReplyMarker, type ReplyMarkerState } from "./api";

/**
 * Settings → AI Agent: the optional reply status marker. Its state is whether the island's rules
 * file is there, read from disk rather than kept as a setting, so deleting it by hand shows here too.
 * The exact text it writes can be read before switching it on.
 */
export function AgentReplyMarkerSettings({ indexing = false }: { indexing?: boolean }) {
  const text = useTranslation().settings.agent.replyMarker;
  const [state, setState] = useState<ReplyMarkerState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getReplyMarkerState()
      .then((next) => {
        if (!cancelled) setState(next);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(String(reason));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = (enabled: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setReplyMarker(enabled)
      .then(setState)
      .catch((reason: unknown) => setError(String(reason)))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <div data-settings-row="reply-marker" data-settings-search-labels={JSON.stringify([text.title])}>
        <SettingsToggleRow title={text.toggle} checked={state?.installed ?? false} onChange={toggle}
          description={state?.installed && state.outdated || error ? <>
            {state?.installed && state.outdated ? text.outdated : null}
            {error ? <span role="alert">{error}</span> : null}
          </> : undefined} />
      </div>
      {(state || indexing) ? (
        <details className="agent-reply-marker__preview" data-settings-search-title={text.preview} data-settings-row="reply-preview">
          <summary>{text.preview}</summary>
          <p className="agent-reply-marker__hint">{text.hint(state?.path ?? "~/.claude/rules/fly-island-reply-marker.md")}</p>
          <pre>{state?.content}</pre>
        </details>
      ) : null}
    </>
  );
}
