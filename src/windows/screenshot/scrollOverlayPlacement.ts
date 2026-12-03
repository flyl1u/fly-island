import type { ScreenRect } from "../../features/screenshot/api";
import { clampToViewport, placeToolbar } from "./toolbarPlacement";

const CARD_WIDTH = 140;
const CARD_GAP = 12;
const BAR_WIDTH = 152;
const BAR_HEIGHT = 48;
const GAP = 6;
const HINT_CLEARANCE = 22;

export function scrollOverlayPlacement(rect: ScreenRect, viewport: { width: number; height: number }, workArea: ScreenRect | null) {
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const previewLeft = right + CARD_GAP + CARD_WIDTH <= viewport.width ? right + CARD_GAP
    : rect.x >= CARD_GAP + CARD_WIDTH ? rect.x - CARD_GAP - CARD_WIDTH : null;
  const preview = previewLeft !== null && bottom > CARD_GAP
    ? { left: previewLeft, bottom: viewport.height - bottom, width: CARD_WIDTH, maxHeight: bottom - CARD_GAP } : null;

  const standard = placeToolbar(rect, "drag", { width: BAR_WIDTH, height: BAR_HEIGHT }, viewport, workArea);
  const outside = (top: number) => top >= bottom || top + BAR_HEIGHT <= rect.y;
  const sides = [right + GAP, rect.x - GAP - BAR_HEIGHT, viewport.width - BAR_HEIGHT, 0];
  const validSides = sides.filter((left) => left >= 0 && left + BAR_HEIGHT <= viewport.width
    && (left >= right + GAP || left + BAR_HEIGHT <= rect.x - GAP));
  const clearsPreview = (left: number) => !preview || left >= preview.left + preview.width || left + BAR_HEIGHT <= preview.left;
  const verticalLeft = validSides.find(clearsPreview) ?? validSides[0];
  const vertical = verticalLeft !== undefined && viewport.height >= BAR_WIDTH
    ? { left: verticalLeft, top: clampToViewport(bottom - BAR_WIDTH, BAR_WIDTH, viewport.height), vertical: true } : null;
  const fallback = placeToolbar(rect, "drag", { width: BAR_WIDTH, height: BAR_HEIGHT }, viewport, null);
  const horizontal = outside(standard.top) ? standard : outside(fallback.top) ? fallback : null;
  const toolbar = horizontal ? { left: horizontal.left, top: horizontal.top, vertical: false } : vertical;
  const bottomHintWidth = toolbar && !toolbar.vertical && toolbar.top >= bottom && toolbar.top < bottom + HINT_CLEARANCE
    ? toolbar.left - rect.x - GAP : viewport.width - rect.x;
  const hint = rect.y >= HINT_CLEARANCE
    ? { left: rect.x, top: rect.y - HINT_CLEARANCE, maxWidth: viewport.width - rect.x }
    : bottom + HINT_CLEARANCE <= viewport.height && bottomHintWidth > 0
      ? { left: rect.x, top: bottom + 4, maxWidth: bottomHintWidth } : null;
  const showPreview = preview && (!toolbar?.vertical || clearsPreview(toolbar.left));
  return { toolbar, hint, preview: showPreview ? preview : null };
}
