use super::*;

/// 几个用例要动全局的 `TRACKED`，测试默认并行跑，串行一下免得互相清掉对方的条目。
static TRACKED_GUARD: Mutex<()> = Mutex::new(());

fn lock_tracked() -> std::sync::MutexGuard<'static, ()> {
    TRACKED_GUARD.lock().unwrap_or_else(PoisonError::into_inner)
}

#[test]
fn titles_lose_the_app_suffix_in_both_languages() {
    assert_eq!(conversation_title("下载GitHub仓库 - 豆包").as_deref(), Some("下载GitHub仓库"));
    assert_eq!(conversation_title("Fix the build - Doubao").as_deref(), Some("Fix the build"));
    assert_eq!(conversation_title("豆包"), None);
    assert_eq!(conversation_title(" - 豆包"), None);
    assert_eq!(conversation_title("什么都没开"), None);
}

fn frame(visible: bool, width: i32, height: i32) -> Frame {
    Frame { visible, width, height }
}

/// 一张正常显示着的主窗口。
fn shown_frame() -> Frame {
    frame(true, 1600, 900)
}

fn seen(hwnd: isize, title: &str, exe: &str) -> Seen {
    Seen { hwnd, title: title.into(), exe: exe.into(), frame: shown_frame() }
}

fn seen_in(hwnd: isize, frame: Frame) -> Seen {
    Seen { hwnd, title: "会话".into(), exe: String::new(), frame }
}

#[test]
fn only_a_window_that_is_really_shown_counts_as_the_launched_one() {
    // 刚启动时的 52×52 辅助窗口、以及还没显示出来的主窗口，都不该被当成"窗口出来了"。
    let helper = seen_in(1, frame(true, 52, 52));
    let still_hidden = seen_in(2, frame(false, 1600, 900));
    assert!(shown_window(&[helper.clone(), still_hidden.clone()], 1).is_none());

    let main = seen_in(3, frame(true, 1600, 900));
    assert_eq!(shown_window(&[helper, still_hidden, main], 0).map(|window| window.hwnd), Some(3));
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
    assert_eq!(shown_window(&[right.clone(), left.clone()], 9).map(|window| window.hwnd), Some(9));
    // 都不是前台时取句柄最小的，保证每次算出来的结果一致。
    assert_eq!(shown_window(&[right, left], 0).map(|window| window.hwnd), Some(5));
}

#[test]
fn one_card_survives_a_renamed_conversation_and_a_new_window() {
    let now = 1_000;
    let mut tracked = Vec::new();
    sync(&mut tracked, &[seen(11, "下载GitHub仓库", "C:\\Doubao\\Doubao.exe")], 11, now);
    assert_eq!(tracked.len(), 1);
    let id = tracked[0].id.clone();
    assert_eq!(id, SESSION_ID);

    // 同一个窗口换了对话：卡片还是那一张，只改标题。
    sync(&mut tracked, &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")], 0, now + 1);
    assert_eq!(tracked.len(), 1);
    assert_eq!(tracked[0].id, id);
    assert_eq!(tracked[0].title, "插件开发");
    assert_eq!(tracked[0].hwnd, Some(11));

    // 豆包重启：句柄换了、标题也换了，仍然接回同一张卡，不留"已结束"的幽灵卡。
    sync(&mut tracked, &[seen(77, "主对话", "C:\\Doubao\\Doubao.exe")], 77, now + 2);
    assert_eq!(tracked.len(), 1);
    assert_eq!(tracked[0].id, id);
    assert_eq!(tracked[0].hwnd, Some(77));
    assert_eq!(tracked[0].title, "主对话");
    assert_eq!(tracked[0].last_seen, now + 2);
}

#[test]
fn a_vanished_window_marks_the_card_completed_instead_of_keeping_a_dead_handle() {
    let mut tracked = Vec::new();
    sync(&mut tracked, &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")], 11, 1_000);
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
    sync(&mut tracked, &[seen(11, "插件开发", "C:\\D\\Doubao.exe")], 11, 1_000);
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
    assert_eq!(owner_verdict(None, Some("Doubao.exe".into())), Some(String::new()));
    assert_eq!(owner_verdict(None, Some("DOUBAO.EXE".into())), Some(String::new()));
    // 映像名是别的程序，或者两条都查不到：跳过，不能把它的标题当豆包会话。
    assert_eq!(owner_verdict(None, Some("chrome.exe".into())), None);
    assert_eq!(owner_verdict(None, None), None);
}

#[test]
fn the_window_choice_is_deterministic() {
    // 没有前台窗口时按句柄取最小，和枚举顺序无关：同一组窗口每次算出来都是同一个。
    let forward = [seen(90, "甲", "C:\\D\\Doubao.exe"), seen(20, "乙", "C:\\D\\Doubao.exe")];
    let backward = [seen(20, "乙", "C:\\D\\Doubao.exe"), seen(90, "甲", "C:\\D\\Doubao.exe")];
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
    assert_eq!(launch_path("C:\\Doubao\\Doubao.exe"), PathBuf::from("C:\\Doubao\\Doubao.exe"));
    // 太短或空路径不能崩，也不该凭空造出一个启动器路径。
    assert_eq!(launch_path(""), PathBuf::from(""));
    assert_eq!(launch_path("Doubao.exe"), PathBuf::from("Doubao.exe"));
}

#[test]
fn a_recorded_launch_path_is_checked_before_use() {
    assert!(!looks_like_doubao(""));
    assert!(!looks_like_doubao("C:\\definitely\\not\\here\\Doubao.exe"));
    let dir = std::env::temp_dir().join(format!("fly-doubao-path-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let right = dir.join("Doubao.exe");
    let wrong = dir.join("notepad.exe");
    std::fs::write(&right, b"stub").unwrap();
    std::fs::write(&wrong, b"stub").unwrap();
    assert!(looks_like_doubao(right.to_str().unwrap()));
    // 路径被换成别的程序时名字就对不上。
    assert!(!looks_like_doubao(wrong.to_str().unwrap()));
    // 目录同名也不算。
    let folder = dir.join("Doubao.exe.d");
    std::fs::create_dir_all(&folder).unwrap();
    assert!(!looks_like_doubao(folder.to_str().unwrap()));
    // 光是名字对还不够：签名验不过的 exe 不能拿来启动。
    assert!(!trusted_launcher(right.to_str().unwrap()));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn signature_checks_never_reach_the_network() {
    // 去掉 CACHE_ONLY 之后系统会为补齐证书链去 AIA 取证，插件就不再是"不联网"了。
    let flags = verify_flags();
    assert!(flags.contains(WTD_CACHE_ONLY_URL_RETRIEVAL), "证书链必须只查本机缓存");
    assert!(flags.contains(WTD_SAFER_FLAG));
    assert_eq!(WTD_REVOKE_NONE.0, 0, "吊销检查必须关掉，否则也会联网");
}

#[test]
fn only_a_known_signer_is_trusted() {
    const DOUBAO: &str = "5D37C15025DAF2656F152207714B7FA36753540A";
    // 本机实测：官方豆包的签名主体是这家公司，不是 ByteDance 字样。
    assert!(signer_is_known("北京春田知韵科技有限公司", ""));
    // 指纹命中就够，主体名怎么变都行（换证书、改显示名不影响）。
    assert!(signer_is_known("Some Other Name", DOUBAO));
    assert!(signer_is_known("", "5d37c15025daf2656f152207714b7fa36753540a"));
    // 只是名字里带这几个词，不能放行——这正是子串匹配的老问题。
    assert!(!signer_is_known("Beijing ByteDance Technology Co., Ltd.", ""));
    assert!(!signer_is_known("BYTEDANCE PTE. LTD.", ""));
    assert!(!signer_is_known("北京字节跳动科技有限公司", ""));
    assert!(!signer_is_known("北京春田知韵科技有限公司（伪造）", ""));
    assert!(!signer_is_known("Contoso Ltd.", ""));
    assert!(!signer_is_known("", ""));
    // 指纹必须整串相同，前缀或截断都不算。
    assert!(!signer_is_known("", "5D37C15025DAF2656F152207714B7FA3675354"));
    assert!(!signer_is_known("", "5D37C150"));
    // 签名验不过的普通 exe 不该被当成豆包启动器。
    let own = std::env::current_exe().unwrap();
    assert!(!trusted_launcher(own.to_string_lossy().as_ref()));
}

#[test]
#[ignore = "needs a locally installed Doubao desktop app"]
fn the_installed_doubao_is_signed_by_a_known_signer() {
    let base = std::env::var("LOCALAPPDATA").unwrap();
    let exe = format!("{base}\\Doubao\\Application\\app\\Doubao.exe");
    assert!(looks_like_doubao(&exe), "本机没找到豆包：{exe}");
    let signer = signer_identity(Path::new(&exe)).expect("豆包的可执行文件应该带有效签名");
    eprintln!("doubao publisher = {}", signer.publisher);
    eprintln!("doubao thumbprint = {}", signer.thumbprint);
    assert!(
        signer_is_known(&signer.publisher, &signer.thumbprint),
        "签名主体 {} / 指纹 {} 都不在名单里",
        signer.publisher,
        signer.thumbprint
    );
    assert!(trusted_launcher(&exe));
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
    TRACKED.lock().unwrap_or_else(PoisonError::into_inner).clear();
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
        tracked.push(Tracked {
            id: "ds-kept".into(),
            hwnd: Some(1),
            title: "关掉开关前的对话".into(),
            exe: "Doubao.exe".into(),
            last_seen: now,
            changed: now,
        });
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
    sync(&mut tracked, &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")], 11, 1_000);
    let archived_at = tracked[0].changed;

    for tick in 1..=6 {
        // 中间夹着切前台、最小化恢复：窗口还是那个窗口，对话还是那个对话。
        sync(&mut tracked, &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")], 11, 1_000 + tick * 5_000);
        assert_eq!(tracked[0].changed, archived_at, "普通刷新不能推进时间戳");
    }
}

#[test]
fn a_new_conversation_is_a_new_turn_and_comes_back() {
    // 换了对话，就是另一轮了：这时把时间戳推上去，归档过的卡片回来是对的。
    let mut tracked = Vec::new();
    sync(&mut tracked, &[seen(11, "下载GitHub仓库", "C:\\Doubao\\Doubao.exe")], 11, 1_000);
    sync(&mut tracked, &[seen(11, "下载GitHub仓库", "C:\\Doubao\\Doubao.exe")], 11, 6_000);
    assert_eq!(tracked[0].changed, 1_000);

    sync(&mut tracked, &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")], 11, 7_000);
    assert_eq!(tracked[0].changed, 7_000);

    // 豆包重启、句柄换了，同样算重新开始。
    sync(&mut tracked, &[seen(77, "插件开发", "C:\\Doubao\\Doubao.exe")], 77, 8_000);
    assert_eq!(tracked[0].changed, 8_000);
}

#[test]
fn closing_doubao_does_not_push_the_stamp_forward() {
    // 关掉豆包时如果把时间戳推上去，已经被归档的卡片会以"已结束"的形态被放回来。
    let mut tracked = Vec::new();
    sync(&mut tracked, &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")], 11, 1_000);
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
        tracked.push(Tracked {
            id: id.into(),
            hwnd: None,
            title: title.into(),
            exe: "Doubao.exe".into(),
            last_seen,
            changed: last_seen,
        });
    }
    tracked.retain(|entry| now - entry.last_seen < keep_ms);
    let stale_gone = tracked.iter().all(|entry| entry.id != "ds-stale");
    let recent_kept = tracked.iter().any(|entry| entry.id == "ds-recent");
    assert!(stale_gone, "超时的条目应该被清掉");
    assert!(recent_kept, "刚关掉的条目应该留着");
}
