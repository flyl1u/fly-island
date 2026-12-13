import type { ComponentProps, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { PageButtonContent } from "../../features/appearance/PageButtonContent";
import type { PageButtonStyle } from "../../features/appearance/types";

export type PageAttention = "update" | "messages" | "plugin";
const ATTENTION_CLASS: Record<PageAttention, string> = {
  update: "island-update-dot", messages: "island-message-button__dot", plugin: "island-plugin-button__dot",
};

type Props = Omit<ComponentProps<"button">, "children" | "className" | "type"> & {
  idForPage: string;
  kind: string;
  Icon: LucideIcon;
  label: string;
  styleMode: PageButtonStyle;
  active: boolean;
  dragging?: boolean;
  attention?: PageAttention;
  cell?: boolean;
  fixedLabelWidth?: boolean;
  children?: ReactNode;
};

/** The same page-button hit area, icon, selection, tooltip and badge in the bar and the drawer. */
export function IslandPageButton({ idForPage, kind, Icon, label, styleMode, active, dragging, attention, cell,
  fixedLabelWidth, children, ...buttonProps }: Props) {
  const labeled = styleMode === "iconLabel";
  const showIcon = styleMode !== "capsule";
  return (
    <button type="button" data-tip={label}
      className={[
        "dot-button", `dot-button--${kind}`,
        labeled ? "dot-button--icon dot-button--icon-label" : showIcon ? "dot-button--icon" : "dot-button--capsule",
        active && "dot-button--active", dragging && "dot-button--dragging", cell && "dot-button--drawer-cell",
      ].filter(Boolean).join(" ")}
      aria-label={label}
      data-page-button={labeled ? idForPage : undefined}
      data-page-button-fixed={fixedLabelWidth ? "" : undefined}
      data-page-button-current={labeled && active ? "" : undefined}
      {...buttonProps}
    >
      {showIcon && <PageButtonContent icon={<Icon size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />}
        label={labeled ? label : undefined} />}
      {attention && <span className={ATTENTION_CLASS[attention]} aria-hidden="true" />}
      {children}
    </button>
  );
}
