use super::*;
use std::collections::VecDeque;

// Existing throwaway public key and signature of INDEX, made with the Tauri signer.
// No signing key or new signatures are needed to exercise the real verifier.
const KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDhBQ0YwRTAzMTYwOTI2QjcKUldTM0pna1dBdzdQaXJnc2o5NThhUm4yN3VoOTJ4TGoxYTd0bnJITXlXa3ZEdHV5OVFCNUlJK3MK";
const SIGNATURE: &[u8] = b"dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVTM0pna1dBdzdQaWs5dW5TaWtKTVZDVkNGZ1Bpbm1qSitUbEZnYytMUS9OTWhSTTdDQTVuSXZYV2xSc2tTZzBodS85UUl0cmtsU3JSUTFVc0EvZEJRT202NGN3b2EzdVFRPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk2MzUwMjgwCWZpbGU6aW5kZXguanNvbgorSjQ3dnlubWFuYVVYVWJMeENmL0h3SXh2V2hXS0dFWUU2RTliNWhzTjVuTEVsL1NFWXhFMFRaN3RvSmpmdEFxNXhaVjduWXZxcW9teUhYUElna3BDdz09Cg==";
const INDEX: &[u8] = b"[{\"id\":\"demo\"}]\n";
const URL: &str = "https://github.com/flyl1u/fly-island/releases/download/plugins-channel/plugins-index.json";

#[test]
fn a_signed_index_passes_and_any_change_fails() {
    let key = parse_key(KEY).unwrap();
    assert!(verify(INDEX, SIGNATURE, &key).is_ok());
    assert!(verify(b"[]\n", SIGNATURE, &key).is_err());
    assert!(verify(INDEX, b"not base64", &key).is_err());
    assert!(parse_key("").is_err());
}

type Reply = (String, Result<Vec<u8>, download::Failure>);

fn bytes(url: &str, content: &[u8]) -> Reply { (url.into(), Ok(content.to_vec())) }

fn error(url: &str, code: &'static str, detail: &str) -> Reply {
    (url.into(), Err(download::Failure { code, detail: detail.into() }))
}

fn sig(url: &str) -> String { format!("{url}.sig") }

fn mirror(index: usize) -> String { format!("{}{URL}", github_sources::MIRRORS[index]) }

/// Run the production route/verification loop with scripted transport results only.
/// Cryptographic verification, retry decisions and diagnostics are real; each request's
/// route and byte limit must match the script.
fn run(name: &str, key: Option<&str>, replies: Vec<Reply>) -> (Result<Vec<u8>, String>, String) {
    let root = std::env::temp_dir().join(format!("fly-island-index-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let log_path = root.join("catalog.log");
    let mut replies = VecDeque::from(replies);
    let result = tauri::async_runtime::block_on(fetch_verified_with(key, routes(URL, None), &log_path, |route, limit| {
        let (expected_url, result) = replies.pop_front().expect("Unexpected index/signature request");
        assert_eq!(route.url, expected_url);
        assert!(route.proxy.is_none());
        assert_eq!(limit, if route.url.ends_with(".sig") { SIGNATURE_LIMIT } else { packages::INDEX_LIMIT });
        std::future::ready(result)
    }));
    assert!(replies.is_empty(), "Not all expected requests were made");
    let log = std::fs::read_to_string(log_path).unwrap();
    assert!(!log.contains(std::str::from_utf8(SIGNATURE).unwrap()), "Signature bytes must not be logged");
    std::fs::remove_dir_all(root).unwrap();
    (result, log)
}

#[test]
fn direct_index_must_pass_the_signature_check() {
    let (result, log) = run("direct-valid", Some(KEY), vec![bytes(URL, INDEX), bytes(&sig(URL), SIGNATURE)]);
    assert_eq!(result.unwrap(), INDEX);
    assert!(log.contains("plugin_index_signature_verified: Official index direct from GitHub: signature verified"), "{log}");
}

#[test]
fn direct_index_without_a_signature_is_rejected() {
    let (result, log) = run("direct-missing", Some(KEY), vec![
        bytes(URL, INDEX), error(&sig(URL), download::HTTP_CLIENT, "HTTP 404"),
    ]);
    assert_eq!(result.unwrap_err(), UNAVAILABLE);
    assert!(log.contains("Official index direct from GitHub: signature verification failed: signature download failed"), "{log}");
    assert!(log.contains("HTTP 404"), "{log}");
}

#[test]
fn direct_index_with_a_wrong_or_malformed_signature_is_rejected() {
    let (result, log) = run("direct-mismatch", Some(KEY), vec![bytes(URL, b"[]\n"), bytes(&sig(URL), SIGNATURE)]);
    assert_eq!(result.unwrap_err(), UNAVAILABLE);
    assert!(log.contains("Signature does not match index or public key"), "{log}");
    let (result, log) = run("direct-malformed", Some(KEY), vec![bytes(URL, INDEX), bytes(&sig(URL), b"not a signature")]);
    assert_eq!(result.unwrap_err(), UNAVAILABLE);
    assert!(log.contains("Malformed signature encoding"), "{log}");
    assert!(!log.contains("not a signature"), "Do not log the received signature");
}

#[test]
fn a_verified_mirror_is_accepted() {
    let mirror = mirror(0);
    let (result, log) = run("mirror-valid", Some(KEY), vec![
        error(URL, download::TIMEOUT, "timeout"),
        bytes(&mirror, INDEX), bytes(&sig(&mirror), SIGNATURE),
    ]);
    assert_eq!(result.unwrap(), INDEX);
    assert!(log.contains("Official index via mirror ghfast.top: signature verified"), "{log}");
}

#[test]
fn invalid_mirror_signature_refetches_and_verifies_the_direct_pair() {
    let mirror = mirror(0);
    let (result, log) = run("mirror-invalid", Some(KEY), vec![
        error(URL, download::TIMEOUT, "timeout"),
        bytes(&mirror, b"[]\n"), bytes(&sig(&mirror), SIGNATURE),
        bytes(URL, INDEX), bytes(&sig(URL), SIGNATURE),
    ]);
    assert_eq!(result.unwrap(), INDEX);
    assert!(log.contains("Official index via mirror ghfast.top: signature verification failed"), "{log}");
    assert!(log.contains("plugin_index_fallback"), "{log}");
    assert!(log.contains("Official index direct from GitHub: signature verified"), "{log}");
}

#[test]
fn mirror_download_failures_also_retry_direct() {
    let (result, log) = run("mirror-unreachable", Some(KEY), vec![
        error(URL, download::TIMEOUT, "timeout"),
        error(&mirror(0), download::TIMEOUT, "timeout"), error(&mirror(1), download::HTTP_SERVER, "HTTP 503"),
        bytes(URL, INDEX), bytes(&sig(URL), SIGNATURE),
    ]);
    assert_eq!(result.unwrap(), INDEX);
    assert!(log.contains("Official index via mirror ghfast.top: index download failed; signature not checked"), "{log}");
    assert!(log.contains("Official index via mirror gh-proxy.com: index download failed; signature not checked"), "{log}");
    assert!(log.contains("Official index direct from GitHub: signature verified"), "{log}");
}

#[test]
fn all_sources_fail_closed_without_a_verified_cache() {
    // Even with syntactically valid JSON, neither unverified index may be returned.
    let second_mirror = mirror(1);
    let (result, log) = run("all-invalid", Some(KEY), vec![
        error(URL, download::TIMEOUT, "timeout"), error(&mirror(0), download::TIMEOUT, "timeout"),
        bytes(&second_mirror, INDEX), error(&sig(&second_mirror), download::HTTP_CLIENT, "HTTP 404"),
        bytes(URL, b"[]\n"), bytes(&sig(URL), SIGNATURE),
    ]);
    assert_eq!(result.unwrap_err(), UNAVAILABLE);
    assert!(log.contains("Official index via mirror gh-proxy.com: signature verification failed"), "{log}");
    assert!(log.contains("Official index direct from GitHub: signature verification failed"), "{log}");
    assert!(!log.contains("plugin_index_signature_verified"), "{log}");
}

#[test]
fn no_embedded_key_means_no_official_download() {
    for (name, key) in [("missing-key", None), ("invalid-key", Some("invalid"))] {
        let (result, log) = run(name, key, vec![]);
        assert_eq!(result.unwrap_err(), UNAVAILABLE);
        assert!(log.contains("Official index: signature verification failed"), "{log}");
    }
}

#[test]
fn proxy_route_order_still_ends_at_direct_github() {
    let proxy = "http://127.0.0.1:7890";
    let routes = routes(URL, Some(proxy));
    assert_eq!(routes.len(), 4);
    assert_eq!(routes[0], Route { url: URL.into(), proxy: Some(proxy.into()) });
    assert_eq!(source_name(&routes[0]), "Official index direct from GitHub (system proxy)");
    assert_eq!(routes[1].url, mirror(0));
    assert_eq!(routes[2].url, mirror(1));
    assert_eq!(routes[3], Route { url: URL.into(), proxy: None });
}
