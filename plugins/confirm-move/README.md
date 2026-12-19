# Confirm Move

Ask for confirmation before moving files or folders to another folder in Obsidian desktop. The dialog shows the full source and destination paths relative to the vault root, focuses Cancel by default, and keeps the original location when dismissed.

This repository is generated from the [obsidian-plugins monorepo](https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/confirm-move). Make changes in the monorepo; the market repository is a one-way mirror refreshed on each release.

## Features

- Confirms cross-folder moves from the native file explorer, multi-selection moves, and plugins that move files through `Vault.rename`.
- Lists full source and destination paths before the move and rechecks the source object and path on confirmation.
- Multi-selection asks item by item; moving a folder with its contents asks once; same-folder rename and sorting do not prompt.
- Optional Quiet Tree 0.6.0 adaptation avoids duplicate prompts when sorting through Quiet Tree and rolls back matching moves cleanly.
- Restores the original method when disabled; does not store note content or move history.

## Limitations

Protected flows are native file tree operations, multi-select moves, Quiet Tree 0.6.0, and plugins using `Vault.rename`. Operations from Finder, the file system, or the raw adapter are outside the scope. If a third-party caller needs to detect a cancelled move, it should check the file's actual path because cancellation completes with an empty result. No network requests or telemetry.

## Development

Source of truth: https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/confirm-move

```sh
node --test plugins/confirm-move/main.test.cjs
pnpm validate
pnpm package -- confirm-move
pnpm deploy:vault -- confirm-move
pnpm market:publish -- confirm-move
```

## 中文说明

# 移动前确认

Mac 桌面插件 `confirm-move` 1.0.0，适用于 Obsidian 1.15.1。跨目录移动文件或文件夹前，弹窗列出相对于库根目录的完整原路径和目标路径。默认聚焦「取消」。按 Esc、关闭窗口或点「取消」均保留原位置。点「确认移动」后继续原操作。原生多选逐项确认，文件夹连同其内容只问一次。同目录改名与排序不询问。

## 使用与回退

在插件仓库运行 `pnpm deploy:vault -- confirm-move`，在「设置 → 第三方插件」中启用「移动前确认」。升级后运行 `obsidian plugin:reload id=confirm-move`。无需快捷键或配置。停用即可恢复原行为，同时取消已排队的弹窗。插件不保存笔记内容或移动记录。

## 接入范围

- 包装当前库实例的 `Vault.rename(file, newPath)`。Obsidian 1.15.1 原生文件树的单项操作经 FileManager，多选直接调用 Vault。确认时复核源对象和路径，交由原调用处理冲突与链接。取消时返回已完成的空结果，第三方调用方如需判断是否移动成功，应检查文件实际路径。其他插件通过该方法跨目录移动也会触发确认。文件系统、Finder 和直接使用底层 adapter 的操作不受保护。
- 可选适配 Quiet Tree 0.6.0 实例的 `move(view, path, target)` 和 `ownRenames`。在排序事务开始前询问，精确匹配同一对象的已确认移动及失败回滚，避免重复询问。版本或接口不符时仅保留 Vault 确认，需复测第三方排序写入。监听插件变更，卸载时仅还原仍归本插件所有的包装。
- 验证命令为 `node --test plugins/confirm-move/main.test.cjs`、`pnpm validate` 和 `pnpm package -- confirm-move`。升级 Obsidian 或 Quiet Tree 后，用临时目录复测单选、多选、拖动文件夹、取消和同目录改名。

2026-12-19 在 Mac Obsidian 1.15.1、Baseline、Quiet Tree 0.6.0 实测原生拖放处理器的合成事件、Quiet Tree 移动入口及确认框。未做物理鼠标拖动，未测其他平台。
