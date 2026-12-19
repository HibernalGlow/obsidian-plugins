# Plugin Registry

记录本 Monorepo 中维护的所有自研 Obsidian 插件及其发布策略。

| 插件 ID | 显示名 | 当前版本 | 最低 Obsidian 版本 | 定位 | 发布策略 | 额外运行时资源 |
| --- | --- | --- | --- | --- | --- | --- |
| `block-to-base` | Block to Base · 块添加到数据库 | `1.1.0` | `1.9.0` | 通用型 | Monorepo 独立 Release（可按需外发） | `styles.css` |
| `miro-canvas-performance` | Miro Canvas · 性能优化 | `1.0.0` | `1.15.0` | Miro Canvas 0.3.5 配套插件 | Monorepo 独立 Release | 无 |
| `neo-fusion` | Neo Fusion | `1.1.0` | `1.14.0` | 通用型 | Monorepo 独立 Release（可按需外发） | 无 |
| `pretty-bases-groups` | Pretty Properties · 分组标签 | `1.0.0` | `1.15.0` | 通用型 | Monorepo 独立 Release（可按需外发） | `styles.css` |
| `siyuan-tree` | 思源文档树 | `1.3.0` | `1.8.7` | 通用型 | Monorepo 独立 Release（可按需外发） | `styles.css` |
| `thesis-home` | 论文首页 | `1.0.0` | `1.8.7` | Vault 专属 | 仅私有维护与本地部署，不上架社区市场 | `styles.css`, `lake.webp` |

## 变更登记原则

1. 新增自研插件时，在 `plugins/<id>/` 创建目录并补充本表条目。
2. 升级任意插件版本时，同步更新该插件的 `manifest.json`、`package.json`、`versions.json` 及本表，然后运行 `pnpm validate`。
3. 严禁将 `.obsidian/plugins/<id>/data.json` 提交到本仓库。
