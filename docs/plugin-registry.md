# Plugin Registry

记录本 Monorepo 中维护的所有自研 Obsidian 插件及其发布策略。

| 插件 ID | 显示名 | 当前版本 | 最低 Obsidian 版本 | 定位 | 发布策略 | 额外运行时资源 |
| --- | --- | --- | --- | --- | --- | --- |
| `assets-switcher-filter` | 快速切换隐藏 assets | `1.1.0` | `1.15.1` | 桌面端，快速切换评分前排除根目录 assets 文件，保留结果过滤 | 仅本地部署 | 无 |
| `block-to-base` | Block to Base（块添加到数据库） | `1.1.1` | `1.9.0` | 通用型，Bases 数据库块管理 | 社区市场（镜像仓库 `HibernalGlow/obsidian-block-to-base`，主仓单向同步） | `styles.css`, `README.md`, `LICENSE`, `market.json` |
| `canvas-block-fit` | 精读白板自动排版 | `1.0.0` | `1.15.1` | 桌面端，Miro Canvas 0.3.5 的开题报告精读分板按字号与引用内容自动调整卡高、行位置及分组框 | 仅本地部署 | `styles.css` |
| `canvas-editing-toolbar-bridge` | Canvas Editing Toolbar Bridge | `1.0.0` | `1.15.1` | 桌面端，将 Canvas 文本卡与内嵌 `iframe` 选区转发给 Editing Toolbar 跟随栏 | 仅本地部署 | `styles.css` |
| `canvas-pan-mode` | Canvas Pan Mode（画布平移模式） | `1.2.1` | `1.15.1` | 桌面端，Miro Canvas 0.3.5 工具栏首项切换平移/框选，右下角切换白板主题。仅监听面板变化和主题，原生画布回退到左下角单按钮 | 仅本地部署 | `styles.css` |
| `confirm-move` | 移动前确认 | `1.0.0` | `1.15.1` | 桌面端，跨目录移动确认，适配 Quiet Tree 0.6.0 | 仅本地部署 | `styles.css` |
| `desktop-s3-button` | S3 状态栏同步 | `1.0.0` | `1.15.1` | 桌面端，未绑定官方远程库时原位运行 S3 Sync + Backup 5.1.2 的 Sync now | 仅本地部署 | `styles.css` |
| `dragger-blank-line` | Dragger · 块前后插入空行 | `1.1.0` | `1.15.1` | 桌面端，在 Dragger 2.2.0 块图标上下显示短横线，悬停变加号，点击插入空行 | 仅本地部署 | 无 |
| `folder-note-button` | 文件夹笔记快捷按钮 | `1.1.0` | `1.15.1` | 桌面端，在文件夹行调用 Folder notes 1.8.29 创建 Markdown 笔记；默认跳过顶层文件夹，可在设置中开启 | 仅本地部署 | `styles.css` |
| `iconic-frontmatter` | Iconic · 笔记图标 | `1.1.0` | `1.15.1` | 桌面端，按需渲染文件树，适配 Iconic 1.1.11、笔记 icon 属性、标题与标签页点击、Folder notes 和中文 Emoji 搜索 | 仅本地部署 | `styles.css` |
| `miro-canvas-performance` | Miro Canvas · 性能优化 | `1.1.0` | `1.15.0` | Miro Canvas 0.3.5 连线与后台优化，桌面端复用 Iconic 1.1.11 标签列表，桌面 Obsidian 1.15.1 减少缩放时的样式重算 | Monorepo 独立 Release | `styles.css` |
| `neo-fusion` | Neo Fusion | `1.3.2` | `1.14.0` | 通用型，响应式原生属性卡片/斜杠菜单/左侧工具栏 | 社区市场（镜像仓库 `HibernalGlow/obsidian-neo-fusion`，主仓单向同步；市场已发布 1.3.1） | `styles.css`, `README.md`, `LICENSE`, `market.json` |
| `pretty-bases-groups` | Pretty Bases Groups（Pretty Properties 分组标签） | `1.0.0` | `1.15.0` | 通用型，配合 Pretty Properties | 社区市场（镜像仓库 `HibernalGlow/obsidian-pretty-bases-groups`，主仓单向同步） | `styles.css`, `README.md`, `LICENSE`, `market.json` |
| `quick-peek-pin` | Quick Peek · 侧栏固定按钮 | `1.2.1` | `1.15.1` | 桌面端，配合 Quick Peek Sidebar 1.0.5 独立固定两侧栏并在离开触发区或结束编辑后恢复自动收起 | 仅本地部署 | `styles.css`, `README.md` |
| `selection-toolbar-fusion` | 选区工具栏融合 | `1.0.1` | `1.15.1` | Markdown 编辑器内合并 Editing Toolbar 4.1.16 跟随栏和 True Recall 2.12.1 选区操作 | 仅本地部署 | `styles.css` |
| `sidebar-name-peek` | Sidebar Name Peek（侧栏长名称浮出） | `1.0.2` | `1.15.1` | 桌面端，文件列表原位展开文件和文件夹名称，扩展名标签随末尾移动，行尾操作按钮保留，独立适配 Folder Git | 社区市场（镜像仓库 `HibernalGlow/obsidian-sidebar-name-peek`，主仓单向同步） | `styles.css`, `README.md`, `LICENSE`, `market.json` |
| `siyuan-embeds` | 思源动态嵌入 | `1.0.0` | `1.12.0` | Vault 专属，接入 Block Link Plus | 仅本地部署 | `styles.css` |
| `siyuan-references` | 思源引用 | `1.0.0` | `1.15.1` | 桌面端，文档引用路径显示与 FakeLink 1.24.39 局部及正则过滤 | 仅本地部署 | 无 |
| `siyuan-tree` | 思源文档树 | `2.0.3` | `1.8.7` | Mac 为标题 Emoji 与标签页笔记图标提供经典面板，Iconic 已加载时让出文件树 | Monorepo 独立 Release（可按需外发） | `styles.css` |
| `thesis-home` | 论文首页 | `1.0.0` | `1.8.7` | Vault 专属 | 仅私有维护与本地部署，不上架社区市场 | `styles.css`, `lake.webp` |
| `workspace-performance` | 工作区性能优化 | `1.1.0` | `1.15.1` | 桌面端，适配 FakeLink、Better Backlinks 内存预筛、True Recall | Monorepo 独立 Release | 无 |

## 变更登记原则

1. 新增自研插件时，在 `plugins/<id>/` 创建目录并补充本表条目。
2. 升级任意插件版本时，同步更新该插件的 `manifest.json`、`package.json`、`versions.json` 及本表，然后运行 `pnpm validate`。
3. 严禁将 `.obsidian/plugins/<id>/data.json` 提交到本仓库。
4. 社区市场插件在 `plugins/<id>/` 内额外维护 `market.json`、`README.md`、`LICENSE`；主仓是唯一真源，由发布脚本单向镜像到 `market.json` 指定的独立公开仓库，不在镜像仓库或子模块中二次维护源码。

## Android 部署记录

2026-12-19，`siyuan-tree` 1.3.2 为手机标题 Emoji 接入文件树图标编辑器，搭配 Pretty Properties 2.3.8 和可选的 Chinese Emoji Picker 1.0.0。Android 的 1.3.2 交付文件保存在主库外的 `ObsidianSync/maintenance/siyuan-tree-1.3.2/`。源码 2.0.0 也保留该入口。两版的文件夹行为不同，手机未随本次标题改动切换到 Folder notes。
