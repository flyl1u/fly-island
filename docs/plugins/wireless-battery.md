# 无线设备电量 / Wireless Battery

详见 [源码及维护者构建发布说明](../../plugins/wireless-battery/README.md)。独立 API v1 插件，不修改宿主源码、统一打包脚本或市场批准列表。

- 单个插件 EXE 内嵌 BatteryHub 官方读取器、精确源码和许可，运行时释放到用户目录 bundled/<hash>/。
- 每分钟读取，支持刷新和分页，单页不显示页码。未知、断连、休眠读数不显示百分比。
- 默认 20% 低电量提醒，可设置 1–99% 或关闭；充电或回升到阈值以上 5 个百分点后重新允许。alerts.json 保存哈希标记避免重播。
- 0.2.1 起无插件内更新按钮、无运行时编译或联网。普通用户不需要任何构建工具；维护者更新上游、提高版本号、编译测试，再发布新 ZIP/索引。
- 用户目录为 %LOCALAPPDATA%/FlyIslandWirelessBattery/，仅用于释放内嵌内容和保存提醒标记。旧 active.txt/versions 不再参与读取器选择，不自动删除。
- build.rs、build.ps1、Update-Upstream.ps1 是维护者工具；后者不嵌入运行程序。首次构建或显式刷新才准备上游；复用缓存不会取得最新适配。
- 通过市场审核后使用既有 release:plugins 流程。宿主发布与插件发布入口仍独立，维护者可在发布任务中显式串接；不声明最低宿主版本。
- 当前通知插件设置使用宿主消息设置中的插件分组，中英文动态文案可选。真实设备和主题/语言/停用场景仍需实机验收。

## English

A single-EXE API v1 native panel with configurable low-battery alerts. Users install maintainer-built packages and require no build tools. Runtime upstream updating and network permission have been removed; legacy update pointers no longer override the embedded reader. Maintainers refresh upstream, bump versions, build/test and publish through the existing plugin channel after approval. Host source, common packaging, market approval and host release tasks are unchanged.
