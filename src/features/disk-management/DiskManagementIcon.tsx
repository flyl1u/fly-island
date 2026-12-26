import { forwardRef } from "react";
import type { LucideProps } from "lucide-react";

/**
 * Local + external, stacked: the fixed internal drive (lucide's hard-drive shape)
 * sits in front, with a removable USB stick peeking out behind it. Two different
 * silhouettes read as "both kinds of storage" even at 16 px, where two identical
 * drive cases just look like one duplicated rectangle.
 *
 * Takes lucide's props so the island header and the settings sidebar share one mark.
 */
export const DiskManagementIcon = forwardRef<SVGSVGElement, LucideProps>(function DiskManagementIcon(
  { size = 24, strokeWidth = 1.5, absoluteStrokeWidth, className, ...rest },
  ref,
) {
  // lucide's absoluteStrokeWidth: keep the stroke at the given pixel width whatever the size.
  const stroke = Number(absoluteStrokeWidth ? Number(strokeWidth) * 24 / Number(size) : strokeWidth);
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" className={className}
      aria-hidden="true" ref={ref} {...rest}>
      {/* Behind: external storage as a USB stick — the metal connector is the tell. */}
      <g opacity="0.65" transform="translate(8.6 0.2) scale(0.82)" strokeWidth={stroke / 0.82}>
        <path d="M9.9 2.7h4.2v4.2H9.9z" fill="currentColor" fillOpacity="0.32" />
        <path d="M7.7 6.9h8.6v11.4a2.4 2.4 0 0 1-2.4 2.4h-3.8a2.4 2.4 0 0 1-2.4-2.4V6.9Z"
          fill="currentColor" fillOpacity="0.1" />
        <path d="M11 4v1.3M13 4v1.3" opacity="0.7" />
        <path d="M12 16.6h.01" strokeWidth={2.4} opacity="0.8" />
      </g>
      {/* In front: the fixed local drive, with its seam and two status lights. */}
      <g transform="translate(0.2 4.6) scale(0.76)" strokeWidth={stroke / 0.76}>
        <path d="M2.212 11.577a2 2 0 0 0-.212.896V18a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5.527a2 2 0 0 0-.212-.896L18.55 5.11A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"
          fill="currentColor" fillOpacity="0.16" />
        <path d="M21.946 12.013H2.054" opacity="0.6" />
        <path d="M6 16h.01M10 16h.01" strokeWidth={2.2} opacity="0.85" />
      </g>
    </svg>
  );
});
