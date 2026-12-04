//! The plugin index's signature. The index names each package's SHA-256, so whoever serves the
//! index decides what gets installed. Straight from GitHub it is trusted as before; through a
//! mirror it must carry a signature made with the updater key (`plugins-index.json.sig`, written by
//! `scripts/release/release-plugins.mjs`), or the island reads it from GitHub instead.

use base64::Engine;

fn decoded(text: &[u8]) -> Option<String> {
    let text = std::str::from_utf8(text).ok()?.trim();
    String::from_utf8(base64::engine::general_purpose::STANDARD.decode(text).ok()?).ok()
}

/// Whether `signature` (the `.sig` file: base64 of a minisign signature, as `tauri signer sign`
/// writes it) signs `index` under `public_key` (base64 of a minisign public key, as in
/// tauri.conf.json's `plugins.updater.pubkey`). Anything malformed is simply not signed.
pub(super) fn signed(index: &[u8], signature: &[u8], public_key: &str) -> bool {
    let (Some(key), Some(signature)) = (decoded(public_key.as_bytes()), decoded(signature)) else { return false };
    let (Ok(key), Ok(signature)) = (minisign_verify::PublicKey::decode(&key), minisign_verify::Signature::decode(&signature)) else { return false };
    key.verify(index, &signature, true).is_ok()
}

/// The updater public key this build ships with; none in a build that cannot update.
pub(super) fn public_key(app: &tauri::AppHandle) -> Option<String> {
    let key = app.config().plugins.0.get("updater")?.get("pubkey")?.as_str()?.trim().to_owned();
    (!key.is_empty()).then_some(key)
}

#[cfg(test)]
mod tests {
    use super::signed;

    // A throwaway key pair made with `tauri signer generate`, and `tauri signer sign` of INDEX.
    const KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDhBQ0YwRTAzMTYwOTI2QjcKUldTM0pna1dBdzdQaXJnc2o5NThhUm4yN3VoOTJ4TGoxYTd0bnJITXlXa3ZEdHV5OVFCNUlJK3MK";
    const SIGNATURE: &[u8] = b"dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVTM0pna1dBdzdQaWs5dW5TaWtKTVZDVkNGZ1Bpbm1qSitUbEZnYytMUS9OTWhSTTdDQTVuSXZYV2xSc2tTZzBodS85UUl0cmtsU3JSUTFVc0EvZEJRT202NGN3b2EzdVFRPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk2MzUwMjgwCWZpbGU6aW5kZXguanNvbgorSjQ3dnlubWFuYVVYVWJMeENmL0h3SXh2V2hXS0dFWUU2RTliNWhzTjVuTEVsL1NFWXhFMFRaN3RvSmpmdEFxNXhaVjduWXZxcW9teUhYUElna3BDdz09Cg==";
    const INDEX: &[u8] = b"[{\"id\":\"demo\"}]\n";

    #[test]
    fn a_signed_index_passes_and_any_change_fails() {
        assert!(signed(INDEX, SIGNATURE, KEY));
        assert!(!signed(b"[{\"id\":\"evil\"}]\n", SIGNATURE, KEY));
        assert!(!signed(INDEX, b"not base64", KEY));
        assert!(!signed(INDEX, SIGNATURE, ""));
    }
}
