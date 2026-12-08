//! 这一轮到底还在不在写。
//!
//! 这里只放判定：输入是「这一帧看到了什么」，输出是「还在写 / 写完了」。不碰 Windows，
//! 所以可以拿一串 `(秒, 观测帧, 是否前台)` 在任何机器上喂给它跑（见 `tests.rs` 的时间线用例）。
//!
//! 判定本身只认界面上的证据，顺序是：工具卡片计时在跳 → 一定在写；界面字数在涨 → 在写；
//! 停止键刚消失且界面不动 → 写完；都没有、静默够久 → 写完。每一条的来历写在各自的注释里。

use crate::uia;
use std::sync::Mutex;
/// 界面不动多久才算这一轮写完了。
///
/// 这个窗口能压到 25 秒，是因为「还在写」不再靠猜：豆包把每一个跑着的工具画成
/// `已处理 4 分 12 秒`，计时每秒跳一次（见 [`uia::Observed::busy`]）。插件跑命令、编译
/// 那段时间界面的字一个都不涨，那张卡片的计时却一直在跳，所以长工具不会被算成静默——
/// 以前正是这一点逼着窗口开到 40 秒。
///
/// 剩下要留的余量是"工具跑完了、模型在想下一句话"这一段：那几秒里既没有卡片在跳，也还没
/// 有字出来，全靠这个窗口兜住。宿主那边还有 6 秒确认期，翻回来就不会响，所以窗口短一点
/// 顶多让人晚听几秒；窗口过长则会实实在在拖着完成提醒。
const QUIET_MS: i64 = 25_000;

/// 停止键消失之后再观察这么久才认"写完了"：生成结束时界面会连着重排好几帧，
/// 单帧没看到停止键不算数。一次轮询就是这个长度。
const STOP_SETTLE_MS: i64 = 3_000;

/// 停止键的记忆至少留这么久。实际长度按扫描间隔放大（见 [`stop_memory`]）：
/// 固定 6 秒时，5 秒一轮的两次扫描就把记忆用完了，"停止键刚消失"这条证据永远来不及
/// 走完两帧，`ended` 成了死代码。
const STOP_MEMORY_MIN_MS: i64 = STOP_SETTLE_MS * 2;

/// 停止键的记忆该留多久：要盖住"看到停止键 → 它消失 → 再确认一帧"这三步。
///
/// 扫描间隔不是固定的（设置里 3/5/10 秒，后台还要降到 9 秒），所以按当前间隔算，
/// 再留两秒余量。间隔越小算出来越短，最短还是 6 秒。
fn stop_memory(scan_gap_ms: i64) -> i64 {
    (scan_gap_ms * 3 + 2_000).max(STOP_MEMORY_MIN_MS)
}

/// 豆包不在前台时，看界面树的间隔。注意这不是轮询间隔——轮询照常按设置走，
/// 只是把那次约 33ms 的界面树遍历匀开：前台每轮都看，后台每 9 秒看一次。
///
/// 后台那一次不能省。省掉之后，任何一次"在后台误判成结束"都会变成永久结束，
/// 因为不会再有下一次观测把它翻回来。
pub(crate) const BACKGROUND_SCAN_MS: i64 = 9_000;

/// 卡片身份。豆包是单窗口应用，一个应用就只有一张卡：标题跟着当前对话变，重启换个句柄，
/// 这张卡还是它。身份不掺标题和句柄，所以改名、重启都不会分裂出幽灵卡片。
pub(crate) const SESSION_ID: &str = "doubao";

#[derive(Clone)]
pub(crate) struct Tracked {
    /// 卡片身份，恒为 `SESSION_ID`。
    pub(crate) id: String,
    /// 当前绑定的窗口；豆包关掉后是 None，卡片转成"已结束"继续倒计时。
    pub(crate) hwnd: Option<isize>,
    /// 展示数据：窗口标题里那个会话名，随时会被新对话覆盖。
    pub(crate) title: String,
    /// 进程完整路径，豆包被关掉后用它重新拉起；读不到时为空串。
    pub(crate) exe: String,
    /// 最近一次看到这个窗口还开着的时刻，只用来算 `keep` 倒计时。
    pub(crate) last_seen: i64,
    /// 这个会话最近一次真的变了（换了对话、窗口重新出现、刚被认出来）的时刻。
    ///
    /// 它有两个读者：卡片的"多久之前"，以及宿主判断这张卡是不是"又开始了新一轮"。后者是
    /// 归档能不能站得住的关键——宿主把归档点记成这个值，之后只要它变大，就把卡片放回列表。
    /// 所以每轮刷新都不能让它往前走，否则归档完 5 秒卡片又滑回来。
    pub(crate) changed: i64,
    /// 这一轮判下来的结论：`None` 是还没观测过，`Some(true)` 是还在写。
    pub(crate) generating: Option<bool>,
    /// 上一轮看到的界面摘要（节点数 + 字数），用来判断界面有没有往前走。
    pub(crate) signature: Option<uia::Signature>,
    /// 上一次真的看到界面往前走的时刻；"静默多久"从这里算起。
    pub(crate) active_at: i64,
    /// 上一次遍历界面树的时刻，用来给后台降频。
    pub(crate) scanned_at: i64,
    /// 上一轮豆包是不是在前台，用来认出"刚切回前台"的那一帧。
    pub(crate) was_foreground: bool,
    /// 这一帧屏幕上那些还在跑的 已处理 X 秒 卡片。两帧一比就知道计时有没有在跳。
    pub(crate) busy: Option<uia::Busy>,
    /// 最近一次看到停止键的时刻（0 表示这一轮没看见过）。
    pub(crate) stop_at: i64,
    /// 停止键消失之后，从什么时候开始一直在消失（0 表示此刻还看得见）。
    pub(crate) gone_at: i64,
    /// 上一次报给宿主的状态，用来只在切换时写一行日志。
    pub(crate) reported: Option<String>,
    /// 岛上是不是还挂着"这一轮写完了"的提醒卡。人一回豆包就清掉。
    pub(crate) notified: bool,
    /// 上一次补写心跳日志的时刻。只给"一直停在 running"那一分钟一行用。
    pub(crate) logged_at: i64,
    /// 这一轮开始写的时刻。完成提醒拿它算"写了多久"，没开始过就是 0。
    pub(crate) started_at: i64,
    /// 这一轮有没有真的吐出过字。没有就不许立"写完了"的卡。
    pub(crate) wrote: bool,
    /// 上次把这一轮的起点落到盘上是什么时候。只用来节流，跟判定无关。
    pub(crate) saved_at: i64,
    /// 当前这一轮的扫描间隔（毫秒）。前台取设置值，后台取设置与 9 秒里较大的那个。
    ///
    /// 停止键的记忆按它放大：5 秒一轮时，"看到停止键、它消失、再确认一帧"要跨三帧，
    /// 固定 6 秒的记忆在第二帧就过期了，收尾那条路永远走不到。
    pub(crate) poll_ms: i64,
    /// 这一帧是不是停在"等你批准"上；是的话，里面是那对按钮的原文（写日志用）。
    pub(crate) waiting: Option<String>,
    /// 立起完成提醒卡的那一刻。正文里的用时从这里就定死，之后每轮重发都不再变。
    pub(crate) finished_at: i64,
    /// 这一帧为什么判成这样（`tick 已处理 18 秒` / `chars +37` / `quiet 26s` / `ended`）。
    ///
    /// 只写进状态日志。没有这一栏的时候，灯亮灯灭只能靠猜是哪条规则触发的——
    /// 猜错一次就是半小时。
    pub(crate) why: String,
}

pub(crate) static TRACKED: Mutex<Vec<Tracked>> = Mutex::new(Vec::new());

/// 这一轮判完了：窗口开着、并且界面还在写，才算 running。
///
/// 不能"窗口开着就 running"：豆包是个常开的窗口，那样卡片永远 running，岛屿永远收不回去，
/// 宿主也永远认为这一轮没结束——一条完成提醒都发不出来。
pub(crate) fn status_of(alive: bool, generating: Option<bool>, waiting: bool) -> &'static str {
    if !alive {
        "completed"
    } else if waiting {
        // 停在那里等你点「允许」：既不是写完，也不是在写。宿主对它亮红灯、等你确认。
        "waiting"
    } else if generating == Some(true) {
        "running"
    } else {
        "completed"
    }
}

/// 这一帧要不要去读界面树。
///
/// 豆包在前台就每轮都读，这是省电之外的正事：状态要跟得上。不在前台就降到十几秒一次，
/// 但**一定要读**——只要"看"这个动作本身可以被省掉，就一定会出现下面这种卡死：
/// 人在终端里敲命令，豆包在后台，某一次降频扫描撞上模型正在想事的十几秒，判了 completed，
/// 然后因为"已经不在写"连降频扫描都停了，于是它的窗口再亮起来也没人看，灯一直灰着、
/// 岛也不贴回来。状态是可以回头的，扫描不能只做单程。
pub(crate) fn scan_due(entry: &Tracked, foreground: isize, now: i64) -> bool {
    match entry.hwnd {
        None => false,
        Some(hwnd) => hwnd == foreground || now - entry.scanned_at >= BACKGROUND_SCAN_MS,
    }
}

/// 看一眼界面，更新"这一轮还在不在写"。
///
/// 两个刻意的取舍：
///
/// - 刚切回前台的那一帧只当新基线，不参与判定。否则离开这段时间攒下的字数增长会被当成
///   "刚刚在写"，白亮一次灯、还多响一声。
/// - 界面读不出来（窗口正在重排、UIA 打不开）时保持上一次的结论。一帧都看不到就改口，
///   等于把一次正常生成判成写完。
///
/// 界面这一帧看到了什么由调用方读好传进来，这里只管"这一帧怎么判"——这样这段判定逻辑
/// 不依赖 Windows，可以在任何机器上拿一串时间线喂它跑。
pub(crate) fn watch(entry: &mut Tracked, observed: Option<&uia::Observed>, foreground: isize, now: i64) {
    let Some(hwnd) = entry.hwnd else {
        return;
    };
    let frontmost = hwnd == foreground;
    let just_returned = frontmost && !entry.was_foreground;
    entry.was_foreground = frontmost;
    entry.scanned_at = now;
    let Some(seen) = observed else {
        entry.why = "no-tree".into();
        return;
    };
    let signature = seen.signature();
    let stopping = seen.stopping();
    // 上一帧是不是停在"等你确认"。解除等待的那一帧要单独照顾：按钮刚点掉、工具刚起、
    // 字还没出来的那一两秒，既没有停止键也没有字数增长，不能算作静默。
    let was_waiting = entry.waiting.is_some();
    entry.waiting = seen.awaiting();

    if just_returned {
        entry.signature = Some(signature);
        // 这一帧是新基线：工具卡片也跟着换成这一帧看到的，别拿离屏前的旧卡参与下一帧比较。
        entry.busy = seen.busy();
        entry.why = "returned".into();
        if stopping {
            entry.stop_at = now;
            entry.gone_at = 0;
        }
        if entry.generating.is_none() {
            entry.generating = Some(stopping);
            entry.active_at = now;
            // 切回来第一眼就看到停止键：这一轮是现在才认出来的，起点就记在这里。
            // 已经判过 running 的（切走前就在写）不能动起点，否则时长会被砍掉一截。
            if stopping {
                entry.started_at = now;
                entry.wrote = false;
            }
        }
        return;
    }

    // 界面比上一帧往前走了一点：节点重排、字数涨了几个，或者正在跑的工具卡片计时又跳了。
    let busy = seen.busy();
    let was_busy = entry.busy.is_some();
    // 比"最大秒数有没有变大"，不比字符串：界面重排时标签顺序会变，字符串一比就"变了"，
    // 秒数不会。多出一张卡片也是真动静——那是新起的工具。
    let busy_ticking = match (&entry.busy, &busy) {
        (Some(last), Some(current)) => {
            current.seconds > last.seconds || current.cards > last.cards
        }
        (None, Some(_)) => true,
        _ => false,
    };
    let grew = entry
        .signature
        .map(|last| signature.chars as i64 - last.chars as i64);
    let reshuffled = entry.signature.is_some_and(|last| last.nodes != signature.nodes);
    // 只有两样东西算"界面在动"：字在涨、工具卡片秒数在涨。
    //
    // 节点数一个都不算，连"新的一轮开始了"也不算——这条是踩了两遍才定下来的。生成时界面
    // 一直在增删节点（光标、折叠块、卡片重排），拿它当在动，状态就永久钉在 running 上；
    // 拿它当"新一轮开始"，又会在真安静下来的时候每隔几秒把状态顶回 running，灯一闪一闪，
    // 看着像豆包自己在跑。一轮真的开始，一定是字开始涨，或者新挂出一张在跑的工具卡。
    let moved = busy_ticking || grew.is_some_and(|by| by > uia::MOVE_CHARS as i64);

    // 上一轮已经结束、这一帧又开始长了：是一个新回合，把上一轮留下的停止键记忆清掉。
    // 不清的话，新回合刚开始、停止键还没挂上来的那几秒，"停止键不见了 + 界面没动"会立刻
    // 判成又结束了一次——卡片会先亮一下灰。
    if moved && entry.generating == Some(false) {
        entry.stop_at = 0;
        entry.gone_at = 0;
        entry.active_at = now;
    }

    // 停止键"看过、然后不见了、并且界面也不再长"——比"静默够久"硬得多，这一下就是写完了。
    // 关键在停止键在工具阶段其实一直在（请求还没回来），所以它消失多半是真的收尾了；
    // 万一看不到这个键（豆包换了控件），下面还有静默兜底。
    if stopping {
        entry.stop_at = now;
        entry.gone_at = 0;
    } else if entry.stop_at > 0 && entry.gone_at == 0 {
        entry.gone_at = now;
    }
    // 三个条件同时成立才算"这一下真写完了"：停止键是刚看到的（记忆没过期）、之后连着
    // 两帧都看不到它、界面也不再长。只看"看不到停止键"不行——上一轮的记忆过期之后，
    // 几十分钟后随便哪一帧静止的界面都会被判成又结束一次。
    let stop_fresh = entry.stop_at > 0 && now - entry.stop_at <= stop_memory(entry.poll_ms);
    let ended = stop_fresh && entry.gone_at > 0 && now - entry.gone_at >= STOP_SETTLE_MS && !moved;

    // 一张工具卡片刚跑完（`已处理` 换成了 `共用时`）：这一刻模型正要接着说话，静默从这里
    // 重新算。不然刚跑完一个长命令、模型还没来得及开口的那几秒会被算进静默。
    if was_busy && busy.is_none() && entry.generating == Some(true) {
        entry.active_at = now;
    }
    // 停在"允许 / 拒绝"上：这一轮没结束，只是卡在等你。等待期间界面完全静止（按钮不动、
    // 字不涨、没有停止键），静默必须每帧清零；点完「允许」的那一帧也要清一次——按钮没了、
    // 工具刚起、字还没出来，那是"刚刚有人在动"，不是"静默了半分钟"。
    if entry.waiting.is_some() || was_waiting {
        entry.active_at = now;
    }

    let quiet = if ended {
        QUIET_MS
    } else {
        now - entry.active_at
    };
    // 停在"允许 / 拒绝"上：这一轮没结束，只是卡在等你。必须算在写——不然静默满 25 秒就会
    // 判成写完，响起一声假的完成提醒，而人其实什么都没等到、豆包也在那儿干等着。
    let writing = uia::verdict(entry.generating, stopping, moved, quiet, QUIET_MS)
        || entry.waiting.is_some();
    if writing && (stopping || moved) {
        entry.active_at = now;
    }
    // 新一轮的第一帧：记下开始时刻，只给完成提醒写"这一轮写了多久"用。
    if writing && entry.generating != Some(true) {
        entry.started_at = now;
        entry.wrote = false;
    }
    // 这一轮真的吐出过字没有。没有的话，结尾不许立"写完了"的卡——一次只会改节点数的抖动
    // 也能凑出一个"回合"，卡片就会在用户什么都没做的时候自己冒出来。
    if grew.is_some_and(|by| by > 0) {
        entry.wrote = true;
    }
    entry.why = if let Some(ref pair) = entry.waiting {
        // 把当时那两个按钮的原文写进日志：豆包将来换了叫法，这里能直接看见。
        format!("等你确认 {pair}")
    } else if ended {
        "ended".to_string()
    } else if busy_ticking {
        format!(
            "tick {} ({}s x{})",
            busy.as_ref().map_or("-", |b| b.label.as_str()),
            busy.as_ref().map_or(0, |b| b.seconds),
            busy.as_ref().map_or(0, |b| b.cards)
        )
    } else if grew.is_some_and(|by| by > uia::MOVE_CHARS as i64) {
        format!("chars {:+}", grew.unwrap_or(0))
    } else if reshuffled {
        format!("nodes {}", signature.nodes)
    } else {
        format!("quiet {}s", quiet / 1000)
    };
    entry.signature = Some(signature);
    entry.busy = busy;
    entry.generating = Some(writing);
}

/// 完成提醒的正文：`这一轮写完了，用了 2 分 52 秒`。
///
/// `finished_at` 必须是立卡那一刻，不能是每一轮的 `now`——卡片每轮都重发，正文里的秒数
/// 就会跟着一起爬，看上去像这一轮还在写。缺任一时间点就只说结果，不编一个数字出来。
pub(crate) fn finished_body(started_at: i64, finished_at: i64) -> String {
    if started_at > 0 && finished_at > started_at {
        format!("这一轮写完了，用了 {}", spell(finished_at - started_at))
    } else {
        "这一轮写完了".to_string()
    }
}

/// 把毫秒说成人话：`12 秒` / `3 分 05 秒` / `1 小时 12 分`。
///
/// 完成提醒的正文用它。写"13 分 12 秒"和写"这一轮很久"是两件事——前者人一眼就知道
/// 值得不值得回去看。
pub(crate) fn spell(ms: i64) -> String {
    let secs = (ms.max(0) / 1000) as u64;
    match secs {
        0..=59 => format!("{secs} 秒"),
        60..=3599 => format!("{} 分 {:02} 秒", secs / 60, secs % 60),
        _ => format!("{} 小时 {} 分", secs / 3600, secs % 3600 / 60),
    }
}

/// 状态一直停在 running 时，心跳日志的间隔。
const HEARTBEAT_MS: i64 = 60_000;

/// 状态一换就往 stderr 记一行：宿主管着插件的标准错误，会把它写进
/// `<appData>/plugin-logs/doubao-sessions.log` 并轮转，插件的诊断包里也带着。
/// 这里不再自己往 `%TEMP%` 另开一份，免得两处日志对不上。
///
/// 每行形如 `<状态> <缘由>`。缘由必须是"这一帧到底看到了什么"，
/// 而不是"我认为它在写"——排查的时候要能用它把假响的每一步倒推出来。
pub(crate) fn record_trace(previous: Option<&str>, next: &str, why: &str) {
    if previous == Some(next) {
        return;
    }
    eprintln!("doubao-sessions: {next} ({why})");
}

/// 状态一直停在 running 的时候，每分钟补一行当前证据。
///
/// 切换日志只能回答"什么时候变的"，回答不了"为什么一直不变"。而"一直绿着"恰恰是最难查的
/// 那种：人看到的是灯，插件看到的是某一帧的某个数字。这行把那一帧摊开——卡片秒数几张、
/// 多少秒，界面多少字、多少节点——下次再卡住，翻这一行就知道是哪条规则在撑。
pub(crate) fn heartbeat(entry: &mut Tracked, now: i64) {
    if entry.generating != Some(true) || now - entry.logged_at < HEARTBEAT_MS {
        return;
    }
    entry.logged_at = now;
    let (chars, nodes) = entry.signature.map_or((0, 0), |s| (s.chars, s.nodes));
    let busy = entry.busy.as_ref().map_or("none".to_string(), |b| {
        format!("{}s x{}", b.seconds, b.cards)
    });
    eprintln!(
        "doubao-sessions: running {} chars={chars} nodes={nodes} busy={busy}",
        entry.why
    );
}

/// 岛上那张"这一轮写完了"的提醒卡，这一帧该不该留着。
///
/// 三个条件缺一不可，而且都不许靠猜：
///
/// - 人不在豆包这边（`frontmost` 为假）。人在的时候他自己看得见答完了，再立一张卡只是噪音；
///   他切回来的那一刻也要立刻撤掉，不然卡片会一直挂到天荒地老。
/// - 这一次是真的从"在写"落到"写完了"（`previous` 是 running）。启动时第一次报 completed
///   不算，那是"我不知道里面什么情况"，不是"刚刚写完"。
/// - 宿主只认写完（completed）——running 期间立卡等于提前庆祝。
pub(crate) fn kept_notified(notified: bool, previous: Option<&str>, status: &str, frontmost: bool) -> bool {
    if frontmost {
        return false;
    }
    if previous == Some("running") && status == "completed" {
        return true;
    }
    notified
}
