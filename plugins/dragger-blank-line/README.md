# Dragger · 块前后插入空行

本地桌面插件 1.1.0。移到 Markdown 编辑器的 Dragger 块手柄，左侧块图标正上方和正下方各出现一条短横线。移到其中一条时，该侧显示加号，另一条暂隐。点击上方或下方加号，分别在整块之前或之后插入一个换行并把光标放到新行行首。保留已有空行，一次撤销可恢复。

## 交互与兼容范围

- 参考思源 SiYuan 的 `app/src/protyle/gutter/index.ts` 横排块标逻辑和桌面 `.protyle-gutters__line`、`.protyle-gutters__plus` 样式。横线为 10 × 2 px，加号为 16 px，离开后缓冲 200 ms。每侧复用一个按钮保持命中，按图标中心和胶囊边缘定位。中央手柄和右侧握把沿用 Dragger 自己的点击和拖动行为。1.0.0 的菜单扩展已移除。
- 适配桌面 Obsidian 1.15.1 和 Dragger 2.2.0。通过 CM6 ViewPlugin 读取当前编辑器的 `cm.plugins[].value.gutters`、`elements[].markers[].block.lines`，与手柄 `data-block-start` 交叉核对。列表父项包含其子项，表格和代码围栏按块处理。波浪线围栏额外复核 Obsidian 已索引代码段和当前首尾行，尚未索引或不匹配时沿用 Dragger 逐行范围。
- 只处理主编辑器的鼠标悬停。只读、输入法组合、拖拽、多选、跨行选择和嵌入编辑器跳过。缺少依赖、版本或接口不匹配时不显示按钮。点击时再核对块、文档、编辑器和插件实例。滚动、修改文档、编辑器销毁时清理浮层。
- 无设置或快捷键，可与 Block to Base 和 Iconic 独立启停。依赖升级后需复测内部接口、块边界、手柄点击、拖放和撤销。

## 部署与回退

在插件仓库根目录运行以下命令。

```sh
node --test plugins/dragger-blank-line/main.test.cjs plugins/block-to-base/main.test.cjs
pnpm validate
pnpm package -- dragger-blank-line
node scripts/deploy-to-vault.mjs dragger-blank-line
obsidian plugin:reload id=dragger-blank-line
```

在社区插件列表启用 Dragger 和本插件。停用「Dragger · 块前后插入空行」即可撤去按钮。已写入的换行可用编辑器撤销。
