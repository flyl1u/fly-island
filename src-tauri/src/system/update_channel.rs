//! Update channels. The stable channel reads the endpoints in tauri.conf.json,
//! which point at the GitHub "latest" release; GitHub never marks a pre-release
//! as latest, so stable users never see a beta. The beta channel reads a
//! separate manifest that the release script keeps on the `beta-channel`
//! release, so only users who opt in are offered pre-releases.

use std::{sync::Mutex, time::Duration};

use serde::Serialize;
use tauri::{ipc::Channel, AppHandle, Url};
use tauri_plugin_updater::{Update, UpdaterExt};

use super::github_sources::{self, Route};

const STABLE_MANIFEST: &str = "releases/latest/download/latest.json";
const BETA_MANIFEST: &str = "releases/download/beta-channel/latest.json";
const CHECK_TIMEOUT: Duration = Duration::from_secs(20);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(600);
const USER_AGENT: &str = concat!("Fly-Island-Updater/", env!("CARGO_PKG_VERSION"));

/// The update found by the last check, kept for `updater_download` and `updater_install`.
static PENDING: Mutex<Option<Update>> = Mutex::new(None);
/// The package `updater_download` fetched for the pending update. The island
/// downloads it quietly at startup and installs it only when the user agrees
/// to restart.
static DOWNLOADED: Mutex<Option<Vec<u8>>> = Mutex::new(None);

#[derive(Serialize)]
pub struct UpdateInfo {
    version: String,
    body: Option<String>,
}

/// Mirrors the download events of `@tauri-apps/plugin-updater`, so the
/// settings panel handles them the same way.
#[derive(Clone, Serialize)]
#[serde(tag = "event", content = "data")]
pub enum DownloadEvent {
    Started {
        #[serde(rename = "contentLength")]
        content_length: Option<u64>,
    },
    Progress {
        #[serde(rename = "chunkLength")]
        chunk_length: usize,
    },
    Finished,
}

/// The endpoints to check for `channel`. The beta manifest sits next to the
/// stable one on every configured mirror. The stable endpoints follow it, so a
/// missing or unreachable beta manifest still lets beta users get final releases
/// (the updater moves on to the next endpoint when one fails).
pub(crate) fn channel_endpoints(configured: &[Url], channel: &str) -> Result<Vec<Url>, String> {
    match channel {
        "stable" => Ok(configured.to_vec()),
        "beta" => {
            let mut endpoints = configured
                .iter()
                .map(|endpoint| {
                    let url = endpoint.as_str();
                    let base = url
                        .strip_suffix(STABLE_MANIFEST)
                        .ok_or_else(|| format!("Cannot derive the beta channel from {url}"))?;
                    Url::parse(&format!("{base}{BETA_MANIFEST}")).map_err(|error| error.to_string())
                })
                .collect::<Result<Vec<_>, _>>()?;
            endpoints.extend_from_slice(configured);
            Ok(endpoints)
        }
        other => Err(format!("Unknown update channel: {other}")),
    }
}

fn configured_endpoints(app: &AppHandle) -> Result<Vec<Url>, String> {
    let config = app
        .config()
        .plugins
        .0
        .get("updater")
        .cloned()
        .ok_or("The updater is not configured")?;
    serde_json::from_value::<tauri_plugin_updater::Config>(config)
        .map(|config| config.endpoints)
        .map_err(|error| error.to_string())
}

fn pending() -> Result<std::sync::MutexGuard<'static, Option<Update>>, String> {
    PENDING.lock().map_err(|_| "The update state is unavailable".to_string())
}

fn downloaded() -> Result<std::sync::MutexGuard<'static, Option<Vec<u8>>>, String> {
    DOWNLOADED.lock().map_err(|_| "The update state is unavailable".to_string())
}

/// Reports `download` progress as `Started` once, then one `Progress` per chunk.
fn progress(on_event: &Channel<DownloadEvent>) -> impl FnMut(usize, Option<u64>) + '_ {
    let mut started = false;
    move |chunk_length, content_length| {
        if !started {
            started = true;
            let _ = on_event.send(DownloadEvent::Started { content_length });
        }
        let _ = on_event.send(DownloadEvent::Progress { chunk_length });
    }
}

#[tauri::command]
pub async fn updater_check(
    app: AppHandle,
    channel: String,
    proxy: Option<String>,
    allow_downgrade: Option<bool>,
) -> Result<Option<UpdateInfo>, String> {
    let start = std::time::Instant::now();
    let using_proxy = proxy.is_some();
    let result = check_update(&app, &channel, proxy, allow_downgrade).await;
    let reason = match &result {
        Ok(Some(_)) => "available",
        Ok(None) => "no_update",
        Err(error) if error.contains("valid release JSON") => "manifest_unavailable",
        Err(error) if error.contains("timed out") => "timeout",
        Err(_) => "check_failed",
    };
    let target = match channel.as_str() { "stable" => "stable", "beta" => "beta", _ => "invalid" };
    let version = result.as_ref().ok().and_then(Option::as_ref).map_or("none", |info| info.version.as_str());
    crate::app_log::event(crate::app_log::Category::Update, "check", &[("reason", reason), ("channel", target),
        ("version", version), ("proxy_configured", &using_proxy.to_string()), ("elapsed_ms", &start.elapsed().as_millis().to_string())]);
    result
}

/// The endpoints split into the groups that must be read in turn: the beta manifests before the
/// stable ones, so a faster stable mirror never hides a beta from a beta user.
fn endpoint_groups(endpoints: &[Url]) -> Vec<Vec<String>> {
    let (beta, stable): (Vec<_>, Vec<_>) = endpoints.iter().map(Url::to_string).partition(|url| url.ends_with(BETA_MANIFEST));
    [beta, stable].into_iter().filter(|group| !group.is_empty()).collect()
}

/// After a race: the endpoints to read, group by group and fastest first within each, and the proxy
/// the winner used (`None`: connect directly). The updater takes one proxy setting for all of them.
pub(crate) fn endpoint_order(ranked: &[Route], groups: &[Vec<String>]) -> (Vec<String>, Option<String>) {
    let proxy = ranked.first().and_then(|route| route.proxy.clone());
    let urls = groups.iter().flat_map(|group| {
        ranked.iter().filter(|route| route.proxy == proxy && group.contains(&route.url)).map(|route| route.url.clone())
    }).collect();
    (urls, proxy)
}

/// How many addresses of each group to read when the race decides nothing: GitHub and the first
/// mirrors. The updater reads them one after another, each with `CHECK_TIMEOUT`, so every mirror
/// would keep a failing check going for minutes.
const FALLBACK_PER_GROUP: usize = 3;

/// The addresses to read when the race decides nothing, group by group in their listed order.
pub(crate) fn fallback_order(groups: &[Vec<String>]) -> Vec<String> {
    groups.iter().flat_map(|group| group.iter().take(FALLBACK_PER_GROUP).cloned()).collect()
}

/// The endpoints fastest first, and the proxy to reach them through. When the race decides nothing
/// the first addresses of each group are read in order behind the system proxy, as before.
async fn ranked_endpoints(endpoints: Vec<Url>, proxy: Option<String>) -> Result<(Vec<Url>, Option<String>), String> {
    // Each configured endpoint also goes through every mirror the settings allow, so the race
    // compares real routes rather than a fixed list in tauri.conf.json.
    let groups: Vec<Vec<String>> = endpoint_groups(&endpoints)
        .into_iter()
        .map(|group| group.iter().flat_map(|url| github_sources::mirrored(url)).collect())
        .collect();
    let urls: Vec<String> = groups.concat();
    let race = github_sources::fastest_first(github_sources::routes(&urls, proxy.as_deref()), github_sources::SMALL_FILE, USER_AGENT).await;
    let (ordered, proxy) = if race.decided { endpoint_order(&race.routes, &groups) } else { (fallback_order(&groups), proxy) };
    let ordered = ordered.iter().map(|url| Url::parse(url).map_err(|error| error.to_string())).collect::<Result<_, _>>()?;
    Ok((ordered, proxy))
}

async fn check_update(app: &tauri::AppHandle, channel: &str, proxy: Option<String>, allow_downgrade: Option<bool>) -> Result<Option<UpdateInfo>, String> {
    let endpoints = channel_endpoints(&configured_endpoints(app)?, channel)?;
    let (endpoints, proxy) = ranked_endpoints(endpoints, proxy).await?;
    let mut builder = app
        .updater_builder()
        .endpoints(endpoints)
        .map_err(|error| error.to_string())?
        .timeout(CHECK_TIMEOUT);
    // Going back from a beta to the latest stable release: any other version is the update.
    if allow_downgrade == Some(true) {
        builder = builder.version_comparator(|current, update| update.version != current);
    }
    // Without a proxy, turn off the one reqwest would otherwise pick up from the system on its own.
    builder = match proxy {
        Some(proxy) => builder.proxy(Url::parse(&proxy).map_err(|error| error.to_string())?),
        None => builder.no_proxy(),
    };
    let found = builder
        .build()
        .map_err(|error| error.to_string())?
        .check()
        .await
        .map_err(|error| error.to_string())?;

    let info = found.as_ref().map(|update| UpdateInfo {
        version: update.version.clone(),
        body: update.body.clone(),
    });
    *pending()? = found;
    *downloaded()? = None;
    Ok(info)
}

/// Where the update package can come from: the address the manifest names, then the same file
/// through each mirror. The bytes are still checked against the manifest's signature, so a mirror
/// cannot substitute a different package.
pub(crate) fn package_urls(download_url: &Url) -> Vec<Url> {
    github_sources::mirrored(download_url.as_str()).iter().filter_map(|url| Url::parse(url).ok()).collect()
}

/// The package's routes in the order to try. The race takes a few seconds and spares a download
/// stuck on a crawling route for minutes; when it decides nothing, the addresses go in their own
/// order behind the system proxy, as before.
async fn package_routes(update: &Update) -> Vec<Route> {
    let urls: Vec<String> = package_urls(&update.download_url).iter().map(ToString::to_string).collect();
    let proxy = super::updater::get_updater_proxy();
    let race = github_sources::fastest_first(github_sources::routes(&urls, proxy.as_deref()), github_sources::LARGE_FILE, USER_AGENT).await;
    if race.decided { return race.routes; }
    urls.into_iter().map(|url| Route { url, proxy: proxy.clone() }).collect()
}

/// Downloads the package from the first route that delivers it; the error is the last one tried.
async fn download_package(update: &Update, on_event: &Channel<DownloadEvent>) -> Result<Vec<u8>, String> {
    let mut last_error = String::from("No download source");
    for route in package_routes(update).await {
        let mut candidate = update.clone();
        let (Ok(url), Ok(proxy)) = (Url::parse(&route.url), route.proxy.as_deref().map(Url::parse).transpose()) else { continue };
        candidate.download_url = url;
        candidate.no_proxy = proxy.is_none();
        candidate.proxy = proxy;
        candidate.timeout = Some(DOWNLOAD_TIMEOUT);
        // Each attempt reports its own Started, so the progress restarts from zero.
        match candidate
            .download(progress(on_event), || {
                let _ = on_event.send(DownloadEvent::Finished);
            })
            .await
        {
            Ok(bytes) => return Ok(bytes),
            Err(error) => last_error = error.to_string(),
        }
    }
    Err(last_error)
}

/// Downloads the pending update without installing it.
#[tauri::command]
pub async fn updater_download(on_event: Channel<DownloadEvent>) -> Result<(), String> {
    let update = pending()?.clone().ok_or("No update to download")?;
    let bytes = download_package(&update, &on_event).await?;
    *downloaded()? = Some(bytes);
    Ok(())
}

/// Installs the pending update, downloading it first unless `updater_download`
/// already did. On Windows the installer exits the app and relaunches it.
#[tauri::command]
pub async fn updater_install(on_event: Channel<DownloadEvent>) -> Result<(), String> {
    let update = pending()?.take().ok_or("No update to install")?;
    if let Some(bytes) = downloaded()?.take() {
        let _ = on_event.send(DownloadEvent::Finished);
        return update.install(bytes).map_err(|error| error.to_string());
    }
    let bytes = download_package(&update, &on_event).await?;
    update.install(bytes).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn urls(list: &[&str]) -> Vec<Url> {
        list.iter().filter_map(|url| Url::parse(url).ok()).collect()
    }

    #[test]
    fn stable_keeps_the_configured_endpoints() {
        let configured = urls(&["https://github.com/o/r/releases/latest/download/latest.json"]);
        assert_eq!(channel_endpoints(&configured, "stable"), Ok(configured));
    }

    #[test]
    fn beta_reads_the_beta_manifest_on_every_mirror_then_falls_back_to_stable() {
        let configured = urls(&[
            "https://github.com/o/r/releases/latest/download/latest.json",
            "https://ghfast.top/https://github.com/o/r/releases/latest/download/latest.json",
        ]);
        let beta = urls(&[
            "https://github.com/o/r/releases/download/beta-channel/latest.json",
            "https://ghfast.top/https://github.com/o/r/releases/download/beta-channel/latest.json",
            "https://github.com/o/r/releases/latest/download/latest.json",
            "https://ghfast.top/https://github.com/o/r/releases/latest/download/latest.json",
        ]);
        assert_eq!(channel_endpoints(&configured, "beta"), Ok(beta));
    }

    #[test]
    fn unknown_channels_and_unrecognized_endpoints_are_refused() {
        let configured = urls(&["https://example.com/update.json"]);
        assert!(channel_endpoints(&configured, "beta").is_err());
        assert!(channel_endpoints(&configured, "nightly").is_err());
    }

    #[test]
    fn packages_try_the_manifest_address_first_then_each_mirror() {
        let url = Url::parse("https://github.com/o/r/releases/download/v1/app-setup.exe").expect("url");
        let candidates: Vec<String> = package_urls(&url).iter().map(ToString::to_string).collect();
        let expected: Vec<String> = std::iter::once(url.to_string())
            .chain(github_sources::SITES.iter().map(|site| format!("{site}{url}")))
            .collect();
        assert_eq!(candidates, expected);
    }

    #[test]
    fn an_undecided_race_reads_the_first_addresses_of_each_group_in_order() {
        let group = |name: &str, count: usize| (0..count).map(|index| format!("{name}{index}")).collect::<Vec<_>>();
        let groups = vec![group("beta", 9), group("stable", 2)];
        assert_eq!(fallback_order(&groups), ["beta0", "beta1", "beta2", "stable0", "stable1"]);
    }

    #[test]
    fn the_winner_picks_the_proxy_and_beta_manifests_stay_ahead_of_stable_ones() {
        let beta = "https://github.com/o/r/releases/download/beta-channel/latest.json";
        let beta_mirror = format!("https://ghfast.top/{beta}");
        let stable = "https://github.com/o/r/releases/latest/download/latest.json";
        let endpoints = urls(&[beta, &beta_mirror, stable]);
        let groups = endpoint_groups(&endpoints);
        assert_eq!(groups, vec![vec![beta.to_owned(), beta_mirror.clone()], vec![stable.to_owned()]]);
        let route = |url: &str, proxy: Option<&str>| Route { url: url.into(), proxy: proxy.map(Into::into) };
        // The stable manifest straight from GitHub won, then the beta mirror; the proxied routes lost.
        let ranked = [route(stable, None), route(&beta_mirror, None), route(beta, Some("http://p:1")), route(beta, None)];
        let (order, proxy) = endpoint_order(&ranked, &groups);
        assert_eq!(order, vec![beta_mirror, beta.to_owned(), stable.to_owned()]);
        assert_eq!(proxy, None);
        let (order, proxy) = endpoint_order(&ranked[2..], &groups);
        assert_eq!((order, proxy.as_deref()), (vec![beta.to_owned()], Some("http://p:1")));
    }

    #[test]
    fn the_shipped_endpoints_have_a_beta_channel() {
        let config: serde_json::Value = serde_json::from_str(include_str!("../../tauri.conf.json"))
            .expect("tauri.conf.json must be valid JSON");
        let updater: tauri_plugin_updater::Config =
            serde_json::from_value(config["plugins"]["updater"].clone())
                .expect("plugins.updater must deserialize");
        let beta = channel_endpoints(&updater.endpoints, "beta").expect("beta endpoints");
        assert_eq!(beta.len(), 2 * updater.endpoints.len());
    }
}
