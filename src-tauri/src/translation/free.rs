//! Keyless translation services for a word or a short passage, without setting up a
//! language model: Google Translate's public web endpoint, the MyMemory API and
//! Microsoft Translator's public Edge endpoint.
//! None needs an account; any of them can be unreachable on some networks, so every
//! failure names the service and suggests another.

use super::provider::{Provider, ProviderKind};
use reqwest::{Client, Url};
use std::time::Duration;

const GOOGLE_ENDPOINT: &str = "https://translate.googleapis.com/translate_a/single";
const MYMEMORY_ENDPOINT: &str = "https://api.mymemory.translated.net/get";
const MICROSOFT_ENDPOINT: &str = "https://edge.microsoft.com/translate/translatetext";
/// The public endpoint rejects other clients with "Client Browser Version not supported".
const MICROSOFT_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36 Edg/153.0.0.0";
/// MyMemory limits the source to 500 UTF-8 bytes; leave a margin for compatibility.
pub(super) const MYMEMORY_CHUNK: usize = 480;

/// Translates `text` into the target language with a keyless provider.
pub(super) async fn translate(client: &Client, provider: &Provider, text: &str, source: &str, target: &str) -> Result<String, String> {
    let missing = || format!("{} 未返回译文。", provider.name);
    match provider.kind {
        ProviderKind::Google => google(client, provider.name, text, source, target).await?.ok_or_else(missing),
        ProviderKind::MyMemory => {
            let mut output = String::new();
            for piece in split_chunks(text, MYMEMORY_CHUNK) {
                output.push_str(&mymemory(client, provider.name, &piece, source, target, false).await?.ok_or_else(missing)?);
            }
            Ok(output.trim().to_string())
        }
        ProviderKind::Microsoft => microsoft(client, provider.name, text, source, target).await?.ok_or_else(missing),
        ProviderKind::Chat => Err(format!("{} 需要 API 密钥。", provider.name)),
    }
}

pub(super) async fn translate_marked(client: &Client, provider: &Provider, text: &str, source: &str, target: &str) -> Result<Option<String>, String> {
    match provider.kind {
        ProviderKind::Google => google(client, provider.name, text, source, target).await,
        ProviderKind::MyMemory => mymemory(client, provider.name, text, source, target, true).await,
        ProviderKind::Microsoft => microsoft(client, provider.name, text, source, target).await,
        ProviderKind::Chat => Err(format!("{} 需要 API 密钥。", provider.name)),
    }
}

fn network_error(name: &str, error: &reqwest::Error) -> String {
    if error.is_timeout() || error.is_connect() {
        format!("无法连接 {name}，当前网络可能无法访问该服务，请稍后重试或换一个翻译服务。")
    } else {
        format!("{name} 请求失败：{error}")
    }
}

async fn google(client: &Client, name: &str, text: &str, source: &str, target: &str) -> Result<Option<String>, String> {
    let url = Url::parse_with_params(GOOGLE_ENDPOINT, [("client", "gtx"), ("sl", source), ("tl", target), ("dt", "t")])
        .map_err(|error| error.to_string())?;
    // Sent as a form body: a long text would not fit in the query string. Url encodes it
    // the way a form would (reqwest is built without its form feature).
    let body = Url::parse_with_params("http://localhost/", [("q", text)])
        .map_err(|error| error.to_string())?
        .query()
        .unwrap_or_default()
        .to_string();
    let response = client
        .post(url)
        .timeout(Duration::from_secs(15))
        .header(reqwest::header::CONTENT_TYPE, "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .map_err(|error| network_error(name, &error))?;
    if !response.status().is_success() {
        return Err(format!("{name} 返回 HTTP {}，可能请求过于频繁，请稍后重试。", response.status()));
    }
    let value: serde_json::Value = response
        .json()
        .await
        .map_err(|error| format!("无法读取 {name} 结果：{error}"))?;
    Ok(parse_google(&value))
}

/// The response is `[[["译文", "原文", …], …], …]`: one entry per sentence.
fn parse_google(value: &serde_json::Value) -> Option<String> {
    let output: String = value
        .get(0)
        .and_then(|segments| segments.as_array())
        .map(|segments| segments.iter().filter_map(|segment| segment.get(0)?.as_str()).collect())
        .unwrap_or_default();
    let output = output.trim();
    (!output.is_empty()).then(|| output.to_string())
}

async fn mymemory(client: &Client, name: &str, text: &str, source: &str, target: &str, marked: bool) -> Result<Option<String>, String> {
    if text.trim().is_empty() {
        return Ok(Some(text.to_string()));
    }
    let pair_source = if source == "auto" { "autodetect" } else { source };
    let pair = format!("{pair_source}|{target}");
    let url = Url::parse_with_params(MYMEMORY_ENDPOINT, [("q", text), ("langpair", pair.as_str())])
        .map_err(|error| error.to_string())?;
    let response = client
        .get(url)
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|error| network_error(name, &error))?;
    if !response.status().is_success() {
        return Err(format!("{name} 返回 HTTP {}，请稍后重试。", response.status()));
    }
    let value: serde_json::Value = response
        .json()
        .await
        .map_err(|error| format!("无法读取 {name} 结果：{error}"))?;
    if source == "auto" && value["responseDetails"].as_str() == Some("PLEASE SELECT TWO DISTINCT LANGUAGES") {
        return Ok((!marked).then(|| text.to_owned()));
    }
    parse_mymemory(name, &value).map(|translated| translated.map(|translated| {
        // Keeps the line breaks between pieces.
        let trailing: String = text.chars().rev().take_while(|c| c.is_whitespace()).collect();
        format!("{translated}{}", trailing.chars().rev().collect::<String>())
    }))
}

fn parse_mymemory(name: &str, value: &serde_json::Value) -> Result<Option<String>, String> {
    if value.get("quotaFinished").and_then(|quota| quota.as_bool()) == Some(true) {
        return Err(format!("{name} 今日免费额度已用完，请明天再试或换一个翻译服务。"));
    }
    let status = value.get("responseStatus");
    let ok = status.and_then(|s| s.as_i64()) == Some(200) || status.and_then(|s| s.as_str()) == Some("200");
    let translated = value
        .get("responseData")
        .and_then(|data| data.get("translatedText"))
        .and_then(|text| text.as_str())
        .unwrap_or_default()
        .trim();
    if !ok {
        let details = value.get("responseDetails").and_then(|d| d.as_str()).unwrap_or_default();
        return Err(if details.is_empty() { format!("{name} 未返回译文。") } else { format!("{name} 未返回译文：{details}") });
    }
    Ok((!translated.is_empty()).then(|| translated.to_string()))
}

async fn microsoft(client: &Client, name: &str, text: &str, source: &str, target: &str) -> Result<Option<String>, String> {
    if text.trim().is_empty() {
        return Ok(Some(text.to_string()));
    }
    let mut query = vec![("to", microsoft_language(target)), ("isEnterpriseClient", "false")];
    if source != "auto" {
        query.push(("from", microsoft_language(source)));
    }
    let url = Url::parse_with_params(MICROSOFT_ENDPOINT, query).map_err(|error| error.to_string())?;
    let body = serde_json::to_string(&[text]).map_err(|error| error.to_string())?;
    let response = client
        .post(url)
        .timeout(Duration::from_secs(20))
        .header(reqwest::header::USER_AGENT, MICROSOFT_USER_AGENT)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body)
        .send()
        .await
        .map_err(|error| network_error(name, &error))?;
    let status = response.status();
    if !status.is_success() {
        return Err(if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
            format!("{name} 请求过于频繁，请稍后重试或换一个翻译服务。")
        } else {
            format!("{name} 返回 HTTP {status}，请稍后重试。")
        });
    }
    let value: serde_json::Value = response
        .json()
        .await
        .map_err(|error| format!("无法读取 {name} 结果：{error}"))?;
    Ok(parse_microsoft(&value))
}

/// Microsoft names Chinese by script (`zh-Hans` / `zh-Hant`); other app codes match.
fn microsoft_language(code: &str) -> &str {
    match code {
        "zh-CN" => "zh-Hans",
        "zh-TW" => "zh-Hant",
        other => other,
    }
}

/// The response is `[{"translations": [{"text": "译文", …}], …}]`.
fn parse_microsoft(value: &serde_json::Value) -> Option<String> {
    let translated = value
        .get(0)
        .and_then(|entry| entry.get("translations"))
        .and_then(|translations| translations.get(0))
        .and_then(|translation| translation.get("text"))
        .and_then(|text| text.as_str())
        .unwrap_or_default()
        .trim();
    (!translated.is_empty()).then(|| translated.to_string())
}

/// Splits `text` into pieces of at most `limit` bytes, preferring line ends, then
/// sentence ends, then spaces, so each piece still reads as a whole.
fn split_chunks(text: &str, limit: usize) -> Vec<String> {
    let mut pieces = Vec::new();
    let mut rest = text;
    while rest.len() > limit {
        let end = rest.floor_char_boundary(limit);
        let window = &rest[..end];
        let cut = [|c: char| c == '\n', |c: char| ".!?。！？；;".contains(c), |c: char| c.is_whitespace() || "，,".contains(c)]
            .iter()
            .find_map(|is_break| window.char_indices().rev()
                .find(|&(at, c)| at > limit / 4 && is_break(c))
                .map(|(at, c)| at + c.len_utf8()))
            .unwrap_or(end);
        pieces.push(rest[..cut].to_owned());
        rest = &rest[cut..];
    }
    if !rest.is_empty() {
        pieces.push(rest.to_owned());
    }
    pieces
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn google_joins_sentences_and_reports_an_empty_answer() {
        let reply = json!([[["你好。\n", "Hello.\n"], ["再见。", "Bye."]], null, "en"]);
        assert_eq!(parse_google(&reply).unwrap(), "你好。\n再见。");
        assert_eq!(parse_google(&json!([[]])), None);
        assert_eq!(parse_google(&json!(null)), None);
    }

    #[test]
    fn mymemory_accepts_status_200_and_reports_quota_and_errors() {
        let ok = json!({ "responseData": { "translatedText": "你好" }, "responseStatus": 200 });
        assert_eq!(parse_mymemory("MyMemory", &ok).unwrap().unwrap(), "你好");
        assert_eq!(parse_mymemory("MyMemory", &json!({"responseStatus": 200})).unwrap(), None);
        let quota = json!({ "quotaFinished": true, "responseStatus": 429 });
        assert!(parse_mymemory("MyMemory", &quota).unwrap_err().contains("额度"));
        let too_long = json!({ "responseData": { "translatedText": "QUERY LENGTH LIMIT" }, "responseStatus": "403", "responseDetails": "QUERY LENGTH LIMIT" });
        assert!(parse_mymemory("MyMemory", &too_long).is_err());
    }

    #[test]
    fn microsoft_reads_the_first_translation_and_maps_chinese_codes() {
        let reply = json!([{ "detectedLanguage": { "language": "en" }, "translations": [{ "text": " 你好 ", "to": "zh-Hans" }] }]);
        assert_eq!(parse_microsoft(&reply).unwrap(), "你好");
        assert_eq!(parse_microsoft(&json!([])), None);
        assert_eq!(parse_microsoft(&json!([{ "translations": [] }])), None);
        assert_eq!(microsoft_language("zh-CN"), "zh-Hans");
        assert_eq!(microsoft_language("zh-TW"), "zh-Hant");
        assert_eq!(microsoft_language("ja"), "ja");
    }

    #[test]
    fn long_text_splits_at_natural_breaks_within_the_limit() {
        let text = format!("{}\n{}", "a".repeat(300), "b. ".repeat(200));
        let pieces = split_chunks(&text, 480);
        assert!(pieces.iter().all(|piece| piece.chars().count() <= 480));
        assert_eq!(pieces.concat(), text);
        assert!(pieces[0].ends_with('\n'));
        assert_eq!(split_chunks("short", 480), vec!["short".to_string()]);
        let unbroken = "x".repeat(1000);
        assert_eq!(split_chunks(&unbroken, 480).concat(), unbroken);
        let multibyte = "こんにちは🙂".repeat(100);
        let pieces = split_chunks(&multibyte, 480);
        assert!(pieces.iter().all(|piece| piece.len() <= 480));
        assert_eq!(pieces.concat(), multibyte);
    }
}
