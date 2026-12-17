import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Pin, Trash2 } from "lucide-react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsInput } from "../../components/settings/SettingsInput";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { useLocale, useTranslation } from "../../i18n";
import { defaultTimeZoneSuggestions, searchTimeZones, type TimeZoneCandidate } from "./timeZones";
import { setClockWeatherSettings, useClockWeather } from "./useClockWeather";
import { useMinuteNow } from "./useMinuteNow";
import {
  MAX_WORLD_CLOCKS,
  MAX_WORLD_CLOCK_LABEL_LENGTH,
  addWorldClock,
  formatRelativeOffset,
  formatUtcOffset,
  formatZonedTime,
  getRelativeOffsetMinutes,
  getUtcOffsetMinutes,
  getWorldClockReading,
  moveWorldClock,
  pinWorldClock,
  removeWorldClock,
  renameWorldClock,
  type WorldClockItem,
} from "./worldClock";
import "./WorldClockSettingsSection.css";

function WorldClockItemRow({
  item,
  index,
  total,
  now,
  showSecondaryClock,
  onRename,
  onPin,
  onMove,
  onRemove,
}: {
  item: WorldClockItem;
  index: number;
  total: number;
  now: Date;
  showSecondaryClock: boolean;
  onRename: (label: string) => void;
  onPin: () => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  const t = useTranslation().worldClock;
  const [draft, setDraft] = useState(item.label);
  const [editing, setEditing] = useState(false);
  const reading = getWorldClockReading(item, now);
  const diffText = formatRelativeOffset(reading.diffMinutes, t.sameAsLocal);
  const displayValue = editing ? draft : item.label;

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (!trimmed) {
      setDraft(item.label);
      return;
    }
    if (trimmed !== item.label) onRename(trimmed);
  };

  return (
    <li className="world-clock-settings__item">
      <div className="world-clock-settings__item-main">
        <div className="world-clock-settings__item-head">
          <input
            type="text"
            className="world-clock-settings__label-input"
            aria-label={t.labelAria(item.timeZone)}
            value={displayValue}
            maxLength={MAX_WORLD_CLOCK_LABEL_LENGTH}
            onFocus={() => {
              setDraft(item.label);
              setEditing(true);
            }}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              } else if (event.key === "Escape") {
                event.preventDefault();
                setDraft(item.label);
                setEditing(false);
                event.currentTarget.blur();
              }
            }}
          />
          {index === 0 && (
            <span className={`world-clock-settings__pin-tag${showSecondaryClock ? " world-clock-settings__pin-tag--active" : ""}`}>
              {t.pinnedTag}
            </span>
          )}
        </div>
        <span className="world-clock-settings__item-meta">
          <span className="world-clock-settings__item-zone">{item.timeZone}</span>
          <span aria-hidden="true">·</span>
          <span className="world-clock-settings__item-time">{reading.time}</span>
          <span aria-hidden="true">·</span>
          <span>{diffText}</span>
          <span aria-hidden="true">·</span>
          <span>{reading.utcOffset}</span>
        </span>
      </div>
      <div className="world-clock-settings__item-actions">
        {index > 0 && (
          <button
            type="button"
            className="world-clock-settings__icon-btn"
            aria-label={t.pinToCollapsed(item.label)}
            title={t.pinToCollapsed(item.label)}
            onClick={onPin}
          >
            <Pin size={14} strokeWidth={1.7} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className="world-clock-settings__icon-btn"
          aria-label={t.moveUp(item.label)}
          title={t.moveUp(item.label)}
          disabled={index === 0}
          onClick={() => onMove(-1)}
        >
          <ChevronUp size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="world-clock-settings__icon-btn"
          aria-label={t.moveDown(item.label)}
          title={t.moveDown(item.label)}
          disabled={index === total - 1}
          onClick={() => onMove(1)}
        >
          <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="world-clock-settings__icon-btn world-clock-settings__icon-btn--danger"
          aria-label={t.remove(item.label)}
          title={t.remove(item.label)}
          onClick={onRemove}
        >
          <Trash2 size={14} strokeWidth={1.7} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

/** World clock settings sub-section embedded inside Clock & Weather settings. */
export function WorldClockSettingsSection({
  onPreview,
  clockBarRow,
  onWiden,
}: {
  onPreview: () => void;
  clockBarRow?: ReactNode;
  onWiden?: () => void;
}) {
  const { installed, settings } = useClockWeather();
  const t = useTranslation().worldClock;
  const { locale } = useLocale();
  const now = useMinuteNow(installed);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);

  const worldClocks = settings.worldClocks;
  const atLimit = worldClocks.length >= MAX_WORLD_CLOCKS;
  const addedZones = useMemo(
    () => new Set(worldClocks.map((item) => item.timeZone.toLowerCase())),
    [worldClocks],
  );

  const candidates = useMemo<TimeZoneCandidate[]>(() => {
    if (atLimit) return [];
    const trimmed = query.trim();
    if (!trimmed) {
      return searchOpen ? defaultTimeZoneSuggestions(locale, worldClocks.map((item) => item.timeZone), 8) : [];
    }
    return searchTimeZones(trimmed, locale, { now, limit: 8 });
  }, [atLimit, locale, now, query, searchOpen, worldClocks]);

  if (!installed) return null;

  const updateList = (next: WorldClockItem[] | null) => {
    if (!next) return;
    if (setClockWeatherSettings({ worldClocks: next })) onPreview();
  };

  const handleAdd = (candidate: TimeZoneCandidate) => {
    const next = addWorldClock(worldClocks, candidate.timeZone, candidate.defaultLabel);
    if (!next) return;
    setQuery("");
    setSearchOpen(false);
    if (setClockWeatherSettings({ worldClocks: next })) onPreview();
  };

  let secondaryDescription: ReactNode = worldClocks.length > 0
    ? t.showSecondaryHintPinned(worldClocks[0].label)
    : t.showSecondaryHintEmpty;
  if (worldClocks.length > 0 && settings.showSecondaryClock) {
    if (!settings.showClock) {
      secondaryDescription = <>{t.secondaryNeedsClock}{" "}<SettingsLinkButton onClick={() => {
        if (setClockWeatherSettings({ showClock: true })) onPreview();
      }}>{t.enableIslandClock}</SettingsLinkButton></>;
    } else if (onWiden) {
      secondaryDescription = <>{t.secondaryTooNarrow}{" "}<SettingsLinkButton onClick={onWiden}>
        {t.widenIslandClock}
      </SettingsLinkButton></>;
    }
  }

  return (
    <SettingsGroup title={t.settingsTitle} footer={t.settingsFooter}>
      <SettingsToggleRow
        title={t.showSecondary}
        description={secondaryDescription}
        checked={settings.showSecondaryClock}
        onChange={(showSecondaryClock) => {
          if (setClockWeatherSettings({ showSecondaryClock }) && worldClocks.length > 0) onPreview();
        }}
      />
      {worldClocks.length > 0 && clockBarRow}
      <SettingsRow
        title={t.addRowTitle}
        description={t.addRowCount(worldClocks.length, MAX_WORLD_CLOCKS)}
      >
        <SettingsInput
          aria-label={t.searchAriaLabel}
          placeholder={t.searchPlaceholder}
          value={query}
          maxLength={80}
          disabled={atLimit}
          onFocus={() => setSearchOpen(true)}
          onBlur={() => setSearchOpen(false)}
          onChange={(event) => {
            setQuery(event.target.value);
            setSearchOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setQuery("");
              setSearchOpen(false);
              return;
            }
            if (event.key !== "Enter") return;
            event.preventDefault();
            event.stopPropagation();
            const firstAvailable = candidates.find((candidate) => !addedZones.has(candidate.timeZone.toLowerCase()));
            if (firstAvailable) handleAdd(firstAvailable);
          }}
        />
        {atLimit && (
          <p className="world-clock-settings__note" role="status">{t.limitReached(MAX_WORLD_CLOCKS)}</p>
        )}
        {!atLimit && query.trim().length > 0 && candidates.length === 0 && (
          <p className="world-clock-settings__note" role="status">{t.noMatches}</p>
        )}
        {candidates.length > 0 && (
          <ul className="world-clock-settings__results" role="listbox" aria-label={t.searchAriaLabel}>
            {candidates.map((candidate) => {
              const alreadyAdded = addedZones.has(candidate.timeZone.toLowerCase());
              const timeText = formatZonedTime(now, candidate.timeZone);
              const diffText = formatRelativeOffset(getRelativeOffsetMinutes(now, candidate.timeZone), t.sameAsLocal);
              const utcText = formatUtcOffset(getUtcOffsetMinutes(now, candidate.timeZone));
              return (
                <li key={candidate.timeZone}>
                  <button
                    type="button"
                    className="world-clock-settings__result-btn"
                    disabled={alreadyAdded}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => handleAdd(candidate)}
                  >
                    <span className="world-clock-settings__result-info">
                      <span className="world-clock-settings__result-name">{candidate.name}</span>
                      <span className="world-clock-settings__result-sub">{`${candidate.secondaryName} · ${utcText}`}</span>
                    </span>
                    <span className="world-clock-settings__result-right">
                      {alreadyAdded ? (
                        <span className="world-clock-settings__added-tag">{t.alreadyAdded}</span>
                      ) : (
                        <>
                          <span className="world-clock-settings__result-diff">{diffText}</span>
                          <time className="world-clock-settings__result-time">{timeText}</time>
                        </>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {worldClocks.length > 0 && (
          <ul className="world-clock-settings__list">
            {worldClocks.map((item, index) => (
              <WorldClockItemRow
                key={item.id}
                item={item}
                index={index}
                total={worldClocks.length}
                now={now}
                showSecondaryClock={settings.showSecondaryClock}
                onRename={(label) => updateList(renameWorldClock(worldClocks, item.id, label))}
                onPin={() => updateList(pinWorldClock(worldClocks, item.id))}
                onMove={(direction) => updateList(moveWorldClock(worldClocks, item.id, direction))}
                onRemove={() => updateList(removeWorldClock(worldClocks, item.id))}
              />
            ))}
          </ul>
        )}
      </SettingsRow>
    </SettingsGroup>
  );
}
