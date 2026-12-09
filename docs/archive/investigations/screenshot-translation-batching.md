# 截图批量翻译：请求量与耗时

> **历史档案**：保留当时的方案、测量、任务和未验收记录；不作为当前操作手册。现行入口见 [档案索引](../README.md)。

## 根因（对照改动前 `3ff90ed5`）

| 现象 | 改动前的代码证据 |
|---|---|
| 普通截图每块发一次，不是全局串行 | `src/features/screenshot/translation.ts:19` 在 worker 内逐块 `await`；`:27` 启动两个 worker。因此 N 个自然文本块通常对应 N 次翻译 IPC/HTTP、约 `ceil(N/2)` 轮。如果 MyMemory 的单块超过 480 UTF-8 字节，该 IPC 内还会串行拆成多个 HTTP（`src-tauri/src/translation/free.rs:25`）。同语种直接返回的情况不产生 HTTP。 |
| 译文逐条出现 | `src/windows/screenshot/useInlineTranslation.ts:154` 调队列，`:159` 每收到一个结果就更新、重画。长图原本先把 OCR 行拼成 1,200 UTF-16 单元的段落，再用同一个两路队列（`src/windows/screenshot-document/useDocumentActions.ts:79`、`src/features/screenshot/scroll/translationBlocks.ts:2`）；长图原本已不是每个 OCR 行都发一次请求。 |
| 客户端与语向 | Chat / 免密钥服务分别在 `src-tauri/src/translation/mod.rs:253` 和 `src-tauri/src/translation/free.rs:17` 每个 IPC 构造一次客户端，无法共用连接池；Chat 还逐次读取凭据。普通截图前端已经用全图文本判断一次主语言（`src/windows/screenshot/useInlineTranslation.ts:143`）。Rust 每个 IPC 都解析语向（`src-tauri/src/translation/mod.rs:238`），只有自动双向才逐文本扫描脚本比例（`src-tauri/src/translation/direction.rs:18`）；自动源语言的服务端识别仍随各自请求发生，不是额外的语言检测 HTTP。 |
| OCR 不是前端逐块调用 | 普通截图只发一次整图 OCR IPC（`src/windows/screenshot/useInlineTranslation.ts:132`）。Windows OCR 对同一张图按可用语言引擎识别（`src-tauri/src/screenshot/ocr.rs:188`、`:274`，最多五个候选），不是对每行调用。可选 Paddle 只检测一次，但检测后的各文字框逐个推理（`src-tauri/src/screenshot/ocr_engine.rs:109`、`:115`、`:321`）。长图按有重叠的条带识别（`src-tauri/src/screenshot/document_ocr.rs:33`），保留这个边界来控制内存并避免漏掉跨缝文字。 |

## 改动与请求数量

- 普通图和长图共用 `src/features/screenshot/translation.ts`：按服务上限和 Unicode 字符边界分批，最多 32 段一批、同一页面最多四路外部请求（批量和回退共享）。超长块跨批时按原顺序拼回，完整前不显示；不丢失原文的几何坐标。已成功的普通截图复用同一帧、选区、语向和服务的结果。
- `src-tauri/src/translation/batch.rs`：现有七种 Chat 兼容服务用编号 JSON 列表。免密钥 Google Web 和 MyMemory 对每段加成对标记。编号缺失、重复、越界，条数不符或标记损坏时丢弃该批译文，只对该批逐条并发重试；服务不可达或明确报错时不放大请求量。单条 IPC 保持兼容，原生共用一个 HTTP 连接池。
- [Google Cloud Translation v2](https://cloud.google.com/translate/docs/reference/rest/v2/translate) 的原生 `q` 数组需要鉴权，不是项目使用的匿名 Web 端点。[MyMemory REST](https://mymemory.translated.net/doc/spec.php) 的 GET 只接受一段、限制 500 UTF-8 字节；应用保守使用 480 字节（含标记预算）。MyMemory 实际请求验证过人工构造的两段英文保留了双标记；Google 匿名端点在本次网络测试中返回反自动化页面，未能验证真实批量应答。
- 约 20 块、各约 40 UTF-8 字节时：普通图从 **20 次 HTTP** 变为 Chat / Google **1 次**，MyMemory **3 次**。正常并发情况下从 10 轮减到 1 轮。如果某批格式错误，额外发送该批的单条请求；全图唯一批次格式错误时是 **1 + 20 次**，最多约 6 轮。成功缓存命中为 **0 次**。以上假设源和目标不同。

## 本机 OCR 与端到端估算

1400×1000 PNG，Segoe UI，20 行合成英文；Windows 原生 **debug** 测试，OCR 计时不含截图前端编码、IPC 和网络。用 `SHOT_OCR_DIR` 指向固定 OCR 资源目录、`SHOT_OCR_FILE` 指向合成图，运行 `cargo test --manifest-path src-tauri/Cargo.toml --lib screenshot_ocr_timing -- --ignored --nocapture`。固定资源的四个 SHA-256 与 `ocr_resources.rs` 一致。

| 模式 | 结果 |
|---|---|
| Windows OCR，整图一次 IPC 不变 | **1.74 秒**，20 行。 |
| Paddle，逐框对照 | 冷启动 **10.07 秒**；热模型三次 **9.36–9.91 秒**（中位数 **9.43 秒**），20 次识别推理。 |
| Paddle，每批最多四框 | 热模型三次 **9.47–10.03 秒**（中位数 **9.86 秒**），5 次识别推理；样本中的 20 行文本和坐标与逐框一致。减少了推理调用次数，但这个样本未显示 OCR 总耗时收益。长图各条带也使用批量识别。 |

以单条网络请求 **0.6 秒**、20 段整批请求 **1.5–2.5 秒**为假设（不是服务实测，模型长度和网络会改变数值）：旧的网络阶段约 6 秒，新的约 1.5–2.5 秒；用上面计时作参考，Windows OCR 路径总计约 **7.7 → 3.2–4.2 秒**，旧耗时约 **22%** 在 OCR；热 Paddle 约 **15.4 → 11.4–12.4 秒**，旧耗时约 **61%** 在 OCR。勿把 debug OCR 耗时当成发布版实测。真实端到端待在 Windows 发布版用生产服务验证，重点覆盖 Google 的标记保留、各 LLM 的批量生成耗时、混合语言及文本宽度差异大的截图。
