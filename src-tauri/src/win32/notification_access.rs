//! Windows notification access helpers for QQ and the general notification capture.

use std::{collections::HashMap, sync::mpsc, time::{Duration, Instant}};
use tauri::AppHandle;
use windows::{
    Foundation::TypedEventHandler,
    UI::Notifications::{
        Management::{UserNotificationListener, UserNotificationListenerAccessStatus},
        NotificationKinds, UserNotification, UserNotificationChangedEventArgs,
    },
};

use super::com::WinRtApartment;
use super::notification_wake::{toast_stamps, ToastStamps};

const STAMP_INTERVAL: Duration = Duration::from_secs(1);
const RECONCILE_INTERVAL: Duration = Duration::from_secs(60);
const NO_SIGNAL_INTERVAL: Duration = Duration::from_secs(15);
pub(crate) const TOAST_RETRY_INTERVAL: Duration = Duration::from_secs(5);

/// Keeps a single WinRT listener and apartment on the worker until capture stops.
pub(crate) struct ToastListener {
    pub(crate) listener: UserNotificationListener,
    subscription: Option<i64>,
    tried_subscription: bool,
    stamps: ToastStamps,
    /// App id of each toast seen in the last read, keyed by Windows id and creation time.
    apps: HashMap<(u32, i64), String>,
    _apartment: WinRtApartment,
}

impl ToastListener {
    pub(crate) fn open() -> Result<Self, String> {
        let apartment = WinRtApartment::multithreaded()
            .map_err(|error| format!("无法初始化 Windows 通知：{error}"))?;
        let listener = UserNotificationListener::Current()
            .map_err(|error| format!("Windows 通知监听不可用：{error}"))?;
        Ok(Self { listener, subscription: None, tried_subscription: false, stamps: toast_stamps(), apps: HashMap::new(), _apartment: apartment })
    }

    pub(crate) fn subscribe(&mut self, wake: mpsc::SyncSender<()>) {
        if self.tried_subscription { return; }
        self.tried_subscription = true;
        let handler = TypedEventHandler::<UserNotificationListener, UserNotificationChangedEventArgs>::new(move |_, _| {
            let _ = wake.try_send(());
            Ok(())
        });
        self.subscription = self.listener.NotificationChanged(&handler).ok();
    }

    /// Current toasts paired with the app that raised each one.
    ///
    /// Every `AppInfo` lookup makes WPN create and clean up an endpoint (event 3049), and on
    /// some machines each cleanup rewrites wpndatabase.db (#161). A toast's app never changes,
    /// so it is looked up once, when the toast first appears; ids and times are cheap to read.
    pub(crate) fn toasts(&mut self) -> windows::core::Result<Vec<(String, UserNotification)>> {
        let notifications = pollster::block_on(self.listener.GetNotificationsAsync(NotificationKinds::Toast)?)?;
        let mut apps = HashMap::with_capacity(self.apps.len());
        let mut toasts = Vec::new();
        for notification in notifications {
            let Ok(key) = notification.Id().and_then(|id| Ok((id, notification.CreationTime()?.UniversalTime))) else {
                continue;
            };
            let app = match self.apps.remove(&key) {
                Some(app) => app,
                None => match notification.AppInfo().and_then(|info| info.AppUserModelId()) {
                    Ok(app) => app.to_string_lossy(),
                    Err(_) => continue,
                },
            };
            apps.insert(key, app.clone());
            toasts.push((app, notification));
        }
        // Dropping the entries of dismissed toasts keeps the cache as small as Action Center.
        self.apps = apps;
        Ok(toasts)
    }

    /// WinRT callbacks may be unavailable in unpackaged apps. Probe the shell's cheap
    /// change stamps between infrequent full reconciliations, and wake instantly on commands.
    pub(crate) fn wait_for_refresh(&mut self, receiver: &mpsc::Receiver<()>, listening: bool) -> bool {
        let has_signal = self.stamps.iter().any(Option::is_some);
        let reconcile = if !listening { TOAST_RETRY_INTERVAL }
            else if has_signal { RECONCILE_INTERVAL } else { NO_SIGNAL_INTERVAL };
        let check = if has_signal { STAMP_INTERVAL } else { reconcile };
        let deadline = Instant::now() + reconcile;
        loop {
            let wait = check.min(deadline.saturating_duration_since(Instant::now()));
            let woken = match receiver.recv_timeout(wait) {
                Ok(()) => true,
                Err(mpsc::RecvTimeoutError::Disconnected) => return false,
                Err(mpsc::RecvTimeoutError::Timeout) => false,
            };
            let next = toast_stamps();
            let changed = std::mem::replace(&mut self.stamps, next) != next;
            if woken || changed || Instant::now() >= deadline {
                return true;
            }
        }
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
pub(crate) fn read_toasts_for_apps(client: &mut ToastListener, app_ids: &[String]) -> Result<Option<Vec<ToastInfo>>, String> {
    if client.listener.GetAccessStatus().map_err(|e| e.to_string())?
        != UserNotificationListenerAccessStatus::Allowed
    {
        return Ok(None);
    }
    let mut out = Vec::new();
    for (app_id, n) in client.toasts().map_err(|e| e.to_string())? {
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
    Ok(Some(out))
}
