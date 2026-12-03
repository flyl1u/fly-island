import { useRef, useState, type ChangeEvent } from "react";
import { X } from "lucide-react";
import { SettingsRow } from "../../../components/settings/SettingsRow";
import { SettingsLinkButton } from "../../../components/settings/SettingsLinkButton";
import { SettingsDialog } from "../../../components/settings/SettingsDialog";
import { useTranslation } from "../../../i18n";
import { TodoNotebookIcon } from "./TodoNotebookIcon";
import { parseTodoSvg } from "./customTodoSvg";
import { BUILT_IN_TODO_ICONS, DEFAULT_TODO_ICON, MAX_CUSTOM_TODO_ICONS, MAX_TODO_SVG_BYTES, type TodoIconLibrary } from "./todoIconSettings";
import { saveTodoIconTemplate } from "../api";
import "./TodoIconSettingsRows.css";

type UploadError = "size" | "invalid" | "full";

export function TodoIconSettingsRows({ value, onChange }: { value: TodoIconLibrary; onChange: (value: TodoIconLibrary) => void }) {
  const { todo, settings: { todo: t } } = useTranslation();
  const fileInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<UploadError | null>(null);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const customs = value.svgs.filter((svg) => parseTodoSvg(svg));
  const customActive = value.style === "custom" && customs.includes(value.svg);

  const deleteCustom = (svg: string) => {
    setDeleting(null);
    setError(null);
    const svgs = value.svgs.filter((item) => item !== svg);
    onChange(value.svg === svg
      ? { style: value.style === "custom" ? DEFAULT_TODO_ICON : value.style, svg: "", svgs }
      : { ...value, svgs });
  };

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
    const files = [...(event.currentTarget.files ?? [])];
    event.currentTarget.value = "";
    if (!files.length) return;
    setError(null);
    setReading(true);
    let svgs = value.svgs;
    let added = "";
    let failure: UploadError | null = null;
    try {
      for (const file of files) {
        if (file.size > MAX_TODO_SVG_BYTES) { failure = "size"; continue; }
        const svg = await file.text().catch(() => "");
        if (!parseTodoSvg(svg)) { failure = "invalid"; continue; }
        if (svgs.includes(svg)) { added = svg; continue; }
        if (svgs.length >= MAX_CUSTOM_TODO_ICONS) { failure = "full"; break; }
        svgs = [svg, ...svgs];
        added = svg;
      }
    } finally {
      setReading(false);
    }
    setError(failure);
    if (added) onChange({ style: "custom", svg: added, svgs });
  };

  const errorText = error === "size" ? t.iconTooLarge : error === "full" ? t.iconLibraryFull(MAX_CUSTOM_TODO_ICONS) : t.iconInvalid;

  return <>
    <SettingsRow title={t.iconTitle}>
      <div className="todo-icon-settings__choices" role="group" aria-label={t.iconTitle}>
        {BUILT_IN_TODO_ICONS.map((style) => (
          <button type="button" className="todo-icon-settings__option" key={style}
            title={t.iconStyles[style]} aria-label={t.iconStyles[style]}
            aria-pressed={value.style === style || (style === DEFAULT_TODO_ICON && value.style === "custom" && !customActive)}
            onClick={() => onChange({ ...value, style })}>
            <TodoNotebookIcon settings={{ style, svg: "" }} count={3} size={28} />
          </button>
        ))}
      </div>
    </SettingsRow>
    <SettingsRow title={t.iconCustom}>
      {customs.length > 0 && <div className="todo-icon-settings__choices todo-icon-settings__custom-list" role="group" aria-label={t.iconCustom}>
        {customs.map((svg, index) => {
          const label = t.iconCustomItem(index + 1);
          return <div className="todo-icon-settings__custom" key={svg}>
            <button type="button" className="todo-icon-settings__option todo-icon-settings__option--custom"
              title={label} aria-label={label}
              aria-pressed={customActive && value.svg === svg} onClick={() => onChange({ ...value, style: "custom", svg })}>
              <TodoNotebookIcon settings={{ style: "custom", svg }} count={3} size={28} />
            </button>
            <button type="button" className="todo-icon-settings__remove" title={t.iconDelete} aria-label={`${t.iconDelete} ${label}`}
              disabled={reading} onClick={() => setDeleting(svg)}>
              <X size={11} strokeWidth={2.5} aria-hidden="true" />
            </button>
          </div>;
        })}
      </div>}
      <div className="todo-icon-settings__actions">
        <input ref={fileInput} type="file" accept=".svg,image/svg+xml" multiple hidden onChange={(event) => { void upload(event); }} />
        <SettingsLinkButton disabled={reading} onClick={() => fileInput.current?.click()}>{t.iconUpload}</SettingsLinkButton>
        <SettingsLinkButton disabled={saving} onClick={() => void saveTemplate()}>{t.iconTemplate}</SettingsLinkButton>
      </div>
      {deleting !== null && <SettingsDialog title={t.iconDeleteTitle} onClose={() => setDeleting(null)} actions={<>
        <SettingsLinkButton onClick={() => setDeleting(null)}>{t.cancel}</SettingsLinkButton>
        <button type="button" className="settings-dialog__primary" onClick={() => deleteCustom(deleting)}>{todo.delete}</button>
      </>}>
        <span className="todo-icon-settings__delete-preview"><TodoNotebookIcon settings={{ style: "custom", svg: deleting }} count={3} size={36} /></span>
      </SettingsDialog>}
      {error && <span className="todo-icon-settings__error" role="alert">{errorText}</span>}
      {saveFailed && <span className="todo-icon-settings__error" role="alert">{t.iconTemplateFailed}</span>}
      {savedPath && <span className="todo-icon-settings__saved" role="status">{t.iconTemplateSaved(savedPath)}</span>}
    </SettingsRow>
  </>;
}
