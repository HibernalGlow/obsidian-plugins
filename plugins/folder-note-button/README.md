# Folder Note Button

Add a paper-plus button on folder rows in the desktop file explorer to create and open a Markdown folder note through Folder notes 1.8.29.

This repository is generated from the [obsidian-plugins monorepo](https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/folder-note-button). Make changes in the monorepo; the market repository is a one-way mirror refreshed on each release.

## Features

- Adds a button left of the Quiet Tree handle while preserving folder names, icons, collapse arrows, and context menus.
- Uses Folder notes' API to detect an existing folder note and its own creation flow so location, name, template, and open behavior follow Folder notes.
- Only runs when the default type is Markdown, `md` is supported, and the location is Parent folder or Inside folder.
- Skips associated, detached, excluded, or occupied folders, the vault root, top-level folders, `assets/`, and `_思源原档/`; rechecks path and folder identity on click and ignores duplicate submissions for 1.5 seconds.
- Skips top-level folders by default. Enable "在顶层文件夹显示按钮" in the plugin settings to show the button on first-level folders under the vault root.
- Hides the button and adapts safely if Folder notes is disabled or its version/API changes. The right-click menu still comes from Folder notes. No network requests or vault scans. UI labels are currently Chinese.

## Development

Source of truth: https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/folder-note-button

```sh
node --test plugins/folder-note-button/main.test.cjs
pnpm validate
pnpm package -- folder-note-button
pnpm deploy:vault -- folder-note-button
pnpm market:publish -- folder-note-button
```

## 中文说明

# 文件夹笔记快捷按钮

在桌面端文件列表中，点普通文件夹右侧的「纸张＋」图标，Folder notes 会创建并打开 Markdown 文件夹笔记。也可用 Tab 聚焦按钮，按回车或空格。Mac 主库设置为同级同名笔记，创建后按钮消失，点名称打开父笔记，点箭头展开或收起。

## 分工和适用范围

- 在 Obsidian 1.15.1 的文件列表中使用。按钮常显，位于 Quiet Tree 六点手柄左边，保留 Iconic 图标、文件夹名称、折叠箭头和右键菜单。重命名或拖动期间隐藏。
- 顶层文件夹默认不显示按钮，可在插件设置中开启「在顶层文件夹显示按钮」，让库根目录下的一级文件夹也显示。其他层级的文件夹不受此开关影响。
- Folder notes 1.8.29 的 API 1.x 只提供关联查询和已有笔记转文件夹。创建按钮用 `getEnabledFolderNote` 判断关联，再通过该版本的内部方法 `getValidFolderPath(row)` 和 `createNoteAndMark(path)` 走它自己的创建流程。后者与 Folder notes 的修饰键单击共用，创建位置、名称、模板和打开行为由 Folder notes 决定。
- 仅在默认类型为 Markdown，支持 `md` 且位置为 Parent folder 或 Inside folder 时启用。跳过已关联、解绑、排除、目标路径已占用的目录，以及根目录、`assets/` 和 `_思源原档/`。点击时再检查路径和文件夹身份，防止重命名或滚动后误建。1.5 秒内拦截同一目录重复提交。
- 按文件列表挂载和清理，监听文件夹行变动、文件增删和重命名。不会全库扫描或接管文件列表筛选。Folder notes 停用、版本变化或缺少所需接口时隐藏按钮。升级后需核对创建接口并重新测试。右键菜单仍由 Folder notes 提供。

## 部署、验证与回退

在插件仓库根目录运行以下命令。

```sh
node --test plugins/folder-note-button/main.test.cjs
node scripts/validate-plugins.mjs folder-note-button
node scripts/deploy-to-vault.mjs folder-note-button
```

在社区插件中启用 Folder notes 和「文件夹笔记快捷按钮」。停用快捷按钮即移除入口，已创建的笔记和 Folder notes 配置保留。若只想解除某个关联，右键文件夹选择 `Folder note commands → Detach folder note`。
