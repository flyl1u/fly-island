import { useTranslation } from "../../../i18n";
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, CheckCheck, KeyRound, LoaderCircle, MailCheck, Power, RefreshCw, Settings2 } from "lucide-react";
import DOMPurify from "dompurify";
import { MessageSourceIcon } from "../MessageSourceIcon";
import type { MailMessage } from "./api";
import { MailAccountTabs } from "./MailAccountTabs";
import { MailAttachments } from "./MailAttachments";
import { MailOtpCode } from "./MailOtpCode";
import { MAIL_OTP_ENABLED } from "../../releaseFlags.ts";
import "./MailPanel.css";
import type { MailController } from "./useMail";

// 图片和网页邮箱一样直接显示：https / http 远程图（发件人 CDN）和 data:image/* 内嵌图（cid 已由原生端换成
// data URI）。统一关闭 referrer 并延迟加载，不把当前页地址带给发件人。
// 内联样式整体不保留（会带进定位、背景追踪图等），只把图片自己的宽高抄成属性，否则写在 style 里的
// 24px 小图标会按原图尺寸铺满正文。
const CSS_LENGTH = /^\s*(\d+(?:\.\d+)?)(px|%)?\s*$/i;
function styleLength(style: string, property: "width" | "height") {
  const match = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;!]+)`, "i").exec(style);
  const length = match ? CSS_LENGTH.exec(match[1]) : null;
  if (!length) return null;
  return length[2] === "%" ? `${length[1]}%` : String(Math.round(Number(length[1])));
}
DOMPurify.addHook("uponSanitizeElement", (node) => {
  if (node.nodeName !== "IMG" || !(node instanceof Element)) return;
  const src = node.getAttribute("src");
  // 协议相对地址（//cdn...）过不了地址白名单，补成 https
  if (src?.startsWith("//")) node.setAttribute("src", `https:${src}`);
  const style = node.getAttribute("style");
  if (!style) return;
  for (const property of ["width", "height"] as const) {
    const length = styleLength(style, property);
    if (length !== null) node.setAttribute(property, length);
  }
});
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.nodeName !== "IMG") return;
  const src = node.getAttribute("src");
  // 没有可用地址的图片（cid 未内联、不认识的协议）直接去掉，避免留下裂图占位
  if (!src) { node.remove(); return; }
  node.setAttribute("loading", "lazy");
  node.setAttribute("decoding", "async");
  node.setAttribute("referrerpolicy", "no-referrer");
});

// 只有「多行多列、首行是表头」的表才算数据表，图表和布局表不再画满屏灰格子。
function markDataTables(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const table of Array.from(template.content.querySelectorAll("table"))) {
    const rows = Array.from(table.rows);
    if (rows.length < 2 || rows[0].cells.length < 2) continue;
    if (!rows.every((row) => row.cells.length >= 2)) continue;
    if (!Array.from(rows[0].cells).every((cell) => cell.tagName === "TH")) continue;
    table.setAttribute("data-mail-table", "data");
  }
  return template.innerHTML;
}

export function sanitizeMailHtml(content: string) {
  return markDataTables(DOMPurify.sanitize(content, {
    ALLOWED_TAGS: ["p", "br", "div", "span", "h1", "h2", "h3", "h4", "strong", "b", "em", "i", "u", "s", "blockquote", "pre", "code", "ul", "ol", "li", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "a", "hr", "img"],
    ALLOWED_ATTR: ["href", "title", "colspan", "rowspan", "src", "alt", "width", "height"],
    ALLOWED_URI_REGEXP: /^(?:https?:|data:image\/)/i,
    // 自定义地址白名单会套用到所有非"地址安全"的属性上：不登记的话 width="24"、colspan="2" 这些数字
    // 都过不了白名单被删掉，图片只能按原图尺寸铺开。
    ADD_URI_SAFE_ATTR: ["width", "height", "colspan", "rowspan"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  }));
}

export { useMail } from "./useMail";
export type { MailController };

function formatMailTime(time: number, locale: string) {
  return new Date(time).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function MailPanel({ controller, navigation, onRead, onBack, onOpenSettings }: {
  controller: MailController;
  navigation: ReactNode;
  /** Opens the mail settings page, where mailboxes are added and re-authorized. */
  onOpenSettings?: () => void;
  onRead?: (message: MailMessage) => void;
  onBack?: () => void;
}) {
  const { snapshot, mailboxes, busy, actionError, setEnabled, refresh, openMail, selectMailbox, markAllRead } = controller;
  const t = useTranslation();
  const error = actionError || snapshot.error;
  const listRef = useRef<HTMLDivElement>(null);
  const listScroll = useRef(0);
  const returnFocus = useRef<string | null>(null);
  const { selectedMail, content, reading, readError, readMail, closeReader, openLink, readerAccount, markRead } = controller;
  // The open mail as listed now, so the button goes once it is marked read here or elsewhere.
  const readerStillUnread = Boolean(selectedMail && mailboxes.find((mailbox) => mailbox.email === readerAccount)?.items.find((item) => item.id === selectedMail.id)?.unread);
  const html = useMemo(() => content?.contentType === "text/html" ? sanitizeMailHtml(content.content) : "", [content]);
  // React rewrites innerHTML when this prop object changes, even if the string is unchanged.
  // A global pointerup updates the island; keep the selected text nodes alive through it.
  const bodyHtml = useMemo(() => ({ __html: html || DOMPurify.sanitize(`<p>${t.mail.emptyHtml}</p>`) }), [html, t.mail.emptyHtml]);
  const selectedMailId = selectedMail?.id;
  const readerRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // 远程图可能失效或被 CDN 拒绝，出错时就地隐藏，避免正文里出现裂图占位
  useEffect(() => {
    const node = bodyRef.current;
    if (!node) return;
    const hideBrokenImage = (event: Event) => {
      if (event.target instanceof HTMLImageElement) event.target.style.display = "none";
    };
    node.addEventListener("error", hideBrokenImage, true);
    return () => node.removeEventListener("error", hideBrokenImage, true);
  }, [html]);
  useLayoutEffect(() => {
    if (!selectedMailId && listRef.current) {
      listRef.current.scrollTop = listScroll.current;
      if (returnFocus.current) {
        Array.from(listRef.current.querySelectorAll<HTMLButtonElement>("button[data-mail-id]")).find(button => button.dataset.mailId === returnFocus.current)?.focus({ preventScroll: true });
        returnFocus.current = null;
      }
    }
    if (selectedMailId && readerRef.current) { returnFocus.current = selectedMailId; readerRef.current.scrollTop = 0; readerRef.current.focus({ preventScroll: true }); }
  }, [selectedMailId, readerAccount]);


  if (selectedMail) return (
    <section className="qq-panel qq-mail-panel" aria-label={t.mail.reader}>
      <header className="qq-panel__header">
        <button className="message-action qq-mail-back" type="button" onClick={onBack ?? closeReader}><ArrowLeft size={15} strokeWidth={1.8} />{t.mail.back}</button>
        <div className="qq-panel__toolbar qq-mail-reader__actions">
        {readerStillUnread ? <button className="message-action" type="button" disabled={busy} onClick={() => { if (readerAccount && selectedMail) void markRead(readerAccount, selectedMail.id); }}><MailCheck size={14} strokeWidth={1.8} />{t.mail.markRead}</button> : null}
        <button className="message-action" type="button" onClick={() => void openMail()}>{t.mail.openWeb}<ArrowUpRight size={14} strokeWidth={1.8} /></button>
        </div>
      </header>
      {actionError && <p className="qq-panel__error" role="alert">{actionError}</p>}
      <div className="qq-mail-reader" ref={readerRef} tabIndex={-1} aria-label={t.mail.body} aria-busy={reading}>
        <h2 className="qq-mail-reader__subject">{selectedMail.subject}</h2>
        <div className="qq-mail-reader__meta"><span>{selectedMail.sender}</span>{selectedMail.receivedAt !== null && <time dateTime={new Date(selectedMail.receivedAt).toISOString()}>{formatMailTime(selectedMail.receivedAt, t.localeTag)}</time>}</div>
        {MAIL_OTP_ENABLED && selectedMail.otpCode && <MailOtpCode code={selectedMail.otpCode} copied={controller.copiedOtp === selectedMail.otpCode} onCopy={controller.copyOtp} />}
        {reading ? <div className="qq-mail-reader__state" role="status"><LoaderCircle size={19} className="qq-mail-spinning" />{t.mail.loading}</div>
          : readError ? <div className="qq-mail-reader__state"><p className="qq-panel__error" role="alert">{readError}</p><button className="message-action" type="button" onClick={() => void readMail(selectedMail)}><RefreshCw size={14} />{t.common.retry}</button></div>
          : content?.contentType === "text/html" ? <div className="qq-mail-body" ref={bodyRef} onClick={(event) => {
              const link = event.target instanceof Element ? event.target.closest("a") : null;
              if (!link) return;
              event.preventDefault();
              if (window.getSelection()?.toString()) return;
              if (link.getAttribute("href")) void openLink(link.getAttribute("href")!);
            }} dangerouslySetInnerHTML={bodyHtml} />
          : <div className="qq-mail-body qq-mail-body--text">{content?.content || t.mail.emptyText}</div>}
      </div>
      {content && readerAccount ? <MailAttachments key={content.id} account={readerAccount} messageId={content.id} attachments={content.attachments ?? []} /> : null}
      <p className="qq-mail-reader__notice">{t.mail.notice}</p>
    </section>
  );

  return (
    <section className="qq-panel qq-mail-panel" aria-label={t.messages.qqMail}>
      <header className="qq-panel__header">
        {navigation}
        <div className="qq-panel__toolbar">
          <button className="icon-button" type="button" aria-label={t.messages.markAllRead} title={t.messages.markAllRead}
            disabled={busy || !snapshot.items.some((item) => item.unread)} onClick={() => void markAllRead()}><CheckCheck size={16} strokeWidth={1.5} absoluteStrokeWidth /></button>
          {snapshot.configured && <button className="icon-button message-receiver-toggle" type="button" role="switch" aria-checked={snapshot.enabled} aria-label={t.mail.receive} disabled={busy || snapshot.status === "authRequired"} onClick={() => void setEnabled(!snapshot.enabled)}><Power size={15} strokeWidth={1.8} /></button>}
          <button className="icon-button" type="button" aria-label={t.mail.openLabel} onClick={() => void openMail()}><ArrowUpRight size={16} strokeWidth={1.8} /></button>
          {snapshot.configured && <button className="icon-button" type="button" aria-label={t.mail.refreshLabel} disabled={busy || snapshot.syncing || !snapshot.enabled || snapshot.status === "authRequired"} onClick={() => void refresh()}><RefreshCw size={16} strokeWidth={1.8} className={snapshot.syncing ? "qq-mail-spinning" : undefined} /></button>}
        </div>
      </header>
      {mailboxes.length > 0 && <MailAccountTabs mailboxes={mailboxes} selected={snapshot.email} busy={busy} onSelect={selectMailbox} onAdd={onOpenSettings} />}
      {error && <p className="qq-panel__error" role="alert">{error}</p>}
      {mailboxes.length === 0 ? (
        <div className="qq-panel__empty qq-mail-setup" role="status">
          <span className="message-empty-icon">{busy ? <LoaderCircle size={26} strokeWidth={1.5} className="qq-mail-spinning" /> : <MessageSourceIcon source="qqMail" size={28} />}</span>
          <span>{busy ? t.common.connecting : t.mail.noMailbox}</span>
          {!busy && onOpenSettings && <button className="message-action" type="button" onClick={onOpenSettings}><Settings2 size={14} strokeWidth={1.8} />{t.mail.addInSettings}</button>}
        </div>
      ) : snapshot.status === "authRequired" ? (
        <div className="qq-panel__empty qq-mail-setup" role="status">
          <span className="message-empty-icon"><KeyRound size={26} strokeWidth={1.5} /></span>
          <span>{t.mail.status.authRequired}</span>
          {onOpenSettings && <button className="message-action" type="button" onClick={onOpenSettings}><Settings2 size={14} strokeWidth={1.8} />{t.mail.reauthorizeInSettings}</button>}
        </div>
      ) : (
      <div className="qq-panel__list qq-mail-list" ref={listRef} onScroll={(event) => { listScroll.current = event.currentTarget.scrollTop; }} role="list" aria-label={t.mail.inbox} aria-busy={snapshot.syncing}>
        {snapshot.items.length === 0 ? (
          <div className="qq-panel__empty" role="status"><span className="message-empty-icon">{snapshot.syncing ? <LoaderCircle size={26} strokeWidth={1.5} className="qq-mail-spinning" /> : <MessageSourceIcon source="qqMail" size={28} />}</span><span>{snapshot.syncing ? t.mail.syncing : t.mail.empty}</span></div>
        ) : snapshot.items.map((item) => (
          <article className={`qq-panel__item qq-mail-item${item.unread ? " qq-mail-item--unread" : ""}`} key={item.id} role="listitem">
            <button type="button" data-mail-id={item.id} onClick={() => { if (onRead) onRead(item); else void readMail(item); }} aria-label={t.mail.readMessage(item.subject, item.unread)}>
              <div className="qq-panel__item-heading"><strong>{item.unread && <span className="qq-mail-unread-dot" aria-hidden="true" />}<span>{item.sender}</span></strong>{item.receivedAt !== null && <time dateTime={new Date(item.receivedAt).toISOString()}>{formatMailTime(item.receivedAt, t.localeTag)}</time>}</div>
              <p>{item.subject}</p>
            </button>
            {MAIL_OTP_ENABLED && item.otpCode && <div className="qq-mail-item__otp"><MailOtpCode code={item.otpCode}
              copied={controller.copiedOtp === item.otpCode} onCopy={controller.copyOtp} /></div>}
          </article>
        ))}
      </div>
      )}
    </section>
  );
}
