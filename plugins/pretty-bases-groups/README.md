# Pretty Bases Groups

Bring Pretty Properties colors and quieter formatting to Obsidian Bases views while preserving native interactions.

This repository is generated from the [obsidian-plugins monorepo](https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/pretty-bases-groups). Make changes in the monorepo; the market repository is a one-way mirror refreshed on each release.

## Features

- Reuses the existing Pretty Properties color API for Bases group headings, pills, and card/board group labels while keeping native clicks and editing.
- Formats date and datetime cells as `YYYY/MM/DD` and `YYYY/MM/DD HH:mm` when not focused.
- Shows the final segment of internal link paths inside Bases so long paths stay compact.
- Adds entry counts to `重要` and `优先级` group headings, with a flag marker style for those group values.
- Keeps the Bases table grid quiet with subtle row separators and hidden column borders.
- Works with multi-window vaults and cleans up its markers and listeners when disabled.

## Requirements and limitations

Obsidian 1.15.0 or later. Pretty Properties is optional: when it is installed, its API supplies background/text colors; without it, color styling is skipped while date, link, and group-count formatting still works. Property-name enhancements currently target Chinese property keys such as `日期`, `完成_日期`, `完成日期*`, `重要`, `优先级`, and `科目`. The plugin makes no network requests, has no settings tab, and does not modify notes or Pretty Properties data. UI-facing labels remain native.

## Development

Source of truth: https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/pretty-bases-groups

```sh
pnpm validate
pnpm package -- pretty-bases-groups
pnpm deploy:vault -- pretty-bases-groups
pnpm market:publish -- pretty-bases-groups
```

Publishing uses `.github/workflows/publish-market-plugin.yml` on a `<plugin-id>@v<version>` tag. The workflow mirrors the plugin files to the repository in `market.json` and creates a release whose assets are `manifest.json`, `main.js`, and `styles.css`.

## 中文说明

将 `pretty-properties` 插件的现有配色复用到 Obsidian Bases 的表格、看板和卡片组标题，同时保留原生交互。没有安装 Pretty Properties 时跳过配色，仍保留日期、链接和分组计数格式化。

当前内置增强针对中文属性：`日期`、`完成_日期`、`完成日期*`、`重要`、`优先级` 和 `科目`。插件不联网、无设置页、不修改笔记或 Pretty Properties 配置；停用后移除自身标记和监听。
