# 选区工具栏融合

桌面版 Obsidian 1.15.1 的本地插件。启用 Editing Toolbar 的跟随栏及 True Recall 的选区操作后，在 Markdown 编辑器选中至少三个非空白字符。两组操作同时出现时共用一个面板，左边是格式，右边是制卡、复制、新建笔记和 AI 等操作。把指针放在图标上可看说明。没有 AI 配置时，原本禁用的操作仍禁用。

## 布局与兼容性

- 以当前窗格和选区两端的坐标决定位置，优先放在选区上方。顶部空间不足时放在末行下方。窄窗格共用面板分行。选区占满窗格时靠远离活动端的一侧显示。
- 两栏按同一节奏出现：制卡栏先挂载时立即用已构建的跟随栏组成融合面板；跟随栏先显示时先隐藏约一帧等待制卡栏，若 120ms 内制卡栏没有出现则恢复原生跟随栏。不会先绘制原生单栏再切换成融合版。
- 按 Editing Toolbar 4.1.16 和 True Recall 2.12.1 的 DOM 结构与设置匹配。仅处理 following 跟随栏与有直接按钮的文本选区栏；提前显示跟随栏前核对 Editing Toolbar 的 `cMenuVisibility`/`isFollowingToolbarActive`，等待制卡栏前核对 True Recall 的 `pluginStates["selection-toolbar"]` 和至少三个非空白字符的选区。只显示一栏、短选区、阅读模式、图片工具栏和 Ask AI 弹窗保持原样。升级后如结构、设置字段或英文标题变化，无法识别的按钮保留原文，无法判断时按可见原生栏处理。
- 每个窗口只观察 body 的直接子项挂载和移除。制卡栏存在期间才跟踪两栏、挂载点及尺寸变化。保留第三方原节点、事件与定位值，覆盖范围限定在临时标记和 CSS 变量。关闭插件时移除背景、图标和临时属性并释放监听。无需修改笔记或第三方配置。

## 维护

升级 Editing Toolbar 或 True Recall 后，核对跟随栏的 `data-toolbar-style`、`cMenuVisibility`、`isFollowingToolbarActive` 以及制卡栏的 `pluginStates["selection-toolbar"]`、按钮标题和选区坐标；设置不可用时退回原生可见性判断。关闭本插件可恢复两栏独立显示。

在源码仓库执行以下命令，部署后在 Mac 主库启用「选区工具栏融合」。停用本插件可恢复两栏独立显示。

```sh
node --test plugins/selection-toolbar-fusion/main.test.cjs
node scripts/validate-plugins.mjs selection-toolbar-fusion
pnpm package -- selection-toolbar-fusion
node scripts/deploy-to-vault.mjs selection-toolbar-fusion
```
