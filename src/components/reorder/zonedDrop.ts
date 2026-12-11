export type ReorderAxis = "x" | "y" | "grid";
export type ReorderZones<T extends string> = {
  axes: Readonly<Record<string, ReorderAxis>>;
  onDrop: (id: T, zone: string, before: T | null) => void;
};

const contains = (rect: DOMRect, x: number, y: number) =>
  x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

export function zoneItems(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>("[data-reorder-id]")]
    .filter((item) => item.closest("[data-reorder-zone]") === container);
}

export function findReorderZone<T extends string>(root: HTMLElement, axes: ReorderZones<T>["axes"], x: number, y: number) {
  const container = [...root.querySelectorAll<HTMLElement>("[data-reorder-zone]")].find((element) =>
    !element.closest("[inert]") && contains(element.getBoundingClientRect(), x, y));
  // The little drawer button is a drop-only target, even while its grid is closed.
  const drop = [...root.querySelectorAll<HTMLElement>("[data-reorder-drop]")].find((element) =>
    (!container || container.contains(element)) && contains(element.getBoundingClientRect(), x, y));
  if (drop?.dataset.reorderDrop && axes[drop.dataset.reorderDrop]) {
    return { zone: drop.dataset.reorderDrop, container: null, before: null as T | null };
  }
  const zone = container?.dataset.reorderZone;
  if (!container || !zone || !axes[zone]) return null;
  const axis = axes[zone];
  const before = zoneItems(container).find((element) => {
    const rect = element.getBoundingClientRect();
    if (axis === "x") return x < (rect.left + rect.right) / 2;
    if (axis === "y") return y < (rect.top + rect.bottom) / 2;
    return y < rect.top || (y <= rect.bottom && x < (rect.left + rect.right) / 2);
  });
  return { zone, container, before: (before?.dataset.reorderId as T | undefined) ?? null };
}
