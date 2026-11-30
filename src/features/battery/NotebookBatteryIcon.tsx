import { forwardRef } from "react";
import type { LucideProps } from "lucide-react";

/**
 * The notebook battery in the app's line-icon language: the same silhouette as the market tile
 * (an open laptop with a battery badge at the bottom-right corner), drawn on lucide's 24 grid so
 * the settings sidebar and the island's page button show the same mark as the plugin card.
 */
export const NotebookBatteryIcon = forwardRef<SVGSVGElement, LucideProps>(function NotebookBatteryIcon(
  { size = 24, strokeWidth = 2, absoluteStrokeWidth, ...rest },
  ref,
) {
  // lucide's absoluteStrokeWidth: keep the stroke at the given pixel width whatever the size.
  const stroke = absoluteStrokeWidth ? Number(strokeWidth) * 24 / Number(size) : strokeWidth;
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {/* Open laptop on the upper-left, cut cleanly around the battery badge. */}
      <path d="M8.2 15.5H4a1.5 1.5 0 0 1-1.5-1.5V5.5A1.5 1.5 0 0 1 4 4h14.5A1.5 1.5 0 0 1 20 5.5v4.2" />
      <path d="M1.5 19H8" />
      {/* Prominent battery badge at the bottom-right corner. */}
      <rect x="11" y="13.5" width="8.5" height="5.5" rx="1.3" />
      <path d="M22 15.2v2.1" />
    </svg>
  );
});
