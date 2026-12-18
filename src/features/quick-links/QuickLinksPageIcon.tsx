import { forwardRef } from "react";
import { Link2, type LucideProps } from "lucide-react";

/**
 * The island's page button uses the same monochrome link mark as the settings sidebar, following
 * the line-icon language of the other page buttons instead of the full-colour market tile.
 */
export const QuickLinksPageDotIcon = forwardRef<SVGSVGElement, LucideProps>(function QuickLinksPageDotIcon(props, ref) {
  return <Link2 {...props} ref={ref} />;
});
