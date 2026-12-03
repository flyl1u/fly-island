use super::{chat, client, direction, find_provider, free, parse_completion, ProviderKind, MAX_CHARACTERS};

const MAX_ITEMS: usize = 32;

#[tauri::command]
pub(crate) async fn translate_text_batch(
    texts: Vec<String>,
    direction: String,
    provider: Option<String>,
    base_url: Option<String>,
    model: Option<String>,
) -> Result<Option<Vec<String>>, String> {
    if texts.is_empty() || texts.iter().any(|text| text.trim().is_empty()) {
        return Err("请输入要翻译的内容。".to_string());
    }
    if texts.len() > MAX_ITEMS || texts.iter().map(|text| text.chars().count()).sum::<usize>() > MAX_CHARACTERS {
        return Ok(None);
    }
    let automatic_pair = matches!(direction.as_str(), "auto" | "auto/auto");
    let sample = if automatic_pair { texts.join("\n") } else { String::new() };
    let (source, target) = direction::languages(&direction, &sample).ok_or("不支持的翻译方向。")?;
    let provider = find_provider(provider.as_deref())?;
    if source == target {
        return Ok(Some(texts));
    }

    if provider.kind == ProviderKind::Chat {
        let input = serde_json::to_string(&texts.iter().enumerate().collect::<Vec<_>>()).map_err(|error| error.to_string())?;
        let source = (!automatic_pair && source != "auto").then(|| direction::language_name(source));
        let request = chat::Request::new(provider, base_url.as_deref(), model.as_deref())?;
        let response = request.complete(source, direction::language_name(target), &input, true).await?;
        return Ok(parse_completion(provider, &response).ok().and_then(|output| parse_numbered(&output, texts.len())));
    }

    let Some(input) = marked_text(&texts) else { return Ok(None) };
    if (provider.kind == ProviderKind::MyMemory && input.len() > free::MYMEMORY_CHUNK)
        || input.chars().count() > MAX_CHARACTERS {
        return Ok(None);
    }
    let source = if automatic_pair && provider.kind == ProviderKind::Google { "auto" } else { source };
    let output = free::translate_marked(client()?, provider, &input, source, target).await?;
    Ok(output.and_then(|output| parse_marked(&output, texts.len())))
}

fn parse_numbered(output: &str, count: usize) -> Option<Vec<String>> {
    let entries: Vec<(usize, String)> = serde_json::from_str(output).ok()?;
    if entries.len() != count { return None; }
    let mut texts = vec![None; count];
    for (id, text) in entries {
        let entry = texts.get_mut(id)?;
        if entry.is_some() || text.trim().is_empty() { return None; }
        *entry = Some(text);
    }
    texts.into_iter().collect()
}

fn has_marker(text: &str) -> bool {
    text.contains("[[#") || text.contains("[[/")
}

fn marked_text(texts: &[String]) -> Option<String> {
    if texts.iter().any(|text| has_marker(text)) { return None; }
    Some(texts.iter().enumerate().map(|(id, text)| format!("[[#{id}]] {text} [[/{id}]]"))
        .collect::<Vec<_>>().join("\n"))
}

fn parse_marked(mut output: &str, count: usize) -> Option<Vec<String>> {
    let mut texts = Vec::with_capacity(count);
    for id in 0..count {
        let rest = output.trim_start().strip_prefix(&format!("[[#{id}]]"))?;
        let (text, rest) = rest.split_once(&format!("[[/{id}]]"))?;
        let text = text.trim();
        if text.is_empty() || has_marker(text) { return None; }
        texts.push(text.to_owned());
        output = rest;
    }
    output.trim().is_empty().then_some(texts)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbered_results_require_all_ids_once_and_map_by_id() {
        assert_eq!(parse_numbered(r#"[[1,"second"],[0,"first"]]"#, 2).unwrap(), ["first", "second"]);
        for output in [r#"[[0,"first"]]"#, r#"[[0,"first"],[0,"again"]]"#, r#"[[0,"first"],[2,"extra"]]"#,
            r#"[[0,"first"],[1,""]]"#, r#"["first","second"]"#] {
            assert_eq!(parse_numbered(output, 2), None);
        }
    }

    #[test]
    fn marked_results_require_both_markers_in_order_and_no_extra_text() {
        let input = ["first\nline".to_string(), "second".to_string()];
        let marked = marked_text(&input).unwrap();
        assert_eq!(parse_marked(&marked, 2).unwrap(), input);
        assert_eq!(marked_text(&["[[#1]]".to_string()]), None);
        for output in [marked.replace("[[/0]]", ""), marked.replace("[[#1]]", "[[#0]]"),
            format!("{marked} extra"), "[[#1]] second [[/1]] [[#0]] first [[/0]]".to_string()] {
            assert_eq!(parse_marked(&output, 2), None);
        }
    }
}
