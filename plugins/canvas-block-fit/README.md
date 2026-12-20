# 精读白板自动排版

Mac 主库的桌面插件。开启后，在开题报告的精读分板里调整 Obsidian 正文字号、用 Miro 工具栏改卡片字号或修改引用块，卡片会按当前宽度重新换行，向下撑开或向上收拢。编辑和拖动期间暂缓写入，结束后自动排版。无需运行命令。

## 使用范围

- 仅匹配 `开题报告精读-拓扑版-分板/00…06-*-拓扑版.canvas` 的单分组模板。分板打开并取得可写的 Miro 会话时生效。目录、普通画布、页首导航、手绘和其他图形不参与排版。
- 模板用 17 标记跟随本机正文，缺省也跟随。Miro 工具栏的这个值可能和实际显示的字号不同。例如本机为 19px，模板值 17 显示 19px，单卡改成 26 则显示 26px。设回 17 恢复跟随，不能同时把 17 作为独立固定值。章节标题沿用自身字号。
- 原稿、批注、评论通过 `#^kp-`、`#^an-`、`#^cm-` 引用。连线决定同一行有哪些卡片，同一列的多张批注相隔 18px。中栏容纳该行最高一列，书目与自测题按行等高。改变高度时保留行间距、列宽和左右位置，后续行、章节标题及分组框随动。锁定的模板章节标题随行移动，锁定标志保留。手工改高会在下一次排版时按内容重新计算。
- 锁定文件节点或外框、未知结构、缺失块、只读或审阅状态、Miro 校验失败时跳过自动保存。插件不会修理模板或改写引用源文件。

## 接口与生命周期

适配 Obsidian 1.15.1 和 Miro Canvas 0.3.5。按版本和接口检查接入，其他版本跳过。升级时先验证下列边界，再更新版本条件。

- `mount(app, view, warn)` 每个视图维护独立测量缓存，返回 `schedule(invalidate)`、`references(path)` 与可重复调用的 `dispose()`。样式变化、块索引更新、画布修改及局部交互在 150ms 内合并。离开视图或停用时释放定时器、观察器、样式和 Markdown 渲染组件。
- `rowsFor(data)` 接受 Canvas 快照和 Miro schema 1，本地模板不匹配则返回空值。`layout(board, heights)` 接收按节点 ID 索引的像素高度，输出变化的 `id/y/height`。测量不完整时跳过。MarkdownRenderer 每批最多渲染 12 个离屏副本。已显示的内容用 ResizeObserver 复核。缩放比例不参与高度计算。
- 依赖 Canvas 视图的 `wrapperEl`、`nodes`、`getData()`、`importData({ nodes }, false)`、`requestSave()` 以及 Miro 的 `m1Session` 与 `policy`。仅会话对应的可写视图可以保存。批量应用后校验尺寸，失败则还原本批几何。预览和离屏渲染共享 `.cbf-card` 样式，编辑模式只在对应的嵌入 iframe 写入临时样式。

## 安装和回退

在插件仓库根目录运行下列命令。

```sh
node --test plugins/canvas-block-fit/main.test.cjs
node scripts/validate-plugins.mjs canvas-block-fit
pnpm package -- canvas-block-fit
node scripts/deploy-to-vault.mjs canvas-block-fit
```

首次安装在桌面社区插件中启用「精读白板自动排版」。更新后用 `obsidian plugin:reload id=canvas-block-fit`。没有独立设置文件。

关闭插件会撤去自动排版和局部样式，已保存的高度与位置保留。需要旧布局时先关闭插件，再按节点 ID 从变更前的白板版本取回对应的 y 和 height，保留后续正文、连线及有效字体配置。仅撤回代码时重新部署先前版本。
