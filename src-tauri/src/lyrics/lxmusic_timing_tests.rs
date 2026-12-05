use super::{lx_line, lx_word_line, lyrics_of};
use serde_json::json;

#[test]
fn overlapping_words_follow_the_next_word_start() {
    for offset in [1079, 1078] {
        let raw = format!("[01:02.940]<0,1080>first <{offset},100>second");
        let (ms, text) = lx_line(&raw).unwrap();
        let line = lx_word_line(ms, text, 0).unwrap();
        assert!(line.1.contains("<01:02.94>first "));
        assert!(line.1.contains("second<01:04.11>") || line.1.contains("second<01:04.12>"));
    }
    let (_, timed) = lx_word_line(1_000, "<0,600>first <400,100>second", 0).unwrap();
    assert_eq!(timed, "<00:01.00>first <00:01.40><00:01.40>second<00:01.50>");
}

#[test]
fn plain_lrc_ignores_overflow_and_keeps_repeated_timestamps_and_offsets() {
    let found = lyrics_of(&json!({
        "lyric": "[18446744073709551615:00]invalid\n[offset:+500]\n[00:01.00][00:03.00]chorus",
        "tlyric": "[00:00.98]nearby translation\n[00:01.00][00:03.00]exact translation",
    }), "Song").unwrap();
    assert_eq!(found.lrc, "[00:00.50]chorus\n[00:02.50]chorus\n");
    assert_eq!(found.translation.as_deref(), Some("[00:00.50]exact translation\n[00:02.50]exact translation\n"));
}

#[test]
fn offsets_shift_the_word_stream_and_translations_on_the_same_clock() {
    let found = lyrics_of(&json!({
        "lyric": "[offset:+500]\n[00:01.00]first",
        "lxlyric": "[00:01.00]<200,400>first",
        "tlyric": "[offset:0]\n[00:00.50]translation",
    }), "Song").unwrap();
    assert_eq!(found.lrc, "[00:00.50]<00:00.70>first<00:01.10>\n");
    assert_eq!(found.translation.as_deref(), Some("[00:00.50]translation\n"));
}

#[test]
fn a_bad_line_does_not_remove_word_times_or_repeat_other_lines() {
    let found = lyrics_of(&json!({
        "lyric": "[00:01.00]first second\n[00:03.00]third",
        "lxlyric": "[00:01.00]<0,100>first\n[00:02.00]<100,500>sec<0,100>ond\n[00:03.00]<0,100>third",
    }), "Song").unwrap();
    let lines: Vec<_> = found.lrc.lines().collect();
    assert_eq!(lines.len(), 3);
    assert!(lines[0].contains("<00:01.00>first"));
    assert_eq!(lines[1], "[00:02.00]second");
    assert!(lines[2].contains("<00:03.00>third"));
    assert_eq!(found.lrc.matches("second").count(), 1);
}

#[test]
fn rap_god_fast_line_keeps_its_word_timeline_despite_a_bad_line_elsewhere() {
    let found = lyrics_of(&json!({
        "lyric": "[01:02.940]other line\n[04:25.890]Uh summa lumma dooma lumma you assumin' I'm a human",
        "lxlyric": "[01:02.940]<0,1080>first <1079,100>second\n[04:25.890]<0,30>Uh <30,300>summa <480,60>lumma <540,330>dooma <870,30>lumma <900,150>you <1170,150>assumin' <1320,120>I'm <1440,30>a <1470,210>human",
    }), "Rap God").unwrap();
    assert!(found.lrc.contains("<04:27.06>assumin' <04:27.21><04:27.21>I'm "));
    assert_eq!(found.lrc.matches("assumin'").count(), 1);
}
