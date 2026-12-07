use std::{
    fs::{File, OpenOptions},
    mem::size_of,
    os::windows::{ffi::OsStrExt, fs::OpenOptionsExt, io::AsRawHandle},
    path::Path,
    process::Command,
};
use windows::{
    core::{PCWSTR, PWSTR},
    Win32::{
        Foundation::{HANDLE, HWND},
        Security::{
            Cryptography::{
                CertGetCertificateContextProperty, CERT_CONTEXT, CERT_SHA1_HASH_PROP_ID,
            },
            WinTrust::{
                WTHelperGetProvSignerFromChain, WTHelperProvDataFromStateData, WinVerifyTrust,
                WINTRUST_ACTION_GENERIC_VERIFY_V2, WINTRUST_DATA, WINTRUST_DATA_0,
                WINTRUST_DATA_PROVIDER_FLAGS, WINTRUST_FILE_INFO, WTD_CACHE_ONLY_URL_RETRIEVAL,
                WTD_CHOICE_FILE, WTD_REVOKE_NONE, WTD_SAFER_FLAG, WTD_STATEACTION_CLOSE,
                WTD_STATEACTION_VERIFY, WTD_UICONTEXT_EXECUTE, WTD_UI_NONE,
            },
        },
    },
};

const TRUSTED_THUMBPRINTS: [&str; 1] = ["5D37C15025DAF2656F152207714B7FA36753540A"];
const SHARE_READ: u32 = 1;

const fn verify_flags() -> WINTRUST_DATA_PROVIDER_FLAGS {
    WINTRUST_DATA_PROVIDER_FLAGS(WTD_SAFER_FLAG.0 | WTD_CACHE_ONLY_URL_RETRIEVAL.0)
}

fn trusted(name: &str) -> bool {
    TRUSTED_THUMBPRINTS.contains(&name.to_ascii_uppercase().as_str())
}

fn thumbprint(certificate: *const CERT_CONTEXT) -> Option<String> {
    let mut hash = [0u8; 20];
    let mut length = hash.len() as u32;
    // SAFETY: The provider owns the live certificate through WTD_STATEACTION_CLOSE.
    unsafe {
        CertGetCertificateContextProperty(
            certificate,
            CERT_SHA1_HASH_PROP_ID,
            Some(hash.as_mut_ptr().cast()),
            &mut length,
        )
    }
    .ok()?;
    (length as usize == hash.len()).then(|| hash.iter().map(|byte| format!("{byte:02X}")).collect())
}

fn verified_thumbprint(path: &Path, opened: &File) -> Option<String> {
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut file = WINTRUST_FILE_INFO {
        cbStruct: size_of::<WINTRUST_FILE_INFO>() as u32,
        pcwszFilePath: PCWSTR(wide.as_ptr()),
        hFile: HANDLE(opened.as_raw_handle()),
        pgKnownSubject: std::ptr::null_mut(),
    };
    let mut data = WINTRUST_DATA {
        cbStruct: size_of::<WINTRUST_DATA>() as u32,
        dwUIChoice: WTD_UI_NONE,
        fdwRevocationChecks: WTD_REVOKE_NONE,
        dwUnionChoice: WTD_CHOICE_FILE,
        Anonymous: WINTRUST_DATA_0 { pFile: &mut file },
        dwStateAction: WTD_STATEACTION_VERIFY,
        dwProvFlags: verify_flags(),
        dwUIContext: WTD_UICONTEXT_EXECUTE,
        pwszURLReference: PWSTR::null(),
        ..Default::default()
    };
    let mut action = WINTRUST_ACTION_GENERIC_VERIFY_V2;
    // SAFETY: File, path and trust structures are live throughout the verification and close calls.
    let status = unsafe {
        WinVerifyTrust(
            HWND::default(),
            &mut action,
            (&mut data as *mut WINTRUST_DATA).cast(),
        )
    };
    let issuer = (status == 0)
        .then(|| {
            // SAFETY: Verified provider data and its signer chain are valid until the close below.
            unsafe {
                let provider = WTHelperProvDataFromStateData(data.hWVTStateData);
                if provider.is_null() {
                    return None;
                }
                let signer = WTHelperGetProvSignerFromChain(provider, 0, false, 0).as_ref()?;
                if signer.csCertChain == 0 {
                    return None;
                }
                let certificate = signer.pasCertChain.as_ref()?.pCert;
                if certificate.is_null() {
                    return None;
                }
                thumbprint(certificate)
            }
        })
        .flatten();
    data.dwStateAction = WTD_STATEACTION_CLOSE;
    // SAFETY: This closes the provider state allocated by the matching verify call.
    let _ = unsafe {
        WinVerifyTrust(
            HWND::default(),
            &mut action,
            (&mut data as *mut WINTRUST_DATA).cast(),
        )
    };
    issuer
}

fn verify(path: &Path) -> Option<File> {
    if !path.is_absolute() || !path.file_name()?.eq_ignore_ascii_case(super::PROCESS) {
        return None;
    }
    let opened = OpenOptions::new()
        .read(true)
        .share_mode(SHARE_READ)
        .open(path)
        .ok()?;
    verified_thumbprint(path, &opened).filter(|hash| trusted(hash))?;
    Some(opened)
}

pub(super) fn start(path: &Path) -> Result<(), String> {
    // Hold the verified launcher open without write/delete sharing until Windows starts it.
    let _verified = verify(path).ok_or("豆包启动器未通过签名校验，请手动打开豆包。")?;
    let parent = path.parent().ok_or("无法读取豆包安装目录。")?;
    Command::new(path)
        .current_dir(parent)
        .spawn()
        .map_err(|error| format!("启动豆包失败：{error}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launch_requires_a_known_verified_certificate() {
        assert!(trusted(TRUSTED_THUMBPRINTS[0]));
        assert!(trusted(&TRUSTED_THUMBPRINTS[0].to_ascii_lowercase()));
        assert!(!trusted(&TRUSTED_THUMBPRINTS[0][..12]));
        assert!(!trusted(""));
        assert!(verify(Path::new("Doubao.exe")).is_none());
        let path = std::env::temp_dir().join(format!("fly-doubao-{}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        let unsigned = path.join(super::super::PROCESS);
        std::fs::write(&unsigned, b"stub").unwrap();
        assert!(verify(&unsigned).is_none());
        std::fs::remove_file(&unsigned).unwrap();
        std::fs::remove_dir(path).unwrap();
    }

    #[test]
    fn trust_uses_only_locally_cached_certificate_chain_data() {
        assert!(verify_flags().contains(WTD_CACHE_ONLY_URL_RETRIEVAL));
        assert!(verify_flags().contains(WTD_SAFER_FLAG));
        assert_eq!(WTD_REVOKE_NONE.0, 0);
    }

    #[test]
    #[ignore = "needs a locally installed Doubao desktop app"]
    fn installed_launcher_has_a_known_verified_certificate() {
        let path = std::env::var_os("FLY_ISLAND_TEST_DOUBAO_LAUNCHER").map_or_else(
            || Path::new(&std::env::var("LOCALAPPDATA").unwrap()).join(r"Doubao\Application\Doubao.exe"),
            std::path::PathBuf::from,
        );
        assert!(verify(&path).is_some());
    }
}
