import { useTranslation } from "../../i18n";
import { MessageSourceIcon } from "./MessageSourceIcon";
import type { MessageSource } from "./messagePreview";
import { formatMessageCardTime, splitMessageSender } from "./messageCardText";
import "./MessageCard.css";

function wechatIdenticon(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  const ch = (name.trim()[0] ?? "微").toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><rect width="36" height="36" rx="6" fill="hsl(${hue} 62% 46%)"/><text x="18" y="24" font-size="16" font-family="system-ui,'Microsoft YaHei',sans-serif" fill="#fff" text-anchor="middle">${ch}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

type MessageCardProps = {
  source: Exclude<MessageSource, "qqMail">;
  icon?: string;
  name: string;
  timestamp: number;
  body: string;
  messageId?: string;
  muted?: boolean;
  leaving?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  onOpen?: () => void;
  avatar?: string | null;
};

export function MessageCard({ source, icon, name, timestamp, body, messageId, muted, leaving, disabled, ariaLabel, onOpen, avatar }: MessageCardProps) {
  const t = useTranslation();
  const sender = muted ? null : splitMessageSender(body);
  const date = new Date(timestamp);
  const content = <>
    <div className="message-card__heading">
      <MessageSourceIcon source={source} icon={icon} size={18} />
      {(avatar || source === "wechat") && <img className="message-card__avatar" src={avatar ?? wechatIdenticon(name)} alt="" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />}
      <strong className="message-card__name">{name}</strong>
      <time dateTime={Number.isFinite(date.getTime()) ? date.toISOString() : undefined}>{formatMessageCardTime(timestamp, Date.now(), t.messages.yesterday)}</time>
    </div>
    {body && <p className={`message-card__body${muted ? " message-card__body--muted" : ""}`}>
      {sender ? <><strong>{sender.sender}</strong>{sender.separator}{sender.content}</> : body}
    </p>}
  </>;
  return <article className={`message-card${leaving ? " message-card--leaving" : ""}`} role="listitem" data-message-id={messageId}>
    {onOpen ? <button className="message-card__surface" type="button" disabled={disabled} aria-label={ariaLabel} onClick={onOpen}>{content}</button>
      : <div className="message-card__surface">{content}</div>}
  </article>;
}
