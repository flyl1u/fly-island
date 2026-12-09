import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Minus, Plus } from "lucide-react";
import { useTranslation } from "../i18n";
import { parseStepperInput, stepStepperValue } from "../utils/numberStepper";
import { getCollapsedTextUnits } from "../utils/text";
import "./NumberStepper.css";

type NumberStepperProps = {
  id?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  variant?: "settings" | "island";
  autoFocus?: boolean;
  disabled?: boolean;
  formatValue?: (value: number) => string;
  onChange: (value: number) => void;
  onValuePreview?: (value: number) => void;
};

export function NumberStepper({ id, ariaLabel, ariaLabelledBy, value, min, max, step = 1,
  variant = "settings", autoFocus, disabled = false, formatValue, onChange, onValuePreview }: NumberStepperProps) {
  const t = useTranslation();
  const widthFor = (number: number) => {
    const text = formatValue?.(number) ?? String(number);
    return Math.max(text.length, getCollapsedTextUnits(text) / 0.55);
  };
  const precision = String(step).split(".")[1]?.length ?? 0;
  const [draft, setDraft] = useState<string | null>(null);
  const repeat = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const latest = useRef({ value, min, max, step, onChange, draft });
  useEffect(() => { latest.current = { value, min, max, step, onChange, draft }; }, [value, min, max, step, onChange, draft]);
  const stop = () => {
    held.current = false;
    clearTimeout(repeat.current);
  };
  useEffect(() => {
    window.addEventListener("blur", stop);
    return () => { stop(); window.removeEventListener("blur", stop); };
  }, []);

  const change = (direction: number) => {
    const state = latest.current;
    const base = parseStepperInput(state.draft ?? String(state.value), state.value, state.min, state.max, precision);
    const next = stepStepperValue(base, direction, state.step, state.min, state.max);
    setDraft(null);
    // Keep rapid pointer repeats correct even before the parent has rendered.
    latest.current = { ...state, value: next, draft: null };
    if (next !== state.value) state.onChange(next);
    if (next === state.min || next === state.max) stop();
  };
  const commit = () => {
    const state = latest.current;
    const next = parseStepperInput(state.draft ?? String(state.value), state.value, state.min, state.max, precision);
    latest.current = { ...state, value: next, draft: null };
    setDraft(null);
    if (next !== state.value) state.onChange(next);
    else if (state.draft !== null) onValuePreview?.(state.value);
  };
  const start = (event: PointerEvent<HTMLButtonElement>, direction: number) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    held.current = true;
    change(direction);
    const tick = () => {
      if (!held.current) return;
      change(direction);
      if (held.current) repeat.current = setTimeout(tick, 80);
    };
    if (held.current) repeat.current = setTimeout(tick, 400);
  };
  const button = (direction: number) => (
    <button type="button" className="number-stepper__button"
      aria-label={direction < 0 ? t.common.decrease : t.common.increase}
      disabled={disabled || (direction < 0 ? value <= min : value >= max)}
      onPointerDown={(event) => start(event, direction)}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop} onPointerLeave={stop}
      onPointerMove={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right
          || event.clientY < bounds.top || event.clientY > bounds.bottom) stop();
      }}
      onBlur={stop}
      onClick={(event) => { if (event.detail === 0) change(direction); }}>
      {direction < 0 ? <Minus size={14} strokeWidth={2} /> : <Plus size={14} strokeWidth={2} />}
    </button>
  );

  return (
    <div className={`number-stepper number-stepper--${variant}`} role="group"
      aria-label={ariaLabel} aria-labelledby={ariaLabelledBy}
      style={{ "--number-stepper-width": `${Math.max(widthFor(max), widthFor(min)) + 0.5}ch` } as CSSProperties}>
      {button(-1)}
      <input id={id} className="number-stepper__input" type="text" inputMode={precision ? "decimal" : "numeric"} role="spinbutton"
        aria-label={ariaLabel} aria-labelledby={ariaLabelledBy} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
        aria-valuetext={formatValue?.(value)}
        autoFocus={autoFocus} disabled={disabled} value={draft ?? (formatValue?.(value) ?? String(value))}
        onChange={(event) => {
          const pattern = precision ? /^\d*(?:\.\d*)?$/ : /^\d*$/;
          const entry = event.currentTarget.value;
          if (!pattern.test(entry)) return;
          setDraft(entry);
          onValuePreview?.(parseStepperInput(entry, value, min, max, precision));
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault(); event.stopPropagation(); setDraft(null); onValuePreview?.(value);
          }
          else if (event.key === "Enter") { event.preventDefault(); commit(); }
          else if (["ArrowUp", "ArrowDown", "PageUp", "PageDown"].includes(event.key)) {
            event.preventDefault();
            change((event.key === "ArrowUp" || event.key === "PageUp" ? 1 : -1) * (event.key.startsWith("Page") ? 10 : 1));
          }
        }} />
      {button(1)}
    </div>
  );
}
