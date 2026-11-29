export const ENABLED_KEY = "fly-island-qq-notifications-enabled";
export const ACCESS_REQUESTED_KEY = "fly-island-qq-notification-access-requested";
export const INTERCEPT_KEY = "fly-island-qq-intercept-windows";

export function isQQInterceptEnabled() {
  return window.localStorage.getItem(INTERCEPT_KEY) === "true";
}

export function saveQQIntercept(enabled: boolean) {
  window.localStorage.setItem(INTERCEPT_KEY, String(enabled));
}

export function isQQNotificationsEnabled() {
  return window.localStorage.getItem(ENABLED_KEY) !== "false";
}

export function saveQQNotificationsEnabled(enabled: boolean) {
  window.localStorage.setItem(ENABLED_KEY, String(enabled));
}

export function hasRequestedQQNotificationAccess() {
  return window.localStorage.getItem(ACCESS_REQUESTED_KEY) === "true";
}

export function markQQNotificationAccessRequested() {
  window.localStorage.setItem(ACCESS_REQUESTED_KEY, "true");
}
