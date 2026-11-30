//! Which way "auto" translates: into English when the text is mostly Spanish, into
//! Spanish otherwise. A few Spanish words in an English text (a name, a quoted term)
//! must not flip it, or the text is "translated" into the language it is already in
//! and comes back unchanged. Chinese stays available through the explicit directions.

/// Chinese characters carry about as much as 1.5 English words, so a text counts as
/// Chinese once it has at least this many Chinese characters per Latin word.
const HAN_PER_WORD: f64 = 1.5;

const SPANISH_WORDS: &[&str] = &[
    "de", "la", "que", "el", "en", "y", "los", "se", "del", "las", "un", "una", "unos", "unas",
    "por", "con", "su", "sus", "para", "es", "al", "lo", "como", "más", "pero", "le", "les", "ya",
    "fue", "este", "esta", "estos", "estas", "ese", "esa", "eso", "esto", "sí", "porque", "entre",
    "cuando", "muy", "sin", "sobre", "también", "hasta", "donde", "dónde", "quien", "quién",
    "desde", "nos", "durante", "todos", "todas", "uno", "ni", "otro", "otra", "otros", "otras",
    "ellos", "ellas", "él", "ella", "yo", "tú", "vos", "usted", "ustedes", "nosotros", "mí", "mi",
    "mis", "te", "ti", "tu", "tus", "qué", "cómo", "cuál", "cuándo", "algo", "nada", "mucho",
    "muchos", "poco", "está", "están", "estás", "estoy", "estamos", "soy", "sos", "eres", "somos",
    "ser", "estar", "tiene", "tengo", "tenés", "tienes", "puedo", "podés", "puede", "hacer",
    "hola", "gracias", "buenos", "buenas", "días", "noches", "bien", "adiós", "ahora", "hoy",
    "mañana", "ayer", "aquí", "acá", "allá", "entonces", "siempre", "nunca", "cosa", "casa",
    "trabajo", "año", "años", "vez", "veces", "día", "hay", "necesito", "quiero", "querés",
];

const ENGLISH_WORDS: &[&str] = &[
    "the", "of", "and", "to", "in", "is", "you", "that", "it", "he", "was", "for", "on", "are",
    "as", "with", "his", "they", "at", "be", "this", "have", "from", "or", "one", "had", "by",
    "but", "not", "what", "all", "were", "we", "when", "your", "can", "said", "there", "an",
    "which", "she", "do", "how", "their", "if", "will", "up", "about", "out", "many", "then",
    "them", "these", "so", "some", "her", "would", "make", "like", "him", "into", "time", "has",
    "more", "could", "people", "my", "than", "been", "who", "its", "now", "did", "get", "may",
    "just", "over", "also", "new", "because", "any", "those", "very", "after", "where", "most",
    "us", "yes", "hello", "thanks", "thank", "please", "i", "i'm", "it's", "don't", "our",
    "should", "need", "want", "work", "day", "today", "tomorrow", "house", "here", "why",
];

const SPANISH_ENDINGS: &[&str] = &["ción", "ciones", "sión", "dad", "dades", "mente", "ando", "iendo"];
const ENGLISH_ENDINGS: &[&str] = &["tion", "tions", "ing", "ness", "ship", "ed"];

/// The language "auto" translates `text` into: "en" or "es".
pub(super) fn auto_target(text: &str) -> &'static str {
    if is_mostly_spanish(text) {
        "en"
    } else {
        "es"
    }
}

/// The language `text` is written in, for services that must be told: "zh", "es" or "en".
pub(super) fn detect_source(text: &str) -> &'static str {
    if is_mostly_chinese(text) {
        "zh"
    } else if is_mostly_spanish(text) {
        "es"
    } else {
        "en"
    }
}

fn is_mostly_chinese(text: &str) -> bool {
    let (han, words) = count_scripts(text);
    if han == 0 && words.is_empty() {
        // Only code, links, numbers or punctuation: any Chinese at all decides it.
        text.chars().any(is_han)
    } else {
        han as f64 >= words.len() as f64 * HAN_PER_WORD
    }
}

/// Common words count double, accents and typical endings once, so a Spanish name in an
/// English sentence does not outweigh the English around it.
fn is_mostly_spanish(text: &str) -> bool {
    if is_mostly_chinese(text) {
        return false;
    }
    let (_, words) = count_scripts(text);
    let mut spanish = if text.contains(['¿', '¡']) { 2 } else { 0 };
    let mut english = 0;
    for word in words.iter().map(String::as_str) {
        let ends_with = |endings: &[&str]| endings.iter().any(|end| word.len() > end.len() + 2 && word.ends_with(end));
        if SPANISH_WORDS.contains(&word) {
            spanish += 2;
        } else if word.contains(['á', 'é', 'í', 'ó', 'ú', 'ñ', 'ü']) || ends_with(SPANISH_ENDINGS) {
            spanish += 1;
        }
        if ENGLISH_WORDS.contains(&word) {
            english += 2;
        } else if ends_with(ENGLISH_ENDINGS) {
            english += 1;
        }
    }
    spanish > english
}

/// Chinese characters and lowercase Latin words in the prose of `text`, leaving out code
/// in backticks, links and email addresses, which stay as they are in any language.
fn count_scripts(text: &str) -> (usize, Vec<String>) {
    let mut prose = String::with_capacity(text.len());
    let mut in_code = false;
    for ch in text.chars() {
        if ch == '`' {
            in_code = !in_code;
            prose.push(' ');
        } else if in_code {
            continue;
        } else if matches!(ch, '\u{3000}'..='\u{303F}' | '\u{FF00}'..='\u{FF0F}' | '\u{FF1A}'..='\u{FF20}') {
            // Chinese punctuation sits against the next word without a space; split
            // there so a link after "：" does not take the Chinese before it along.
            prose.push(' ');
        } else {
            prose.push(ch);
        }
    }

    let mut han = 0;
    let mut words = Vec::new();
    for token in prose.split_whitespace().filter(|token| !is_link_or_address(token)) {
        let mut word = String::new();
        for ch in token.chars() {
            if is_han(ch) {
                han += 1;
                push_word(&mut words, &mut word);
            } else if is_latin_letter(ch) || (ch == '\'' && !word.is_empty()) {
                word.extend(ch.to_lowercase());
            } else {
                push_word(&mut words, &mut word);
            }
        }
        push_word(&mut words, &mut word);
    }
    (han, words)
}

fn push_word(words: &mut Vec<String>, word: &mut String) {
    let trimmed = word.trim_end_matches('\'');
    if !trimmed.is_empty() {
        words.push(trimmed.to_string());
    }
    word.clear();
}

fn is_link_or_address(token: &str) -> bool {
    let lower = token.to_ascii_lowercase();
    lower.contains("://")
        || lower.starts_with("www.")
        || token
            .split_once('@')
            .is_some_and(|(name, domain)| !name.is_empty() && domain.contains('.'))
}

fn is_latin_letter(ch: char) -> bool {
    ch.is_ascii_alphabetic() || (ch.is_alphabetic() && ('\u{00C0}'..='\u{024F}').contains(&ch))
}

fn is_han(ch: char) -> bool {
    matches!(ch,
        '\u{3400}'..='\u{4DBF}'   // Extension A
        | '\u{4E00}'..='\u{9FFF}' // Unified Ideographs
        | '\u{F900}'..='\u{FAFF}' // Compatibility Ideographs
        | '\u{20000}'..='\u{2EBEF}')
}

#[cfg(test)]
mod tests {
    use super::{auto_target, detect_source};

    #[test]
    fn plain_texts_go_to_the_other_language() {
        assert_eq!(auto_target("The quick brown fox jumps over the lazy dog."), "es");
        assert_eq!(auto_target("Mañana tengo una reunión con el equipo de ventas."), "en");
        assert_eq!(auto_target("¿Cómo estás?"), "en");
        assert_eq!(auto_target("Hola, gracias por todo"), "en");
    }

    #[test]
    fn a_long_english_text_with_a_little_spanish_goes_to_spanish() {
        let text = "Our team met with José from the San José office to review the quarterly \
            roadmap. We agreed to ship the new onboarding flow first, then revisit the \
            pricing page (la página de precios) once the analytics are in.";
        assert_eq!(auto_target(text), "es");
        assert_eq!(auto_target("Please call me Tomás, thanks!"), "es");
    }

    #[test]
    fn spanish_with_english_terms_goes_to_english() {
        assert_eq!(auto_target("Estoy haciendo una app de escritorio con React y TypeScript."), "en");
        assert_eq!(auto_target("El bug solo aparece en el production environment"), "en");
    }

    #[test]
    fn code_links_and_addresses_do_not_count() {
        let text = "Revisá la función `fn parse_the_shortcut_binding(the: &str) -> Option<Binding>` \
            en https://docs.example.com/the/very/long/english/path o escribile a \
            someone@example.com para más detalles.";
        assert_eq!(auto_target(text), "en");
    }

    #[test]
    fn chinese_goes_to_spanish_and_is_detected_as_chinese() {
        assert_eq!(auto_target("今天天气很好，我们去公园散步吧。"), "es");
        assert_eq!(detect_source("今天天气很好，我们去公园散步吧。"), "zh");
        assert_eq!(detect_source("Buenos días a todos"), "es");
        assert_eq!(detect_source("Good morning everyone"), "en");
        assert_eq!(auto_target("12345 + 67890 = ?"), "es");
    }
}
