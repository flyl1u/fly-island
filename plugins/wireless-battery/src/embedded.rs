use std::{fs, path::{Path, PathBuf}};
include!(concat!(env!("OUT_DIR"), "/bundle.rs"));

pub fn extract(root: &Path) -> Result<PathBuf, String> {
    let hash: String = fly_island_plugin_sdk::sha256(ENGINE).iter().map(|b| format!("{b:02x}")).collect();
    let directory = root.join("bundled").join(hash);
    fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    for (name, bytes) in [("batteryhub-json.exe", ENGINE), ("source.zip", SOURCE), ("LICENSE", LICENSE), ("upstream.json", METADATA)] {
        let path = directory.join(name);
        if fs::read(&path).is_ok_and(|existing| existing == bytes) { continue; }
        let temporary = directory.join(format!("{name}.{}.pending", std::process::id()));
        fs::write(&temporary, bytes).map_err(|e| e.to_string())?;
        // A content-addressed directory avoids replacing another version's running reader.
        if path.exists() { fs::remove_file(&path).map_err(|e| e.to_string())?; }
        fs::rename(temporary, path).map_err(|e| e.to_string())?;
    }
    Ok(directory.join("batteryhub-json.exe"))
}

#[cfg(test)] mod tests {
    use super::*;
    #[test] fn extracts_without_an_adjacent_executable_and_repairs_damage() {
        let root = std::env::temp_dir().join(format!("fly-embedded-{}", std::process::id()));
        let exe = extract(&root).expect("extract");
        assert_eq!(fs::read(&exe).expect("reader"), ENGINE);
        fs::write(&exe, b"damaged").expect("fixture");
        assert_eq!(extract(&root).expect("repair"), exe);
        assert_eq!(fs::read(exe).expect("reader"), ENGINE);
        fs::remove_dir_all(root).expect("cleanup");
    }
}
