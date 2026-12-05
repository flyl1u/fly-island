//! Where to download a GitHub file from. GitHub itself is often slow or unreachable from mainland
//! China, and a system proxy (the user's VPN) can be slower or broken. Each GitHub address can
//! fall back sequentially through the public mirrors in `SITES` (only the one the user picked, or
//! none when acceleration is off in Settings → About) without firing parallel probe bursts.
//!
//! Mirrors only carry bytes that are checked afterwards: the updater's signature, the pinned
//! SHA-256 of the NetEase plugin, the plugin index's hash or signature. A mirror can make a
//! download fail, never change what gets installed.

use std::{sync::RwLock, time::Duration};

use reqwest::{header, Url};
use serde::Serialize;

/// Every site here takes the full GitHub address after its own. The order is only what the
/// settings panel lists and what a failed race falls back to; a real download races them.
pub(crate) const SITES: [&str; 8] = [
    "https://gh.monlor.com/",
    "https://gh-proxy.com/",
    "https://gh-proxy.org/",
    "https://edgeone.gh-proxy.org/",
    "https://ghfile.geekertao.top/",
    "https://wget.la/",
    "https://ghproxy.monkeyray.net/",
    "https://fastgit.cc/",
];

/// The small file the settings panel measures every site with.
const PROBE_TARGET: &str = "https://github.com/flyl1u/fly-island/releases/latest/download/latest.json";
const PROBE_TIMEOUT: Duration = Duration::from_secs(3);
const PROBE_USER_AGENT: &str = concat!("Fly-Island-Updater/", env!("CARGO_PKG_VERSION"));

#[derive(Clone, Debug)]
struct Policy {
    enabled: bool,
    /// `None`: race every site. `Some`: use only this one.
    site: Option<String>,
}

static POLICY: RwLock<Policy> = RwLock::new(Policy { enabled: true, site: None });

/// The mirrors in use right now: none when acceleration is off, one when the user picked a site,
/// otherwise every known site.
fn active_mirrors() -> Vec<String> {
    let policy = POLICY.read().unwrap_or_else(|error| error.into_inner());
    if !policy.enabled {
        return Vec::new();
    }
    match &policy.site {
        Some(site) => vec![site.clone()],
        None => SITES.iter().map(|site| (*site).to_owned()).collect(),
    }
}

/// One way to fetch a file: its address, and the proxy to go through (`None`: connect directly,
/// ignoring the system proxy).
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Route {
    pub url: String,
    pub proxy: Option<String>,
}

impl Route {
    /// A client that takes this route: through its proxy, or with every proxy turned off.
    pub(crate) fn client(&self, builder: reqwest::ClientBuilder) -> reqwest::Result<reqwest::Client> {
        match &self.proxy {
            Some(proxy) => builder.proxy(reqwest::Proxy::all(proxy.as_str())?),
            None => builder.no_proxy(),
        }
        .build()
    }

}

/// Whether `url` goes through one of the known mirrors.
pub(crate) fn is_mirror(url: &str) -> bool { SITES.iter().any(|mirror| url.starts_with(mirror)) }

/// Whether `url` is a GitHub download the mirrors can carry.
pub(crate) fn is_github(url: &str) -> bool {
    Url::parse(url).is_ok_and(|url| {
        url.scheme() == "https"
            && url.host_str().is_some_and(|host| host == "github.com" || host.ends_with(".githubusercontent.com"))
    })
}

/// `url` itself, then through each of `mirrors` when it is a GitHub address.
pub(crate) fn mirrored_with(url: &str, mirrors: &[String]) -> Vec<String> {
    let mut urls = vec![url.to_owned()];
    if is_github(url) {
        urls.extend(mirrors.iter().map(|mirror| format!("{mirror}{url}")));
    }
    urls
}

/// `url` itself, then through the mirrors the settings allow when it is a GitHub address.
pub(crate) fn mirrored(url: &str) -> Vec<String> { mirrored_with(url, &active_mirrors()) }

/// Routes to try one by one, without probing every site in parallel.
///
/// With a system proxy, origin GitHub addresses try the proxy first (a working VPN reaches GitHub
/// directly without touching third-party mirrors), then each mirror connects directly (so a slow
/// or broken proxy does not stall mirrors), then origin addresses fall back to direct. Without a
/// proxy, addresses are tried directly in order.
pub(crate) fn sequential_routes(urls: &[String], proxy: Option<&str>) -> Vec<Route> {
    let Some(proxy) = proxy else {
        return urls
            .iter()
            .map(|url| Route { url: url.clone(), proxy: None })
            .collect();
    };
    let (mirrors, origins): (Vec<_>, Vec<_>) =
        urls.iter().partition(|url| is_mirror(url));
    origins
        .iter()
        .map(|url| Route { url: (*url).clone(), proxy: Some(proxy.to_owned()) })
        .chain(mirrors.into_iter().map(|url| Route { url: url.clone(), proxy: None }))
        .chain(origins.iter().map(|url| Route { url: (*url).clone(), proxy: None }))
        .collect()
}

/// What a manual site probe downloads: the opening `bytes` within `budget`.
#[derive(Clone, Copy)]
struct Probe {
    bytes: u64,
    budget: Duration,
}

async fn opening_bytes(route: &Route, probe: Probe, user_agent: &str) -> Result<(), String> {
    let builder = reqwest::Client::builder().user_agent(user_agent).connect_timeout(probe.budget).timeout(probe.budget);
    let client = route.client(builder).map_err(|error| error.to_string())?;
    let mut response = client.get(&route.url)
        .header(header::RANGE, format!("bytes=0-{}", probe.bytes.saturating_sub(1)))
        .send().await.map_err(|error| error.to_string())?
        .error_for_status().map_err(|error| error.to_string())?;
    let mut received = 0u64;
    while received < probe.bytes {
        match response.chunk().await.map_err(|error| error.to_string())? {
            Some(chunk) => received += chunk.len() as u64,
            None => break,
        }
    }
    // Some mirrors answer a missing file with an empty 200.
    if received == 0 { Err("Empty response".into()) } else { Ok(()) }
}

/// One site's result in the settings panel.
#[derive(Clone, Serialize)]
pub struct MirrorProbe {
    /// The site without its trailing slash, as the panel shows it.
    site: String,
    /// Milliseconds to the opening bytes; negative when the site did not answer.
    ms: i64,
}

/// The sites the panel offers, without trailing slashes.
#[tauri::command]
pub fn github_mirror_sites() -> Vec<String> {
    SITES.iter().map(|site| site.trim_end_matches('/').to_owned()).collect()
}

/// Turns acceleration on or off, and picks one site (`None`: try sites in order).
#[tauri::command]
pub fn set_github_mirror_policy(enabled: bool, site: Option<String>) {
    let site = site
        .map(|site| format!("{}/", site.trim().trim_end_matches('/')))
        .filter(|site| SITES.iter().any(|known| known == site));
    let mut policy = POLICY.write().unwrap_or_else(|error| error.into_inner());
    policy.enabled = enabled;
    policy.site = site;
}

/// Measures every known site sequentially when the user clicks "Measure" in Settings → About.
/// A slow site reports its real time; one that fails reports a negative number.
#[tauri::command]
pub async fn github_mirror_probe(proxy: Option<String>) -> Vec<MirrorProbe> {
    let probe = Probe { bytes: 4096, budget: PROBE_TIMEOUT };
    let mut probes = Vec::with_capacity(SITES.len());
    for site in SITES {
        let route = Route { url: format!("{site}{PROBE_TARGET}"), proxy: proxy.clone() };
        let started = std::time::Instant::now();
        let ok = opening_bytes(&route, probe, PROBE_USER_AGENT).await.is_ok();
        let ms = if ok { started.elapsed().as_millis() as i64 } else { -1 };
        probes.push(MirrorProbe { site: site.trim_end_matches('/').to_owned(), ms });
    }
    probes
}

#[cfg(test)]
mod tests {
    use super::*;

    const ASSET: &str = "https://github.com/o/r/releases/download/v1/app.exe";

    fn two_mirrors() -> Vec<String> {
        vec!["https://gh-proxy.com/".into(), "https://wget.la/".into()]
    }

    #[test]
    fn github_addresses_gain_the_mirrors_and_others_stay_alone() {
        assert_eq!(mirrored_with(ASSET, &two_mirrors()), vec![
            ASSET.to_owned(),
            format!("https://gh-proxy.com/{ASSET}"),
            format!("https://wget.la/{ASSET}"),
        ]);
        assert!(is_github("https://objects.githubusercontent.com/x"));
        assert_eq!(mirrored_with("https://example.com/a.zip", &two_mirrors()), vec!["https://example.com/a.zip".to_owned()]);
        assert_eq!(mirrored_with("http://github.com/a", &two_mirrors()), vec!["http://github.com/a".to_owned()]);
        assert!(!is_github("https://github.com.evil.example/a"));
        assert_eq!(mirrored_with(ASSET, &[]), vec![ASSET.to_owned()]);
    }

    #[test]
    fn sequential_routes_try_proxied_origin_then_direct_mirrors_then_direct_origin() {
        let urls = mirrored_with(ASSET, &two_mirrors());
        let direct = sequential_routes(&urls, None);
        assert_eq!(direct.len(), 3);
        assert!(direct.iter().all(|route| route.proxy.is_none()));
        assert_eq!(direct[0].url, ASSET);

        let with_proxy = sequential_routes(&urls, Some("http://127.0.0.1:7890"));
        assert_eq!(with_proxy.len(), 4);
        assert_eq!(with_proxy[0], Route { url: ASSET.into(), proxy: Some("http://127.0.0.1:7890".into()) });
        assert_eq!(with_proxy[1], Route { url: format!("https://gh-proxy.com/{ASSET}"), proxy: None });
        assert_eq!(with_proxy[2], Route { url: format!("https://wget.la/{ASSET}"), proxy: None });
        assert_eq!(with_proxy[3], Route { url: ASSET.into(), proxy: None });
    }

    #[test]
    fn every_known_site_can_carry_a_github_address() {
        for site in SITES {
            assert!(site.ends_with('/'), "{site} must end with a slash");
            assert!(mirrored_with(ASSET, &[site.to_owned()]).contains(&format!("{site}{ASSET}")));
        }
    }
}
