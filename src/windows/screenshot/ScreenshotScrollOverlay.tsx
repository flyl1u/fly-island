import { useTranslation } from "../../i18n";
import type { ScrollAction } from "../../features/screenshot/scroll/api";
import { ScrollPreview } from "./ScrollPreview";
import type { scrollOverlayPlacement } from "./scrollOverlayPlacement";
import { ScreenshotTooltips } from "./ScreenshotTooltips";
import { ToolbarIcon, type ToolbarIconName } from "./toolbarIcons";
import type { useScrollCapture } from "./useScrollCapture";
import "./ScreenshotToolbar.css";
import "./ScreenshotScrollOverlay.css";

export function ScreenshotScrollOverlay({ layout, scroll }: {
  layout: ReturnType<typeof scrollOverlayPlacement>;
  scroll: ReturnType<typeof useScrollCapture>;
}) {
  const { screenshot: t } = useTranslation();
  const buttons: { action: ScrollAction; icon: ToolbarIconName; label: string; tone?: string }[] = [
    { action: "edit", icon: "edit", label: t.scroll.edit },
    { action: "save", icon: "save", label: t.save },
    { action: "cancel", icon: "cancel", label: t.scroll.cancel, tone: "screenshot-tool-cancel" },
    { action: "complete", icon: "done", label: t.scroll.finish, tone: "screenshot-tool-primary" },
  ];
  return <>
    {layout.hint && <p className="screenshot-scroll-hint" style={layout.hint}>{t.scroll.hint}</p>}
    {layout.preview && scroll.progress && <ScrollPreview progress={scroll.progress} placement={layout.preview} />}
    {layout.toolbar && <div className="screenshot-toolbar-shell screenshot-scroll-tools" data-floating=""
      data-vertical={layout.toolbar.vertical || undefined} style={{ left: layout.toolbar.left, top: layout.toolbar.top }}>
      <ScreenshotTooltips>
        <div className="screenshot-toolbar screenshot-surface" role="toolbar" aria-label={t.scroll.title}>
          {buttons.map(({ action, icon, label, tone }) => <button key={action} type="button" aria-label={label} data-tooltip={label}
            className={`screenshot-tool ${tone ?? ""}`} disabled={scroll.busy} onClick={() => scroll.control(action)}>
            <ToolbarIcon name={icon} />
          </button>)}
        </div>
      </ScreenshotTooltips>
    </div>}
  </>;
}
