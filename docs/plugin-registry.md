# Plugin Registry

记录本 Monorepo 中维护的所有自研 Obsidian 插件及其发布策略。

| 插件 ID | 显示名 | 当前版本 | 最低 Obsidian 版本 | 定位 | 发布策略 | 额外运行时资源 |
| --- | --- | --- | --- | --- | --- | --- |
| `assets-switcher-filter` | 快速切换隐藏 assets | `1.0.0` | `1.15.1` | 桌面端，仅过滤根目录 assets 下的快速切换候选 | 仅本地部署 | 无 |
| `block-to-base` | Block to Base（块添加到数据库） | `1.1.1` | `1.9.0` | 通用型，Bases 数据库块管理 | 社区市场（镜像仓库 `HibernalGlow/obsidian-block-to-base`，主仓单向同步） | `styles.css`, `README.md`, `LICENSE`, `market.json` |
| `miro-canvas-performance` | Miro Canvas · 性能优化 | `1.0.0` | `1.15.0` | Miro Canvas 0.3.5 配套插件 | Monorepo 独立 Release | 无 |
| `neo-fusion` | Neo Fusion | `1.3.1` | `1.14.0` | 通用型，属性摘要/斜杠菜单/左侧工具栏 | 社区市场（镜像仓库 `HibernalGlow/obsidian-neo-fusion`，主仓单向同步） | `styles.css`, `README.md`, `LICENSE`, `market.json` |
| `pretty-bases-groups` | Pretty Bases Groups（Pretty Properties 分组标签） | `1.0.0` | `1.15.0` | 通用型，配合 Pretty Properties | 社区市场（镜像仓库 `HibernalGlow/obsidian-pretty-bases-groups`，主仓单向同步） | `styles.css`, `README.md`, `LICENSE`, `market.json` |
| `quick-peek-pin` | Quick Peek · 侧栏固定按钮 | `1.1.0` | `1.15.1` | 桌面端，配合 Quick Peek Sidebar 1.0.5 | 仅本地部署 | `styles.css` |
| `sidebar-name-peek` | Sidebar Name Peek（侧栏长名称浮出） | `1.0.1` | `1.15.1` | 桌面端，文件列表原位展开名称和扩展名标签，独立适配 Folder Git | 社区市场（镜像仓库 `HibernalGlow/obsidian-sidebar-name-peek`，主仓单向同步） | `styles.css`, `README.md`, `LICENSE`, `market.json` |
| `siyuan-embeds` | 思源动态嵌入 | `1.0.0` | `1.12.0` | Vault 专属，接入 Block Link Plus | 仅本地部署 | `styles.css` |
| `siyuan-tree` | 思源文档树 | `2.0.0` | `1.8.7` | 通用型，配合 Folder notes 提供文档树 Emoji/图标 | Monorepo 独立 Release（可按需外发） | `styles.css` |
| `thesis-home` | 论文首页 | `1.0.0` | `1.8.7` | Vault 专属 | 仅私有维护与本地部署，不上架社区市场 | `styles.css`, `lake.webp` |
| `workspace-performance` | 工作区性能优化 | `1.0.0` | `1.15.1` | 桌面端，适配 FakeLink、Better Backlinks、True Recall | Monorepo 独立 Release | 无 |

## 变更登记原则

1. 新增自研插件时，在 `plugins/<id>/` 创建目录并补充本表条目。
2. 升级任意插件版本时，同步更新该插件的 `manifest.json`、`package.json`、`versions.json` 及本表，然后运行 `pnpm validate`。
3. 严禁将 `.obsidian/plugins/<id>/data.json` 提交到本仓库。
4. 社区市场插件在 `plugins/<id>/` 内额外维护 `market.json`、`README.md`、`LICENSE`；主仓是唯一真源，由发布脚本单向镜像到 `market.json` 指定的独立公开仓库，不在镜像仓库或子模块中二次维护源码。

## Android 部署记录

2026-12-19，`siyuan-tree` 1.3.2 为手机标题 Emoji 接入文件树图标编辑器，搭配 Pretty Properties 2.3.8 和可选的 Chinese Emoji Picker 1.0.0。Android 的 1.3.2 交付文件保存在主库外的 `ObsidianSync/maintenance/siyuan-tree-1.3.2/`。源码 2.0.0 也保留该入口。两版的文件夹行为不同，手机未随本次标题改动切换到 Folder notes。
