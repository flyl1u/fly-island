use super::*;
use super::judge::spell;
use std::sync::Mutex;

/// 几个用例要动全局的 `TRACKED`，测试默认并行跑，串行一下免得互相清掉对方的条目。
static TRACKED_GUARD: Mutex<()> = Mutex::new(());

/// 只带展示字段的跟踪条目；界面观测那几项在用例里不关心，统一按"还没看过"起步。
fn stub(id: &str, hwnd: Option<isize>, title: &str, last_seen: i64, changed: i64) -> Tracked {
    Tracked {
        id: id.into(),
        hwnd,
        title: title.into(),
        exe: "Doubao.exe".into(),
        last_seen,
        changed,
        generating: None,
        signature: None,
        busy: None,
        active_at: last_seen,
        scanned_at: 0,
        was_foreground: false,
        stop_at: 0,
        gone_at: 0,
        reported: None,
        notified: false,
        waiting: None,
        finished_at: 0,
        logged_at: last_seen,
        started_at: 0,
        wrote: false,
        saved_at: 0,
        poll_ms: 3_000,
        why: String::new(),
    }
}

fn lock_tracked() -> std::sync::MutexGuard<'static, ()> {
    TRACKED_GUARD.lock().unwrap_or_else(PoisonError::into_inner)
}

#[test]
fn titles_lose_the_app_suffix_in_both_languages() {
    assert_eq!(
        conversation_title("下载GitHub仓库 - 豆包").as_deref(),
        Some("下载GitHub仓库")
    );
    assert_eq!(
        conversation_title("Fix the build - Doubao").as_deref(),
        Some("Fix the build")
    );
    assert_eq!(conversation_title("豆包"), None);
    assert_eq!(conversation_title(" - 豆包"), None);
    assert_eq!(conversation_title("什么都没开"), None);
}

fn frame(visible: bool, width: i32, height: i32) -> Frame {
    Frame {
        visible,
        width,
        height,
    }
}

/// 一张正常显示着的主窗口。
fn shown_frame() -> Frame {
    frame(true, 1600, 900)
}

fn seen(hwnd: isize, title: &str, exe: &str) -> Seen {
    Seen {
        hwnd,
        title: title.into(),
        exe: exe.into(),
        frame: shown_frame(),
    }
}

fn seen_in(hwnd: isize, frame: Frame) -> Seen {
    Seen {
        hwnd,
        title: "会话".into(),
        exe: String::new(),
        frame,
    }
}

#[test]
fn only_a_window_that_is_really_shown_counts_as_the_launched_one() {
    // 刚启动时的 52×52 辅助窗口、以及还没显示出来的主窗口，都不该被当成"窗口出来了"。
    let helper = seen_in(1, frame(true, 52, 52));
    let still_hidden = seen_in(2, frame(false, 1600, 900));
    assert!(shown_window(&[helper.clone(), still_hidden.clone()], 1).is_none());

    let main = seen_in(3, frame(true, 1600, 900));
    assert_eq!(
        shown_window(&[helper, still_hidden, main], 0).map(|window| window.hwnd),
        Some(3)
    );
}

#[test]
fn a_window_hidden_in_the_tray_is_woken_instead_of_shown_by_force() {
    // 屏幕上有的窗口直接聚焦；被藏进托盘的窗口交给豆包自己显示，绝不代它 ShowWindow；
    // 一个窗口都没有才重新启动。
    assert_eq!(reach(Some(true)), Reach::Focus);
    assert_eq!(reach(Some(false)), Reach::Wake);
    assert_eq!(reach(None), Reach::Launch);
}

#[test]
fn the_shown_window_still_follows_the_foreground_then_the_smallest_handle() {
    let left = seen_in(5, shown_frame());
    let right = seen_in(9, shown_frame());
    // 前台优先。
    assert_eq!(
        shown_window(&[right.clone(), left.clone()], 9).map(|window| window.hwnd),
        Some(9)
    );
    // 都不是前台时取句柄最小的，保证每次算出来的结果一致。
    assert_eq!(
        shown_window(&[right, left], 0).map(|window| window.hwnd),
        Some(5)
    );
}

#[test]
fn one_card_survives_a_renamed_conversation_and_a_new_window() {
    let now = 1_000;
    let mut tracked = Vec::new();
    sync(
        &mut tracked,
        &[seen(11, "下载GitHub仓库", "C:\\Doubao\\Doubao.exe")],
        11,
        now,
    );
    assert_eq!(tracked.len(), 1);
    let id = tracked[0].id.clone();
    assert_eq!(id, SESSION_ID);

    // 同一个窗口换了对话：卡片还是那一张，只改标题。
    sync(
        &mut tracked,
        &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")],
        0,
        now + 1,
    );
    assert_eq!(tracked.len(), 1);
    assert_eq!(tracked[0].id, id);
    assert_eq!(tracked[0].title, "插件开发");
    assert_eq!(tracked[0].hwnd, Some(11));

    // 豆包重启：句柄换了、标题也换了，仍然接回同一张卡，不留"已结束"的幽灵卡。
    sync(
        &mut tracked,
        &[seen(77, "主对话", "C:\\Doubao\\Doubao.exe")],
        77,
        now + 2,
    );
    assert_eq!(tracked.len(), 1);
    assert_eq!(tracked[0].id, id);
    assert_eq!(tracked[0].hwnd, Some(77));
    assert_eq!(tracked[0].title, "主对话");
    assert_eq!(tracked[0].last_seen, now + 2);
}

#[test]
fn a_vanished_window_marks_the_card_completed_instead_of_keeping_a_dead_handle() {
    let mut tracked = Vec::new();
    sync(
        &mut tracked,
        &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")],
        11,
        1_000,
    );
    sync(&mut tracked, &[], 0, 2_000);
    assert_eq!(tracked[0].hwnd, None);
    assert_eq!(tracked[0].last_seen, 1_000);
    assert_eq!(tracked[0].changed, 1_000);
}

#[test]
fn a_window_without_a_readable_path_still_gets_a_card() {
    // 管理员权限的豆包、或进程正在退出时可能读不到路径：只要还能确认是豆包，
    // 卡片照常出现，只是拉起会报错。
    let mut tracked = Vec::new();
    sync(&mut tracked, &[seen(11, "插件开发", "")], 11, 1_000);
    assert_eq!(tracked.len(), 1);
    assert_eq!(tracked[0].exe, "");
    assert_eq!(tracked[0].hwnd, Some(11));
}

#[test]
fn a_known_launch_path_survives_a_scan_that_cannot_read_it() {
    // 先正常读到路径，之后某次扫描只认出了映像名（路径读不到）：不能把记下的路径清空，
    // 否则窗口关掉后就再也拉不起来。
    let mut tracked = Vec::new();
    sync(
        &mut tracked,
        &[seen(11, "插件开发", "C:\\D\\Doubao.exe")],
        11,
        1_000,
    );
    sync(&mut tracked, &[seen(11, "插件开发", "")], 11, 2_000);
    assert_eq!(tracked[0].exe, "C:\\D\\Doubao.exe");
    assert_eq!(tracked[0].hwnd, Some(11));
}

#[test]
fn an_unidentifiable_window_is_not_treated_as_doubao() {
    let path = Some("C:\\D\\Doubao.exe".to_string());
    // 路径优先：拿到完整路径就直接用。
    assert_eq!(owner_verdict(path.clone(), None), path);
    assert_eq!(owner_verdict(path.clone(), Some("chrome.exe".into())), path);
    // 路径拿不到，但映像名确认是豆包：认，只是没有路径。
    assert_eq!(
        owner_verdict(None, Some("Doubao.exe".into())),
        Some(String::new())
    );
    assert_eq!(
        owner_verdict(None, Some("DOUBAO.EXE".into())),
        Some(String::new())
    );
    // 映像名是别的程序，或者两条都查不到：跳过，不能把它的标题当豆包会话。
    assert_eq!(owner_verdict(None, Some("chrome.exe".into())), None);
    assert_eq!(
        owner_verdict(
            Some("C:/Windows/Notepad.exe".into()),
            Some("Doubao.exe".into())
        ),
        None
    );
    assert_eq!(owner_verdict(None, None), None);
}

#[test]
fn the_window_choice_is_deterministic() {
    // 没有前台窗口时按句柄取最小，和枚举顺序无关：同一组窗口每次算出来都是同一个。
    let forward = [
        seen(90, "甲", "C:\\D\\Doubao.exe"),
        seen(20, "乙", "C:\\D\\Doubao.exe"),
    ];
    let backward = [
        seen(20, "乙", "C:\\D\\Doubao.exe"),
        seen(90, "甲", "C:\\D\\Doubao.exe"),
    ];
    let mut first = Vec::new();
    sync(&mut first, &forward, 0, 1_000);
    let mut second = Vec::new();
    sync(&mut second, &backward, 0, 1_000);
    assert_eq!(first[0].hwnd, Some(20));
    assert_eq!(second[0].hwnd, Some(20));
    assert_eq!(first[0].title, second[0].title);
    // 前台窗口优先，用户正在看的那个对话说了算。
    let mut third = Vec::new();
    sync(&mut third, &backward, 90, 1_000);
    assert_eq!(third[0].hwnd, Some(90));
}

#[test]
fn the_launcher_is_used_instead_of_the_inner_app() {
    // 窗口进程是 app 子目录里的那个，启动要回到上一层的启动器。
    assert_eq!(
        launch_path("C:\\Doubao\\Application\\app\\Doubao.exe"),
        PathBuf::from("C:\\Doubao\\Application\\Doubao.exe")
    );
    // 大小写不敏感，换盘符也无所谓。
    assert_eq!(
        launch_path("D:\\x\\Application\\APP\\Doubao.exe"),
        PathBuf::from("D:\\x\\Application\\Doubao.exe")
    );
    // 布局不是 app 子目录时，原路径就是启动入口，不能往上乱猜。
    assert_eq!(
        launch_path("C:\\Doubao\\Application\\Doubao.exe"),
        PathBuf::from("C:\\Doubao\\Application\\Doubao.exe")
    );
    assert_eq!(
        launch_path("C:\\Doubao\\Doubao.exe"),
        PathBuf::from("C:\\Doubao\\Doubao.exe")
    );
    // 太短或空路径不能崩，也不该凭空造出一个启动器路径。
    assert_eq!(launch_path(""), PathBuf::from(""));
    assert_eq!(launch_path("Doubao.exe"), PathBuf::from("Doubao.exe"));
}

#[test]
fn ids_may_arrive_namespaced_or_bare() {
    assert_eq!(action_session_id("focus:doubao"), "doubao");
    assert_eq!(action_session_id("doubao-sessions/focus:doubao"), "doubao");
    assert_eq!(action_session_id("doubao"), "doubao");
}

#[test]
fn an_unknown_action_target_is_an_error_not_a_guess() {
    let _guard = lock_tracked();
    TRACKED
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .clear();
    assert!(action("focus:ds-missing", &Value::Null).is_err());
}

#[test]
fn the_master_switch_defaults_to_on() {
    assert!(enabled(&Value::Null));
    assert!(enabled(&json!({"enabled": true})));
    assert!(!enabled(&json!({"enabled": false})));
    assert!(enabled(&json!({"enabled": "yes"})));
}

#[test]
fn a_disabled_plugin_stops_publishing_but_keeps_its_tracking() {
    let _guard = lock_tracked();
    let now = fly_island_plugin_sdk::now();
    {
        let mut tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);
        tracked.clear();
        tracked.push(stub("ds-kept", Some(1), "关掉开关前的对话", now, now));
    }
    let snapshot = poll(&json!({"enabled": false})).unwrap();
    assert_eq!(snapshot["sessions"].as_array().map(Vec::len), Some(0));
    assert!(action("focus:ds-kept", &json!({"enabled": false})).is_err());
    // 反过来：关掉开关只停发布，跟踪状态要留着，重新打开时正在运行的豆包还能接回这张卡。
    let kept = TRACKED
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .iter()
        .any(|entry| entry.id == "ds-kept");
    assert!(kept, "关掉开关不该把跟踪状态一起丢掉");
}

#[test]
fn an_archived_card_stays_archived_while_the_same_conversation_stays_open() {
    // 宿主归档卡片时把这个时间戳当成"归档点"，之后只要它变大就把卡片放回列表。所以同一个对话
    // 每轮刷新都必须是同一个值——否则用户一归档，下一轮（5 秒）卡片就滑回来。
    let mut tracked = Vec::new();
    sync(
        &mut tracked,
        &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")],
        11,
        1_000,
    );
    let archived_at = tracked[0].changed;

    for tick in 1..=6 {
        // 中间夹着切前台、最小化恢复：窗口还是那个窗口，对话还是那个对话。
        sync(
            &mut tracked,
            &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")],
            11,
            1_000 + tick * 5_000,
        );
        assert_eq!(tracked[0].changed, archived_at, "普通刷新不能推进时间戳");
    }
}

#[test]
fn a_new_conversation_is_a_new_turn_and_comes_back() {
    // 换了对话，就是另一轮了：这时把时间戳推上去，归档过的卡片回来是对的。
    let mut tracked = Vec::new();
    sync(
        &mut tracked,
        &[seen(11, "下载GitHub仓库", "C:\\Doubao\\Doubao.exe")],
        11,
        1_000,
    );
    sync(
        &mut tracked,
        &[seen(11, "下载GitHub仓库", "C:\\Doubao\\Doubao.exe")],
        11,
        6_000,
    );
    assert_eq!(tracked[0].changed, 1_000);

    sync(
        &mut tracked,
        &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")],
        11,
        7_000,
    );
    assert_eq!(tracked[0].changed, 7_000);

    // 豆包重启、句柄换了，同样算重新开始。
    sync(
        &mut tracked,
        &[seen(77, "插件开发", "C:\\Doubao\\Doubao.exe")],
        77,
        8_000,
    );
    assert_eq!(tracked[0].changed, 8_000);
}

#[test]
fn closing_doubao_does_not_push_the_stamp_forward() {
    // 关掉豆包时如果把时间戳推上去，已经被归档的卡片会以"已结束"的形态被放回来。
    let mut tracked = Vec::new();
    sync(
        &mut tracked,
        &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")],
        11,
        1_000,
    );
    sync(&mut tracked, &[], 0, 9_000);
    assert_eq!(tracked[0].hwnd, None);
    assert_eq!(tracked[0].changed, 1_000);
}

#[test]
fn keep_zero_still_keeps_the_open_window() {
    // 设成"立即消失"只针对已经关掉的窗口，正在用的卡片不能被顺手清掉。
    assert!(should_keep(true, 0, 0));
    assert!(should_keep(true, 999_999, 0));
    assert!(!should_keep(false, 0, 0));
    assert!(should_keep(false, 1_000, 5 * 60_000));
    assert!(!should_keep(false, 5 * 60_000, 5 * 60_000));
}

#[test]
fn keep_follows_the_plugin_setting() {
    assert_eq!(keep_minutes(&Value::Null), KEEP_DEFAULT_MINUTES);
    assert_eq!(keep_minutes(&json!({"keep": "2"})), 2);
    assert_eq!(keep_minutes(&json!({"keep": "60"})), 60);
    assert_eq!(keep_minutes(&json!({"keep": "0"})), 0);
    assert_eq!(keep_minutes(&json!({"keep": "abc"})), KEEP_DEFAULT_MINUTES);
    assert_eq!(keep_minutes(&json!({"keep": "99999"})), KEEP_MAX_MINUTES);
    assert_eq!(keep_minutes(&json!({"keep": "-5"})), 0);
}

#[test]
fn a_closed_window_keeps_its_card_for_a_while() {
    let _guard = lock_tracked();
    // 窗口已经重建，所以这里直接检查保留策略的边界：刚消失的留着，超时的丢掉。
    let now = fly_island_plugin_sdk::now();
    let keep_ms = keep_minutes(&json!({"keep": "5"})) * 60_000;
    let mut tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);
    tracked.clear();
    for (id, title, last_seen) in [
        ("ds-recent", "刚关掉的对话", now - 1_000),
        ("ds-stale", "六分钟前关掉的对话", now - keep_ms - 1_000),
    ] {
        tracked.push(stub(id, None, title, last_seen, last_seen));
    }
    tracked.retain(|entry| now - entry.last_seen < keep_ms);
    let stale_gone = tracked.iter().all(|entry| entry.id != "ds-stale");
    let recent_kept = tracked.iter().any(|entry| entry.id == "ds-recent");
    assert!(stale_gone, "超时的条目应该被清掉");
    assert!(recent_kept, "刚关掉的条目应该留着");
}

/// 窗口开着不等于这一轮还在跑：恒报 running 会让岛屿一直贴着不回、完成提醒也发不出来。
#[test]
fn a_window_that_is_not_answering_is_not_a_running_session() {
    assert_eq!(status_of(true, Some(true), false), "running");
    assert_eq!(status_of(true, Some(false), false), "completed");
    // 还没观测过界面：按"没在写"报，卡片先亮着，等第一帧观测再改口。
    assert_eq!(status_of(true, None, false), "completed");
    // 窗口都没了，界面里说什么都不算数。
    assert_eq!(status_of(false, Some(true), false), "completed");
    // 停在"允许 / 拒绝"上：单列一个等你确认，别混成在写，也别混成写完。
    assert_eq!(status_of(true, Some(true), true), "waiting");
    assert_eq!(status_of(true, Some(false), true), "waiting");
    assert_eq!(status_of(false, Some(true), true), "completed");
}

/// 审批弹窗只认"允许"和"拒绝"同时在场。输入框底下那个「全部允许」长年在，
/// 单看一个"允许"就会永久红灯。
#[test]
fn an_approval_prompt_needs_both_buttons() {
    let names = |items: &[&str]| -> Vec<String> { items.iter().map(|s| s.to_string()).collect() };
    assert_eq!(
        uia::awaiting_approval(&names(&["允许", "拒绝", "全部允许", "发送"])),
        Some("允许 | 拒绝".to_string())
    );
    assert_eq!(uia::awaiting_approval(&names(&["全部允许", "发送"])), None);
    assert_eq!(uia::awaiting_approval(&names(&["允许", "发送"])), None);
    assert_eq!(uia::awaiting_approval(&names(&["拒绝", "发送"])), None);
    assert_eq!(uia::awaiting_approval(&names(&[])), None);
}

/// 一轮写完不能推进 `changed`：宿主把这个值当成"这一轮什么时候开始的"，
/// 每推进一次就等于宣布"又来了一轮没看的"，用户每轮结束都会多听一声。
#[test]
fn finishing_a_round_does_not_move_the_timestamp() {
    let _guard = lock_tracked();
    let now = fly_island_plugin_sdk::now();
    let mut tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);
    tracked.clear();
    tracked.push(stub("ds-1", Some(7), "写回答", now - 60_000, now - 60_000));
    drop(tracked);

    let before = now - 60_000;
    // 同一个窗口、同一个标题：sync 不该动 changed，poll 也不该因为"写完了"去动它。
    let windows = [seen(7, "写回答", "C:\\Doubao.exe")];
    let mut tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);
    sync(&mut tracked, &windows, 0, now);
    assert_eq!(tracked[0].changed, before);
}

// ---- 整轮判定的时间线用例：喂一串"每次轮询看到了什么"，看状态什么时候翻 ----

fn live(chars: usize, stop: bool) -> uia::Observed {
    let buttons: Vec<String> = if stop {
        vec!["停止生成".into()]
    } else {
        vec!["发送".into(), "朗读".into()]
    };
    uia::Observed {
        buttons,
        signature: uia::Signature { nodes: 440, chars },
    }
}

/// 一帧里挂着一张还在跑的工具卡片：`已处理` 后面的秒数就是时间线上那一刻的秒数，
/// 所以每帧都在变——这正是真实界面上那张卡片的计时。
fn tool_running(chars: usize, seconds: i64) -> uia::Observed {
    uia::Observed {
        buttons: vec![
            format!("已处理 {seconds} 秒"),
            "共用时 5 分 39 秒".into(),
            "发送".into(),
        ],
        signature: uia::Signature { nodes: 440, chars },
    }
}

/// 工具跑完了：卡片换成 `共用时`，秒数定死不动。
fn tool_done(chars: usize) -> uia::Observed {
    uia::Observed {
        buttons: vec!["共用时 5 分 39 秒".into(), "朗读".into(), "发送".into()],
        signature: uia::Signature { nodes: 440, chars },
    }
}

fn watching() -> Tracked {
    let mut entry = stub("doubao", Some(9), "对话", 0, 0);
    entry.generating = None;
    entry
}

/// 时间线按秒写，代码里的常量是毫秒。前台恒为豆包窗口（句柄 9）。
fn timeline(
    entry: &mut Tracked,
    frames: &[(i64, uia::Observed, bool)],
) -> Vec<(i64, &'static str)> {
    let mut out = Vec::new();
    for (seconds, observed, focused) in frames {
        let now = seconds * 1000;
        let foreground = if *focused { 9 } else { 0 };
        if scan_due(entry, foreground, now) {
            watch(entry, Some(observed), foreground, now);
        }
        out.push((*seconds, status_of(true, entry.generating, entry.waiting.is_some())));
    }
    out
}

/// 只留下状态真正翻过的那些时刻，方便断言"翻了哪几次、在什么时候"。
fn transitions(trace: &[(i64, &'static str)]) -> Vec<(i64, &'static str)> {
    let mut out: Vec<(i64, &'static str)> = Vec::new();
    for (seconds, state) in trace {
        if out.last().map(|(_, last)| last) != Some(state) {
            out.push((*seconds, *state));
        }
    }
    out
}

/// 一次普通回合：一边长一边写，写完停下。只该有一次 running、一次 completed。
#[test]
fn one_answer_one_start_one_finish() {
    let mut entry = watching();
    let mut frames = vec![(0, live(0, false), true)];
    for (step, second) in (3..=30).step_by(3).enumerate() {
        frames.push((second, live(20 + step * 40, true), true));
    }
    for second in (33..=60).step_by(3) {
        frames.push((second, live(300, false), true));
    }
    assert_eq!(
        transitions(&timeline(&mut entry, &frames)),
        vec![(0, "completed"), (3, "running"), (36, "completed")]
    );
}

/// 工具阶段界面静止 34 秒、但停止键一直在（请求还没回来）：这 34 秒不能判成写完。
#[test]
fn a_long_tool_pause_with_a_stop_button_is_still_running() {
    let mut entry = watching();
    let mut frames = vec![(0, live(0, false), true)];
    for (step, second) in (3..=30).step_by(3).enumerate() {
        frames.push((second, live(20 + step * 40, true), true));
    }
    for second in (33..=66).step_by(3) {
        frames.push((second, live(300, true), true));
    }
    for second in (69..=90).step_by(3) {
        frames.push((second, live(300, false), true));
    }
    assert_eq!(
        transitions(&timeline(&mut entry, &frames)),
        vec![(0, "completed"), (3, "running"), (72, "completed")]
    );
}

/// 工具阶段界面静止 34 秒、也没有停止键，但挂着那张计时一直在跳的工具卡片。
/// 这就是实测里最坑的那段：字一个都不涨，卡片在跳。15 秒窗口能压到这么短，全靠这条信号。
#[test]
fn a_long_tool_pause_with_a_ticking_card_stays_running() {
    let mut entry = watching();
    let mut frames = vec![(0, live(0, false), true)];
    for (step, second) in (3..=30).step_by(3).enumerate() {
        frames.push((second, live(20 + step * 40, false), true));
    }
    // 30→66 秒：界面的字停在 300 一动不动，只有工具卡片的秒数在跳。
    for second in (33..=66).step_by(3) {
        frames.push((second, tool_running(300, second), true));
    }
    // 卡片跑完换成 `共用时`，之后的静默才真的开始算。
    for second in (69..=99).step_by(3) {
        frames.push((second, tool_done(300), true));
    }
    // 卡片 66 秒还是"已处理"、69 秒换成"共用时"，静默从 69 秒重新算，25 秒窗口到 94 秒，
    // 落在下一个采样点 96 秒上报完成。
    assert_eq!(
        transitions(&timeline(&mut entry, &frames)),
        vec![(0, "completed"), (3, "running"), (96, "completed")]
    );
}

/// 答完接着又问一句：第二次必须重新亮一次 running，不能一直停在 completed。
#[test]
fn a_second_round_starts_again() {
    let mut entry = watching();
    let mut frames = vec![(0, live(0, false), true)];
    for (step, second) in (3..=15).step_by(3).enumerate() {
        frames.push((second, live(20 + step * 40, true), true));
    }
    for second in (18..=45).step_by(3) {
        frames.push((second, live(140, false), true));
    }
    for (step, second) in (48..=66).step_by(3).enumerate() {
        frames.push((second, live(200 + step * 40, true), true));
    }
    for second in (69..=96).step_by(3) {
        frames.push((second, live(400, false), true));
    }
    assert_eq!(
        transitions(&timeline(&mut entry, &frames)),
        // 第一轮 15 秒还在写、18 秒停止键就没了、21 秒（消失后又看了一整帧）报完成；
        // 48 秒新回合一开始长就算 running，不必等停止键挂上来。
        vec![
            (0, "completed"),
            (3, "running"),
            (21, "completed"),
            (48, "running"),
            (72, "completed")
        ]
    );
}

/// 豆包切到后台：省掉扫描成本，但"还在写"必须能自己走完，不能卡在 running。
#[test]
fn leaving_the_foreground_keeps_checking_until_the_round_ends() {
    let mut entry = watching();
    let mut frames = vec![(0, live(0, false), true)];
    for (step, second) in (3..=15).step_by(3).enumerate() {
        frames.push((second, live(20 + step * 40, true), true));
    }
    for (step, second) in (18..=60).step_by(3).enumerate() {
        frames.push((second, live(160 + step * 40, false), false));
    }
    for second in (63..=150).step_by(3) {
        frames.push((second, live(720, false), false));
    }
    let trace = transitions(&timeline(&mut entry, &frames));
    assert_eq!(trace.len(), 3, "只该有一次收尾：{trace:?}");
    assert_eq!(trace[2].1, "completed", "{trace:?}");
    assert!(
        (60..=92).contains(&trace[2].0),
        "后台每 9 秒才看一次，收尾应该落在静默窗口之后、但不会拖到很久：{trace:?}"
    );
}

/// 只有值得的时候才读界面树：前台一律读，后台只有"还在写"才隔 9 秒补一次。
#[test]
fn the_interface_tree_is_read_on_every_poll_in_front_and_slowly_in_back() {
    let mut entry = watching();
    entry.generating = Some(false);
    assert!(scan_due(&entry, 9, 0), "前台一律要扫");
    assert!(!scan_due(&entry, 0, 3_000), "后台两帧之间不必重复扫");

    // 关键：后台即使判成了"没在写"，到点也必须再看一眼。否则一次在后台的误判会把状态
    // 永久钉在 completed 上——灯一直灰、岛也不贴回来。
    assert!(
        scan_due(&entry, 0, 9_000),
        "后台到点必须补扫，不管上一次判的是什么"
    );
    entry.scanned_at = 8_000;
    assert!(
        !scan_due(&entry, 5_000, 9_000),
        "换成别的窗口、又刚扫过，就不扫"
    );
}

#[test]
fn a_finished_round_only_pops_a_card_when_the_user_is_elsewhere() {
    assert!(
        kept_notified(false, Some("running"), "completed", false),
        "人在别处、这一轮刚写完：立卡"
    );
    assert!(
        !kept_notified(false, Some("running"), "completed", true),
        "人正守着豆包：不立，卡片只是噪音"
    );
    assert!(
        !kept_notified(false, None, "completed", false),
        "启动时第一次 completed 是不知道，不是刚写完"
    );
    assert!(
        !kept_notified(false, Some("completed"), "running", false),
        "还在写的时候不许提前庆祝"
    );
    assert!(
        kept_notified(true, Some("completed"), "completed", false),
        "已经立起来的卡要留着，下一个人还是不在这边"
    );
    assert!(
        !kept_notified(true, Some("completed"), "completed", true),
        "人切回来了，卡立刻撤"
    );
}

#[test]
fn the_reminder_says_how_long_the_round_took() {
    assert_eq!(spell(0), "0 秒");
    assert_eq!(spell(12_400), "12 秒");
    assert_eq!(spell(192_000), "3 分 12 秒");
    assert_eq!(spell(4_325_000), "1 小时 12 分");
    // 负数只可能是时钟被往回拨，说成 0 秒比说成 "-3 秒" 好。
    assert_eq!(spell(-5_000), "0 秒");
    // 正文里的用时要停在"写完那一刻"：同一张卡每分钟重发一次都必须是同一个数字，
    // 否则岛上那张卡会一直往上爬，看着像这一轮还没写完。
    assert_eq!(finished_body(1_000, 173_000), "这一轮写完了，用了 2 分 52 秒");
    assert_eq!(finished_body(1_000, 173_000), finished_body(1_000, 173_000));
    // 没记到起点就只说结果，不编一个数字。
    assert_eq!(finished_body(0, 173_000), "这一轮写完了");
}

#[test]
fn node_churn_alone_never_wakes_the_session_up() {
    let mut entry = watching();
    // 一轮写完、安静下来。
    timeline(
        &mut entry,
        &[
            (0, live(100, true), true),
            (40, tool_done(100), true),
            (70, tool_done(100), true),
        ],
    );
    assert_eq!(entry.generating, Some(false));
    // 只有节点数变、字一个没涨：这不是新一轮，别把灯顶回运行中。
    let churn = uia::Observed {
        buttons: vec!["发送".into()],
        signature: uia::Signature {
            nodes: 463,
            chars: 100,
        },
    };
    timeline(&mut entry, &[(73, churn, true)]);
    assert_eq!(entry.generating, Some(false), "节点重排不算一轮开始");
}

/// 提醒卡的 `receivedAt` 必须是立卡那一刻：每轮都写成 now 的话，宿主的"这条消息还新不新"
/// 永远为真，折叠岛被锁在预览态、也不再自动贴边。
#[test]
fn the_finish_notice_keeps_the_moment_it_was_raised() {
    let mut entry = watching();
    entry.title = "写回答".into();
    entry.started_at = 1_000;
    entry.finished_at = 173_000;
    let first = finish_notice(&entry);
    let later = finish_notice(&entry);
    assert_eq!(first["receivedAt"], serde_json::json!(173_000));
    assert_eq!(first["body"], "这一轮写完了，用了 2 分 52 秒");
    assert_eq!(first, later, "同一条提醒重发多少次，receivedAt 都不许变");
}

/// 停在「允许 / 拒绝」上超过静默窗口，点完「允许」那一帧不能被当成"静默了半分钟"：
/// 按钮刚消失、工具刚起、字还没出来，这一轮显然还在写。
#[test]
fn approving_after_a_long_wait_does_not_finish_the_round() {
    let mut entry = watching();
    timeline(
        &mut entry,
        &[(0, live(100, true), true), (3, live(140, true), true)],
    );
    assert_eq!(entry.generating, Some(true));
    let started = entry.started_at;

    let ask = uia::Observed {
        buttons: vec!["允许".into(), "拒绝".into(), "发送".into()],
        signature: uia::Signature {
            nodes: 445,
            chars: 140,
        },
    };
    let frames: Vec<(i64, uia::Observed, bool)> = (6..=60)
        .step_by(3)
        .map(|second| (second, ask.clone(), true))
        .collect();
    timeline(&mut entry, &frames);
    assert!(entry.waiting.is_some(), "一直停在等你确认上");

    let allowed = uia::Observed {
        buttons: vec!["发送".into()],
        signature: uia::Signature {
            nodes: 442,
            chars: 140,
        },
    };
    timeline(&mut entry, &[(63, allowed, true)]);
    assert_eq!(
        entry.generating,
        Some(true),
        "点完允许、工具刚起，不能判成写完"
    );
    assert_eq!(entry.started_at, started, "起点不能被重置成现在");
}

/// 这一轮写完了，盘上的起点必须删掉：宿主每次改设置都会重启插件，留下的旧记录
/// 会让新进程把一个早就结束的回合接回来，隔着 25 秒再响一声假的。
#[test]
fn a_finished_round_forgets_its_start_point() {
    let path = std::env::temp_dir().join("doubao-sessions-round-test-finished.txt");
    let _ = std::fs::remove_file(&path);
    let now = fly_island_plugin_sdk::now();
    let mut entry = stub("doubao", Some(9), "写回答", now, now);
    entry.started_at = now - 600_000;
    entry.wrote = true;
    entry.finished_at = now;
    entry.notified = true;
    save_round_at(&path, entry.started_at, true, "写回答");
    assert!(path.exists(), "写的过程中要留一份");

    forget_round_at(&path, &mut entry);
    assert!(!path.exists(), "写完就要删掉");
    assert_eq!(entry.started_at, 0);
    assert_eq!(entry.finished_at, 0);
    assert!(!entry.wrote);
    assert!(!entry.notified);
}

/// 写完那一帧只删盘上记录，内存里的本轮状态先留着：完成提醒要靠它们立卡，
/// 当场清掉等于把刚立起来的卡掐死。
#[test]
fn a_finished_round_keeps_its_memory_for_the_card() {
    let path = std::env::temp_dir().join("doubao-sessions-round-test-drop.txt");
    let _ = std::fs::remove_file(&path);
    let now = fly_island_plugin_sdk::now();
    let mut entry = stub("doubao", Some(9), "写回答", now, now);
    entry.started_at = now - 600_000;
    entry.wrote = true;
    entry.finished_at = now;
    entry.notified = true;
    save_round_at(&path, entry.started_at, true, "写回答");

    drop_round_file_at(&path, &mut entry);
    assert!(!path.exists(), "盘上那份还是要删掉");
    assert_eq!(entry.started_at, now - 600_000, "起点留着，立卡还要算用时");
    assert!(entry.wrote, "写过字留着");
    assert_eq!(entry.finished_at, now, "完成时刻留着");
    assert!(entry.notified, "立卡状态留着");
    assert_eq!(entry.saved_at, 0);
}

/// 盘上那一行是上一个对话留下的：换个对话之后不能把它接回来，否则时长张冠李戴。
#[test]
fn a_start_point_from_another_conversation_is_not_resumed() {
    let path = std::env::temp_dir().join("doubao-sessions-round-test-other.txt");
    let _ = std::fs::remove_file(&path);
    let now = fly_island_plugin_sdk::now();
    save_round_at(&path, now - 120_000, true, "旧对话");
    let mut entry = stub("doubao", Some(9), "新对话", now, now);
    resume_round_at(&path, &mut entry, now);
    assert_eq!(entry.started_at, 0, "别的对话的起点不接");
    assert_eq!(entry.generating, None);

    save_round_at(&path, now - 120_000, true, "新对话");
    resume_round_at(&path, &mut entry, now);
    assert_eq!(entry.started_at, now - 120_000, "同一个对话接着算");
    let _ = std::fs::remove_file(&path);
}

/// 豆包关掉就是这一轮结束了：起点、写过字、等确认、完成时刻、岛上的卡，一样都不留。
#[test]
fn closing_doubao_forgets_the_round() {
    let _guard = lock_tracked();
    let now = fly_island_plugin_sdk::now();
    let mut tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);
    tracked.clear();
    tracked.push(stub("doubao", Some(7), "写回答", now, now));
    tracked[0].generating = Some(true);
    tracked[0].started_at = now - 60_000;
    tracked[0].wrote = true;
    tracked[0].notified = true;
    sync(&mut tracked, &[], 0, now);
    assert_eq!(tracked[0].started_at, 0);
    assert!(!tracked[0].wrote);
    assert!(!tracked[0].notified);
}

/// 切回前台那一帧是新基线：第一次看到"在写"就把起点记在这里，之后切来切去不许重算。
#[test]
fn coming_back_to_the_front_marks_the_start_once() {
    let mut entry = watching();
    timeline(&mut entry, &[(1_000, live(100, true), true)]);
    assert_eq!(entry.generating, Some(true));
    assert_eq!(entry.started_at, 1_000_000, "第一眼就看到在写，起点就在这一帧");

    entry.was_foreground = false;
    timeline(&mut entry, &[(1_060, live(400, true), true)]);
    assert_eq!(
        entry.started_at, 1_000_000,
        "已经在这一轮里了，切回前台不能把起点算成新的"
    );
    assert!(entry.busy.is_none(), "切回那一帧要换掉离屏前的旧卡片");
}

/// 10 秒一轮时，"停止键消失"这条收尾路径也得能走到：记忆窗口要按间隔放大。
#[test]
fn a_ten_second_gap_still_lets_the_stop_button_finish_the_round() {
    let mut entry = watching();
    entry.poll_ms = 10_000;
    let trace = timeline(
        &mut entry,
        &[
            (0, live(0, false), true),
            (10, live(60, true), true),
            (20, live(200, false), true),
            (30, live(200, false), true),
        ],
    );
    assert_eq!(
        transitions(&trace),
        vec![(0, "completed"), (10, "running"), (30, "completed")]
    );
}

/// 卡片秒数的三种写法都要认，缺"秒"也算；一个数字都读不出来就当没这项证据。
#[test]
fn tool_card_seconds_are_read_in_hours_minutes_and_seconds() {
    assert_eq!(uia::seconds_in("已处理 12 秒"), Some(12));
    assert_eq!(uia::seconds_in("已处理 1 分 5 秒"), Some(65));
    assert_eq!(uia::seconds_in("已处理 1 小时 2 分 3 秒"), Some(3_723));
    assert_eq!(uia::seconds_in("已处理 2 分"), Some(120));
    assert_eq!(uia::seconds_in("已处理"), None);
    assert_eq!(uia::seconds_in("共用时 5 分 39 秒"), None);
}

/// 两张卡片并存时秒数相加：一张停住、另一张在涨，也能看出界面还在动。
#[test]
fn two_running_cards_add_up_and_unreadable_cards_are_no_signal() {
    let two = uia::Observed {
        buttons: vec!["已处理 10 秒".into(), "已处理 25 秒".into()],
        signature: uia::Signature {
            nodes: 440,
            chars: 100,
        },
    };
    assert_eq!(two.busy().map(|b| (b.seconds, b.cards)), Some((35, 2)));

    let unreadable = uia::Observed {
        buttons: vec!["已处理 很久".into()],
        signature: uia::Signature {
            nodes: 440,
            chars: 100,
        },
    };
    assert_eq!(unreadable.busy(), None, "读不出秒数就不算证据");
}

#[test]
fn a_round_remembers_when_it_started() {
    let mut entry = watching();
    // 已经在写、并且字还在涨的那一帧就是这一轮的开头。
    timeline(
        &mut entry,
        &[(0, live(100, true), true), (3, live(140, true), true)],
    );
    assert_eq!(entry.started_at, 0, "已经在写的那一帧就是开头");

    // 一轮写完（界面不再长、静默够久）、隔一会儿又开一轮：起点换成新的那一轮。
    timeline(
        &mut entry,
        &[
            (40, tool_done(200), true),
            (70, tool_done(200), true),
            (80, live(240, true), true),
        ],
    );
    assert_eq!(entry.generating, Some(true));
    assert_eq!(entry.started_at, 80_000);
}
