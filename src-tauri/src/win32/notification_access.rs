//! Windows notification access helpers for QQ and the general notification capture.

use std::{sync::mpsc, time::Duration};
use tauri::AppHandle;
use windows::UI::Notifications::Management::{
    UserNotificationListener, UserNotificationListenerAccessStatus,
};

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

/// Removes (intercepts) the current toasts of the given app user model ids.
pub(crate) fn remove_toasts(app_ids: &[String]) -> Result<u32, String> {
    let _apartment = crate::win32::com::WinRtApartment::multithreaded().ok();
    let listener = UserNotificationListener::Current().map_err(|e| format!("通知监听不可用：{e}"))?;
    if listener.GetAccessStatus().map_err(|e| e.to_string())? != UserNotificationListenerAccessStatus::Allowed {
        return Ok(0);
    }
    let operation = listener.GetNotificationsAsync(windows::UI::Notifications::NotificationKinds::Toast).map_err(|e| e.to_string())?;
    let notifications = pollster::block_on(operation).map_err(|e| e.to_string())?;
    let mut removed = 0;
    for notification in notifications {
        let Ok(app_info) = notification.AppInfo() else { continue };
        let Ok(aumid) = app_info.AppUserModelId() else { continue };
        let aumid = aumid.to_string_lossy();
        if app_ids.iter().any(|id| aumid.eq_ignore_ascii_case(id)) {
            if let Ok(id) = notification.Id() {
                if listener.RemoveNotification(id).is_ok() { removed += 1; }
            }
        }
    }
    Ok(removed)
}

/// A toast from any app, for the general notification capture.
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ToastInfo {
    pub(crate) id: u32,
    pub(crate) app_id: String,
    pub(crate) title: String,
    pub(crate) body: String,
}

/// Reads current toasts from all apps (requires notification access).
pub(crate) fn read_all_toasts() -> Result<Vec<ToastInfo>, String> {
    let _apartment = crate::win32::com::WinRtApartment::multithreaded().ok();
    let listener = UserNotificationListener::Current().map_err(|e| format!("通知监听不可用：{e}"))?;
    if listener.GetAccessStatus().map_err(|e| e.to_string())? != UserNotificationListenerAccessStatus::Allowed {
        return Ok(Vec::new());
    }
    let operation = listener.GetNotificationsAsync(windows::UI::Notifications::NotificationKinds::Toast).map_err(|e| e.to_string())?;
    let notifications = pollster::block_on(operation).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for n in notifications {
        let Ok(app) = n.AppInfo() else { continue };
        let Ok(app_id) = app.AppUserModelId() else { continue };
        let Ok(id) = n.Id() else { continue };
        let mut parts = Vec::new();
        if let Ok(generic) = windows::UI::Notifications::KnownNotificationBindings::ToastGeneric() {
            if let Ok(elements) = n.Notification().and_then(|v| v.Visual()).and_then(|v| v.GetBinding(&generic)).and_then(|b| b.GetTextElements()) {
                for e in elements { if let Ok(text) = e.Text() { parts.push(text.to_string_lossy()); } }
            }
        }
        out.push(ToastInfo {
            id,
            app_id: app_id.to_string_lossy(),
            title: parts.first().cloned().unwrap_or_default(),
            body: parts.iter().skip(1).cloned().collect::<Vec<_>>().join("\n"),
        });
    }
    Ok(out)
}
