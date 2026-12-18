import { ChevronDown, Eye, EyeOff, Lock, LockOpen, Plus, Search, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "../../i18n";
import { openQuickLink } from "./api.ts";
import { QuickLinkDeleteBurst } from "./QuickLinkDeleteBurst.tsx";
import { QuickLinkEditor } from "./QuickLinkEditor.tsx";
import { QuickLinkIcon } from "./QuickLinkIcon.tsx";
import { QuickLinkTabs } from "./QuickLinkTabs.tsx";
import { QUICK_LINKS_MAX, QUICK_LINKS_PER_ROW, QUICK_LINKS_VISIBLE_ROWS, quickLinkDirectUrl, quickLinksInTab } from "./quickLinks.ts";
import { SEARCH_ENGINE_IDS, buildSearchUrl } from "./searchEngines.ts";
import type { QuickLink } from "./types.ts";
import { useQuickLinkDrag } from "./useQuickLinkDrag.ts";
import {
  addQuickLinkTab, moveQuickLink, moveQuickLinkToTab, removeQuickLink, renameQuickLinkTab,
  setQuickLinkActiveTab, setQuickLinkEditorHeight, setQuickLinksEditing, setQuickLinksNamesHidden, setQuickLinksOrderUnlocked,
  setQuickLinksSearchEngine, startQuickLinkDraft, useCustomSearchEngines, useQuickLinkActiveTab, useQuickLinkDraft,
  useQuickLinks, useQuickLinksEditing, useQuickLinksNamesHidden, useQuickLinksOrderUnlocked,
  useQuickLinksSearchEngine, useQuickLinkTabs,
} from "./useQuickLinks.ts";
import "./QuickLinksIslandPanel.css";
import "./QuickLinksIslandPolish.css";

type DeletingTile = {
  link: QuickLink;
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
};

/** The plugin's own page: a search bar and a 5-column grid; one tap opens a site in the browser. */
export function QuickLinksIslandPanel() {
  const text = useTranslation().quickLinks;
  const { links } = useQuickLinks();
  const tabs = useQuickLinkTabs();
  const activeTabId = useQuickLinkActiveTab();
  const engine = useQuickLinksSearchEngine();
  const customEngines = useCustomSearchEngines();
  const editingId = useQuickLinksEditing();
  const draft = useQuickLinkDraft();
  const unlocked = useQuickLinksOrderUnlocked();
  const namesHidden = useQuickLinksNamesHidden();
  const [query, setQuery] = useState("");
  const [engineMenuOpen, setEngineMenuOpen] = useState(false);
  const [contextId, setContextId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [deleting, setDeleting] = useState<DeletingTile | null>(null);
  const deleteTimer = useRef<number | null>(null);
  const engineOptions = [
    ...SEARCH_ENGINE_IDS.map((id) => ({ id, name: text.engineNames[id] })),
    ...customEngines.map((item) => ({ id: item.id, name: item.name })),
  ];
  const engineName = engineOptions.find((item) => item.id === engine)?.name ?? text.engineNames.bing;
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];
  const visibleLinks = useMemo(() => quickLinksInTab(links, tabs, activeTab.id), [activeTab.id, links, tabs]);
  const ids = useMemo(() => visibleLinks.map((link) => link.id), [visibleLinks]);
  const { draggingId, dropTargetId, ghostRef, tileProps, consumeDragClick, consumeContextMenu } =
    useQuickLinkDrag(unlocked, ids, moveQuickLink, moveQuickLinkToTab);
  const draggingLink = draggingId ? visibleLinks.find((link) => link.id === draggingId) ?? null : null;
  // The add tile is one more grid cell, so a scrolling tab is one tile past the visible rows.
  const gridScrolls = visibleLinks.length + 1 > QUICK_LINKS_VISIBLE_ROWS * QUICK_LINKS_PER_ROW;
  const atCapacity = links.length >= QUICK_LINKS_MAX;

  useEffect(() => {
    if (!draggingId) return;
    setContextId(null);
    setEngineMenuOpen(false);
  }, [draggingId]);

  useEffect(() => () => {
    if (deleteTimer.current !== null) window.clearTimeout(deleteTimer.current);
  }, []);

  // Escape closes a quick-links menu or picker before the island-wide handler collapses it.
  useEffect(() => {
    if (contextId === null && !engineMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setContextId(null);
      setEngineMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [contextId, engineMenuOpen]);

  const open = (url: string) => {
    void openQuickLink(url).then((result) => setFailed(!result.ok));
  };
  const search = () => {
    const raw = query.trim();
    if (!raw) return;
    // A pasted full URL opens directly; only search phrases go to the selected engine.
    open(quickLinkDirectUrl(raw) || buildSearchUrl(engine, raw, customEngines));
    setQuery("");
  };
  const chooseEngine = (value: string) => {
    setQuickLinksSearchEngine(value);
    setEngineMenuOpen(false);
  };
  /** Right-click delete: remove from storage at once; the particle burst is only a visual layer. */
  const startDelete = (link: QuickLink) => {
    setContextId(null);
    if (deleting) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      removeQuickLink(link.id);
      return;
    }
    const node = [...document.querySelectorAll<HTMLElement>(".quick-links-island [data-quick-link-id]")]
      .find((item) => item.dataset.quickLinkId === link.id);
    const rect = node?.getBoundingClientRect();
    if (node && rect) {
      const scale = node.offsetWidth > 0 ? rect.width / node.offsetWidth : 1;
      setDeleting({
        link, left: rect.left, top: rect.top,
        width: node.offsetWidth, height: node.offsetHeight, scale,
      });
    }
    removeQuickLink(link.id);
    if (!node || !rect) return;
    deleteTimer.current = window.setTimeout(() => {
      deleteTimer.current = null;
      setDeleting(null);
    }, 620);
  };
  /** The dashed "+" tile: start drafting a new link on the active tab and open its editor. */
  const startAdd = () => {
    if (atCapacity) return;
    setContextId(null);
    setEngineMenuOpen(false);
    startQuickLinkDraft(activeTab.id);
  };
  const addTile = (
    <button type="button" className="quick-links-island__add" disabled={atCapacity}
      aria-label={text.add} title={atCapacity ? text.addFull : text.add}
      onClick={(event) => { event.stopPropagation(); startAdd(); }}>
      <Plus size={20} strokeWidth={2} aria-hidden="true" />
    </button>
  );
  const editing = links.find((link) => link.id === editingId) ?? draft ?? null;
  const editingIsNew = draft !== null && editing !== null && editing.id === draft.id;
  const editingOpen = editing !== null;
  const editRef = useRef<HTMLDivElement>(null);

  // Report the open form's real height so the island stretches with it (letter modes, errors)
  // rather than clipping the card behind a scrollbar.
  useLayoutEffect(() => {
    const node = editRef.current;
    if (!editingOpen || !node) {
      setQuickLinkEditorHeight(null);
      return;
    }
    // offsetHeight ignores the island panel's visual scale transform, so the reported height
    // matches the layout box the page really needs; a scaled rect would undershoot and leave
    // the bottom of the form clipped.
    const measure = () => setQuickLinkEditorHeight(node.offsetHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return () => { setQuickLinkEditorHeight(null); };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      observer.disconnect();
      setQuickLinkEditorHeight(null);
    };
  }, [editingOpen, editingId]);

  return (
    <section className={`quick-links-island${unlocked ? " quick-links-island--unlocked" : ""}${draggingId ? " quick-links-island--dragging" : ""}${namesHidden ? " quick-links-island--names-hidden" : ""}${editingOpen ? " quick-links-island--editing" : ""}`}
      aria-label={text.panelTitle}
      onClick={() => { if (contextId) setContextId(null); if (engineMenuOpen) setEngineMenuOpen(false); }}>
      {editing ? (
        <div ref={editRef} className="quick-links-island__edit">
          <div className="quick-links-island__edit-head">
            <QuickLinkIcon link={editing} size={32} />
            <span className="quick-links-island__edit-title">
              {editingIsNew ? text.add : text.settings.editNamed(editing.name)}
            </span>
            <button type="button" className="quick-links-island__edit-close" aria-label={text.settings.close}
              onClick={() => setQuickLinksEditing(null)}><X size={16} /></button>
          </div>
          <QuickLinkEditor key={editing.id} link={editing} isNew={editingIsNew}
            onDone={() => setQuickLinksEditing(null)} />
        </div>
      ) : (
        <>
          <div className="quick-links-island__search">
            <button type="button" className="quick-links-island__search-go" aria-label={text.search}
              onClick={(event) => { event.stopPropagation(); search(); }}>
              <Search size={14} strokeWidth={2} />
            </button>
            <input className="quick-links-island__input" value={query} placeholder={text.searchPlaceholder}
              aria-label={text.searchPlaceholder} onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") search(); }} />
            <div className="quick-links-island__engine-wrap">
              <button type="button" className="quick-links-island__engine"
                title={text.searchEngine} aria-label={engineName} aria-expanded={engineMenuOpen}
                onClick={(event) => { event.stopPropagation(); setEngineMenuOpen((value) => !value); }}>
                <span className="quick-links-island__engine-label">{engineName}</span>
                <ChevronDown size={11} strokeWidth={2.2} />
              </button>
              {engineMenuOpen && (
                <div className="quick-links-island__engine-menu" role="menu">
                  {engineOptions.map((option) => (
                    <button key={option.id} type="button" role="menuitemradio" aria-checked={engine === option.id}
                      className={`quick-links-island__engine-option${engine === option.id ? " quick-links-island__engine-option--active" : ""}`}
                      onClick={() => chooseEngine(option.id)}>
                      <span>{option.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button type="button" className={`quick-links-island__lock${unlocked ? " quick-links-island__lock--open" : ""}`}
              aria-pressed={unlocked} aria-label={unlocked ? text.lockOrder : text.unlockOrder}
              title={unlocked ? text.lockOrder : text.unlockOrder}
              onClick={(event) => { event.stopPropagation(); setQuickLinksOrderUnlocked(!unlocked); }}>
              {unlocked ? <LockOpen size={13} strokeWidth={2} /> : <Lock size={13} strokeWidth={2} />}
            </button>
            <button type="button" className={`quick-links-island__eye${namesHidden ? " quick-links-island__eye--active" : ""}`}
              aria-pressed={namesHidden} aria-label={namesHidden ? text.showNames : text.hideNames}
              title={namesHidden ? text.showNames : text.hideNames}
              onClick={(event) => { event.stopPropagation(); setQuickLinksNamesHidden(!namesHidden); }}>
              {namesHidden ? <EyeOff size={13} strokeWidth={2} /> : <Eye size={13} strokeWidth={2} />}
            </button>
          </div>

          <div className="quick-links-island__group">
          {visibleLinks.length > 0 ? (
            <ul className={`quick-links-island__grid${gridScrolls ? " quick-links-island__grid--scroll" : ""}`}>
              {visibleLinks.map((link: QuickLink) => {
                const openContext = contextId === link.id;
                const dragging = draggingId === link.id;
                return (
                  <li key={link.id} data-quick-link-id={link.id}
                    className={`quick-links-tile${openContext ? " quick-links-tile--context" : ""}${dragging ? " quick-links-tile--dragging" : ""}`}>
                    <div className="quick-links-tile__frame">
                      <button type="button" className="quick-links-tile__icon" aria-label={text.open(link.name)}
                        {...tileProps(link.id)}
                        onClick={(event) => {
                          event.stopPropagation();
                          const dragged = consumeDragClick();
                          if (openContext) setContextId(null);
                          else if (!dragged) open(link.url);
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          if (consumeContextMenu()) return;
                          setContextId(link.id);
                        }}>
                        <QuickLinkIcon link={link} size={48} />
                      </button>
                      {openContext && (
                        <div className="quick-links-tile__actions">
                          <button type="button" className="quick-links-tile__action quick-links-tile__action--edit"
                            onClick={(event) => {
                              event.stopPropagation();
                              setContextId(null);
                              setQuickLinksEditing(link.id);
                            }}>{text.settings.edit}</button>
                          <button type="button" className="quick-links-tile__action quick-links-tile__action--delete"
                            aria-label={text.settings.removeNamed(link.name)}
                            onClick={(event) => {
                              event.stopPropagation();
                              startDelete(link);
                            }}>{text.settings.remove}</button>
                        </div>
                      )}
                    </div>
                    <span className="quick-links-tile__name">{link.name}</span>
                  </li>
                );
              })}
              <li className="quick-links-island__add-tile">{addTile}</li>
            </ul>
          ) : (
            <div className="quick-links-island__empty">
              {addTile}
              <span className="quick-links-island__empty-text">{text.empty}</span>
            </div>
          )}
          </div>
          <QuickLinkTabs tabs={tabs} activeTabId={activeTab.id} onSelect={setQuickLinkActiveTab}
            onAdd={() => { addQuickLinkTab(); }} onRename={renameQuickLinkTab}
            dropTargetId={dropTargetId} />
          {failed && <p className="quick-links-island__error" role="alert">{text.openFailed}</p>}
          <p className="quick-links-island__hint">{unlocked ? text.reorderHint : text.contextHint}</p>
          {draggingLink && createPortal(
            // The open island panel keeps a transform (its scale and slide), which would make a
            // fixed ghost inside it position against the panel instead of the window; mount the
            // ghost at the page root so its translate is always pointer coordinates.
            <div ref={ghostRef}
              className={`quick-links-island__drag-ghost${dropTargetId ? " quick-links-island__drag-ghost--over-tab" : ""}${namesHidden ? " quick-links-island__drag-ghost--no-name" : ""}`}
              aria-hidden="true">
              <div className="quick-links-island__drag-ghost-icon">
                <QuickLinkIcon link={draggingLink} size={48} />
              </div>
              <span className="quick-links-island__drag-ghost-name">{draggingLink.name}</span>
            </div>,
            document.body,
          )}
          {deleting && createPortal(
            <div className="quick-links-tile quick-links-tile--deleting quick-links-tile--overlay"
              aria-hidden="true"
              style={{
                position: "fixed", left: deleting.left, top: deleting.top,
                width: deleting.width, height: deleting.height,
                transform: `scale(${deleting.scale})`, transformOrigin: "top left",
                pointerEvents: "none", zIndex: 60,
              }}>
              <div className="quick-links-tile__frame">
                <div className="quick-links-tile__icon"><QuickLinkIcon link={deleting.link} size={48} /></div>
                <QuickLinkDeleteBurst link={deleting.link} />
              </div>
              <span className="quick-links-tile__name">{deleting.link.name}</span>
            </div>,
            document.body,
          )}
        </>
      )}
    </section>
  );
}
