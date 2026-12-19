# Block to Base

Add blocks from the Obsidian editor to any Bases database (`.base`). The plugin injects a native block ID when needed, creates a stub note with `source_block` and a block embed, and keeps native menus and interactions intact.

This repository is generated from the [obsidian-plugins monorepo](https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/block-to-base). Make changes in the monorepo; the market repository is a one-way mirror refreshed on each release.

## Features

- **Editor context menu**: Right-click any paragraph, heading, list item, table, or quote/callout and choose the add-to-database action.
- **Command palette / hotkeys**: Run the add-current-block-to-database command and assign a hotkey if desired.
- **File tree context menu**: Right-click any Markdown note to merge database properties into that note's frontmatter without creating a duplicate stub.
- **Dragger integration (optional)**: When Dragger 2.2.0 is enabled, the six-dot block handle menu offers add to database, copy block embed, fold/unfold, extract as new note, and a "more context menu" submenu that collects actions from other plugins. Other Dragger versions and installations without Dragger keep native behavior.
- **Block IDs**: Reuses existing `^block-id` values and places new IDs on a separate trailing line for tables, code blocks, quotes, and callouts.
- **Zero-config Bases detection**: Scans `.base` files in the vault and recognizes SiYuan-style `siyuan_av.contains(...)` filters as well as standard Bases `file.hasTag(...)`, `file.inFolder(...)`, and `note.<property> == ...` filters.
- **Stub notes**: Creates block stub notes in a sibling folder named `<base name> · 明细` by default (suffix configurable) and links back to the source block.
- **Recent databases and deduplication**: Recently used databases are listed first; adding the same block to the same database warns instead of creating duplicate stubs.

## Settings

The settings tab is currently labeled in Chinese. It can toggle Dragger menu integration, aggregate other plugins' editor menu items into the Dragger submenu, change the stub folder suffix, confirm the stub title before creating, open the new stub note after adding, and open the target database after adding.

## Compatibility and data safety

Requires Obsidian 1.9.0 or later and the core Bases feature. The plugin only reads and writes notes/frontmatter/block IDs after an explicit user action. It makes no network requests and includes no telemetry or third-party runtime dependencies. Dragger integration is optional and skipped safely when Dragger is absent or has a different structure. UI labels and settings names are currently Chinese.

## Development

Source of truth: https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/block-to-base

```sh
node --test plugins/block-to-base/main.test.cjs
pnpm validate
pnpm package -- block-to-base
pnpm deploy:vault -- block-to-base
pnpm market:publish -- block-to-base
```

Publishing uses `.github/workflows/publish-market-plugin.yml` on a `<plugin-id>@v<version>` tag. The workflow mirrors the plugin files to the repository in `market.json` and creates a release whose assets are `manifest.json`, `main.js`, and `styles.css`.

## 中文说明

在 Obsidian 编辑器中右键任意段落、标题、列表项、表格或引用块，一键将其挂载到任意 `.base` 数据库（自动注入原生 `^块ID` 并在对应的 `<库名> · 明细/` 目录生成带 `source_block` 与 `![[原文档#^块ID]]` 嵌入的存根笔记）。也可在文件树右键任意 `.md` 笔记直接合并 Frontmatter；同一块重复添加会自动提示并去重，最近使用的数据库置顶显示。

Dragger 2.2.0 可用时，六点手柄菜单提供添加到数据库、复制块嵌入、折叠或展开、提取为新笔记及「更多右键菜单 ▸」子菜单；其他版本或无 Dragger 环境保持原生手势。设置页可分别关闭 Dragger 菜单整合、子菜单聚合、创建前确认标题、添加后打开存根或数据库，以及修改存根目录后缀。插件默认不联网、无遥测；停用后恢复原生菜单行为，已创建的块 ID、Frontmatter 和存根笔记保持不变。
