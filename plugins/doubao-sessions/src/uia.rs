//! 豆包窗口的界面树观测：这个对话现在到底在不在写回答。
//!
//! 卡片要报的其实只有一件事——这一轮是不是还在写。宿主拿它决定岛屿继续贴着屏幕还是收回去，
//! 以及"完成"那一声什么时候响。所以这里的错误要有方向：**宁可判成在写，也不能把还在写判成
//! 写完**。判早了就是一次假的完成提醒（用户听到的就是莫名其妙多了一声），判晚了只是岛屿多
//! 贴边几十秒。
//!
//! 为什么只剩这条路：豆包的 Electron 壳没开远程调试端口，DevTools 协议用不上；它的本地库加密、
//! 版本一升就变、还装着用户的聊天内容，不值得读。剩下的就是无障碍树——豆包是 Chromium 界面，
//! 回答的文字和按钮都在树里。
//!
//! 三个信号，从可信到不可信：
//! 1. **停止按钮**：生成中发送键会变成"停止生成"，它还在就是一定在写；
//! 2. **文字增长**：可访问文本的总字数或节点数变了，说明界面刚重排过；
//! 3. **静默时长**：前两条都没有时，只有"刚才还在写、并且还没静够久"才继续算在写。
//!
//! 第 3 条不是将就，是必须的：插件这边在跑命令、编译、读文件的时候，豆包界面是一帧不动的，
//! 实测有过整整 34 秒字数完全不变。只看"静默就算写完"的话，每个工具阶段都会判一次完成。

use windows::core::Interface;
use windows::Win32::{
    Foundation::HWND,
    System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED},
    System::Variant::VARIANT,
    UI::Accessibility::{
        CUIAutomation, IUIAutomation, IUIAutomation2, IUIAutomationCacheRequest,
        IUIAutomationElement, TreeScope_Descendants, UIA_ButtonControlTypeId,
        UIA_ControlTypePropertyId, UIA_EditControlTypeId, UIA_NamePropertyId, UIA_TextControlTypeId,
    },
    UI::WindowsAndMessaging::{IsIconic, IsWindowVisible},
};

/// 一次观测最多走这么多个节点。实测豆包工作界面 419~491 个节点，留两倍余量；
/// 再多说明窗口变成了别的东西，这时候的"字数"已经没意义了。
///
/// 只截断"数节点/数字数"这一遍：按钮单独查（见 [`button_names`]），不受这个上限影响，
/// 长对话末尾的停止键、审批按钮不会被切掉。
const MAX_NODES: i32 = 1200;

/// 按钮单独查的上限。正常一屏几十个按钮，留到几百只是防"窗口变成了别的东西"。
const MAX_BUTTONS: i32 = 512;

/// 字数涨多少才算"界面又动了一下"。轮询 3 秒一次，慢速流式每轮只吐十来个字，
/// 阈值定高了会漏，定低了会把光标闪烁之类的重排当成在写。
pub const MOVE_CHARS: usize = 4;

/// 这一轮看到的界面摘要。两次摘要一比，就知道界面有没有往前走。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Signature {
    /// 可访问节点数。生成时会反复插入/删除（打字光标、思考中的折叠块）。
    pub nodes: i32,
    /// 可访问文本的总字数。回答是一个字一个字长出来的。
    pub chars: usize,
}

#[derive(Clone)]
pub struct Observed {
    /// 界面上的按钮名，用来找"停止生成"和"已处理 X 秒"。
    pub buttons: Vec<String>,
    pub signature: Signature,
}

/// 界面上的 `已处理 X 秒` 卡片。正在跑的工具都有一张，跑完换成 `共用时`。
///
/// 计时**每秒跳一次**，所以它是"还在写"最硬的证据：插件跑命令、编译的时候，界面的字
/// 整整几十秒一个都不涨，只有这些卡片的秒数在动。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Busy {
    /// 所有卡片名的合集，只用来写日志。
    pub label: String,
    /// 这些卡片里最大的那个秒数。比大小而不是比字符串：界面重排时标签顺序会变，
    /// 字符串一比就"变了"，秒数不会。
    pub seconds: i64,
    /// 当前有几张卡片。
    pub cards: usize,
}

impl Observed {
    /// 现在是不是停在"能停止"的那一帧：有停止键就一定在生成。
    pub fn stopping(&self) -> bool {
        stop_button(&self.buttons)
    }

    /// 现在是不是停在"等你批准"上：返回那对按钮的原文。
    pub fn awaiting(&self) -> Option<String> {
        awaiting_approval(&self.buttons)
    }

    /// 正在跑的工具卡片。豆包把每一个跑着的工具画成 `已处理 4 分 12 秒`，计时**每秒跳一次**；
    /// 跑完就换成 `共用时 5 分 39 秒`，数字定死不动。
    ///
    /// 返回的是这一刻所有 `已处理` 标签的合集；两帧一比就知道有没有在跳。没在跳就说明
    /// 屏幕上的只是残留的旧卡片，不能拿它当"还在写"。
    pub fn busy(&self) -> Option<Busy> {
        let labels: Vec<&str> = self
            .buttons
            .iter()
            .filter(|name| name.trim_start().starts_with("已处理"))
            .map(|name| name.trim())
            .collect();
        if labels.is_empty() {
            return None;
        }
        // 秒数取所有卡片的**和**：两张卡并存时，一张停住、另一张在涨，取最大值会盯着
        // 那个不动的大数，看不出界面还在动。一张都读不出数字就整条不算证据（返回 None），
        // 而不是当 0 秒——当 0 的话它永远不涨，这个信号就废了。
        let mut total = 0;
        let mut readable = 0;
        for label in &labels {
            if let Some(seconds) = seconds_in(label) {
                total += seconds;
                readable += 1;
            }
        }
        (readable > 0).then(|| Busy {
            seconds: total,
            cards: labels.len(),
            label: labels.join(" | "),
        })
    }

    pub fn signature(&self) -> Signature {
        self.signature
    }
}

/// 一张 `已处理 4 分 12 秒` 卡片读出来是多少秒。
///
/// 豆包这三种写法都会出现：`已处理 12 秒`、`已处理 1 分 5 秒`、`已处理 1 小时 2 分 3 秒`，
/// 其中"秒"经常省掉（`1 分`）。所以按 时 / 分 / 秒 三段各找各的，缺哪段就当 0；
/// 一个数字都读不出来才返回 None，由调用方把"没读到数字"当成本帧没有这项证据。
pub fn seconds_in(label: &str) -> Option<i64> {
    seconds_after(label, "已处理")
}

fn seconds_after(label: &str, prefix: &str) -> Option<i64> {
    let after = label.trim_start().strip_prefix(prefix)?;
    // 一个数字都没有（`已处理`、`已处理 很久`）不算证据，别当成"0 秒"。
    if !after.contains(|c: char| c.is_ascii_digit()) {
        return None;
    }
    let mut total = 0;
    let mut rest = after;
    for (unit, scale) in [('时', 3600), ('分', 60)] {
        if let Some((head, tail)) = rest.split_once(unit) {
            total += number(head)? * scale;
            rest = tail;
        }
    }
    // 剩下的尾巴里还有数字就是秒；`1 分` 这种尾巴只有空白的，秒数按 0。
    let seconds = match number(rest) {
        Some(seconds) => seconds,
        None if rest.trim().is_empty() => 0,
        None => return None,
    };
    Some(total + seconds)
}

/// 从一段带中文的文字里抠出数字：` 4 ` → 4、` 12 秒` → 12。
fn number(text: &str) -> Option<i64> {
    let digits: String = text.chars().filter(char::is_ascii_digit).collect();
    digits.parse().ok()
}

/// 按钮名里哪些算"停止生成"。
///
/// 只认停生成的动词搭配，不认单独的"停止"：豆包回答底下还挂着一个"停止朗读"，
/// 那个是语音播放在跑，和这一轮写完没有关系。
pub fn stop_button(names: &[String]) -> bool {
    names.iter().any(|name| {
        let name = name.trim();
        let talking = name.starts_with("停止播放")
            || name.starts_with("停止朗读")
            || name.to_ascii_lowercase().starts_with("stop read")
            || name.to_ascii_lowercase().starts_with("stop play");
        !talking && (name.starts_with("停止") || name.to_ascii_lowercase().starts_with("stop"))
    })
}

/// 这一帧是不是停在"等你批准"上。
///
/// 只认**一对**按钮：一个正好叫「允许」、一个正好叫「拒绝」。单看一个"允许"不行——输入框
/// 底下长年挂着一个「全部允许」的模式选择器，把它当审批就是永久红灯，正好是这条功能最怕的
/// 错误方向。豆包真弹审批时这两个按钮一定同屏出现，缺一个就不算。
///
/// 返回值是这一对的原文，用来写日志：万一将来豆包换了叫法，日志里能看见当时到底弹了什么，
/// 不至于又靠猜。
pub fn awaiting_approval(names: &[String]) -> Option<String> {
    let ask = names.iter().find(|name| {
        let name = name.trim();
        name == "允许" || (name.starts_with("允许") && !name.contains("全部"))
    })?;
    let deny = names.iter().find(|name| name.trim() == "拒绝")?;
    Some(format!("{} | {}", ask.trim(), deny.trim()))
}

/// 这一轮判下来的结论：还在写，还是写完了。
///
/// - `previous` 是上一次的结论，`None` 表示刚换过对话、还没观测过；
/// - `stop` 是这一次有没有停止键；
/// - `moved` 是这一次界面比上一次有没有往前走；
/// - `quiet` 是距上一次真的动过多久（毫秒）。
pub fn verdict(previous: Option<bool>, stop: bool, moved: bool, quiet: i64, quiet_ms: i64) -> bool {
    stop || moved || (previous == Some(true) && quiet < quiet_ms)
}

/// COM 只要初始化一次，插件进程退出时由系统收拾。
///
/// 不能"用完就 `CoUninitialize`"：宿主可能在同一线程上还用着别的 COM 对象，退掉别人的套间
/// 会让后面的调用直接失败。这里用多线程套间，正是为了不跟界面的单线程套间抢。
fn com() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        // SAFETY: 每个进程只调一次；失败也无所谓，后面 CoCreateInstance 会自己报错。
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
    });
}

// 界面树的 COM 对象复用：每轮新建一个 `CUIAutomation` 要几十毫秒，插件几秒一轮，
// 这笔开销没必要花。按线程存：COM 的套间是线程的，跨线程共用同一个实例不安全。
thread_local! {
    static AUTOMATION: std::cell::RefCell<Option<IUIAutomation>> =
        const { std::cell::RefCell::new(None) };
}

/// 连接超时：豆包卡在重绘或者 UIA 那边挂住时，一次读不要拖着主循环不放。
/// 调用方拿到错误只会当作"这一帧没看到"，方向上安全（只会判晚，不会假响）。
const CONNECTION_TIMEOUT_MS: u32 = 2_000;

fn automation() -> Option<IUIAutomation> {
    com();
    AUTOMATION.with(|slot| {
        let mut slot = slot.borrow_mut();
        if slot.is_none() {
            // SAFETY: CUIAutomation 是进程内服务器，返回值交给 COM 引用计数管理。
            let created: Option<IUIAutomation> =
                unsafe { CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER) }.ok();
            if let Some(instance) = &created {
                if let Ok(typed) = instance.cast::<IUIAutomation2>() {
                    // SAFETY: 只调一次，失败就退回默认超时。
                    let _ = unsafe { typed.SetConnectionTimeout(CONNECTION_TIMEOUT_MS) };
                }
            }
            *slot = created;
        }
        slot.clone()
    })
}

/// 一次批量读的缓存清单：名字和控件类型，都是判定要用的两样。
fn tree_cache(automation: &IUIAutomation) -> Option<IUIAutomationCacheRequest> {
    // SAFETY: 缓存请求只描述"读什么"，由 COM 管理生命周期。
    let cache = unsafe { automation.CreateCacheRequest() }.ok()?;
    // SAFETY: 两个属性都是只读的常规属性。
    unsafe {
        cache.AddProperty(UIA_NamePropertyId).ok()?;
        cache.AddProperty(UIA_ControlTypePropertyId).ok()?;
    }
    Some(cache)
}

/// 走一遍豆包窗口的界面树。窗口在换帧、正在销毁、UIA 打不开时返回 `None`，
/// 调用方据此"这一轮没看到东西"，保持上一次的结论，别把在写抖成写完。
pub fn observe(hwnd: isize) -> Option<Observed> {
    // 最小化 / 收进托盘时，Chromium 会把无障碍树退化成一两个节点：这时候读到的"字数"
    // 不是界面真实状态，拿它去判"静默够久"就会误判完成。当成这一帧没看到，保持上一次结论。
    // SAFETY: 只读窗口状态。
    if unsafe { IsIconic(HWND(hwnd as *mut _)).as_bool() }
        || !unsafe { IsWindowVisible(HWND(hwnd as *mut _)).as_bool() }
    {
        return None;
    }
    let automation = automation()?;
    // SAFETY: hwnd 来自插件的窗口扫描，调用期间窗口由豆包持有。
    let root = unsafe { automation.ElementFromHandle(HWND(hwnd as *mut _)) }.ok()?;
    let cache = tree_cache(&automation)?;
    // SAFETY: 拿整棵子树，条件恒真；属性值由缓存一次带回，不再逐节点跨进程往返。
    let conditions = unsafe { automation.CreateTrueCondition() }.ok()?;
    let found = unsafe { root.FindAllBuildCache(TreeScope_Descendants, &conditions, &cache) }.ok()?;
    let length = unsafe { found.Length() }.unwrap_or(0).clamp(0, MAX_NODES);

    let mut nodes = 0;
    let mut chars = 0;
    for index in 0..length {
        // SAFETY: index 在上面的长度之内。
        let Ok(element) = (unsafe { found.GetElement(index) }) else {
            continue;
        };
        nodes += 1;
        chars += cached_name(&element).map_or(0, |name| name.chars().count());
    }
    // 一个节点都读不到：多半是窗口正在重建，这不是"写完了"，当成没看到。
    if nodes == 0 {
        return None;
    }
    Some(Observed {
        buttons: button_names(&root, &cache),
        signature: Signature { nodes, chars },
    })
}

/// 只把按钮捞出来。
///
/// 单独查一遍而不是从整棵树里挑，是为了绕开 [`MAX_NODES`]：长对话里回答末尾的停止键、
/// 审批按钮、工具卡都在树的尾部，整棵树截断正好把它们切掉，判定就瞎了。按钮总共几十个，
/// 单独查一次很便宜。
fn button_names(root: &IUIAutomationElement, cache: &IUIAutomationCacheRequest) -> Vec<String> {
    let Some(automation) = automation() else {
        return Vec::new();
    };
    let value = VARIANT::from(UIA_ButtonControlTypeId.0);
    // SAFETY: 只读条件；VARIANT 由这里持有到调用结束。
    let Ok(condition) = (unsafe {
        automation.CreatePropertyCondition(UIA_ControlTypePropertyId, &value)
    }) else {
        return Vec::new();
    };
    // SAFETY: 条件查询，同样带缓存。
    let Ok(found) = (unsafe {
        root.FindAllBuildCache(TreeScope_Descendants, &condition, cache)
    }) else {
        return Vec::new();
    };
    let length = unsafe { found.Length() }.unwrap_or(0).clamp(0, MAX_BUTTONS);
    let mut buttons = Vec::new();
    for index in 0..length {
        if let Ok(element) = unsafe { found.GetElement(index) } {
            if let Some(name) = cached_name(&element) {
                buttons.push(name);
            }
        }
    }
    buttons
}

fn cached_name(element: &IUIAutomationElement) -> Option<String> {
    // SAFETY: 缓存里带的就是这个属性。
    let name = unsafe { element.CachedName() }.ok()?.to_string();
    (!name.is_empty()).then_some(name)
}

/// `--dump-tree`：把"可能表示在忙"的控件逐帧倒出来，用来找真正的生成中标记。
///
/// 只在排查时手动跑（`doubao-sessions.exe --dump-tree`），平时不碰。ClassName 要先压成
/// 单行：豆包用的是 tailwind，一个类名就是一长串带换行的样式，不压会淹掉整个文件。
pub fn dump(window: impl Fn() -> Option<isize>, gap: core::time::Duration) {
    loop {
        let current = window();
        println!("=== {} hwnd={current:?}", fly_island_plugin_sdk::now());
        if let Some(hwnd) = current {
            // 顺手把"判定真正看到的东西"打出来：节点数、字数、按钮名。缓存读一旦失灵
            // 会表现成字数为 0，靠这一行能一眼看出来，不必猜。
            if let Some(seen) = observe(hwnd) {
                println!(
                    "-- observe nodes={} chars={} buttons={:?}",
                    seen.signature.nodes, seen.signature.chars, seen.buttons
                );
            }
            if let Some(lines) = candidates(hwnd) {
                for line in lines {
                    println!("{line}");
                }
            }
        }
        std::thread::sleep(gap);
    }
}

fn candidates(hwnd: isize) -> Option<Vec<String>> {
    let automation = automation()?;
    // SAFETY: 同 observe。
    let root = unsafe { automation.ElementFromHandle(HWND(hwnd as *mut _)) }.ok()?;
    let conditions = unsafe { automation.CreateTrueCondition() }.ok()?;
    let found = unsafe { root.FindAll(TreeScope_Descendants, &conditions) }.ok()?;
    let length = unsafe { found.Length() }.unwrap_or(0).clamp(0, MAX_NODES);
    let mut lines = Vec::new();
    for index in 0..length {
        let Ok(element) = (unsafe { found.GetElement(index) }) else {
            continue;
        };
        let Ok(kind) = (unsafe { element.CurrentControlType() }) else {
            continue;
        };
        let class = unsafe { element.CurrentClassName() }
            .map(|value| value.to_string())
            .unwrap_or_default();
        let name = unsafe { element.CurrentName() }
            .map(|value| value.to_string())
            .unwrap_or_default();
        let interesting = kind == UIA_ButtonControlTypeId
            || kind == UIA_EditControlTypeId
            || kind == UIA_TextControlTypeId
            || busy_class(&class)
            || busy_name(&name);
        if !interesting {
            continue;
        }
        lines.push(format!(
            "t{}|{}|{}",
            kind.0,
            class.split_whitespace().collect::<Vec<_>>().join(" "),
            name.chars().take(24).collect::<String>()
        ));
    }
    Some(lines)
}

fn busy_class(class: &str) -> bool {
    let class = class.to_ascii_lowercase();
    [
        "spin", "anim", "loading", "progress", "stop", "send", "busy",
    ]
    .iter()
    .any(|word| class.contains(word))
}

fn busy_name(name: &str) -> bool {
    [
        "生成",
        "思考",
        "停止",
        "发送",
        "回答中",
        "loading",
        "thinking",
    ]
    .iter()
    .any(|word| name.contains(word))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(items: &[&str]) -> Vec<String> {
        items.iter().map(|item| (*item).to_string()).collect()
    }

    #[test]
    fn only_a_generation_stop_button_counts() {
        assert!(stop_button(&names(&["停止生成"])));
        assert!(stop_button(&names(&["发送", "停止回答"])));
        assert!(stop_button(&names(&["Stop generating"])));
        // 回答底下的朗读键：语音在放，这一轮早写完了。
        assert!(!stop_button(&names(&["停止朗读"])));
        assert!(!stop_button(&names(&["停止播放"])));
        assert!(!stop_button(&names(&["发送"])));
        assert!(!stop_button(&names(&[])));
    }

    #[test]
    fn a_stop_button_always_means_still_writing() {
        assert!(verdict(Some(false), true, false, 90_000, 20_000));
        assert!(verdict(None, true, false, 0, 20_000));
    }

    #[test]
    fn a_running_tool_card_is_the_busy_marker() {
        let seen = |items: &[&str]| Observed {
            buttons: names(items),
            signature: Signature {
                nodes: 440,
                chars: 100,
            },
        };
        // 跑着的工具：`已处理` 带一个还在涨的秒数。
        assert_eq!(
            seen(&["已处理 4 分 12 秒", "共用时 5 分 39 秒", "发送"]).busy(),
            Some(Busy {
                label: "已处理 4 分 12 秒".to_string(),
                seconds: 252,
                cards: 1,
            })
        );
        // 跑完了就换成 `共用时`，数字定死——这已经不是"还在写"了。
        assert_eq!(seen(&["共用时 5 分 39 秒", "朗读", "发送"]).busy(), None);
        assert_eq!(seen(&[]).busy(), None);
        // 不到一分钟的写法也要认，不然刚起步的工具卡片全被当成没有。
        assert_eq!(seconds_in("已处理 18 秒"), Some(18));
        assert_eq!(seconds_in("已处理 4 分 12 秒"), Some(252));
        assert_eq!(seconds_in("已处理 --"), None);
        assert_eq!(seconds_in("共用时 5 分 39 秒"), None);
    }

    #[test]
    fn growing_text_means_still_writing() {
        assert!(verdict(Some(false), false, true, 3_000, 20_000));
    }

    #[test]
    fn a_gap_shorter_than_the_quiet_window_keeps_the_session_running() {
        // 工具阶段界面不动，但还没静够久，这仍然是在写。
        assert!(verdict(Some(true), false, false, 12_000, 20_000));
    }

    #[test]
    fn silence_long_enough_ends_the_round() {
        assert!(!verdict(Some(true), false, false, 20_000, 20_000));
        assert!(!verdict(Some(true), false, false, 34_000, 20_000));
    }

    #[test]
    fn a_session_nobody_has_watched_is_not_writing() {
        assert!(!verdict(None, false, false, 0, 20_000));
    }
}
