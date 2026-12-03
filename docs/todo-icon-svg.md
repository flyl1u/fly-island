# 自定义待办图标 SVG

在 Fly Island 的「设置 → 待办 → 折叠岛屿」中点「下载模板」，在系统对话框中选保存位置。改好后点「上传 SVG」（可一次选多个文件），收起岛显示待办时会更新图标里的数字。最多保存 12 个自定义图标，点任意一个即可切换。上传的 SVG 源码保存在本机设置里，切换样式或更新应用后仍可使用。也可以直接编辑这个 [SVG 模板](../src/features/todos/icons/todo-icon-template.svg)。

鼠标移到某个自定义图标上，点右上角的 × 可单独删除它。删除正在使用的图标时，小岛恢复默认款式。

## 标记剩余数量

在数字所在的 `<text>` 元素上加 `data-todo-count="true"`，整个文件只放一个这样的元素。保留为文本即可，Fly Island 会替换标签里的示例数字。

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <rect x="4" y="4.5" width="16" height="17" rx="2" fill="#f4efe2" stroke="#d9772b" />
  <text data-todo-count="true" x="12" y="14" text-anchor="middle" dominant-baseline="central"
    font-family="Segoe UI, sans-serif" font-size="7" font-weight="700" fill="#69321e">3</text>
</svg>
```

数字统计当天未完成的普通待办，超过 99 显示 `99+`。当天的普通待办全部完成后，空闲的小岛显示 `✓` 和完成提示。按 22 × 22 像素预览图标，并给 `99+` 留足位置。可以在「外观 → 岛上的排列」移动或隐藏待办图标。

## 文件要求

- UTF-8 编码，最大 24 KiB。根元素声明 SVG 命名空间，`viewBox` 使用四个有限数值，宽高大于 0。推荐 `0 0 24 24`。
- 支持分组、基本形状、路径和文字。颜色、线宽、变换、字体及对齐用 SVG 属性设置，例如 `fill="#f4efe2"`。自定义图标按独立图片渲染，可为文字和轮廓指定固定色值。
- 上传会校验整个文件。含脚本、事件属性、样式表、`style` 属性、动画、外部资源、嵌入图片、复杂滤镜和渐变的图标会被拒绝。数字标记所在的 `<text>` 中只写文字。
