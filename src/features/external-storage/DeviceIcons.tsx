/** Volume pictograms. Drawn here rather than taken from an icon set so the SD
 * card, the USB stick and the hard disk stay recognisable at 13–20 px: a soft
 * fill carries the silhouette, the stroke carries the details. */
import { forwardRef } from "react";
import type { LucideProps } from "lucide-react";
import type { ExternalDeviceKind } from "./types";

type GlyphProps = { size: number };

/** The box every glyph draws in: lucide's 24 grid, so the marks line up with its icons. */
const frame = (size: number | string, strokeWidth: number | string, className?: string) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  className,
  "aria-hidden": true,
});

/** A memory card: clipped corner and the row of gold contacts. */
export function SdCardIcon({ size }: GlyphProps) {
  return (
    <svg {...frame(size, 1.5)}>
      <path d="M7.2 3h6.3l4 4v11.5a2.4 2.4 0 0 1-2.4 2.4H7.2a2.4 2.4 0 0 1-2.4-2.4V5.4A2.4 2.4 0 0 1 7.2 3Z"
        fill="currentColor" fillOpacity="0.14" />
      <path d="M13.5 3.1v3.4c0 .6.4 1 1 1h3" opacity="0.65" />
      <path d="M7.7 9.1v2.8M9.9 9.1v2.8M12.1 9.1v2.8" strokeWidth="2.1" opacity="0.5" />
    </svg>
  );
}

/** A USB stick: metal connector on top, rounded body and an activity light. */
export function UsbStickIcon({ size }: GlyphProps) {
  return (
    <svg {...frame(size, 1.5)}>
      <path d="M9.9 2.7h4.2v4.2H9.9z" fill="currentColor" fillOpacity="0.32" />
      <path d="M7.7 6.9h8.6v11.4a2.4 2.4 0 0 1-2.4 2.4h-3.8a2.4 2.4 0 0 1-2.4-2.4V6.9Z"
        fill="currentColor" fillOpacity="0.14" />
      <path d="M11 4v1.3M13 4v1.3" opacity="0.6" />
      <path d="M12 16.6h.01" strokeWidth="2.2" opacity="0.7" />
    </svg>
  );
}

/**
 * A portable hard disk: case, seam and status light. Takes lucide's props so the same mark can
 * stand in for a line icon — the settings sidebar draws the plugin's page with `pluginLineIcon`,
 * where a bare glyph would otherwise fall back to the generic puzzle.
 */
export const HardDiskIcon = forwardRef<SVGSVGElement, LucideProps>(function HardDiskIcon(
  { size = 24, strokeWidth = 1.5, absoluteStrokeWidth, className, ...rest },
  ref,
) {
  // lucide's absoluteStrokeWidth: keep the stroke at the given pixel width whatever the size.
  const stroke = absoluteStrokeWidth ? Number(strokeWidth) * 24 / Number(size) : strokeWidth;
  return (
    <svg {...frame(size, stroke, className)} ref={ref} {...rest}>
      <rect x="2.7" y="5.6" width="18.6" height="12.8" rx="2.5"
        fill="currentColor" fillOpacity="0.14" />
      <path d="M3 13.2h18" opacity="0.55" />
      <path d="M17.3 16.4h.01" strokeWidth="2.2" opacity="0.7" />
    </svg>
  );
});

/** The pictogram for a volume: USB stick, memory card or hard drive. */
export function DeviceKindIcon({ kind, size }: { kind: ExternalDeviceKind; size: number }) {
  if (kind === "card") return <SdCardIcon size={size} />;
  if (kind === "flash") return <UsbStickIcon size={size} />;
  return <HardDiskIcon size={size} />;
}
