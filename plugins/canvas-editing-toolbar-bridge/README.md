# Canvas Editing Toolbar Bridge

轻量的桌面端桥接插件，将 Obsidian Canvas 文本卡片与内嵌块引用编辑器（`iframe.embed-iframe`）中的选区事件转发给 **Editing Toolbar** 的跟随工具栏（`following` 模式）。

## 功能

- **原生文本卡选区**：在白板文本卡片中选中文字时自动在选区上方（或顶部空间不足时在下方）弹出 Editing Toolbar 跟随栏。
- **内嵌块引用 `iframe` 选区**：通过 `MutationObserver` 自动挂载白板中动态打开的 `iframe.embed-iframe`，并按画布缩放比例换算选区坐标。
- **零侵入**：仅在存在 Canvas 选区时显示并标记 `data-cetb-active="true"`，不影响普通 Markdown 标签页的原生跟随栏行为；卸载后自动清理所有监听。
