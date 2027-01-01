import type { ArrowHeads } from "../../features/screenshot/arrowGeometry";
import { COLORS, type Dash, type NumberStyle, type Tool } from "../../features/screenshot/annotations";
import { isBlur, type BlurEffect, type BlurMode } from "../../features/screenshot/blurGeometry";
import { useTranslation } from "../../i18n";
import { ToolbarIcon } from "./toolbarIcons";
import type { EditorState } from "./useScreenshotEditor";

const DASHES: { id: Dash; label: "dashSolid" | "dashDashed" | "dashDotted" }[] = [
  { id: "solid", label: "dashSolid" }, { id: "dashed", label: "dashDashed" }, { id: "dotted", label: "dashDotted" },
];

const FORMATS = [
  { key: "bold", label: "B", title: "formatBold" }, { key: "italic", label: "I", title: "formatItalic" },
  { key: "underline", label: "U", title: "formatUnderline" }, { key: "strike", label: "S", title: "formatStrike" },
] as const;

const NUMBER_STYLES: { id: NumberStyle; sample: string; title: string }[] = [
  { id: "arabic", sample: "1", title: "1 2 3" }, { id: "alpha", sample: "a", title: "a b c" },
  { id: "roman", sample: "i", title: "i ii iii" },
];

function propertyClass(active: boolean) {
  return `screenshot-chip${active ? " screenshot-chip-active" : ""}`;
}

function SizeSteps({ label, title, current, steps, onChange, showLabel = false }: {
  label: string; title?: string; current: number; steps: number[]; onChange: (value: number) => void; showLabel?: boolean;
}) {
  const closest = steps.reduce((best, step) => Math.abs(step - current) < Math.abs(best - current) ? step : best);
  return <div className="screenshot-property-group" role="group" aria-label={label} title={title}>
    {showLabel && <span className="screenshot-size-label" aria-hidden="true">{label}</span>}
    {steps.map((step, index) => (
      <button key={step} type="button" className={propertyClass(step === closest)}
        aria-pressed={step === closest} aria-label={`${label} ${step}`} onClick={() => onChange(step)}>
        <span className="screenshot-size-dot" style={{ width: 4 + index * 3, height: 4 + index * 3 }} />
      </button>
    ))}
  </div>;
}

export function ScreenshotToolbarProperties({ editor, fonts, tool, onPickCoverColor }: {
  editor: EditorState; fonts: string[]; tool: Exclude<Tool, "move">; onPickCoverColor?: () => void;
}) {
  const { screenshot: t } = useTranslation();
  const selected = editor.selectedItem;
  const textStyle = editor.editing ?? editor.selectedText;
  const dash = selected && "dash" in selected ? selected.dash ?? "solid" : editor.dash;
  const width = selected && "width" in selected ? selected.width : editor.strokeWidth;
  const filled = selected?.kind === "rect" || selected?.kind === "ellipse" ? !!selected.filled : editor.filled;
  const color = editor.editing?.color ?? (selected && "color" in selected ? selected.color : editor.color);
  const numberSize = selected?.kind === "number" ? selected.size : editor.numberSize;
  const numberStyle = selected?.kind === "number" ? selected.style : editor.numberStyle;
  const selectedBlur = selected && isBlur(selected) ? selected : null;
  const blurEffect = selectedBlur?.kind ?? editor.blur.effect;
  const blurMode = selectedBlur ? ("points" in selectedBlur ? "brush" : "rectangle") : editor.blur.mode;
  const blurSize = selectedBlur?.size ?? editor.blur.sizes[blurEffect];
  const brushWidth = selectedBlur && "brushWidth" in selectedBlur ? selectedBlur.brushWidth : editor.blur.brushWidth;
  const arrowHeads = selected?.kind === "arrow" ? selected.heads ?? "single" : editor.arrowHeads;
  const strokeable = tool === "shape" || tool === "arrow" || tool === "pen" || tool === "line" || tool === "polyline";
  const font = textStyle?.font ?? editor.textFont;

  const chooseBlurEffect = (effect: BlurEffect) => {
    editor.setBlur((value) => ({ ...value, effect }));
    if (selectedBlur && selectedBlur.kind !== effect) {
      editor.patchSelected({ blurEffect: effect, size: editor.blur.sizes[effect], ...(effect === "solid" ? { solidColor: editor.blur.solidColor } : {}) });
    }
  };
  const chooseBlurMode = (mode: BlurMode) => {
    editor.setBlur((value) => ({ ...value, mode, effect: blurEffect }));
    if (selectedBlur && mode !== blurMode) {
      editor.setSelected(null);
      editor.setTool("blur");
    }
  };
  const patchFormat = (key: keyof EditorState["textFormat"]) => {
    if (editor.editing) editor.setEditing({ ...editor.editing, [key]: !editor.editing[key] });
    else if (editor.selectedText) editor.patchText({ [key]: !editor.selectedText[key] });
    else editor.setTextFormat({ ...editor.textFormat, [key]: !editor.textFormat[key] });
  };

  const pickColor = (value: string) => {
    if (editor.editing) editor.setEditing({ ...editor.editing, color: value });
    else if (editor.selectedText) editor.patchText({ color: value });
    else if (editor.selected !== null) {
      editor.setItems((list) => list.map((item, index) => (index === editor.selected && "color" in item ? { ...item, color: value } : item)));
    } else editor.setColor(value);
  };

  return <div className="screenshot-properties screenshot-surface">
    <div className="screenshot-properties-controls">
      {strokeable ? <>
        <SizeSteps current={width} steps={[1, 3, 8]} label={t.lineWidthLabel} title={t.lineWidth(width)}
          onChange={(value) => { editor.setStrokeWidth(value); editor.patchSelected({ width: value }); }} />
        <div className="screenshot-property-group">
          {DASHES.map((item) => <button key={item.id} type="button" className={propertyClass(dash === item.id)}
            aria-pressed={dash === item.id} aria-label={t[item.label]}
            onClick={() => { editor.setDash(item.id); editor.patchSelected({ dash: item.id }); }}>
            <span className={`screenshot-dash-line screenshot-dash-${item.id}`} />
          </button>)}
        </div>
      </> : null}

      {tool === "shape" ? <div className="screenshot-property-group">
        <label className="screenshot-option-label">
          <input type="checkbox" checked={filled} aria-label={t.fillShape}
            onChange={(event) => { editor.setFilled(event.target.checked); editor.patchSelected({ filled: event.target.checked }); }} />
          {t.fillShape}
        </label>
      </div> : null}

      {tool === "arrow" ? <div className="screenshot-property-group">
        <select className="screenshot-select screenshot-select-arrow" value={arrowHeads} aria-label={t.arrowStyle} title={t.arrowStyle}
          onChange={(event) => { const value = event.target.value as ArrowHeads; editor.setArrowHeads(value); editor.patchSelected({ arrowHeads: value }); }}>
          <option value="single">{t.arrowSingle}</option><option value="double">{t.arrowDouble}</option><option value="none">{t.arrowNone}</option>
        </select>
      </div> : null}

      {tool === "number" ? <>
        <SizeSteps current={numberSize} steps={[16, 28, 48]} label={t.numberSizeLabel}
          onChange={(value) => { editor.setNumberSize(value); editor.patchSelected({ size: value }); }} />
        <div className="screenshot-property-group">
          {NUMBER_STYLES.map((style) => <button key={style.id} type="button" className={propertyClass(numberStyle === style.id)}
            aria-pressed={numberStyle === style.id} aria-label={style.title} onClick={() => {
              editor.setNumberStyle(style.id);
              editor.patchSelected({ numberStyle: style.id });
            }}>{style.sample}</button>)}
          {selected?.kind === "number" ? <button type="button" className="screenshot-chip screenshot-chip-label"
            aria-label={t.numberLabel} onClick={() => editor.setEditingNote(editor.selected)}>{t.numberLabel}</button> : null}
        </div>
      </> : null}

      {tool === "blur" ? <>
        <div className="screenshot-property-group">
          {(["mosaic", "gaussian", "solid"] as const).map((effect) => (
            <button key={effect} type="button" className={`${propertyClass(effect === blurEffect)} screenshot-chip-label`}
              aria-pressed={effect === blurEffect} onClick={() => chooseBlurEffect(effect)}>
              {effect === "mosaic" ? t.toolMosaic : effect === "gaussian" ? t.gaussianBlur : t.solidCover}
            </button>
          ))}
        </div>
        <div className="screenshot-property-group">
          {(["rectangle", "brush"] as const).map((mode) => (
            <button key={mode} type="button" className={propertyClass(mode === blurMode)} aria-pressed={mode === blurMode}
              aria-label={mode === "rectangle" ? t.blurRectangle : t.blurBrush}
              title={mode === "rectangle" ? t.blurRectangle : t.blurBrush} onClick={() => chooseBlurMode(mode)}>
              <ToolbarIcon name={mode === "rectangle" ? "rect" : "pen"} />
            </button>
          ))}
        </div>
        {blurEffect === "solid" ? (
          <div className="screenshot-property-group screenshot-colors" aria-label={t.solidColorLabel}>
            {["#FFFFFF", "#000000", "#FF5E5B", "#FFD93D", "#4D96FF"].map((value) => (
              <button key={value} type="button" aria-label={`${t.solidColorLabel} ${value}`}
                aria-pressed={(selectedBlur?.color ?? editor.blur.solidColor) === value}
                className={`screenshot-color${(selectedBlur?.color ?? editor.blur.solidColor) === value ? " screenshot-color-active" : ""}`}
                style={{ background: value }} onClick={() => {
                  editor.setBlur((v) => ({ ...v, solidColor: value })); editor.patchSelected({ solidColor: value });
                }} />
            ))}
            <input type="color" className="screenshot-color-input" value={selectedBlur?.color ?? editor.blur.solidColor}
              aria-label={t.solidColorLabel} onChange={(event) => {
                const value = event.target.value.toUpperCase();
                editor.setBlur((v) => ({ ...v, solidColor: value })); editor.patchSelected({ solidColor: value });
              }} />
            {onPickCoverColor ? <button type="button" className="screenshot-chip screenshot-chip-label"
              onClick={onPickCoverColor}>{t.pickCoverColor}</button> : null}
          </div>
        ) : <>
          <SizeSteps current={blurSize} steps={[4, 12, 24]} label={blurEffect === "mosaic" ? t.grainLabel : t.blurStrength}
            showLabel onChange={(size) => {
              editor.setBlur((value) => ({ ...value, sizes: { ...value.sizes, [blurEffect]: size } }));
              editor.patchSelected({ size });
            }} />
          {blurMode === "brush" ? <SizeSteps current={brushWidth} steps={[16, 32, 56]} label={t.brushSize} showLabel
            onChange={(brushWidth) => { editor.setBlur((value) => ({ ...value, brushWidth })); editor.patchSelected({ brushWidth }); }} /> : null}
        </>}
      </> : null}

      {tool === "text" ? <>
        <div className="screenshot-property-group screenshot-font-controls">
          <select className="screenshot-select screenshot-select-font" aria-label={t.fontFamilyLabel} title={font} value={font} onChange={(event) => {
            const value = event.target.value;
            if (editor.editing) editor.setEditing({ ...editor.editing, font: value });
            else if (editor.selectedText) editor.patchText({ font: value });
            else editor.setTextFont(value);
            if (editor.editing) editor.restoreTextSelection();
          }}>
            {fonts.includes(font) ? null : <option value={font}>{font}</option>}
            {fonts.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
          <input className="screenshot-number" type="number" min={8} max={160} value={textStyle?.size ?? editor.textSize}
            aria-label={t.fontSizeLabel} onKeyDown={(event) => {
              if (event.key === "Enter" && editor.editing) { event.preventDefault(); editor.restoreTextSelection(); }
            }} onChange={(event) => {
              const value = Math.max(8, Math.min(160, Number(event.target.value)));
              if (editor.editing) editor.setEditing({ ...editor.editing, size: value });
              else if (editor.selectedText) editor.patchText({ size: value });
              else editor.setTextSize(value);
            }} />
        </div>
        <div className="screenshot-property-group">
          {FORMATS.map((format) => {
            const active = !!(textStyle ?? editor.textFormat)[format.key];
            return <button key={format.key} type="button" className={propertyClass(active)}
              aria-pressed={active} aria-label={t[format.title]} onClick={() => patchFormat(format.key)}>
              <span data-format={format.key}>{format.label}</span>
            </button>;
          })}
        </div>
      </> : null}

      {tool !== "blur" ? <div className="screenshot-property-group screenshot-colors">
        {COLORS.map((value) => <button key={value} type="button" aria-label={value} aria-pressed={color === value}
          className={`screenshot-color${color === value ? " screenshot-color-active" : ""}`}
          style={{ background: value }} onClick={() => pickColor(value)} />)}
      </div> : null}
    </div>
  </div>;
}
