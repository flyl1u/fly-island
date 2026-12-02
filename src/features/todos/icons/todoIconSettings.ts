export const BUILT_IN_TODO_ICONS = ["G", "H", "I", "B", "F", "N"] as const;
export type BuiltInTodoIcon = (typeof BUILT_IN_TODO_ICONS)[number];
export type TodoIconSettings = { style: BuiltInTodoIcon | "custom"; svg: string };
export type TodoIconDisplay = { settings: TodoIconSettings; count: number };

export const DEFAULT_TODO_ICON = "G";
export const MAX_TODO_SVG_BYTES = 24 * 1024;

export function normalizeTodoIcon(value: unknown): TodoIconSettings {
  if (!value || typeof value !== "object") return { style: DEFAULT_TODO_ICON, svg: "" };
  const { style, svg } = value as { style?: unknown; svg?: unknown };
  const source = typeof svg === "string" && svg.length <= MAX_TODO_SVG_BYTES
    && new TextEncoder().encode(svg).byteLength <= MAX_TODO_SVG_BYTES ? svg : "";
  const builtIn = BUILT_IN_TODO_ICONS.find((icon) => icon === style);
  return { style: style === "custom" && source ? "custom" : builtIn ?? DEFAULT_TODO_ICON, svg: source };
}

export function formatTodoIconCount(count: number) {
  return count === 0 ? "✓" : count > 99 ? "99+" : String(count);
}
