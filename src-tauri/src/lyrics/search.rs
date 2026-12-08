//! The search loop the online sources share: try the search words one after another, pool and
//! rank what they list against the playing track, and stop at the first words that gave a result
//! sure enough. A source then fetches lyrics for the best few in order.

use std::future::Future;

use super::scoring::{ranked, search_keywords, Candidate, Playing};

/// How many search words a source may spend on one track.
const MAX_KEYWORDS: usize = 3;
/// How many ranked results a source fetches lyrics for before giving up.
pub(super) const TOP: usize = 3;
/// A result scoring this much ends the search without the remaining words.
const SURE: u32 = 90;

/// The ranked results over all search words. Returns `Err` if no match was found and any
/// search failed, so partial errors are not mistaken for an authoritative miss.
pub(super) async fn find<T, F, Fut>(playing: &Playing<'_>, mut search: F) -> Result<Vec<(u32, T)>, String>
where
    T: Clone + PartialEq,
    F: FnMut(String) -> Fut,
    Fut: Future<Output = Result<Vec<Candidate<T>>, String>>,
{
    let mut pool: Vec<Candidate<T>> = Vec::new();
    let mut last_error = None;
    for keyword in search_keywords(playing.title, playing.artist, MAX_KEYWORDS) {
        match search(keyword).await {
            Ok(found) => pool.extend(found),
            Err(error) => last_error = Some(error),
        }
        if ranked(playing, &pool).first().is_some_and(|(score, _)| *score >= SURE) {
            break;
        }
    }
    let matches = ranked(playing, &pool);
    if matches.is_empty() {
        if let Some(error) = last_error {
            return Err(error);
        }
    }
    Ok(matches)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn partial_keyword_error_with_no_matches_returns_err() {
        let playing = Playing { title: "晴天 (Live)", artist: "周杰伦", album: "", duration_ms: 269_000 };
        let mut calls = 0usize;
        let partial = tauri::async_runtime::block_on(find(&playing, |_keyword| {
            calls += 1;
            let n = calls;
            async move {
                if n == 1 {
                    Ok(Vec::<Candidate<u32>>::new())
                } else {
                    Err("rate limited".into())
                }
            }
        }));
        assert!(partial.is_err());

        let all_empty = tauri::async_runtime::block_on(find(&playing, |_keyword| async {
            Ok(Vec::<Candidate<u32>>::new())
        }));
        assert_eq!(all_empty, Ok(Vec::new()));
    }
}
