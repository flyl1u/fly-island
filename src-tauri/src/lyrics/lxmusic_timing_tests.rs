use super::{lx_word_line, lyrics_of};
use serde_json::json;

#[test]
fn one_or_two_milliseconds_of_rounding_do_not_discard_word_times() {
    for offset in [1079, 1078] {
        let line = lx_word_line(&format!("[01:02.940]<0,1080>first <{offset},100>second")).unwrap();
        assert!(line.1.contains("<01:02.94>first "));
        assert!(line.1.contains("second<01:04.11>") || line.1.contains("second<01:04.12>"));
    }
    assert!(lx_word_line("[00:01.00]<0,1080>first <1077,100>second").is_none());
}

#[test]
fn a_bad_line_does_not_remove_word_times_or_repeat_other_lines() {
    let found = lyrics_of(&json!({
        "lyric": "[00:01.00]first second\n[00:03.00]third",
        "lxlyric": "[00:01.00]<0,100>first\n[00:02.00]<0,500>sec<100,100>ond\n[00:03.00]<0,100>third",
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
