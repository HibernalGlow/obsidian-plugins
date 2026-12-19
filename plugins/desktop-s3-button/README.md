# S3 Status Sync

Add a clickable sync button between the word count and Git status items in the desktop status bar. When the core Sync plugin has no official remote vault bound, clicking it runs S3 Sync + Backup's manual `Sync now` command.

This repository is generated from the [obsidian-plugins monorepo](https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/desktop-s3-button). Make changes in the monorepo; the market repository is a one-way mirror refreshed on each release.

## Requirements and behavior

Requires Obsidian desktop 1.15.1, core Sync enabled with no official remote vault bound, and S3 Sync + Backup 5.1.2 with sync enabled. The button supports click, keyboard focus, Enter, and Space. It reads the existing sync command and busy state, ignores duplicate clicks while busy or within 750 ms after a trigger, and leaves the right-side Sync and Backup entries unchanged. Disabling the plugin restores the native status item. It does not store credentials, read keys, or start a transfer automatically. No network requests of its own. UI labels are currently Chinese. Two-way sync may propagate deletions; see the S3 Sync + Backup plugin for conflicts.

## Development

Source of truth: https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/desktop-s3-button

```sh
node --test plugins/desktop-s3-button/main.test.cjs
pnpm validate
pnpm package -- desktop-s3-button
pnpm deploy:vault -- desktop-s3-button
pnpm market:publish -- desktop-s3-button
```

## 中文说明

# S3 状态栏同步

Mac 主窗口底部，字数和 Git 之间的双箭头可以单击，也可聚焦后按 Enter 或空格。它运行 S3 Sync + Backup 的 `Sync now`。双向同步可能传播删除，冲突和完成通知由原插件处理。右侧 Sync 与 Backup 两个入口保持原样。

## 安装与回退

在插件仓库运行 `node scripts/deploy-to-vault.mjs desktop-s3-button`，在桌面库启用「S3 状态栏同步」。启用核心「同步」并保持官方远程库未绑定，同时启用 S3 Sync + Backup 5.1.2 及其同步功能。停用本插件就能恢复官方按钮。Android 使用独立的 mobile-s3-button。

## 接口与限制

- 适配 Obsidian 1.15.1。读取核心同步插件的 statusBarEl、dataLoaded 和 getRemoteVaultId()，只在主窗口状态栏原位添加相邻节点，用 CSS 隐藏原项。仅观察状态栏子项及两个同步项的局部变化。
- 通过 app.commands.findCommand 取得 simple-storage-sync-and-backup:sync-now，等待该命令的异步 callback。读取 manualSyncRunning 和 syncSegmentEl 的 is-syncing 状态。忙碌期间和触发后 750 ms 内忽略重复操作。
- 每次点击前复核。已绑定官方远程库、S3 版本不匹配、缺少状态栏或命令时不运行。更新任一插件或宿主后需复测。无独立连接配置，不读取密钥，不自动发起传输。

运行 `node --test plugins/desktop-s3-button/main.test.cjs` 验证。2026-12-19 在 Mac 主库验证点击、忙碌、停用及重载。运行验证临时替换 runManualSync 阻止网络传输并在同一调用内恢复，未验证实际云端读写及其他平台。
