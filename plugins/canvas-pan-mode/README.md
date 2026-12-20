# Canvas Pan Mode（画布平移模式）

在桌面版 Obsidian 的第三方插件设置中启用 Canvas Pan Mode。与 Miro Canvas 0.3.5 一起使用时，平移和框选共用底部工具栏首项，原选择按钮暂时隐藏。选中画笔等工具时，点击该按钮会先回到选择工具。白板主题按钮在右下角控制栏末尾。原生 Canvas 在左下角只显示平移和框选按钮。

- **平移 / 框选切换按钮（单个按钮）**：点击在 **平移模式（Pan，手掌图标）** 与 **框选模式（Select，指针图标）** 之间来回切换；模式通过 `data.json` 自动记忆并在下次打开 Canvas 时恢复。
  - **平移模式**：左键拖动空白画布或任意非编辑状态的卡片/锁定节点即可平移画布；**双击卡片**自动放行进入编辑；链接、编辑态节点（`.canvas-node.is-editing`）、工具栏控件与修饰键保持原生交互。
  - **框选模式**：完全恢复原生及 Miro Canvas 的左键框选与选择交互。
- **白板主题切换按钮（独立按钮，三态循环）**：点击按 **跟随系统（`system`）→ 浅色（`light`）→ 深色（`dark`）** 顺序切换当前白板的独立主题（写入当前 `.canvas` 文件的 `miroCanvas.settings.displayTheme`），不影响 Obsidian 全局设置；未启用 `miro-canvas` 时自动隐藏该按钮。
- **命令支持**：提供「切换画布平移 / 框选模式」「切换到画布平移模式 (Pan)」「切换到画布框选模式 (Select)」「切换当前白板主题（跟随系统 / 浅色 / 深色）」，可自由绑定快捷键。

## 共存与内部接口说明

- **原生 Canvas 内部接口**：适配 Obsidian 1.15.1 的 `view.canvas.tx`、`ty`、`tZoom`、`setViewport(tx, ty, tZoom)` 与 `deselectAll()`。签名变化或缺失时自动降级回原生行为并仅告警一次。
- **Miro Canvas 共存**：事件在 `window` 捕获阶段拦截 `pointerdown` / `mousedown` / 拖后 `click`，先于 `miro-canvas`（0.3.5）的 `document` 监听执行；非 `select` 工具激活时自动让出左键事件。白板主题切换调用 `m1Session.setTheme(mode)` 并读取 `m1Session.appearance.settings.displayTheme`。

## 工具栏挂载与验证

1.2.1 修复了 1.2.0 在工具栏挂载时可能卡死的问题。Obsidian 的 `setIcon` 会替换 SVG 子节点，旧监听器会因此反复调用自己。现在只在模式或主题变化时更新相应图标。

每张画布的监听器观察 `.canvas-wrapper` 的直接子节点和 `data-miro-canvas-theme`，并单独观察 `.miro-canvas-tools` 与 `.miro-canvas-dock` 的结构变化。忽略按钮内部更新，移动按钮时暂停监听。Miro 更新后应检查这两个面板是否仍是画布的直接子节点，以及主题属性和原选择按钮是否仍存在。

在插件仓库运行 `node --test plugins/canvas-pan-mode/main.test.cjs` 和 `pnpm validate`。手动回归时检查延迟挂载、切换标签、重新创建面板、主题切换、平移缩放及停用恢复。卡片和连线更新不应引发按钮重绘。

## 停用与回退

- 在 Obsidian「设置 → 第三方插件」关闭 **Canvas Pan Mode** 即可恢复 Miro 原选择按钮，清理新增按钮、样式、事件和观察器。已保存的白板主题保留。请避开存在循环的 1.2.0。
- 删除插件目录中的 `data.json` 可重置为默认平移模式。
