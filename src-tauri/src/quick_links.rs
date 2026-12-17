//! Discover a site's own icon for the quick-links plugin, the way the MONKNOW new-tab extension
//! does it: read the page's `<link rel="…icon">` tags, its web app manifest, the usual
//! `/apple-touch-icon.png` paths and `/favicon.ico`, then measure what each candidate really is
//! (PNG/ICO/WebP/GIF/JPEG header, or an SVG that turns out to wrap a tiny embedded bitmap) and
//! rank the marks by their true pixel edge instead of what the markup claims.
//!
//! A second command probes the free high-resolution icon services (icon.horse, favicon.im), which
//! carry the 128–256px artwork a 16px favicon never has. Both are kept apart so the tile paints
//! from the site's own icons at once and upgrades later.
//!
//! Downloads go through the system curl (see holidays.rs) because the Rust HTTP client hits TLS
//! fingerprint problems on some networks.

use std::collections::HashSet;
use std::io::Cursor;
use std::process::Command;
use std::sync::mpsc;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use regex::Regex;

/// One icon a page or a service offers, with the size it really has.
#[derive(Clone, serde::Serialize)]
pub struct SiteIcon {
    pub url: String,
    pub width: u32,
    pub height: u32,
    /// True for a real vector mark, which stays sharp at any tile size.
    pub vector: bool,
    /// Ranking key: real edge in pixels, or `SHARP_EDGE` for a vector.
    pub score: u32,
}

/// A mark with at least this many real pixels is sharp on a 48px tile even at 2× pixel density.
const SHARP_EDGE: u32 = 120;
const MAX_BODY: usize = 600_000;
const MAX_IMAGE_BYTES: usize = 1_500_000;
const MAX_MANIFEST_BODY: usize = 200_000;
const MAX_CANDIDATES: usize = 16;
const PAGE_TIMEOUT: &str = "8";
const ICON_TIMEOUT: &str = "5";
/// The services crawl on first request, so their first answer can take a while.
const PROVIDER_TIMEOUT: &str = "12";
const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
     (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/// A candidate before it is downloaded and measured.
struct Candidate {
    url: String,
    /// The edge its markup declares (0 when it declares none), used only to order the work.
    declared: u32,
    timeout: &'static str,
}

struct Patterns {
    link: Regex,
    rel: Regex,
    href: Regex,
    sizes: Regex,
    manifest_block: Regex,
    manifest_src: Regex,
    attr_width: Regex,
    attr_height: Regex,
    view_box: Regex,
}

impl Patterns {
    fn new() -> Result<Self, String> {
        let build = |source: &str| {
            Regex::new(source).map_err(|error| format!("图标解析规则无效：{error}"))
        };
        Ok(Self {
            link: build(r"(?is)<link\b[^>]*>")?,
            rel: build(r#"(?is)\brel\s*=\s*["']([^"']*)["']"#)?,
            href: build(r#"(?is)\bhref\s*=\s*["']([^"']*)["']"#)?,
            sizes: build(r#"(?is)\bsizes\s*=\s*["']([^"']*)["']"#)?,
            manifest_block: build(r"(?is)\{[^{}]*\}")?,
            manifest_src: build(r#""src"\s*:\s*"([^"]+)""#)?,
            attr_width: build(r#"(?is)\bwidth\s*=\s*["']\s*([\d.]+)"#)?,
            attr_height: build(r#"(?is)\bheight\s*=\s*["']\s*([\d.]+)"#)?,
            view_box: build(
                r#"(?is)\bviewBox\s*=\s*["'][\d.+-]+[\s,]+[\d.+-]+[\s,]+([\d.]+)[\s,]+([\d.]+)["']"#,
            )?,
        })
    }
}

fn curl_path() -> String {
    std::env::var("WINDIR")
        .map(|root| format!("{root}\\System32\\curl.exe"))
        .unwrap_or_else(|_| "curl.exe".to_string())
}

fn truncate_to(text: &mut String, max: usize) {
    if text.len() <= max {
        return;
    }
    let mut cut = max;
    while cut > 0 && !text.is_char_boundary(cut) {
        cut -= 1;
    }
    text.truncate(cut);
}

/// Raw bytes from a URL; the caller decides whether they are markup or an image.
fn download_bytes(url: &str, timeout: &str) -> Result<Vec<u8>, String> {
    let mut command = Command::new(curl_path());
    #[cfg(windows)]
    command.creation_flags(crate::system::CREATE_NO_WINDOW);
    let output = command
        .args([
            "-q",
            "-fsSL",
            "--compressed",
            "--proto",
            "=http,https",
            "--proto-redir",
            "=http,https",
            "--max-time",
            timeout,
            "--max-redirs",
            "5",
            "--max-filesize",
            "1500000",
            "-A",
            USER_AGENT,
            "--",
            url,
        ])
        .output()
        .map_err(|error| format!("无法启动 curl：{error}"))?;
    if !output.status.success() {
        let reason = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if reason.is_empty() { "下载失败".to_string() } else { reason });
    }
    let mut bytes = output.stdout;
    bytes.truncate(MAX_IMAGE_BYTES);
    Ok(bytes)
}

fn download(url: &str) -> Result<String, String> {
    let bytes = download_bytes(url, PAGE_TIMEOUT)?;
    let mut body = String::from_utf8_lossy(&bytes).into_owned();
    truncate_to(&mut body, MAX_BODY);
    Ok(body)
}

/// The largest square edge a `sizes` attribute names ("512x512", "16x16 32x32", "any").
fn declared_size(value: Option<&str>) -> u32 {
    let Some(value) = value else { return 0 };
    let mut best = 0;
    for token in value.split_whitespace() {
        let edge = token.split('x').next().unwrap_or_default().trim();
        if let Ok(number) = edge.parse::<u32>() {
            best = best.max(number);
        }
    }
    best
}

/// Absolute http(s) address for an icon href, or None for data:, mailto: and broken values.
fn absolute(base: &str, href: &str) -> Option<String> {
    let href = href.trim();
    if href.is_empty() || href.starts_with("data:") || href.starts_with("javascript:") {
        return None;
    }
    let base = reqwest::Url::parse(base).ok()?;
    let joined = base.join(href).ok()?;
    match joined.scheme() {
        "http" | "https" => Some(joined.to_string()),
        _ => None,
    }
}

/// Icon links a HTML page declares, with the size each one advertises.
fn icons_in_html(patterns: &Patterns, html: &str, base: &str) -> (Vec<Candidate>, Option<String>) {
    let mut icons = Vec::new();
    let mut manifest = None;
    for tag in patterns.link.find_iter(html) {
        let tag = tag.as_str();
        let Some(rel) = patterns.rel.captures(tag).and_then(|item| item.get(1)) else { continue };
        let rel = rel.as_str().to_lowercase();
        let href = patterns.href.captures(tag).and_then(|item| item.get(1));
        if rel.split_whitespace().any(|token| token == "manifest") {
            if let Some(url) = href.and_then(|value| absolute(base, value.as_str())) {
                manifest.get_or_insert(url);
            }
            continue;
        }
        let is_icon = rel.split_whitespace().any(|token| token.ends_with("icon"));
        if !is_icon {
            continue;
        }
        let Some(url) = href.and_then(|value| absolute(base, value.as_str())) else { continue };
        let size = declared_size(patterns.sizes.captures(tag).and_then(|item| item.get(1)).map(|m| m.as_str()));
        icons.push(Candidate { url, declared: size, timeout: ICON_TIMEOUT });
    }
    (icons, manifest)
}

/// Icons a web app manifest lists, usually the 192px and 512px Android tiles.
fn icons_in_manifest(patterns: &Patterns, manifest: &str, base: &str) -> Vec<Candidate> {
    let mut icons = Vec::new();
    for block in patterns.manifest_block.find_iter(manifest) {
        let block = block.as_str();
        let Some(src) = patterns.manifest_src.captures(block).and_then(|item| item.get(1)) else { continue };
        let Some(url) = absolute(base, src.as_str()) else { continue };
        let size = declared_size(patterns.sizes.captures(block).and_then(|item| item.get(1)).map(|m| m.as_str()));
        icons.push(Candidate { url, declared: size, timeout: ICON_TIMEOUT });
    }
    icons
}

/// `www.` is noise for the icon services, which are keyed by the bare site.
fn bare_host(host: &str) -> &str {
    host.strip_prefix("www.").unwrap_or(host)
}

/// The usual places a site parks its touch icon, even when it never links them from the markup.
fn default_paths(origin: &str) -> Vec<Candidate> {
    ["/apple-touch-icon.png", "/apple-touch-icon-precomposed.png"]
        .iter()
        .map(|path| Candidate { url: format!("{origin}{path}"), declared: 180, timeout: ICON_TIMEOUT })
        .collect()
}

/// Free services that keep larger artwork than the site itself publishes.
fn provider_icons(host: &str) -> Vec<Candidate> {
    let bare = bare_host(host);
    vec![
        Candidate { url: format!("https://icon.horse/icon/{bare}?size=256"), declared: 256, timeout: PROVIDER_TIMEOUT },
        Candidate { url: format!("https://favicon.im/{bare}?larger=true"), declared: 256, timeout: PROVIDER_TIMEOUT },
    ]
}

/// The size a downloaded mark actually has; `vector` marks have no fixed pixels.
fn svg_size(patterns: &Patterns, bytes: &[u8]) -> Option<(u32, u32, bool)> {
    let head: &[u8] = &bytes[..bytes.len().min(24_000)];
    let text = String::from_utf8_lossy(head);
    let lower = text.to_ascii_lowercase();
    let start = lower.find("<svg")?;
    let end = lower[start..].find('>').map(|offset| start + offset)?;
    let tag = &text[start..=end];
    // An embedded bitmap is only as sharp as the pixels it wraps; `<path>`/`<circle>` stay vector.
    let vector = !lower.contains("<image");
    let edge = |pattern: &Regex| {
        pattern.captures(tag).and_then(|item| item.get(1))
            .and_then(|value| value.as_str().parse::<f64>().ok())
            .map(|value| value.round() as u32)
            .filter(|value| *value > 0)
    };
    let width = edge(&patterns.attr_width);
    let height = edge(&patterns.attr_height);
    let (width, height) = match (width, height) {
        (Some(width), Some(height)) => (width, height),
        _ => {
            patterns.view_box.captures(tag).and_then(|item| {
                let width = item.get(1)?.as_str().parse::<f64>().ok()?;
                let height = item.get(2)?.as_str().parse::<f64>().ok()?;
                Some((width.round() as u32, height.round() as u32))
            }).unwrap_or((0, 0))
        }
    };
    if width == 0 && height == 0 && !vector {
        return None;
    }
    Some((width, height, vector))
}

/// Largest square an ICO file carries; the `image` crate does not read the container.
fn ico_size(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 6 || &bytes[..4] != b"\x00\x00\x01\x00" {
        return None;
    }
    let count = u16::from_le_bytes([bytes[4], bytes[5]]) as usize;
    let mut best = 0;
    for index in 0..count {
        let offset = 6 + index * 16;
        if offset + 2 > bytes.len() {
            break;
        }
        // A zero byte means 256 pixels.
        let width = if bytes[offset] == 0 { 256 } else { u32::from(bytes[offset]) };
        let height = if bytes[offset + 1] == 0 { 256 } else { u32::from(bytes[offset + 1]) };
        best = best.max(width.min(height));
    }
    (best > 0).then_some((best, best))
}

/// Real pixel size of a downloaded mark.
fn measure(patterns: &Patterns, bytes: &[u8]) -> Option<SiteIcon> {
    if bytes.len() < 8 {
        return None;
    }
    if let Some((width, height, vector)) = svg_size(patterns, bytes) {
        let score = if vector { SHARP_EDGE } else { width.min(height) };
        return Some(SiteIcon { url: String::new(), width, height, vector, score });
    }
    let raster = image::ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()
        .and_then(|reader| reader.into_dimensions().ok())
        .or_else(|| ico_size(bytes));
    let (width, height) = raster?;
    let edge = width.min(height);
    if edge == 0 {
        return None;
    }
    Some(SiteIcon { url: String::new(), width, height, vector: false, score: edge })
}

/// Download and measure every candidate at once, then keep the sharpest marks.
fn probe(patterns: &Patterns, candidates: Vec<Candidate>) -> Vec<SiteIcon> {
    let mut unique = HashSet::new();
    let mut ordered: Vec<Candidate> = candidates
        .into_iter()
        .filter(|candidate| unique.insert(candidate.url.clone()))
        .collect();
    ordered.sort_by_key(|left| std::cmp::Reverse(left.declared));
    ordered.truncate(MAX_CANDIDATES);

    let (sender, receiver) = mpsc::channel::<SiteIcon>();
    std::thread::scope(|scope| {
        for candidate in ordered {
            let sender = sender.clone();
            scope.spawn(move || {
                let Ok(bytes) = download_bytes(&candidate.url, candidate.timeout) else { return };
                if let Some(mut icon) = measure(patterns, &bytes) {
                    icon.url = candidate.url;
                    let _ = sender.send(icon);
                }
            });
        }
        drop(sender);
        let mut icons: Vec<SiteIcon> = receiver.iter().collect();
        // Sharpest first; equal edges keep the wider mark (wordmarks) ahead of the square crop.
        icons.sort_by(|left, right| {
            right.score.cmp(&left.score).then(right.width.cmp(&left.width))
        });
        icons
    })
}

fn origin_of(page_url: &str) -> Result<(String, String), String> {
    let target = reqwest::Url::parse(page_url.trim()).map_err(|_| "网址无效".to_string())?;
    if !matches!(target.scheme(), "http" | "https") {
        return Err("只支持 http 与 https 网址".to_string());
    }
    let host = target.host_str().unwrap_or_default().to_string();
    let origin = match target.port() {
        Some(port) => format!("{}://{host}:{port}", target.scheme()),
        None => format!("{}://{host}", target.scheme()),
    };
    Ok((origin, host))
}

/// What the page itself advertises: declared links, manifest tiles, the usual touch-icon paths
/// and `/favicon.ico`.
fn collect_declared(page_url: &str) -> Result<Vec<SiteIcon>, String> {
    let (origin, _) = origin_of(page_url)?;
    let page = page_url.trim().to_string();
    let patterns = Patterns::new()?;

    let mut candidates = Vec::new();
    // A page that will not load still leaves the default paths worth trying, so download errors
    // only cost us the declared icons.
    if let Ok(html) = download(&page) {
        let (found, manifest) = icons_in_html(&patterns, &html, &page);
        candidates.extend(found);
        if let Some(manifest_url) = manifest {
            if let Ok(body) = download(&manifest_url) {
                let mut body = body;
                truncate_to(&mut body, MAX_MANIFEST_BODY);
                candidates.extend(icons_in_manifest(&patterns, &body, &manifest_url));
            }
        }
    }
    candidates.extend(default_paths(&origin));
    candidates.push(Candidate { url: format!("{origin}/favicon.ico"), declared: 0, timeout: ICON_TIMEOUT });

    Ok(probe(&patterns, candidates))
}

/// The high-resolution services, probed separately so the tile never waits on their crawl.
fn collect_sharp(page_url: &str) -> Result<Vec<SiteIcon>, String> {
    let (_, host) = origin_of(page_url)?;
    if host.is_empty() {
        return Err("网址无效".to_string());
    }
    let patterns = Patterns::new()?;
    Ok(probe(&patterns, provider_icons(&host)))
}

/// Icon candidates for a link's home page, sharpest first.
#[tauri::command]
pub async fn fetch_site_icons(url: String) -> Result<Vec<SiteIcon>, String> {
    tauri::async_runtime::spawn_blocking(move || collect_declared(&url))
        .await
        .map_err(|error| format!("图标抓取失败：{error}"))?
}

/// The same page's mark from the larger icon services, sharpest first.
#[tauri::command]
pub async fn fetch_sharp_icons(url: String) -> Result<Vec<SiteIcon>, String> {
    tauri::async_runtime::spawn_blocking(move || collect_sharp(&url))
        .await
        .map_err(|error| format!("图标抓取失败：{error}"))?
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)* crate::quick_links::fetch_site_icons, crate::quick_links::fetch_sharp_icons,] $($rest)*)
    };
}
pub(crate) use tauri_commands;

#[cfg(test)]
mod tests {
    use super::*;

    fn patterns() -> Patterns {
        Patterns::new().expect("patterns")
    }

    #[test]
    fn declared_sizes_keep_the_largest_edge() {
        assert_eq!(declared_size(Some("512x512")), 512);
        assert_eq!(declared_size(Some("16x16 32x32")), 32);
        assert_eq!(declared_size(Some("any")), 0);
        assert_eq!(declared_size(None), 0);
    }

    #[test]
    fn icon_links_are_absolute_and_scored() {
        let patterns = patterns();
        let html = r#"
            <link rel="shortcut icon" href="/favicon.ico">
            <link rel="apple-touch-icon" sizes="180x180" href="/touch.png">
            <link rel="manifest" href="/site.webmanifest">
            <link rel="stylesheet" href="/style.css">
        "#;
        let (icons, manifest) = icons_in_html(&patterns, html, "https://example.com/a/b");
        assert_eq!(manifest.as_deref(), Some("https://example.com/site.webmanifest"));
        assert_eq!(icons.len(), 2);
        assert_eq!(icons[0].url, "https://example.com/favicon.ico");
        assert_eq!(icons[1].url, "https://example.com/touch.png");
        assert_eq!(icons[1].declared, 180);
    }

    #[test]
    fn manifest_icons_are_read_from_each_entry() {
        let patterns = patterns();
        let body = r#"{"icons":[{"src":"/a-192.png","sizes":"192x192"},{"src":"https://cdn.test/a-512.png","sizes":"512x512"}]}"#;
        let icons = icons_in_manifest(&patterns, body, "https://example.com/site.webmanifest");
        assert_eq!(icons.len(), 2);
        assert_eq!(icons[1].url, "https://cdn.test/a-512.png");
    }

    #[test]
    fn data_uris_are_not_candidates() {
        assert_eq!(absolute("https://example.com/", "data:;base64,="), None);
        assert_eq!(absolute("https://example.com/", ""), None);
    }

    #[test]
    fn origin_keeps_non_default_ports() {
        assert_eq!(
            origin_of("http://localhost:8080/path").expect("origin"),
            ("http://localhost:8080".to_string(), "localhost".to_string())
        );
        assert_eq!(
            origin_of("https://example.com:8443/").expect("origin"),
            ("https://example.com:8443".to_string(), "example.com".to_string())
        );
        // A port equal to the scheme's default is dropped, matching what the browser requests.
        assert_eq!(
            origin_of("https://example.com:443/").expect("origin"),
            ("https://example.com".to_string(), "example.com".to_string())
        );
        assert_eq!(origin_of("ftp://example.com/"), Err("只支持 http 与 https 网址".to_string()));
    }

    #[test]
    fn a_vector_svg_outranks_a_wrapped_bitmap() {
        let patterns = patterns();
        let vector = br#"<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>"#;
        let wrapped = br#"<svg width="32" height="32" viewBox="0 0 32 32"><image href="data:image/png;base64,iVBORw0KGgo="/></svg>"#;
        let sharp = measure(&patterns, vector).expect("vector");
        assert!(sharp.vector);
        assert_eq!(sharp.score, SHARP_EDGE);
        let bitmap = measure(&patterns, wrapped).expect("bitmap");
        assert!(!bitmap.vector);
        assert_eq!(bitmap.score, 32);
    }

    #[test]
    fn png_and_ico_files_are_measured_not_trusted() {
        let patterns = patterns();
        let png = std::fs::read("icons/128x128@2x.png").expect("png fixture");
        let icon = measure(&patterns, &png).expect("png");
        assert_eq!(icon.width, 256);
        assert_eq!(icon.score, 256);

        let ico = std::fs::read("icons/icon.ico").expect("ico fixture");
        let icon = measure(&patterns, &ico).expect("ico");
        assert!(icon.width >= 32, "ico edge {}", icon.width);
        assert!(!icon.vector);
    }
}
