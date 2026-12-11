# 原生歌词源与逐字歌词

`get_lyrics` 继续返回增强 LRC（`[mm:ss.xx]<mm:ss.xx>字<mm:ss.xx>`），翻译单独返回 LRC。不新增命令，不改原来的歌曲校准或 SMTC 进度路径。

- 用户指定的本地 LRC 最优先；开启中文来源时，仅为当前酷狗 / 汽水会话尝试客户端本机缓存，然后才读岛屿的在线缓存与在线来源。关闭在线查找后仍可只读这两种原生缓存；关闭中文来源则不读。
- LX `/lyric-all` 同时读取 `lyric`、`lxlyric` 与 `tlyric`：优先将 Any Listen 格式 `<偏移,时长>字` 的逐字时间转换为绝对增强 LRC，保留词间停顿。有效时整套采用 `lxlyric` 的分句与时间轴，不混入 `lyric` 拆出的尾词；无效时间只让对应行回退为该逐字流的普通文本，保留其余有效逐字行；整条逐字流缺失或没有任何有效逐字行时使用普通 `lyric` 兜底，翻译继续按行时间对齐。无需额外请求；开启现有「逐字歌词填充」后，收起态和音乐页均使用这些时间高亮。
- QQ 的 `QQ-` 标识既可能是数字 songid，也可能是 songmid。数字先经歌曲详情解析 mid；缺失 / 无效时按歌名、完整歌手集合和时长搜索。QQ ID 或 QQMusic AUMID 优先 QQ。先请求 `GetPlayLyricInfo` 的 QRC，失败后用带 Referer 的 web LRC。搜索保留版本信息，不混用 Live / 翻唱。
- 酷狗只读 `%APPDATA%/KuGou8/KuGou.ini` 的 UTF-8 / UTF-16 `LyricPath`，再尝试 `%SystemDrive%/KuGou/Lyric`。完整文件名匹配后，校验 `[ti]` / `[ar]` / `[total]`，应用 `[offset]`，复用 KRC 解密。配置限 64 KiB，KRC 限 2 MiB，解压正文限 1 MiB。无法确定身份时继续原有在线来源。
- 汽水只读 `%APPDATA%/SodaMusic/LunaCacheV2/entries.db`，不调用 LMDB 写入 API、不创建锁文件。复制不超过 256 MiB 的快照，再次读取两个元页核对并发提交；仅遍历最新已提交主库的 branch / leaf / overflow 页，拒绝循环和越界。MessagePack 支持 msgpackr 的 inline record 扩展；仅取匹配元数据的 `info.mediaDetail.lyrics`，支持明文 KRC 与 LRC。不读登录配置或音频。布局改变 / 缓存缺失 / 并发提交时放弃本次读取，照常在线按歌名查找。
- 网易取得歌曲 ID（播放器提供或搜索）后先查 `/api/song/lyric/v1`，解析 YRC 的绝对逐字时间与 `ytlrc`；失败继续原有 `/api/song/lyric`。开启逐字填充时继续查找逐字结果，首个行级结果作为兜底；关闭时仍使用首个结果。所有新网络请求沿用 8 秒超时及现有代理，单源失败继续后续来源。

QQ QRC 使用其历史 DES EDE 变体（32 位字节序、PC2 右半偏移、两个 S-box 值不同），再 zlib 解压；不加载 QQ DLL。实现用独立公开密文向量验证，格式核对参考 [QQMusicQrcCipher](https://github.com/EllanStudio/qqmusic-api/blob/main/src/main/java/com/coloryr/allmusic/server/core/api/qqmusic/QQMusicQrcCipher.java) 和 [协议调用](https://github.com/EllanStudio/qqmusic-api/blob/main/src/main/java/com/coloryr/allmusic/server/core/api/qqmusic/QQMusicClient.java)。

缓存仍为应用数据目录 `lyrics-cache/*.json`，旧字段继续读。新条目使用 **`schemaVersion: 5`**（`lyrics/mod.rs` 的 CURRENT_SCHEMA_VERSION）；旧版“未找到”可能来自部分服务失败或过期的 SMTC 时长，v5 淘汰这些负缓存、保留已找到的歌词。键附加原始歌名、AUMID、歌曲 ID 和逐字查询状态，旧键作为查询失败的后备；当前行级结果及真实未找到结果一周后重试，逐字结果长期复用。未知歌曲时长不写长期负缓存，在线请求失败保留旧有效答案，不把请求失败写成未找到。快速切歌时旧查询的迟到结果不覆盖当前曲目，前端按当前歌及请求身份更新；原生缓存每次实际查询优先检查，不写入第三方目录。

## 在线匹配策略（issue #117）

在线来源（LRCLIB、酷狗、网易、QQ）同时请求，不再按顺序等前一个失败。实现在 `lyrics/online.rs`（调度）、`search.rs`（多关键词搜索循环）、`scoring.rs` / `artist_match.rs`（评分）：

1. **多关键词**：每个来源最多用 3 组搜索词，依次为原样「歌名 歌手」、繁转简、只取第一位歌手、去掉 `feat.` / 括号版本注、去掉「 - 版本」后缀、规范化写法；歌名已以歌手结尾时不重复拼歌手。已有 ≥90 分结果就不再试后面的词。
2. **评分（0–100，阈值 80）**：歌名 Jaro-Winkler 相似度（先繁转简、小写、全角转半角，去掉 `feat.` 与 Deluxe / Remastered / Explicit 等噪声括号和后缀）；歌手逐位配对（顺序无关，括号内的别名算同一人，`feat.` / `with` / `vs` 拆成多位歌手）；时长 ≤1 秒满分、3 秒 0.8、8 秒归零，超过 8 秒直接淘汰（来源不给时长时只比歌名与歌手）。版本词不同（Live、Remix、DJ、抖音、伴奏、翻唱、AI、语种……）扣 0.4，Remastered / Deluxe 不算另一个版本。专辑名相同只加 0.03，仅用于打破平局。
3. **取舍**：每个来源取评分最高的前 3 个候选依次拉歌词，返回第一个有歌词的；播放器给出的网易 / QQ 歌曲 ID 视为 100 分并跳过搜索。LRCLIB 先走 `/api/get` 精确查询，再 `/api/search?q=`，简体歌名在分数接近时优先简体歌词。
4. **汇总**：各来源回答后分数最高者胜，同分取更可能收录该歌的来源（顺序见 `source_order`）；开启逐字填充时有逐字时间的结果优先于行级结果；≥95 分且排在前面的来源都已回答则提前结束，整体最多等 10 秒。歌词最后一行比歌曲时长晚 15 秒以上的结果（另一个更长的版本）被丢弃。
5. **诊断**：每首歌在 stderr 打印一行 `[lyrics] 歌名 - 歌手: kugou 96, netease -, … -> kugou`，每个来源的得分（`-` 表示没有、`error` 表示请求失败）一目了然。

本机只读的酷狗 / 汽水缓存沿用原来的严格匹配（完整歌名、完整歌手集合），不走评分。

`cargo test --manifest-path src-tauri/Cargo.toml live_variants -- --ignored --nocapture` 用同一首歌的几种写法（带 Live、feat.、Remastered、繁体歌手）实际请求在线来源，手动检查识别率。

## 播放位置与诊断

SMTC 会话枚举对所有播放器开放；汽水新增 `SodaMusic.exe` / `sodamusic` AUMID 识别和进程诊断。并非仅依靠名称就假定它一定提供时间线。`timeline_sample` 与 `has_timeline` 按实际 Position / EndTime / LastUpdatedTime 决定能力。

QQ 的 `needsUpdate` 只有在**已有会话、没有可信时间线、且文件版本确实低于 21.10.2962** 时出现；有时间线优先判定正常，未知版本不判旧。此提示从不拦截 `get_lyrics`。因为版本号并不能保证所有客户端环境都支持进度，文案改为检测结果与建议，避免承诺升级必定修复。

没有可信时间线时保留已有 `trackClock`：从岛看到歌曲时估算，只计播放时间，暂停冻结；支持点击歌词校准，并显示现有“估算”提示。它无法知道客户端内的 seek，不能声称精准同步。无 SMTC 歌曲元数据时无法可靠知道播放哪首歌，不尝试进程内存偏移或注入。

## 第三方算法声明

酷狗缓存路径 / 文件名匹配、汽水 LMDB 快照 / msgpackr 解码，以及 QQ 搜索 / web LRC 协议实现参考或改编自 [Renly1994/xiaotang-daozai](https://github.com/Renly1994/xiaotang-daozai)，本机只读参考副本。涉及 `lyrics/kugou_cache.rs`、`qqmusic.rs`、`soda_cache.rs`、`soda_lmdb.rs`、`soda_msgpack.rs`。未移植 UI、内存偏移、进程写入代码。

```text
MIT License

Copyright (c) 2026 小唐的Token and Daozai contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### 歌词匹配评分

`lyrics/scoring.rs`、`lyrics/artist_match.rs` 的歌名规范化、Jaro-Winkler 相似度、歌手别名与逐位配对、版本标签、时长曲线与搜索关键词变体，思路和阈值改编自 [H0308/taskbar-lyrics-displayer](https://github.com/H0308/taskbar-lyrics-displayer)（Apache License 2.0，`src/lyric/lyric_matching.cpp`）。与参考的差异：时长是强约束、版本词只计真正改变录音的、专辑只用于平局。完整署名与许可证见 [third-party-licenses.md](third-party-licenses.md)。

LX 切歌查询：在 LX 开启开放 API，再显式开启 Fly Island 的「读取 LX Music 本机歌词」才尝试本机读取；旧端口配置不会自动启用。只访问 `127.0.0.1`，不走代理或重定向；状态响应限 64 KiB，歌词限 1 MiB。取歌词前后读取 `/status`，歌曲身份变化则丢弃；两端都给出有效时长时，差异超过 3 秒也视作不同录音。本机未就绪时约每 150 ms 重试，最多等 4 秒；每次原生请求上限 800 ms。在途请求不会延长总期限，通信错误直接结束本机等待。通过 `query.lxFallback: true` 按在线设置读取缓存或查找歌词；在线关闭时不回退。成功即停止，切歌或卸载取消后续重试与回退，迟到结果不会用于新一轮访问。

LX 加载就绪校验（2026-12-02）：按 `/status` → 歌词 → `/status` 查询。第一次状态匹配当前歌曲后，读取 `/lyric-all`，只有其中普通 `lyric` 非空时才采用同一响应中的逐字歌词和翻译；普通歌词为空或缺失表示尚未就绪，直接等待下一次有限重试，不读取残留的 `lxlyric` / `tlyric`，也不绕过就绪检查请求 `/lyric`。`/lyric-all` 不可用或非空结果无法使用时仍可用 `/lyric` 兼容兜底。最后确认两次状态的歌名、歌手、专辑和时长未变化。已经加载完成时不要求先观察到一次清空；不再按歌词 `[ti]`、`[ar]`、首行标题或历史正文指纹拒绝结果，因此 Explicit、转写和译名差异不会误拦本机歌词。本地歌词仍不进入前端跨歌曲成功缓存。上述流程以 LX 普通歌词清空和加载完成的发布顺序为依据，不等同于歌曲 ID 绑定。

LX 毫秒时间修正：仅容忍相邻词最多 2ms 的重叠，截短前一个词的结束时间，不推迟后一个词。更大或无效时间仅让对应 LX 行移除时间标签，保留该流自己的文本与分行；其余有效行继续逐字高亮。只有整条逐字流都没有有效逐字行时才回退普通 lyric，避免不同分行重新拼接造成尾词重复。普通 LRC 保留同一行的多个时间标签，行和词应用 `[offset]`，翻译优先对齐最近的行时间。

LX 查询状态与内存缓存：在线结果缓存与当前歌曲访问的最终结果分开保存。切歌或切走再切回时重新检查本机，在线成功或失败缓存只在本机等待结束后的回退阶段使用；同一访问期间可以复用已经完成的结果。中间空结果不显示为“未找到”，本机等待及所有允许的在线查询都结束且无歌词后才进入该状态；切歌会隔离旧结果，迟到回复不能改变新访问的状态。
