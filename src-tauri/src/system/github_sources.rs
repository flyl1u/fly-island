//! Where to download a GitHub file from. GitHub itself is often slow or unreachable from mainland
//! China, and a system proxy (the user's VPN) can be slower or broken. Each GitHub address falls
//! back sequentially through two public mirrors without firing parallel probe bursts.
//!
//! Mirrors only carry bytes that are checked afterwards: the updater's signature, the pinned
//! SHA-256 of the NetEase plugin, the plugin index's hash or signature. A mirror can make a
//! download fail, never change what gets installed.

use reqwest::Url;

/// ghfast.top and gh-proxy.com take the full GitHub address after their own.
pub(crate) const MIRRORS: [&str; 2] = ["https://ghfast.top/", "https://gh-proxy.com/"];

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

/// Whether `url` goes through one of the mirrors.
pub(crate) fn is_mirror(url: &str) -> bool { MIRRORS.iter().any(|mirror| url.starts_with(mirror)) }

/// Whether `url` is a GitHub download the mirrors can carry.
pub(crate) fn is_github(url: &str) -> bool {
    Url::parse(url).is_ok_and(|url| {
        url.scheme() == "https"
            && url.host_str().is_some_and(|host| host == "github.com" || host.ends_with(".githubusercontent.com"))
    })
}

/// `url` itself, then through each mirror when it is a GitHub address.
pub(crate) fn mirrored(url: &str) -> Vec<String> {
    let mut urls = vec![url.to_owned()];
    if is_github(url) {
        urls.extend(MIRRORS.iter().map(|mirror| format!("{mirror}{url}")));
    }
    urls
}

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

#[cfg(test)]
mod tests {
    use super::*;

    const ASSET: &str = "https://github.com/o/r/releases/download/v1/app.exe";

    #[test]
    fn github_addresses_gain_the_mirrors_and_others_stay_alone() {
        assert_eq!(mirrored(ASSET), vec![
            ASSET.to_owned(),
            format!("https://ghfast.top/{ASSET}"),
            format!("https://gh-proxy.com/{ASSET}"),
        ]);
        assert!(is_github("https://objects.githubusercontent.com/x"));
        assert_eq!(mirrored("https://example.com/a.zip"), vec!["https://example.com/a.zip".to_owned()]);
        assert_eq!(mirrored("http://github.com/a"), vec!["http://github.com/a".to_owned()]);
        assert!(!is_github("https://github.com.evil.example/a"));
    }

    #[test]
    fn sequential_routes_try_proxied_origin_then_direct_mirrors_then_direct_origin() {
        let urls = mirrored(ASSET);
        let direct = sequential_routes(&urls, None);
        assert_eq!(direct.len(), 3);
        assert!(direct.iter().all(|route| route.proxy.is_none()));
        assert_eq!(direct[0].url, ASSET);

        let with_proxy = sequential_routes(&urls, Some("http://127.0.0.1:7890"));
        assert_eq!(with_proxy.len(), 4);
        assert_eq!(with_proxy[0], Route { url: ASSET.into(), proxy: Some("http://127.0.0.1:7890".into()) });
        assert_eq!(with_proxy[1], Route { url: format!("https://ghfast.top/{ASSET}"), proxy: None });
        assert_eq!(with_proxy[2], Route { url: format!("https://gh-proxy.com/{ASSET}"), proxy: None });
        assert_eq!(with_proxy[3], Route { url: ASSET.into(), proxy: None });
    }
}
