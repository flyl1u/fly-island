//! The official plugin index is authenticated on every route, including GitHub itself.
//! Its signature covers the exact bytes containing each package's SHA-256 and size.

use std::{future::Future, path::Path};
use base64::Engine;
use minisign_verify::{PublicKey, Signature};
use crate::system::github_sources::{self, Route};
use super::{download, packages, process};

const SIGNATURE_LIMIT: u64 = 4096;
const UNAVAILABLE: &str = "plugin_index_unavailable";

fn decoded(text: &[u8]) -> Option<String> {
    let text = std::str::from_utf8(text).ok()?.trim();
    String::from_utf8(base64::engine::general_purpose::STANDARD.decode(text).ok()?).ok()
}

fn parse_key(key: &str) -> Result<PublicKey, &'static str> {
    let key = decoded(key.as_bytes()).ok_or("Malformed updater public key encoding")?;
    PublicKey::decode(&key).map_err(|_| "Malformed updater public key")
}

/// The .sig file is base64 of a minisign signature, as written by `tauri signer sign`.
/// Use fixed diagnostics rather than logging any part of the downloaded signature.
fn verify(index: &[u8], signature: &[u8], key: &PublicKey) -> Result<(), &'static str> {
    let signature = decoded(signature).ok_or("Malformed signature encoding")?;
    let signature = Signature::decode(&signature).map_err(|_| "Malformed minisign signature")?;
    key.verify(index, &signature, true).map_err(|_| "Signature does not match index or public key")
}

/// The updater public key this build ships with; none in a build that cannot update.
pub(super) fn public_key(app: &tauri::AppHandle) -> Option<String> {
    let key = app.config().plugins.0.get("updater")?.get("pubkey")?.as_str()?.trim().to_owned();
    (!key.is_empty()).then_some(key)
}

/// Preserve the usual download order, with a final direct retry even if there is no proxy.
/// A failed mirror must never be the last chance to fetch the index.
fn routes(url: &str, proxy: Option<&str>) -> Vec<Route> {
    let mut routes = github_sources::sequential_routes(&github_sources::mirrored(url), proxy);
    if routes.last().is_some_and(|route| github_sources::is_mirror(&route.url)) {
        routes.push(Route { url: url.into(), proxy: None });
    }
    routes
}

fn source_name(route: &Route) -> String {
    if github_sources::is_mirror(&route.url) {
        let host = reqwest::Url::parse(&route.url).ok().and_then(|url| url.host_str().map(str::to_owned));
        format!("Official index via mirror {}", host.as_deref().unwrap_or("unknown"))
    } else if route.proxy.is_some() {
        "Official index direct from GitHub (system proxy)".into()
    } else {
        "Official index direct from GitHub".into()
    }
}

fn log(path: &Path, code: &str, detail: &str) {
    process::log_catalog(path, "index", code, detail, &[]);
}

pub(super) async fn fetch_verified(url: &str, key: Option<&str>, limits: download::Limits, log_path: &Path) -> Result<Vec<u8>, String> {
    let proxy = crate::system::updater::get_updater_proxy();
    fetch_verified_with(key, routes(url, proxy.as_deref()), log_path,
        |route, limit| async move { download::fetch_route(&route, limit, limits).await }).await
}

/// Fetches a matching index/signature pair per route. Network failures retain sequential
/// route fallback; if a mirror delivers an unverifiable pair, retry only the origin.
/// Once the origin delivers an unverifiable pair, fail closed. There is no verified cache.
async fn fetch_verified_with<F, Fut>(
    key: Option<&str>, routes: Vec<Route>, log_path: &Path, mut fetch: F,
) -> Result<Vec<u8>, String>
where
    F: FnMut(Route, u64) -> Fut,
    Fut: Future<Output = Result<Vec<u8>, download::Failure>>,
{
    let key = key.ok_or("Missing embedded updater public key").and_then(parse_key).map_err(|reason| {
        log(log_path, UNAVAILABLE, &format!("Official index: signature verification failed: {reason}"));
        UNAVAILABLE.to_owned()
    })?;
    let mut direct_only = false;
    for route in routes {
        let mirror = github_sources::is_mirror(&route.url);
        if direct_only && mirror { continue; }
        let source = source_name(&route);
        let index = match fetch(route.clone(), packages::INDEX_LIMIT).await {
            Ok(index) => index,
            Err(error) => {
                log(log_path, UNAVAILABLE, &format!("{source}: index download failed; signature not checked: {}: {}", error.code, error.detail));
                continue;
            }
        };
        let signature_route = Route { url: format!("{}.sig", route.url), proxy: route.proxy };
        let result = match fetch(signature_route, SIGNATURE_LIMIT).await {
            Ok(signature) => verify(&index, &signature, &key).map_err(str::to_owned),
            Err(error) => Err(format!("signature download failed: {}: {}", error.code, error.detail)),
        };
        match result {
            Ok(()) => {
                log(log_path, "plugin_index_signature_verified", &format!("{source}: signature verified"));
                return Ok(index);
            }
            Err(reason) => log(log_path, UNAVAILABLE, &format!("{source}: signature verification failed: {reason}")),
        }
        if !mirror { break; }
        direct_only = true;
        log(log_path, "plugin_index_fallback", "Mirror signature verification failed; retrying the official GitHub origin");
    }
    Err(UNAVAILABLE.into())
}

#[cfg(test)]
mod tests;
