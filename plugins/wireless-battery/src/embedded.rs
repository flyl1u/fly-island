use std::{fs, io::Read, path::{Path, PathBuf}, sync::OnceLock};
include!(concat!(env!("OUT_DIR"), "/bundle.rs"));

static HASH: OnceLock<String> = OnceLock::new();

pub fn extract(root: &Path, include_source: bool) -> Result<PathBuf, String> {
    let hash = HASH.get_or_init(|| fly_island_plugin_sdk::sha256(ENGINE).iter().map(|b| format!("{b:02x}")).collect());
    let directory = root.join("bundled").join(hash);
    fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    for (name, bytes) in [("batteryhub-json.exe", ENGINE), ("source.zip", SOURCE), ("LICENSE", LICENSE), ("upstream.json", METADATA)] {
        if !include_source && name != "batteryhub-json.exe" { break; }
        let path = directory.join(name);
        if matches_embedded(&path, bytes) { continue; }
        let temporary = directory.join(format!("{name}.{}.pending", std::process::id()));
        fs::write(&temporary, bytes).map_err(|e| e.to_string())?;
        // A content-addressed directory avoids replacing another version's running reader.
        if path.exists() { fs::remove_file(&path).map_err(|e| e.to_string())?; }
        fs::rename(temporary, path).map_err(|e| e.to_string())?;
    }
    Ok(directory.join("batteryhub-json.exe"))
}

fn matches_embedded(path: &Path, bytes: &[u8]) -> bool {
    let Ok(mut file) = fs::File::open(path) else { return false; };
    if !file.metadata().is_ok_and(|info| info.len() == bytes.len() as u64) { return false; }
    let mut buffer = [0; 16 * 1024];
    bytes.chunks(buffer.len()).all(|chunk| {
        let part = &mut buffer[..chunk.len()];
        file.read_exact(part).is_ok() && part == chunk
    }) && matches!(file.read(&mut buffer[..1]), Ok(0))
}

#[cfg(test)] mod tests {
    use super::*;
    #[test] fn extracts_without_an_adjacent_executable_and_repairs_damage() {
        let root = std::env::temp_dir().join(format!("fly-embedded-{}", std::process::id()));
        let exe = extract(&root, true).expect("extract");
        assert_eq!(fs::read(&exe).expect("reader"), ENGINE);
        fs::write(&exe, b"damaged").expect("fixture");
        assert_eq!(extract(&root, false).expect("repair"), exe);
        assert_eq!(fs::read(exe).expect("reader"), ENGINE);
        fs::remove_dir_all(root).expect("cleanup");
    }
    #[test] fn oversized_existing_files_are_rejected_before_reading() {
        let path = std::env::temp_dir().join(format!("fly-embedded-oversized-{}", std::process::id()));
        let file = fs::File::create(&path).expect("fixture");
        file.set_len(1024 * 1024 * 1024).expect("sparse fixture");
        drop(file);
        assert!(!matches_embedded(&path, b"expected"));
        fs::remove_file(path).expect("cleanup");
    }
}
