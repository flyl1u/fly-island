use std::{io::{Read, Write}, net::TcpListener, thread, time::{Duration, Instant}};
use serde_json::{json, Value};

fn status(name: &str) -> Value {
    json!({ "name": name, "singer": "Artist", "albumName": "Album", "duration": 180 })
}

fn ready(title: &str) -> Value {
    json!({ "lyric": format!("[ti:{title}]\n[ar:Different formatting]\n[00:01.00]first"),
        "lxlyric": "[00:01.00]<0,500>first", "tlyric": "[00:01.00]translation" })
}

fn query(title: &str, replies: Vec<(&'static str, u16, String)>) -> Option<super::FoundLyrics> {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let port = listener.local_addr().unwrap().port();
    let worker = thread::spawn(move || {
        for (path, code, body) in replies {
            let deadline = Instant::now() + Duration::from_secs(3);
            let (mut stream, _) = loop {
                match listener.accept() {
                    Ok(connection) => break connection,
                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock && Instant::now() < deadline =>
                        thread::sleep(Duration::from_millis(1)),
                    Err(error) => panic!("Missing request for {path}: {error}"),
                }
            };
            stream.set_nonblocking(false).unwrap();
            stream.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
            let mut request = [0; 4096];
            let length = stream.read(&mut request).unwrap();
            assert!(String::from_utf8_lossy(&request[..length]).starts_with(&format!("GET {path} ")));
            write!(stream, "HTTP/1.1 {code} Test\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}", body.len(), body).unwrap();
        }
    });
    let playing = super::Playing { title, artist: "Artist", album: "Album", duration_ms: 180_000 };
    let answer = tauri::async_runtime::block_on(super::fetch(&playing, port)).unwrap();
    worker.join().unwrap();
    answer.map(|(found, _)| found)
}

fn reply(path: &'static str, value: Value) -> (&'static str, u16, String) {
    (path, 200, value.to_string())
}

#[test]
fn loaded_lyrics_do_not_need_a_previously_observed_empty_transition() {
    let found = query("Song", vec![reply("/status", status("Song")),
        reply("/lyric-all", ready("Song")), reply("/status", status("Song"))]).unwrap();
    assert!(found.lrc.contains("<00:01.00>first<00:01.50>"));
    assert_eq!(found.translation.as_deref(), Some("[00:01.00]translation\n"));
    assert_eq!(found.duration_ms, Some(180_000));
}

#[test]
fn blank_plain_lyrics_reject_leftover_words_and_translation_without_fallback() {
    for plain in [Value::Null, json!(""), json!("  \n")] {
        let answer = json!({ "lyric": plain,
            "lxlyric": "[ti:Previous song]\n[00:01.00]<0,500>old words",
            "tlyric": "[00:01.00]old translation" });
        assert!(query("Song", vec![reply("/status", status("Song")),
            reply("/lyric-all", answer)]).is_none());
    }
}

#[test]
fn title_annotations_and_artist_tags_do_not_reject_ready_lyrics() {
    for (playing, lyric_title) in [("Rap God", "Rap God（Explicit）"),
        ("колыбельная (Kolybel'naja)", "колыбельная")] {
        assert!(query(playing, vec![reply("/status", status(playing)),
            reply("/lyric-all", ready(lyric_title)), reply("/status", status(playing))]).is_some());
    }
}

#[test]
fn state_changes_during_loading_discard_the_candidate() {
    for field in ["name", "singer", "albumName", "duration"] {
        let mut after = status("Song");
        after[field] = if field == "duration" { json!(181) } else { json!("Other") };
        assert!(query("Song", vec![reply("/status", status("Song")),
            reply("/lyric-all", ready("Song")), reply("/status", after)]).is_none());
    }
    assert!(query("Song", vec![reply("/status", status("Other"))]).is_none());
}

#[test]
fn unavailable_all_lyrics_endpoint_can_use_plain_endpoint_with_final_state_check() {
    for (after, expected) in [(status("Song"), true), (status("Other"), false)] {
        assert_eq!(query("Song", vec![reply("/status", status("Song")),
            ("/lyric-all", 404, "{}".into()), ("/lyric", 200, "[00:01.00]plain".into()),
            reply("/status", after)]).is_some(), expected);
    }
}
