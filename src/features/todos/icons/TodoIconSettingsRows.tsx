import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { SettingsRow } from "../../../components/settings/SettingsRow";
import { SettingsLinkButton } from "../../../components/settings/SettingsLinkButton";
import { useTranslation } from "../../../i18n";
import { TodoNotebookIcon } from "./TodoNotebookIcon";
import { parseTodoSvg } from "./customTodoSvg";
import { BUILT_IN_TODO_ICONS, MAX_TODO_SVG_BYTES, type TodoIconSettings } from "./todoIconSettings";
import { saveTodoIconTemplate } from "../api";
import "./TodoIconSettingsRows.css";

export function TodoIconSettingsRows({ value, onChange }: { value: TodoIconSettings; onChange: (value: TodoIconSettings) => void }) {
  const t = useTranslation().settings.todo;
  const fileInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<"size" | "invalid" | null>(null);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const validCustom = useMemo(() => Boolean(parseTodoSvg(value.svg)), [value.svg]);

  const saveTemplate = async () => {
    setSaving(true);
    setSaveFailed(false);
    setSavedPath(null);
    try {
      setSavedPath(await saveTodoIconTemplate(t.iconTemplate));
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (file.size > MAX_TODO_SVG_BYTES) { setError("size"); return; }
    setError(null);
    setReading(true);
    try {
      const svg = await file.text();
      if (!parseTodoSvg(svg)) { setError("invalid"); return; }
      onChange({ style: "custom", svg });
    } catch {
      setError("invalid");
    } finally {
      setReading(false);
    }
  };

  return <>
    <SettingsRow title={t.iconTitle}>
      <div className="todo-icon-settings__choices" role="group" aria-label={t.iconTitle}>
        {BUILT_IN_TODO_ICONS.map((style) => (
          <button type="button" className="todo-icon-settings__option" key={style}
            title={t.iconStyles[style]} aria-label={t.iconStyles[style]}
            aria-pressed={value.style === style || (style === "G" && value.style === "custom" && !validCustom)}
            onClick={() => onChange({ ...value, style })}>
            <TodoNotebookIcon settings={{ style, svg: "" }} count={3} size={28} />
          </button>
        ))}
      </div>
    </SettingsRow>
    <SettingsRow title={t.iconCustom} description={t.iconCustomStorage}>
      <div className="todo-icon-settings__actions">
        {validCustom && <button type="button" className="todo-icon-settings__option todo-icon-settings__option--custom"
          aria-pressed={value.style === "custom"} onClick={() => onChange({ ...value, style: "custom" })}>
          <TodoNotebookIcon settings={{ ...value, style: "custom" }} count={3} />
          {t.iconCustom}
        </button>}
        <input ref={fileInput} type="file" accept=".svg,image/svg+xml" hidden onChange={(event) => { void upload(event); }} />
        <SettingsLinkButton disabled={reading} onClick={() => fileInput.current?.click()}>{t.iconUpload}</SettingsLinkButton>
        <SettingsLinkButton disabled={saving} onClick={() => void saveTemplate()}>{t.iconTemplate}</SettingsLinkButton>
      </div>
      {error && <span className="todo-icon-settings__error" role="alert">{error === "size" ? t.iconTooLarge : t.iconInvalid}</span>}
      {saveFailed && <span className="todo-icon-settings__error" role="alert">{t.iconTemplateFailed}</span>}
      {savedPath && <span className="todo-icon-settings__saved" role="status">{t.iconTemplateSaved(savedPath)}</span>}
    </SettingsRow>
  </>;
}
