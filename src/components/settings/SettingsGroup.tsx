import type { ReactNode } from "react";
import "./SettingsGroup.css";

/**
 * A group of settings: a bold title above a card of rows divided by hairlines, and
 * an optional grey footnote under the card for what concerns the whole group.
 */
export function SettingsGroup({
  title,
  icon,
  anchor,
  searchAnchor,
  action,
  footer,
  children,
}: {
  title?: string;
  /** Shown before the title, such as a plugin's tile. */
  icon?: ReactNode;
  /** The plugin this group belongs to, so a link can scroll to it. */
  anchor?: string;
  /** Stable settings-search destination when labels may repeat on the page. */
  searchAnchor?: string;
  /** A small control at the right end of the title line, such as a text link. */
  action?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="settings-group" data-plugin-group={anchor} data-settings-anchor={searchAnchor}>
      {title || action ? (
        <div className="settings-group__header">
          {title ? <h2 className="settings-group__title">{icon}{title}</h2> : <span />}
          {action}
        </div>
      ) : null}
      <div className="settings-group__card">{children}</div>
      {footer ? <div className="settings-group__footer">{footer}</div> : null}
    </section>
  );
}
