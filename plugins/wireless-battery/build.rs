use std::{env, fs, path::PathBuf, process::Command};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let root = PathBuf::from(env::var("CARGO_MANIFEST_DIR")?);
    let cache = root.join("target/upstream");
    let record = root.join("upstream-release.json");
    println!("cargo:rerun-if-changed={}", record.display());
    let record: serde_json::Value = serde_json::from_slice(&fs::read(record)?)?;
    let commit = record["commit"].as_str().ok_or("Missing embedded upstream revision")?;
    if commit.len() != 40 || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid embedded upstream revision".into());
    }
    let version = cache.join("versions").join(commit);
    if !version.join("batteryhub-json.exe").is_file() {
        println!("cargo:warning=Building the pinned BatteryHub reader; the first build needs Git, Rust/MSVC and network access.");
        let status = Command::new("powershell.exe").env_remove("PSModulePath")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(root.join("Update-Upstream.ps1")).arg("-Destination").arg(&cache).arg("-Revision").arg(commit)
            .stdout(std::process::Stdio::inherit()).status()?;
        if !status.success() { return Err("Could not build embedded BatteryHub reader".into()); }
    }
    let mut generated = String::new();
    for (name, file) in [("ENGINE", "batteryhub-json.exe"), ("SOURCE", "source.zip"), ("LICENSE", "LICENSE"), ("METADATA", "upstream.json")] {
        let path = version.join(file).canonicalize()?;
        println!("cargo:rerun-if-changed={}", path.display());
        generated.push_str(&format!("pub const {name}: &[u8] = include_bytes!({:?});\n", path));
    }
    fs::write(PathBuf::from(env::var("OUT_DIR")?).join("bundle.rs"), generated)?;
    Ok(())
}
