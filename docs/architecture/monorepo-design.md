# Obsidian Plugins Monorepo Architecture

## 核心原则

1. **开发统一、发布独立**：所有自研插件集中在单一 `pnpm` workspace 仓库内维护，但每个插件在 `plugins/<id>/` 中保持独立的 `manifest.json`、`package.json`、`versions.json`、版本号与 Release 资产。
2. **与 Vault 仓库解耦**：Obsidian 笔记库（`HibernalGlow/Obsidian`）继续 `.gitignore` 掉 `.obsidian/plugins/`，只跟踪笔记、主题、CSS Snippets 与 `.vault-dev/`；自研插件源码由本仓库独占版本控制，通过 `pnpm deploy:vault` 单向同步运行时产物到 Vault，且绝不覆盖 Vault 中的 `data.json`。
3. **社区市场兼容**：Obsidian 社区插件市场要求单插件对应单发布仓库根目录。当前阶段所有插件统一在 Monorepo 内按 `<plugin-id>@v<version>` Tag 发布；未来若将某个通用插件上架社区市场，仅需新增对应独立发布仓库，在 `release-plugin.yml` 中推送 `manifest.json`、`main.js`、`styles.css`、`versions.json`、`README.md` 即可。

## 插件元数据约定

每个插件的 `package.json` 可通过 `obsidianPlugin.assets` 声明需要同步与打包的运行时文件列表（默认包含 `manifest.json`、`main.js`，以及存在时的 `styles.css`）。例如 `thesis-home` 额外声明 `lake.webp`。
