import { useMemo } from "react";
import { parseTodoSvg, todoSvgImage } from "./customTodoSvg";
import { DEFAULT_TODO_ICON, formatTodoIconCount, type TodoIconSettings } from "./todoIconSettings";

const PAPER = "#f4efe2";
const INK = "#2b2b2b";
const RED = "#c7372d";
const ORANGE = "#d9772b";
const TOP_PAGE = "M4.6 5.2 Q4.3 4.6 5.1 4.5 L19 4.3 Q19.8 4.4 19.7 5.2 L19.9 20.6 Q19.8 21.5 19 21.4 L5.2 21.6 Q4.4 21.5 4.5 20.7 Z";
const RULED_PAGE = "M4.4 3.6 L19.4 3.3 Q20.2 3.4 20.1 4.2 L20.3 20.2 Q20.2 21 19.4 20.9 L4.6 21.1 Q3.8 21 3.9 20.2 L3.7 4.4 Q3.7 3.6 4.4 3.6 Z";
const SIDE_PAGE = "M5.2 3.6 L18.6 3.4 Q19.8 3.5 19.7 4.7 L19.9 19.6 Q19.8 20.8 18.6 20.7 L5.4 20.9 Q4.2 20.8 4.3 19.6 L4.1 4.8 Q4.1 3.6 5.2 3.6 Z";

// Pen strokes keep the lettering consistent offline, including at the island's 22px size.
const GLYPHS: Record<string, string> = {
  "0": "M3.1 0.3 C0.1 0.2 -0.2 6 2 6.3 C4.4 6.5 5.1 0.6 3.1 0.3 Z",
  "1": "M1.1 1.8 Q2.5 1.1 3.4 0.3 L2.4 6.3",
  "2": "M0.9 1.7 C2.8 -1.4 6 0.9 3.4 3.3 Q1.8 4.6 0.7 6.1 Q2.6 5.8 4.2 6",
  "3": "M1 1 Q2.8 -0.1 4.4 0.6 Q3.8 2 2.5 2.8 C5.4 2.9 4.2 7.1 0.7 6",
  "4": "M3 0.5 Q1.9 2.6 0.7 4 L4.5 3.9 M4.1 1.8 L3.2 6.4",
  "5": "M4.5 0.4 L1.9 0.6 L1.3 3 Q4.8 1.5 4.1 4.4 Q3.2 7.1 0.8 6",
  "6": "M4.1 0.4 C1.1 1 0.2 4.8 1.3 6 C2.7 7.3 5.1 4.5 3.8 3.2 Q2.9 2.3 1.1 3.8",
  "7": "M1 0.7 Q2.9 0.4 4.5 0.6 Q2.4 3.8 1.9 6.3",
  "8": "M2.8 3 C0 1.3 2.5 -0.7 4.1 0.6 C5.7 2 1 3.8 0.9 5 C0.7 7 4.5 6.8 4.2 4.8 Q4 3.9 2.8 3 Z",
  "9": "M4 3 Q2.1 4.3 1.3 3 C0.3 1.3 3.6 -1 4.2 1.2 Q4.8 4.1 1.7 6.4",
  "+": "M1 3.1 L4.5 3 M3.1 1.3 L2.6 4.8",
  "✓": "M0.3 3.2 Q1.8 4.1 2.4 5.4 Q3.8 2.2 6.4 0.4",
};

function CountMark({ count, x, y, size, color }: { count: number; x: number; y: number; size: number; color: string }) {
  const value = formatTodoIconCount(count);
  const scale = value.length === 3 ? 0.55 : value.length === 2 ? Math.min(size / 8, 0.8) : size / 8;
  const advance = 5.25;
  const width = count === 0 ? 6.8 : value.length * advance;
  return <g transform={`translate(${x - width * scale / 2} ${y - 3.25 * scale}) scale(${scale})`}
    fill="none" stroke={color} strokeWidth={value.length > 1 ? 1.5 : 1.45} strokeLinecap="round" strokeLinejoin="round">
    {[...value].map((char, index) => <path key={index} d={GLYPHS[char]} transform={`translate(${index * advance} 0)`} />)}
  </g>;
}

function Rules({ rows, left = 7, right = 18 }: { rows: number[]; left?: number; right?: number }) {
  return <path d={rows.map((y) => `M${left} ${y} Q${(left + right) / 2} ${y - 0.25} ${right} ${y + 0.1}`).join(" ")}
    fill="none" stroke="#9cc0e0" strokeWidth="0.65" />;
}

function RedCircle({ x, y }: { x: number; y: number }) {
  return <path transform={`translate(${x} ${y})`} d="M0.4 -4.9 Q5.4 -4.6 5 0.2 Q4.6 4.9 -0.2 4.8 Q-4.8 4.5 -4.7 -0.1 Q-4.4 -4.4 1.2 -4.5"
    fill="none" stroke={RED} strokeWidth="0.9" strokeLinecap="round" />;
}

export function TodoNotebookIcon({ settings, count, size = 22 }: { settings: TodoIconSettings; count: number; size?: number }) {
  const source = settings.style === "custom" ? settings.svg : "";
  const template = useMemo(() => source ? parseTodoSvg(source) : null, [source]);
  const image = useMemo(() => todoSvgImage(template, count), [template, count]);
  if (image) return <img className="todo-notebook-icon" width={size} height={size} src={image} alt="" draggable={false} />;

  const style = settings.style === "custom" ? DEFAULT_TODO_ICON : settings.style;
  const mono = style === "I" || style === "F";
  const border = mono ? "currentColor" : style === "B" || style === "N" ? INK : ORANGE;
  const countColor = mono ? "currentColor" : style === "G" || style === "B" ? RED : INK;
  return <svg className="todo-notebook-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-todo-icon={style}>
    <path d={style === "B" ? RULED_PAGE : style === "F" ? SIDE_PAGE : TOP_PAGE} fill={mono ? "none" : PAPER}
      stroke={border} strokeWidth={mono ? 1.35 : 1.2} strokeLinejoin="round" />
    {style === "B" || style === "F" ? <>
      {style === "B" && <Rules rows={[8, 11.5, 15, 18.5]} left={8.6} right={18.7} />}
      <path d="M7.2 3.6 Q7 12 7.3 21" fill="none" stroke={countColor} strokeWidth="0.95" />
      {style === "F" && <path d="M3 6.5l2.3 -.1 M3 10.5l2.3 -.1 M3 14.5l2.3 -.1 M3 18.2l2.3 -.1"
        stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />}
    </> : <>
      {style === "G" && <Rules rows={[10, 13.5, 17, 19.8]} />}
      {[8, 12, 16].map((x) => <g key={x} transform={`translate(${x} 0)`}>
        <path d="M0 6.4 Q-0.6 2.6 0.4 2.5 Q1.3 2.6 0.9 6.2" fill="none" stroke={mono ? "currentColor" : "#777"}
          strokeWidth="1.1" strokeLinecap="round" />
        {!mono && <circle cx="0.5" cy="6.3" r="0.55" fill="#555" />}
      </g>)}
    </>}
    {style === "N" && <path d="M16.4 4.5 V22.8 L17.5 21.6 L18.6 22.8 V4.4" fill={ORANGE}
      stroke="#a5531a" strokeWidth="0.6" strokeLinejoin="round" />}
    {style === "B" && <RedCircle x={14.3} y={11.8} />}
    {style === "G" && <RedCircle x={12.2} y={14.4} />}
    <CountMark count={count} x={style === "B" ? 14.3 : style === "F" ? 13.6 : style === "N" ? 10.8 : 12.2}
      y={style === "B" ? 11.8 : style === "F" ? 12.3 : 14.4}
      size={style === "H" ? 10.5 : style === "G" || style === "B" ? 7.1 : 9} color={countColor} />
  </svg>;
}
