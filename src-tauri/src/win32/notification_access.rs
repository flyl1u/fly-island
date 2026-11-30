//! Windows notification access helpers for QQ and the general notification capture.

use std::{sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc}, time::Duration};
use tauri::AppHandle;
use windows::{
    Foundation::TypedEventHandler,
    UI::Notifications::{
        Management::{UserNotificationListener, UserNotificationListenerAccessStatus},
        UserNotificationChangedEventArgs,
    },
};

use super::com::WinRtApartment;

/// Keeps a single WinRT listener and apartment on the worker until capture stops.
pub(crate) struct ToastListener {
    pub(crate) listener: UserNotificationListener,
    subscription: Option<i64>,
    received_event: Arc<AtomicBool>,
    _apartment: WinRtApartment,
}

impl ToastListener {
    pub(crate) fn open() -> Result<Self, String> {
        let apartment = WinRtApartment::multithreaded()
            .map_err(|error| format!("无法初始化 Windows 通知：{error}"))?;
        let listener = UserNotificationListener::Current()
            .map_err(|error| format!("Windows 通知监听不可用：{error}"))?;
        Ok(Self { listener, subscription: None, received_event: Arc::new(AtomicBool::new(false)), _apartment: apartment })
    }

    pub(crate) fn subscribe(&mut self, wake: mpsc::SyncSender<()>) {
        if self.subscription.is_some() { return; }
        let received = self.received_event.clone();
        let handler = TypedEventHandler::<UserNotificationListener, UserNotificationChangedEventArgs>::new(move |_, _| {
            received.store(true, Ordering::Release);
            let _ = wake.try_send(());
            Ok(())
        });
        self.subscription = self.listener.NotificationChanged(&handler).ok();
    }

    pub(crate) fn reconcile_after(&self, fallback: Duration) -> Duration {
        // Some Windows configurations accept registration but never deliver the callback.
        // Keep the normal polling cadence until at least one event proves the subscription.
        if self.received_event.load(Ordering::Acquire) { Duration::from_secs(5) } else { fallback }
    }
}

impl Drop for ToastListener {
    fn drop(&mut self) {
        if let Some(token) = self.subscription {
            let _ = self.listener.RemoveNotificationChanged(token);
        }
    }
}

pub(crate) async fn request(
    app: &AppHandle,
) -> Result<UserNotificationListenerAccessStatus, String> {
    let (sender, receiver) = mpsc::sync_channel(1);
    app.run_on_main_thread(move || {
        let operation = (|| {
            let listener = UserNotificationListener::Current()?;
            let access = listener.GetAccessStatus()?;
            let operation = if access == UserNotificationListenerAccessStatus::Unspecified {
                Some(listener.RequestAccessAsync()?)
            } else {
                None
            };
            windows::core::Result::Ok((access, operation))
        })();
        let _ = sender.send(operation);
    })
    .map_err(|error| format!("无法发起通知授权：{error}"))?;
    let (access, operation) =
        tauri::async_runtime::spawn_blocking(move || receiver.recv_timeout(Duration::from_secs(5)))
            .await
            .map_err(|error| format!("通知授权线程失败：{error}"))?
            .map_err(|error| format!("无法发起通知授权：{error}"))?
            .map_err(|error| format!("无法请求 Windows 通知权限：{error}"))?;
    match operation {
        Some(operation) => operation
            .await
            .map_err(|error| format!("Windows 通知授权失败：{error}")),
        None => Ok(access),
    }
}

/// A toast from any app, for the general notification capture.
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ToastInfo {
    pub(crate) id: u32,
    pub(crate) app_id: String,
    pub(crate) created_at: i64,
    pub(crate) title: String,
    pub(crate) body: String,
}

/// Reads current toasts from selected apps after Windows grants notification access.
pub(crate) fn read_toasts_for_apps(listener: &UserNotificationListener, app_ids: &[String]) -> Result<Vec<ToastInfo>, String> {
    if listener.GetAccessStatus().map_err(|e| e.to_string())?
        != UserNotificationListenerAccessStatus::Allowed
    {
        return Ok(Vec::new());
    }
    let operation = listener
        .GetNotificationsAsync(windows::UI::Notifications::NotificationKinds::Toast)
        .map_err(|e| e.to_string())?;
    let notifications = pollster::block_on(operation).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for n in notifications {
        let Ok(app) = n.AppInfo() else { continue };
        let Ok(app_id) = app.AppUserModelId() else {
            continue;
        };
        let app_id = app_id.to_string_lossy();
        if !app_ids.iter().any(|id| id.eq_ignore_ascii_case(&app_id)) {
            continue;
        }
        let Ok(id) = n.Id() else { continue };
        let mut parts = Vec::new();
        if let Ok(generic) = windows::UI::Notifications::KnownNotificationBindings::ToastGeneric() {
            if let Ok(elements) = n
                .Notification()
                .and_then(|v| v.Visual())
                .and_then(|v| v.GetBinding(&generic))
                .and_then(|b| b.GetTextElements())
            {
                for e in elements {
                    if let Ok(text) = e.Text() {
                        parts.push(text.to_string_lossy());
                    }
                }
            }
        }
        let Ok(time) = n.CreationTime() else { continue };
        out.push(ToastInfo {
            created_at: time.UniversalTime / 10_000 - 11_644_473_600_000,
            id,
            app_id,
            title: parts
                .first()
                .into_iter()
                .flat_map(|text| text.chars())
                .take(120)
                .collect(),
            body: parts[1.min(parts.len())..]
                .join("\n")
                .chars()
                .take(1000)
                .collect(),
        });
    }
    Ok(out)
}
