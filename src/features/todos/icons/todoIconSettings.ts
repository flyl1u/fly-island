export const BUILT_IN_TODO_ICONS = ["G", "H", "I", "B", "F", "N"] as const;
export type BuiltInTodoIcon = (typeof BUILT_IN_TODO_ICONS)[number];
export type TodoIconSettings = { style: BuiltInTodoIcon | "custom"; svg: string };
export type TodoIconDisplay = { settings: TodoIconSettings; count: number };
/** What is saved: the selection plus every uploaded SVG. */
export type TodoIconLibrary = TodoIconSettings & { svgs: string[] };

export const DEFAULT_TODO_ICON = "G";
export const MAX_TODO_SVG_BYTES = 24 * 1024;
/** Keeps the uploaded sources well inside the localStorage quota (12 × 24 KiB). */
export const MAX_CUSTOM_TODO_ICONS = 12;

function sizedSvg(value: unknown) {
  return typeof value === "string" && value && value.length <= MAX_TODO_SVG_BYTES
    && new TextEncoder().encode(value).byteLength <= MAX_TODO_SVG_BYTES ? value : "";
}

export function normalizeTodoIcon(value: unknown): TodoIconLibrary {
  if (!value || typeof value !== "object") return { style: DEFAULT_TODO_ICON, svg: "", svgs: [] };
  const { style, svg, svgs } = value as { style?: unknown; svg?: unknown; svgs?: unknown };
  const source = sizedSvg(svg);
  // Settings saved before the library existed only hold `svg`; it becomes the first entry.
  const library = [...new Set([source, ...(Array.isArray(svgs) ? svgs.map(sizedSvg) : [])].filter(Boolean))]
    .slice(0, MAX_CUSTOM_TODO_ICONS);
  const selected = library.includes(source) ? source : "";
  const builtIn = BUILT_IN_TODO_ICONS.find((icon) => icon === style);
  return { style: style === "custom" && selected ? "custom" : builtIn ?? DEFAULT_TODO_ICON, svg: selected, svgs: library };
}

export function formatTodoIconCount(count: number) {
  return count === 0 ? "✓" : count > 99 ? "99+" : String(count);
}
