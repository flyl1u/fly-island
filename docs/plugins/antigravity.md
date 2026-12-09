# Antigravity 会话与额度 / Antigravity sessions and quota

Antigravity 是内置原生插件（作者 [lilipeng0615-cyber](https://github.com/lilipeng0615-cyber)、[flyliu](https://github.com/flyl1u)），新用户首启预装。未安装的用户可到「设置 → 插件」安装并启用；在「AI 工具 → Antigravity」卡头控制来源，展开卡的「额度」开关选择是否显示 5 小时／每周的剩余额度。额度环关闭不等于插件停用。

仅当此来源安装且启用时才会读取：
- `~/.gemini/antigravity`、`antigravity-cli`、`antigravity-ide` 下的 `conversation_summaries.db` 和各会话 `transcript.jsonl` 的末尾部分（读法见下一节）。
- 额度：读取 `~/.gemini/antigravity/daemon/hub_*.json` 的连接信息，向 `127.0.0.1` 上的 Antigravity 语言服务器请求 `RetrieveUserQuotaSummary` 读取明确命名的 5 小时／每周窗口（各窗口取启用池的最紧值），旧服务器回退 `GetUserStatus` 的模型余额仅用于原有模型信息，不冒充时间窗口。端口必须确认由 Antigravity 进程监听，请求不走代理、不跟随重定向、最长 3 秒，失败时保留上次成功的额度；成功快照写入岛屿自己的缓存目录 `antigravity-quota.json`，不保存 token 或账号凭据。关闭 Antigravity、暂时没有对话或重启岛屿时，额度环仍在；没有成功快照或模型窗口已重置时显示暗色弧和「暂无数据」。旧快照保留原始时间，超过 7 天不从磁盘恢复。


## 读取方式与延迟

- Antigravity 用 WAL 模式持续写 `conversation_summaries.db`：新状态先进 `conversation_summaries.db-wal`，默认累积约 4 MB（1000 页）才合并进主库。3.3.0 之前用 `immutable=1` 打开主库会忽略 WAL，实测夹具里要连续提交 1000 次后才第一次看到变化，表现为任务早已结束岛上才更新。
- 现在把主库和 `-wal` 复制到系统临时目录下我们自己新建的文件夹（`fly-island-sqlite-<进程号>-…`），读副本，读完立即删除。`-shm` 只是索引，SQLite 会按 WAL 重建，所以不复制。原文件只以读方式打开，不阻止 Antigravity 写入、改名和删除；不在它的目录里创建任何文件，不加 SQLite 锁，不执行 checkpoint。仍然拒绝重解析点（链接 / junction），只读 Antigravity 自己的目录；主库或 WAL 超过 64 MB 时不读。
- 复制期间主库发生变化（正在 checkpoint）就重试，最多 3 次；这次读不出时沿用上一次的结果，下一次轮询再试。
- 增量：主库和 WAL 的大小、修改时间都没变时不复制、不查询；`transcript.jsonl` 大小和修改时间没变时不重新解析。
- 延迟预期：岛每秒读一次会话（此来源不再另加 2 秒缓存），复制并读出一次约十几毫秒，所以 Antigravity 写下新状态后约 1–2 秒内反映到岛上。Antigravity 自己何时写下状态不在岛的控制之内。

不会写 Antigravity 的文件、安装钩子，会话标题与回复也不会写入诊断日志。桌面 App/IDE 会话点击切到已打开的窗口，缺少窗口时不启动桌面 App；CLI 会话通过已安装的 CLI 恢复对应对话（`focus.rs`、`antigravity.rs`）。不支持用旧模型余额冒充双窗口额度。

Antigravity is preinstalled for new profiles and can be installed under **Settings → Plugins**. Use **AI Tools → Antigravity** for the source and quota switches. Fly Island reads the local conversation store read-only and asks its local language server for quota, with bounded verified local requests. Desktop clicks focus the running app; CLI clicks restore the corresponding conversation when its CLI is available. The source must be installed and enabled.

The quota indicator stays visible while installed, enabled and selected. The last successful model snapshot is cached in Fly Island’s own cache directory and survives restarts; it contains no credentials. Fresh numbers still require Antigravity’s language server. Unknown or expired windows show dim arcs instead of old percentages. Disk snapshots older than seven days are ignored.

双窗口接口返回 `response.groups[].buckets[]` 的 `window`、`remainingFraction`、`resetTime`、`disabled`。禁用桶跳过；缺失的 5 小时／每周窗口显示暂无数据。旧模型余额缓存只保留模型信息。
