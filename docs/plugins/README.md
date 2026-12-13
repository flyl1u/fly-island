# 插件开发入口 / Plugin development

**Fly Island 插件市场已开放。** 既有随应用交付的内置原生插件，也有经过审核、可独立下载更新的插件包。提交源码和真实小岛演示，由维护者审核、适配、收录；合并 PR 不等于立即上架。

## 开发与贡献 / Develop and contribute

| 文档 | 职责 |
| --- | --- |
| [插件规范 v2 / Specification](specification.md) | **唯一总规范**：术语、manifest、AI 工具卡与设置、版本、发布、安全和审核要求。 |
| [快速开始 / Quickstart](quickstart.md) | 两种开发路线、可信本地预览、构建安装及排错。 |
| [API 1 / Protocol](api.md) | 独立包的握手、完整数据快照、动作、SDK 和宿主专用适配；文档 v2 不代表协议升级。 |
| [视觉设计 / Design](design.md) | 两类插件共同的界面、图标、排版、状态和动效要求。 |
| [插件 PR 模板 / PR template](../../.github/PULL_REQUEST_TEMPLATE/plugin.md) | 作者、公开联系方式、代码、权限、真实演示、版本与验收记录。准入标准以总规范为准。 |

- **路线 A：内置原生插件。** 改进已有功能就在原功能上改，新增能力复用现有组件与数据，明确接入点、安装/停用时的行为；随应用版本上线。
- **路线 B：独立下载插件。** 提交可重建的独立包、manifest 和测试，通过 API 1 贡献数据或受审宿主适配，维护者可独立发新版本。
- 两条路线都须遵守 [仓库规则](../../AGENTS.md)、[界面约定](../../DESIGN.md) 和 [多语言](../i18n.md)；较大功能先开 Issue 商议方向。发布者遵守 [发版门槛](../updater.md#发布前门槛)，贡献者不上传市场资产。

## 使用与专题 / User and feature guides

| 类别 | 文档 |
| --- | --- |
| AI 工具 / AI tools | [Antigravity](antigravity.md)、[CodeBuddy](codebuddy.md)、[MiniMax Code](minimax.md)、[Agent 设计](../design/agent.md) |
| 岛屿功能 / Island features | [时间与天气 / Clock & Weather](clock-weather.md)、[日历标记 / Calendar Marks](../holidays.md)、[截图、长截图与录屏 / Screenshot](screenshot.md)、[可选 OCR 资源](screenshot-ocr-resources.md) |
| 设备与提醒 / Devices and reminders | [护眼提醒 / Eye Care](eye-care.md)、[设备电量与音频 / Device Battery & Audio](../../plugins/device-battery/README.md)、[无线设备电量 / Wireless Battery](wireless-battery.md) |
| 兼容 / Legacy | [居中时钟 / Centered Clock（已下架）](centered-clock.md) |

旧开发方案和验收记录见 [文档档案](../archive/README.md)，不作为现版操作手册。

## English

The plugin market is open. Choose a **built-in native plugin** (optional functionality shipped with the app) or an **independently downloadable plugin** (its own executable, manifest and versioned ZIP, using reviewed host integration). Both need source, permission/data disclosure, real-island demo and verification. Start with the [authoritative v2 specification](specification.md), then the [quickstart](quickstart.md), [API 1 protocol](api.md) or [visual design](design.md) as appropriate. API 1 remains the live wire protocol. Submit the [plugin PR template](../../.github/PULL_REQUEST_TEMPLATE/plugin.md). Review, merging, listing and publishing are separate decisions; maintainers handle the market channel.
