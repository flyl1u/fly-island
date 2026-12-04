use std::{fs, io::{Read, Write}, path::{Path, PathBuf}, time::Duration};
use sha2::{Digest, Sha256};
use super::{manifest::Asset, PluginError};
use crate::system::github_sources::{self, Route};

pub(super) fn hash(path: &Path) -> std::io::Result<String> {
    let mut file = fs::File::open(path)?;
    let mut digest = Sha256::new();
    let mut buffer = [0; 65536];
    loop {
        let count = file.read(&mut buffer)?;
        if count == 0 { break; }
        digest.update(&buffer[..count]);
    }
    Ok(format!("{:x}", digest.finalize()))
}
pub(super) fn verify(path: &Path, asset: &Asset) -> bool {
    fs::metadata(path).is_ok_and(|m| m.len() == asset.size)
        && hash(path).is_ok_and(|h| h == asset.sha256)
}
const USER_AGENT: &str = "Fly-Island-MediaPlugins/1.0";

/// 测速没有结论时的顺序：GitHub 在国内常常很慢，先走设置允许的加速镜像，最后才直连 GitHub。
/// 文件的大小和 SHA256 都写死在清单里，镜像返回的内容对不上就丢弃、换下一个来源。
pub(super) fn candidate_urls(url: &str) -> Vec<String> {
    let mut urls = github_sources::mirrored(url);
    urls.rotate_left(1);
    urls
}

/// 先让 GitHub 和各加速镜像（直连、经系统代理各一路）赛跑，最快送来开头数据的排在前面
/// （`system/github_sources.rs`）；都没跑完时照旧按 `candidate_urls` 的顺序、走系统代理。
async fn routes(url: &str) -> Vec<Route> {
    let urls = candidate_urls(url);
    let proxy = crate::system::updater::get_updater_proxy();
    let race = github_sources::fastest_first(github_sources::routes(&urls, proxy.as_deref()), github_sources::LARGE_FILE, USER_AGENT).await;
    if race.decided { return race.routes; }
    urls.into_iter().map(|url| Route { url, proxy: proxy.clone() }).collect()
}

/// 安装包自带的文件（`resources/media-plugins`）校验通过就直接用，不联网；
/// 缺失或被改动时才按镜像顺序下载。
pub(super) async fn fetch(directory: &Path, bundled: Option<&Path>, asset: &Asset) -> Result<PathBuf, PluginError> {
    if let Some(path) = bundled.map(|dir| dir.join(asset.name)).filter(|path| verify(path, asset)) {
        return Ok(path);
    }
    fs::create_dir_all(directory)?;
    let target = directory.join(asset.name);
    if verify(&target, asset) { return Ok(target); }
    let builder = || reqwest::Client::builder().user_agent(USER_AGENT)
        .connect_timeout(Duration::from_secs(8)).read_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(90));
    let mut last = PluginError::new("Network", "No download source");
    for route in routes(asset.url).await {
        let client = route.client(builder()).map_err(PluginError::network)?;
        match fetch_from(&client, &route.url, directory, &target, asset).await {
            Ok(path) => return Ok(path),
            Err(error) if error.kind == "Io" => return Err(error),
            Err(error) => last = error,
        }
    }
    Err(last)
}

async fn fetch_from(client: &reqwest::Client, url: &str, directory: &Path, target: &Path, asset: &Asset) -> Result<PathBuf, PluginError> {
    let temp = directory.join(format!("{}.download", asset.name));
    let result = async {
        let mut response = client.get(url).send().await.map_err(PluginError::network)?
            .error_for_status().map_err(PluginError::network)?;
        let mut file = fs::File::create(&temp)?;
        let mut size = 0u64;
        while let Some(chunk) = response.chunk().await.map_err(PluginError::network)? {
            size += chunk.len() as u64;
            if size > asset.size { return Err(PluginError::new("HashMismatch", "Download exceeds pinned size")); }
            file.write_all(&chunk)?;
        }
        file.sync_all()?;
        drop(file);
        if !verify(&temp, asset) { return Err(PluginError::new("HashMismatch", "Downloaded size or SHA256 does not match the pinned manifest")); }
        if target.exists() { fs::remove_file(target)?; }
        fs::rename(&temp, target)?;
        Ok(target.to_path_buf())
    }.await;
    if result.is_err() { let _ = fs::remove_file(&temp); }
    result
}
