//! Where to download a GitHub file from. GitHub itself is often slow or unreachable from mainland
//! China, and a system proxy (the user's VPN) can be slower still (issue #171: a cheap proxy made
//! every update crawl). So each GitHub address also goes through two public mirrors, both with and
//! without the system proxy, and a short race decides the order to try them in: the first route
//! to deliver the opening bytes goes first.
//!
//! Mirrors only carry bytes that are checked afterwards: the updater's signature, the pinned
//! SHA-256 of the NetEase plugin, the plugin index's hash or signature. A mirror can make a
//! download fail, never change what gets installed.

use std::time::Duration;

use reqwest::{header, Url};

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

/// Every address directly, and through `proxy` too when there is one, in that order.
pub(crate) fn routes(urls: &[String], proxy: Option<&str>) -> Vec<Route> {
    let direct = urls.iter().map(|url| Route { url: url.clone(), proxy: None });
    let proxied = proxy.into_iter().flat_map(|proxy| {
        urls.iter().map(move |url| Route { url: url.clone(), proxy: Some(proxy.to_owned()) })
    });
    direct.chain(proxied).collect()
}

/// How a route did in the race.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Outcome {
    /// Delivered the opening bytes; the number is its finishing place.
    Finished(usize),
    /// Still going when the race ended.
    Unfinished,
    Failed,
}

/// Finishers in the order they finished, then the ones still going, then the failures, each group
/// in its original order. A failed route stays last rather than dropped: the race is short, and a
/// route that failed once may answer on the real attempt.
pub(crate) fn order(routes: Vec<Route>, outcomes: &[Outcome]) -> Vec<Route> {
    let mut indexed: Vec<(usize, Route)> = routes.into_iter().enumerate().collect();
    let rank = |index: usize| match outcomes.get(index).copied().unwrap_or(Outcome::Unfinished) {
        Outcome::Finished(place) => (0, place),
        Outcome::Unfinished => (1, index),
        Outcome::Failed => (2, index),
    };
    indexed.sort_by_key(|(index, _)| rank(*index));
    indexed.into_iter().map(|(_, route)| route).collect()
}

/// What the race downloads from each route: the opening `bytes` of the file (the whole of a small
/// file), within `budget` for all routes together.
#[derive(Clone, Copy)]
pub(crate) struct Probe {
    pub bytes: u64,
    pub budget: Duration,
}

/// For a small file such as a manifest or index: all of it.
pub(crate) const SMALL_FILE: Probe = Probe { bytes: 1024 * 1024, budget: Duration::from_secs(6) };
/// For a large package: its first 256 KB, enough to tell a fast route from a crawling one.
pub(crate) const LARGE_FILE: Probe = Probe { bytes: 256 * 1024, budget: Duration::from_secs(8) };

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

/// The routes after a race, fastest first (see `order`).
pub(crate) struct Race {
    pub routes: Vec<Route>,
    /// Whether any route finished. When none did the order is the original one, which says
    /// nothing, and callers keep their old behaviour.
    pub decided: bool,
}

/// Races every route. With a single route there is nothing to race.
pub(crate) async fn fastest_first(routes: Vec<Route>, probe: Probe, user_agent: &'static str) -> Race {
    if routes.len() < 2 { return Race { routes, decided: false }; }
    let (sender, mut receiver) = tokio::sync::mpsc::unbounded_channel();
    for (index, route) in routes.iter().cloned().enumerate() {
        let sender = sender.clone();
        tauri::async_runtime::spawn(async move {
            let result = opening_bytes(&route, probe, user_agent).await;
            let _ = sender.send((index, result.is_ok()));
        });
    }
    drop(sender);
    let mut outcomes = vec![Outcome::Unfinished; routes.len()];
    let mut finished = 0;
    let deadline = tokio::time::Instant::now() + probe.budget;
    while let Ok(Some((index, ok))) = tokio::time::timeout_at(deadline, receiver.recv()).await {
        outcomes[index] = if ok { finished += 1; Outcome::Finished(finished) } else { Outcome::Failed };
    }
    Race { routes: order(routes, &outcomes), decided: finished > 0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ASSET: &str = "https://github.com/o/r/releases/download/v1/app.exe";

    fn route(url: &str, proxy: Option<&str>) -> Route {
        Route { url: url.into(), proxy: proxy.map(Into::into) }
    }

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
    fn every_address_is_tried_directly_and_through_the_proxy() {
        let urls = mirrored(ASSET);
        assert_eq!(routes(&urls, None).len(), 3);
        let both = routes(&urls, Some("http://127.0.0.1:7890"));
        assert_eq!(both.len(), 6);
        assert!(both[..3].iter().all(|route| route.proxy.is_none()));
        assert!(both[3..].iter().all(|route| route.proxy.as_deref() == Some("http://127.0.0.1:7890")));
        assert!(!is_mirror(&both[0].url) && is_mirror(&both[1].url));
    }

    #[test]
    fn finishers_lead_in_finishing_order_and_failures_trail() {
        let all = vec![route("a", None), route("b", None), route("c", None), route("d", Some("p"))];
        let outcomes = [Outcome::Failed, Outcome::Finished(2), Outcome::Unfinished, Outcome::Finished(1)];
        let urls: Vec<_> = order(all, &outcomes).into_iter().map(|route| route.url).collect();
        assert_eq!(urls, ["d", "b", "c", "a"]);
    }

    #[test]
    fn a_race_nobody_finished_keeps_the_original_order() {
        let all = vec![route("a", None), route("b", None)];
        assert_eq!(order(all.clone(), &[Outcome::Unfinished, Outcome::Unfinished]), all);
    }
}
