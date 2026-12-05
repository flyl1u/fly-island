// WebViews sharing a data directory must agree on their environment options.
// Keep wry's default features and autoplay so reminders can sound before the first click.
pub(crate) const BROWSER_ARGS: &str = concat!(
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection ",
    "--autoplay-policy=no-user-gesture-required ",
    "--disable-sync --disable-breakpad --no-first-run --metrics-recording-only",
);

#[cfg(test)]
mod tests {
    use super::BROWSER_ARGS;
    use tauri::utils::config::Config;

    #[test]
    fn configured_windows_share_browser_args() {
        let config: Config = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        for label in ["main", "translation", "clipboard", "settings"] {
            assert!(config.app.windows.iter().any(|window| window.label == label), "{label}");
        }
        for window in config.app.windows {
            assert_eq!(window.additional_browser_args.as_deref(), Some(BROWSER_ARGS), "{}", window.label);
        }
    }
}
