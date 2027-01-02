# 翻译界面

全局方向见 [DESIGN.md](../../DESIGN.md)，语言与文案开发见 [多语言](../i18n.md)。

## 当前布局与交互

- 炭灰/浅色表面、紧凑标题、双语言选择栏，原文译文以细分隔线组织；系统字体、lucide 动作图标。用中性色（亮字、浅灰主按钮和半透明焦点框），不单设绿色主题。
- 独立窗口与岛内翻译页共用翻译逻辑及服务、模型、凭据、方向设定。窄窗口上下排列，宽度足够才并排；长内容换行/滚动。空内容可粘贴剪贴板，处理中显示真实状态，复制后原位反馈，不自动覆盖用户剪贴板。
- 当前 `translationTarget` 兼容默认固定为 island（原先的打开位置选择不再是设置项）；打开岛上翻译页保留原文，快捷键在打开/收起间切换。独立窗口代码/label 仍保留；不再另设旧版“翻译选中文字”快捷键入口。
- 「设置 → 翻译」管理模块、服务和翻译快捷键组，关闭快捷键释放注册而不关闭翻译；快捷键录入失败保留旧键并提示冲突（首启 Alt+V，兼容默认及重置 Ctrl+Shift+F，旧 Alt+Space / Alt+C 归一到兼容默认）。剪贴板全局快捷键在「通用」页、音乐在「音乐」，无单独快捷键页面。
- 打开且原文为空时填入最新文字剪贴板为固定默认；自动翻译固定关闭，不再显示这两项开关。不后台监听选区，也不隐式发送输入。
- 快捷翻译、岛内翻译与截图翻译共享语言方向；两边都选自动沿用中英判断，支持显式选择多种语言（`directions.ts`），旧方向值兼容。截图沿用已有初值，本次修改随截图生命周期；不把界面语言改变当作翻译方向改变。
- 展开翻译页沿用岛屿弹簧形变和淡入，面板不另叠下坠。独立翻译窗口禁用系统显示动画，直接定位显示。

## 服务与隐私

默认 **MyMemory**（免密钥）；Google 翻译与微软翻译同为免密钥服务，三者隐藏模型及密钥行，失败/限流时提示换服务，不保证第三方可达。微软翻译走公开 Edge 接口且国内可直连，简体中文映射为 `zh-Hans`、繁体中文映射为 `zh-Hant`，来源为自动时交给服务端识别。也可选 DeepSeek、火山方舟、通义千问、Kimi、硅基流动、OpenAI 或自定义 OpenAI 兼容接口。旧配置没有有效 provider 时回退 DeepSeek 以保留老 Key；已保存服务不重置。

预设接口由原生端固定，自定义地址须符合安全 URL 限制（本机环回例外）。各服务单独保存 Windows 凭据、模型；DeepSeek 留空使用 `deepseek-flash`。仅用户发起翻译时发送必要文本；文字与真实错误原样显示，不暴露凭据。OCR 翻译共用服务，不新增一套密钥，详 [截图专题](../plugins/screenshot.md)。

依据：[providers.ts](../../src/features/translation/providers.ts)、[storage.ts](../../src/features/translation/storage.ts)、[TranslationSettingsPage.tsx](../../src/windows/settings/TranslationSettingsPage.tsx)、[TranslationPanel.tsx](../../src/features/translation/TranslationPanel.tsx)、[useIslandTranslation.ts](../../src/windows/island/useIslandTranslation.ts) 与 [directions.ts](../../src/features/translation/directions.ts)。
