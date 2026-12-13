import { useNotificationCapture } from "../../features/notification-capture/useNotificationCapture";
import { useCallback, useState } from "react";
import { useQQNotifications } from "../../features/messages/qq-notifications/QQNotifications";
import { useWeChatReminders } from "../../features/messages/wechat/WeChatReminders";
import { useMail } from "../../features/messages/mail/MailPanel";
import { usePluginNotifications, usePluginPreview } from "../../features/messages/pluginNotifications";
import { useOfficeIm } from "../../features/messages/office-im/useOfficeIm";
import { useTelegramNotifications } from "../../features/messages/telegram/useTelegramNotifications";
import { latestMessagePreview, type MessagePreview } from "../../features/messages/messagePreview";
import type { QQNotificationsController } from "../../features/messages/qq-notifications/QQNotifications";
import type { WeChatRemindersController } from "../../features/messages/wechat/WeChatReminders";
import type { MailController } from "../../features/messages/mail/MailPanel";
import type { IslandSettings } from "../../features/appearance/types";
import type { IslandMode } from "./types";
import { canPreviewNotice, previewSecondsFor } from "./noticeRules";
import { useHeldPreview } from "./useHeldPreview";
import { useDeferredBatteryNotice } from "../../features/messages/useDeferredBatteryNotice";
import { INITIAL_UNSEEN_MESSAGES, noteMessageArrival, viewMessages } from "./unseenMessages";

/** What can pop up on the collapsed island: message previews (QQ, WeChat, mail). */
export function useIslandNotices(settings: IslandSettings, { mode, isTucked, quiet }: { mode: IslandMode; isTucked: boolean; quiet: boolean }) {
  const [unseen, setUnseen] = useState(INITIAL_UNSEEN_MESSAGES);
  // Track arrivals separately from the preview window: a game or a tucked island with reveal
  // disabled does not display a preview, but the message can still be unseen after it.
  const onArrival = useCallback((receivedAt: number) => setUnseen((previous) => noteMessageArrival(previous, receivedAt)), []);
  const markMessagesSeen = useCallback(() => setUnseen(viewMessages), []);
  // A tucked island still takes message previews when it will slide out to show them. Game mode
  // holds them back unless asked to show them anyway (gameShowNotices), then without taking clicks.
  const canPreviewMessages = canPreviewNotice(settings, quiet, mode, isTucked);
  const previewSeconds = previewSecondsFor(settings, quiet);
  const qqNotifications = useQQNotifications(canPreviewMessages, previewSeconds, onArrival);
  const wechatReminders = useWeChatReminders(canPreviewMessages, { previewSeconds }, onArrival);
  const qqMail = useMail(canPreviewMessages, { previewSeconds, autoCopyOtp: settings.autoCopyOtp, previewBody: settings.messageAutoExpand }, onArrival);
  // Plugin previews keep their own 8 s unless an adaptive or game-mode duration applies.
  const pluginNotices = usePluginNotifications();
  const pluginArrival = usePluginPreview(pluginNotices, true, settings.messageAutoExpand || quiet ? previewSeconds : undefined);
  const pluginPreview = canPreviewMessages ? pluginArrival : null;
  const office = useOfficeIm(canPreviewMessages, previewSeconds, onArrival);
  const telegram = useTelegramNotifications(canPreviewMessages, previewSeconds, true, onArrival);
  // Kept while the cursor is on it, and counted as showing, so the island neither opens under the
  // cursor nor slides back mid-read; not in game mode, where clicks pass through it.
  useNotificationCapture();
  const latest = useLatestPreview(qqNotifications, wechatReminders, pluginPreview, qqMail, office.preview, telegram.preview);
  const preview = useHeldPreview(latest, !quiet, (held) =>
    held.source !== "telegram" || telegram.snapshot.items.some(({ id }) => id === held.telegramId));
  const batteryPreview = useDeferredBatteryNotice(pluginNotices, canPreviewMessages && !preview, settings.messageAutoExpand || quiet ? previewSeconds : undefined);
  const heldBatteryPreview = useHeldPreview(batteryPreview, !quiet && canPreviewMessages, (held) => pluginNotices.some((n) =>
    n.pluginId === held.pluginReceipt?.pluginId && `ack-low-battery:${n.id}` === held.pluginReceipt.action));
  const hasMessagePreview = Boolean(
    qqNotifications.preview || wechatReminders.preview || qqMail.preview || pluginPreview || office.preview || telegram.preview || preview || heldBatteryPreview,
  );
  const shown = preview ?? heldBatteryPreview;
  const arrived = noteMessageArrival(unseen, Math.max(pluginArrival?.receivedAt ?? 0, shown?.receivedAt ?? 0));
  const nextUnseen = mode === "expanded" ? viewMessages(arrived) : arrived;
  if (nextUnseen !== unseen) setUnseen(nextUnseen);
  return { qqNotifications, wechatReminders, qqMail, telegram, preview: shown, hasMessagePreview,
    hasUnseenMessages: nextUnseen.hasUnseenMessages, markMessagesSeen };
}

/**
 * The newest preview of the sources, for the collapsed island; one that arrived earlier never takes
 * the place of a newer one, even when the newer one has already gone.
 */
export function useLatestPreview(
  qqNotifications: QQNotificationsController,
  wechatReminders: WeChatRemindersController,
  pluginPreview: MessagePreview | null,
  qqMail: MailController,
  officePreview: MessagePreview | null = null,
  telegramPreview: MessagePreview | null = null,
): MessagePreview | null {
  const [latestPreviewAt, setLatestPreviewAt] = useState(0);
  const qqPreview = qqNotifications.preview;
  const preview = latestMessagePreview([
    qqPreview ? { ...qqPreview, source: "qq", receivedAt: qqNotifications.previewReceivedAt ?? 0 } : null,
    wechatReminders.preview,
    pluginPreview,
    officePreview,
    telegramPreview,
    qqMail.preview ? { source: "qqMail", title: qqMail.preview.sender, body: qqMail.preview.subject, detail: qqMail.previewContent,
      detailLoading: qqMail.previewContentLoading, detailError: qqMail.previewContentError,
      otpCode: qqMail.preview.otpCode, receivedAt: qqMail.previewReceivedAt ?? 0 } : null,
  ], latestPreviewAt);
  if (preview && preview.receivedAt > latestPreviewAt) setLatestPreviewAt(preview.receivedAt);
  return preview;
}
