import { useState, type ReactNode } from "react";
import { useTranslation } from "../../i18n";
import { usePluginNotifications } from "./pluginNotifications";
import { PluginNotificationCard } from "./PluginNotificationCard";

export function PluginMessagesPanel({ navigation, isOpen = true }: { navigation: ReactNode; isOpen?: boolean }) {
  const t = useTranslation();
  const items = usePluginNotifications();
  const [error, setError] = useState("");
  return <section className="qq-panel">
    <header className="qq-panel__header">{navigation}</header>
    {error && <p className="qq-panel__error" role="alert">{error}</p>}
    <div className="qq-panel__list message-card-list" role="list">
      {items.map((n) => <PluginNotificationCard key={`${n.pluginId}/${n.id}`} notice={n} onError={setError} active={isOpen} />)}
      {items.length === 0 && <div className="qq-panel__empty" role="status">{t.common.noMessages}</div>}
    </div>
  </section>;
}
