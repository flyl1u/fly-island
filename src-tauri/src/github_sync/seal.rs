//! The uploaded envelope: a plain backup, or one sealed with the user's passphrase.

use base64::{engine::general_purpose::STANDARD, Engine as _};
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM};
use ring::pbkdf2;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::num::NonZeroU32;

use crate::config_transfer::{self, ConfigBackup};

const FORMAT: &str = "fly-island-github-sync";
const VERSION: u32 = 1;
const AAD: &[u8] = b"fly-island-github-sync-v1";
const PBKDF2_ITERATIONS: u32 = 210_000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Envelope<'a> {
    format: &'static str,
    version: u32,
    sealed: bool,
    device: &'a str,
    created_at: &'a str,
    backup_hash: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    kdf: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    salt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    nonce: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    ciphertext: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    backup: Option<Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Opened {
    format: String,
    version: u32,
    pub sealed: bool,
    pub created_at: String,
    pub backup_hash: String,
    kdf: Option<String>,
    salt: Option<String>,
    nonce: Option<String>,
    ciphertext: Option<String>,
    backup: Option<Value>,
}

pub(super) fn seal(backup: &ConfigBackup, device: &str, created_at: &str,
    passphrase: Option<&str>,
) -> Result<Vec<u8>, String> {
    let hash = config_transfer::backup_hash(backup)?;
    let plain = serde_json::to_vec(backup).map_err(|e| e.to_string())?;
    seal_bytes(&plain, &hash, device, created_at, passphrase)
}

fn seal_bytes(plain: &[u8], hash: &str, device: &str, created_at: &str,
    passphrase: Option<&str>,
) -> Result<Vec<u8>, String> {
    let mut envelope = Envelope {
        format: FORMAT, version: VERSION, sealed: false, device, created_at,
        backup_hash: hash, kdf: None, salt: None, nonce: None, ciphertext: None, backup: None,
    };
    match passphrase.filter(|value| !value.is_empty()) {
        None => envelope.backup = Some(serde_json::from_slice(plain).map_err(|e| e.to_string())?),
        Some(passphrase) => {
            let mut salt = [0u8; 16];
            let mut nonce = [0u8; 12];
            getrandom::fill(&mut salt).map_err(|e| e.to_string())?;
            getrandom::fill(&mut nonce).map_err(|e| e.to_string())?;
            let key = derive_key(passphrase, &salt)?;
            let mut sealed = plain.to_vec();
            LessSafeKey::new(UnboundKey::new(&AES_256_GCM, &key).map_err(|_| "githubSync:sealFailed")?)
                .seal_in_place_append_tag(Nonce::assume_unique_for_key(nonce), Aad::from(AAD), &mut sealed)
                .map_err(|_| "githubSync:sealFailed")?;
            envelope.sealed = true;
            envelope.kdf = Some("pbkdf2-hmac-sha256");
            envelope.salt = Some(STANDARD.encode(salt));
            envelope.nonce = Some(STANDARD.encode(nonce));
            envelope.ciphertext = Some(STANDARD.encode(sealed));
        }
    }
    serde_json::to_vec_pretty(&envelope).map_err(|e| e.to_string())
}

pub(super) fn open(bytes: &[u8]) -> Result<Opened, String> {
    if bytes.len() > super::model::MAX_REMOTE_BYTES {
        return Err("githubSync:tooLarge".into());
    }
    let envelope: Opened = serde_json::from_slice(bytes).map_err(|_| "githubSync:remoteCorrupt")?;
    if envelope.format != FORMAT || envelope.version != VERSION {
        return Err("githubSync:remoteCorrupt".into());
    }
    if envelope.backup_hash.is_empty() || envelope.backup_hash.len() > 128
        || envelope.created_at.len() > 64 {
        return Err("githubSync:remoteCorrupt".into());
    }
    Ok(envelope)
}

impl Opened {
    pub(super) fn decrypt(&self, passphrase: Option<&str>) -> Result<ConfigBackup, String> {
        if !self.sealed {
            let backup = self.backup.clone().ok_or_else(|| "githubSync:remoteCorrupt".to_string())?;
            let bytes = serde_json::to_vec(&backup).map_err(|e| e.to_string())?;
            return config_transfer::parse_backup(&bytes);
        }
        if self.kdf.as_deref() != Some("pbkdf2-hmac-sha256") {
            return Err("githubSync:remoteCorrupt".into());
        }
        let passphrase = passphrase.filter(|value| !value.is_empty())
            .ok_or_else(|| "githubSync:passphraseMissing".to_string())?;
        let salt = decode(self.salt.as_deref())?;
        let nonce = decode(self.nonce.as_deref())?;
        let ciphertext = decode(self.ciphertext.as_deref())?;
        if salt.len() != 16 || nonce.len() != 12 || ciphertext.len() < 16 {
            return Err("githubSync:remoteCorrupt".into());
        }
        let key = derive_key(passphrase, &salt)?;
        let nonce: [u8; 12] = nonce.as_slice().try_into()
            .map_err(|_| "githubSync:remoteCorrupt".to_string())?;
        let mut plain = ciphertext;
        let opened = LessSafeKey::new(UnboundKey::new(&AES_256_GCM, &key)
            .map_err(|_| "githubSync:remoteCorrupt")?)
            .open_in_place(Nonce::assume_unique_for_key(nonce), Aad::from(AAD), &mut plain)
            .map_err(|_| "githubSync:passphraseWrong")?;
        config_transfer::parse_backup(opened)
    }
}

fn decode(value: Option<&str>) -> Result<Vec<u8>, String> {
    STANDARD.decode(value.ok_or("githubSync:remoteCorrupt")?)
        .map_err(|_| "githubSync:remoteCorrupt".into())
}

fn derive_key(passphrase: &str, salt: &[u8]) -> Result<[u8; 32], String> {
    let mut key = [0u8; 32];
    let iterations = NonZeroU32::new(PBKDF2_ITERATIONS).ok_or("githubSync:sealFailed")?;
    pbkdf2::derive(pbkdf2::PBKDF2_HMAC_SHA256, iterations, salt, passphrase.as_bytes(), &mut key);
    Ok(key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_plain_envelope_round_trips() {
        let bytes = seal_bytes(b"{\"a\":1}", "hash", "PC", "2026-12-05T00:00:00Z", None).unwrap();
        let opened = open(&bytes).unwrap();
        assert!(!opened.sealed);
        assert_eq!(opened.backup_hash, "hash");
        assert_eq!(opened.decrypt(None).err().unwrap(), "configTransfer:wrongApp");
    }

    #[test]
    fn a_sealed_envelope_needs_the_same_passphrase() {
        let bytes = seal_bytes(b"{\"a\":1}", "hash", "PC", "2026-12-05T00:00:00Z", Some("secret")).unwrap();
        let opened = open(&bytes).unwrap();
        assert!(opened.sealed);
        assert_eq!(opened.decrypt(None).err().unwrap(), "githubSync:passphraseMissing");
        assert_eq!(opened.decrypt(Some("wrong")).err().unwrap(), "githubSync:passphraseWrong");
        assert_eq!(opened.decrypt(Some("secret")).err().unwrap(), "configTransfer:wrongApp");
    }

    #[test]
    fn the_hash_is_visible_without_the_passphrase() {
        let bytes = seal_bytes(b"{\"a\":1}", "abc123", "PC", "2026-12-05T00:00:00Z", Some("secret")).unwrap();
        let opened = open(&bytes).unwrap();
        assert_eq!(opened.backup_hash, "abc123");
    }

    #[test]
    fn a_foreign_file_is_not_a_backup() {
        assert_eq!(open(b"{}").err().unwrap(), "githubSync:remoteCorrupt");
        assert_eq!(open(b"not json").err().unwrap(), "githubSync:remoteCorrupt");
    }
}
