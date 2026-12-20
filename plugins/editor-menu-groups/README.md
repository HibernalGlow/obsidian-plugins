# Editor Menu Groups

Fold flat editor right-click menu entries into collapsible submenus (复制链接 / 删除 / 更多), keeping native actions untouched and coexisting with Menu Hider and Commander.

## Features

- **复制链接 ▸**: folds block/anchor/line link & embed copy items into one submenu.
- **删除 ▸**: folds `删除当前章节` and `选择删除范围…`, and dynamically exposes other available `Sectionals` delete commands (`删除当前标题块`, `删除当前代码块`, `删除当前 Callout`, `删除当前引用块`).
- **更多 ▸**: folds `Create folder note`.
- Collapses empty groups and duplicate separators left after folding.
- Restores `Menu.prototype.showAtPosition` cleanly on unload.

## Configuration

Override groups by editing `.obsidian/plugins/editor-menu-groups/data.json` (same schema as `DEFAULT_SETTINGS` in `main.js`).

## Rollback

Disable **Editor Menu Groups** in **Settings → Community plugins**. No other plugin configs or notes are modified.
