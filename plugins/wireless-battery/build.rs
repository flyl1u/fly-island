use std::{env, fs, path::PathBuf, process::Command};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let root = PathBuf::from(env::var("CARGO_MANIFEST_DIR")?);
    let cache = root.join("target/upstream");
    let pointer = cache.join("active.txt");
    println!("cargo:rerun-if-changed={}", pointer.display());
    if !pointer.is_file() {
        println!("cargo:warning=Preparing embedded BatteryHub reader; the first build needs Git, Rust/MSVC and network access.");
        let status = Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(root.join("Update-Upstream.ps1")).arg("-Destination").arg(&cache)
            .stdout(std::process::Stdio::inherit()).status()?;
        if !status.success() { return Err("Could not build embedded BatteryHub reader".into()); }
    }
    let commit = fs::read_to_string(pointer)?.trim().to_owned();
    if commit.len() != 40 || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid embedded upstream revision".into());
    }
    let version = cache.join("versions").join(commit);
    let mut generated = String::new();
    for (name, file) in [("ENGINE", "batteryhub-json.exe"), ("SOURCE", "source.zip"), ("LICENSE", "LICENSE"), ("METADATA", "upstream.json")] {
        let path = version.join(file).canonicalize()?;
        println!("cargo:rerun-if-changed={}", path.display());
        generated.push_str(&format!("pub const {name}: &[u8] = include_bytes!({:?});\n", path));
    }
    fs::write(PathBuf::from(env::var("OUT_DIR")?).join("bundle.rs"), generated)?;
    Ok(())
}
