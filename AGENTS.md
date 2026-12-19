# Obsidian 插件开发约定

适用于本仓库所有插件的新功能、修复和重构。以实际安装的插件、主题和 CSS 片段共存为默认环境。

## 模块和接口

- 每个可独立使用的功能应可单独停用、测试、部署和回滚。跨多个插件的增强优先放在独立插件中。既有插件内的可选功能使用独立模块和开关，入口只负责组装、配置与生命周期。
- 分离业务逻辑、宿主接口、第三方适配和界面渲染。不要跨插件导入私有文件、共享可变全局状态、依赖加载顺序或修改其他插件的源码与配置。
- 为可替换模块定义小而明确的接口。默认使用 `mount(context) -> dispose`，传入所需依赖，释放函数可重复调用。按接入对象隔离适配器，使用稳定的 `id` 和明确的输入、返回值与无匹配语义。跨插件接口注明版本，破坏性变更保留兼容路径或明确迁移步骤。用类型或 JSDoc 描述契约，README 给出接入、停用和回退方法。
- 在模块边界处理初始化和运行期错误。失败时清理部分初始化的资源、停用受影响的适配并保留宿主行为。日志包含插件和模块标识，避免刷屏或记录笔记内容。缺少可选依赖、版本不兼容、节点替换或接口消失时安全跳过。

## 共存和性能

- 开工前核对目标库中实际启用的插件、版本、主题、片段及相关视图，特别检查共用 DOM、命令、快捷键、事件和数据的插件。优先使用 Obsidian 公开 API。确需内部接口时集中到适配层，检查能力与签名，记录适用版本和降级路径。
- 仅操作自己拥有的节点、样式、设置和资源。CSS 使用插件命名空间并限定作用域。尊重主题、缩放、键盘、输入法和减少动态效果设置。默认保留原生点击、拖拽、选择、编辑、菜单与其他插件的事件顺序。避免全局拦截、原型补丁和整段重写宿主 DOM。必须包装方法时保留上下文、参数和返回值，卸载只撤销仍属于自己的包装。
- 限定监听范围和生命周期，按需测量、委托事件、合并高频更新。避免全库扫描、全局 DOM 观察和常驻轮询。考虑多窗口、延迟挂载、视图替换、设置切换和重复重载。卸载时清理事件、观察器、定时器、动画帧、挂载节点及异步回调。
- 保留工作区已有改动和用户数据。只部署目标插件，禁止覆盖库中的 `data.json` 或为测试批量停用其他插件。配置有兼容默认值，写入仅限自身，迁移须能安全重试。

## 发布与市场镜像

- 主仓 `plugins/<id>/` 是唯一源码真源。社区市场插件用插件目录内的 `market.json` 声明独立公开镜像仓库，由 `scripts/publish-market-plugin.mjs` 与 `.github/workflows/publish-market-plugin.yml` 单向导出、提交、打 Tag 并创建 Release；禁止双向 submodule、手工双份维护或把整个 Monorepo 当作插件仓库提交。
- 市场插件必须具备真实 `manifest.author`（不能是 `Local`）、`authorUrl`、英文名称与不超过 250 字符的英文描述、英文 `README.md`、`LICENSE`、与 `manifest.version` 一致的 `versions.json`。Release Tag 为 `manifest.version`（不带 `v`），资产只放 `manifest.json`、`main.js` 与有则必需的 `styles.css`；严禁包含 `data.json`、私钥或本地路径。
- GitHub 侧必须先创建公开镜像仓库，配置对目标仓库有 Contents 读写权限的 `MARKET_SYNC_TOKEN` Secret；之后推送 `<plugin-id>@v<version>` Tag 或手动触发 workflow。社区目录提交入口现为 https://community.obsidian.md （使用 Obsidian 账号登录并绑定 GitHub 后 Add plugin），不再通过 `obsidianmd/obsidian-releases` PR；该步需要用户账号登录，`gh` 无法完成。
- 改动记录（2026-12-19，基线 `ecde560（工作区未提交）`）：为 `sidebar-name-peek` 增加 `market.json`（目标 `HibernalGlow/obsidian-sidebar-name-peek`）、MIT `LICENSE`、双语市场 README，`manifest.json` 改为英文名称/描述与真实作者；新增 `scripts/publish-market-plugin.mjs`（`pnpm market:publish -- <id>` 本地快照，`--push` 推送）和 `.github/workflows/publish-market-plugin.yml`；`scripts/validate-plugins.mjs` 增加市场元数据校验。2026-12-19 通过 `gh` 创建公开主仓 `HibernalGlow/obsidian-plugins` 与公开镜像仓 `HibernalGlow/obsidian-sidebar-name-peek`，推送主仓 `main`（`46e34db`）、设置 `MARKET_SYNC_TOKEN` Secret、推送 Tag `sidebar-name-peek@v1.0.1`。验证：`Validate Plugins`、`Release Single Plugin`、`Publish Market Plugin` 三个 GitHub Actions run 成功（run 50483394481 / 50483396493 / 50483396505）；镜像仓 `main` 为 `bcc5f04c`，release `1.0.1` 资产为 `manifest.json`、`main.js`、`styles.css`；主仓 release `sidebar-name-peek@v1.0.1` 包含 `manifest.json`、`main.js`、`styles.css`、`versions.json`；本地 `node scripts/validate-plugins.mjs` 11 项通过、`node --test plugins/sidebar-name-peek/main.test.cjs` 10 项通过、本地 bare 仓库推送/克隆验证通过。2026-12-19 通过 `community.obsidian.md` 完成社区目录提交并发布：公开页面 https://community.obsidian.md/plugins/sidebar-name-peek ，作者 `glow`，分类 Sidebar / Files，短描述取自 manifest，长描述补充功能与隐私说明，自动评审 Completed（Health Excellent，Review Passed；网络请求/依赖/代码混淆均 Pass；两条非阻断建议：缺少 GitHub artifact attestations、镜像仓库无 `package.json` 构建脚本）；已点击 Publish 且公开页显示 `obsidian://show-plugin?id=sidebar-name-peek` 安装链接。回退：删除该插件 `market.json` 即跳过市场同步，本地 Vault 行为不受影响。

- 改动记录（2026-12-19，基线 `6898cc0`）：为 `block-to-base`、`neo-fusion`、`pretty-bases-groups` 增加 `market.json`（镜像仓库 `HibernalGlow/obsidian-block-to-base`、`obsidian-neo-fusion`、`obsidian-pretty-bases-groups`）、MIT `LICENSE`、双语英文 README，`manifest.json` 改为英文名称/描述、`author: HibernalGlow` 与 `authorUrl`；提交 `4ec0ff1` 并推送主仓，创建三个公开镜像仓库，推送 Tag `block-to-base@v1.1.1`、`neo-fusion@v1.3.1`、`pretty-bases-groups@v1.0.0`。验证：本地 `node scripts/validate-plugins.mjs` 通过、`node --test plugins/block-to-base/main.test.cjs plugins/neo-fusion/main.test.cjs` 6 项通过；主仓 `Release Single Plugin` / `Publish Market Plugin` 6 个 workflow 全部成功（runs 50484207925/50484207976、50484207228/50484207270、50484207421/50484207441），镜像仓 release `1.1.1`/`1.3.1`/`1.0.0` 资产均为 `manifest.json`、`main.js`、`styles.css`。2026-12-19 通过 `community.obsidian.md` 提交并发布：https://community.obsidian.md/plugins/block-to-base （Review Passed / Health Excellent；Bases/Editing/Properties）、https://community.obsidian.md/plugins/neo-fusion （Review Satisfactory / Health Excellent；Interface/Properties/Workspaces；CSS lint :has 警告）、https://community.obsidian.md/plugins/pretty-bases-groups （Review Caution / Health Excellent；Bases/Appearance/Properties；CSS lint !important 与 :has 警告）。三个插件均有非阻断建议：缺少 GitHub artifact attestations、镜像仓库无 `package.json` 构建脚本；block-to-base 另提示 Vault Enumeration 与 Clipboard Access。回退：删除对应 `market.json` 即跳过市场同步；本地 Vault 行为不受影响。注意：`mobile-note-emoji` 按用户要求待重构，`quick-peek-pin` 依赖的 Quick Peek Sidebar 不在社区目录，`siyuan-embeds`/`thesis-home` 为 Vault 专属，`assets-switcher-filter`/`miro-canvas-performance`/`workspace-performance` 深度依赖内部接口，本次未上架；`siyuan-tree`/`siyuan-references`/`iconic-frontmatter` 及 `neo-fusion` 1.3.2 为并行进行中的工作区改动，未纳入本次发布。

## 验证与交付

- 覆盖正常路径、非目标场景、缺失依赖、单模块故障隔离、重复挂载和卸载清理。对共用同一视图的已安装插件做针对性回归，检查交互、布局和性能。使用实际库验证时保留原有插件组合与工作状态，区分自动化、运行时实测和未验证项。
- 同步维护插件的 manifest、package、versions、README、仓库插件登记表及相关测试。运行 `node --test plugins/<id>/main.test.cjs` 和 `pnpm validate`，按需运行相关回归及 `pnpm package -- <id>`。部署用 `pnpm deploy:vault -- <id>`，只重载目标插件。报告已知限制、验证范围和回退方式。
