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

- 2026-12-19，基线 `9fb2d3a`（工作区未提交）。`siyuan-tree` 2.0.1 补齐桌面标题点击，在 Mac 主库保持停用。当前主库采用 Iconic 1.1.11 与 `iconic-frontmatter` 1.0.0，已补充标题点击、非目标事件及卸载回归。两套插件共 22 项测试通过。实测与回退见主库当月日志。
- 2026-12-19，基线 `7dee96b`（工作区未提交）。`plugins/siyuan-tree/` 2.0.1 的图标适配只认 Folder notes API 1.x 的有效关联，编辑前和保存时复核目标，按文件树所属窗口清理监听。更新源码、测试、版本、说明和登记表。Mac 保留该插件停用，当前由 Folder notes 1.8.29 处理名称、箭头及隐藏笔记行。目标 11 项测试通过，连同 `iconic-frontmatter` 和 `sidebar-name-peek` 共 32 项通过。14 个插件校验、目标打包和部署文件比对通过。Mac 已验证当前组合的 Thesis 名称及箭头交互，未启用 2.0.1 做运行验证，未验证移动端。

## 2026-12-19 · 移动前确认

插件仓库起始基线 `9fb2d3a（工作区未提交）`，期间并行变更至 `7dee96b`。新增 `plugins/confirm-move/` 1.0.0 的入口、样式、测试、版本文件和说明，登记到 README、`docs/plugin-registry.md` 与 CI。仅包装当前库的 Vault.rename 和兼容的 Quiet Tree 0.6.0 移动入口。原生多选逐项确认，取消 Quiet Tree 拖动不进入排序事务。同目录改名、排序保持原行为。仅部署到 Mac 主库，停用即回退。目标 10 项、仓库 83 项测试、14 项插件校验、打包和三份部署文件比对通过。Mac 1.15.1 合成原生单选、多选 drop 及 Quiet Tree 入口验证通过。未执行物理鼠标拖动和其他平台测试。

## 2026-12-19 本地思源引用

- 基线 `ecde560（工作区未提交）`，并行工作期间仓库已前进至 `7dee96b`。新增 `plugins/siyuan-references/` 1.0.0 的实现、测试、版本文件与 README，并登记至 `docs/plugin-registry.md`。只部署到本地 Mac 主库。插件负责文档路径和接入 FakeLink 1.24.39 的局部过滤，主库同名片段负责 Neo 样式。升级宿主或 FakeLink 后应核对设置页连接状态。
- 9 项单元测试、目标校验、全仓 14 项校验、打包、定向部署和重载通过。运行时验证同目录匹配、数字与跨目录过滤、当前行、路径和原生链接目标。尚未实测完整冷启动、中文组合输入及移动端。回退见插件 README。
- 2026-12-19，起始基线 `9fb2d3a`（工作区未提交），验收时 HEAD 为 `7dee96b`。新增本地桌面插件 `plugins/iconic-frontmatter/` 1.0.0、README 索引、登记表和 CI 测试。Iconic 1.1.11 管理原生选择器、普通文件夹和颜色，适配层负责笔记 icon 属性、Folder notes、思源特殊图标和中文搜索。Mac 主库验收选图、清除、冲突保护、单独重载 Iconic 和文件夹点击通过。目标 13 项及当时仓库 83 项测试通过，14 个插件校验及打包部署比对通过。Android 未部署。接口限制、停用步骤见插件 README。

### 思源引用 1.0.0 验证补记

- 2026-12-19 在仓库 README 索引与 `.github/workflows/ci.yml` 加入 `siyuan-references`。本地与 `workspace-performance` 联合测试共 15 项通过。未推送，未触发远程 CI。

## 2026-12-19 · S3 状态栏同步

基线 `7dee96b（工作区未提交）`。新增 `plugins/desktop-s3-button/` 1.0.0 的代码、样式、版本文件、测试和 README，同步登记仓库 README、插件登记表和 CI。仅在未绑定官方远程库的桌面主窗口接入 S3 Sync + Backup 5.1.2 的手动同步。目标 8 项和全仓 108 项测试通过，17 个插件校验通过，目标打包、部署文件比对通过。Mac 1.15.1 模拟点击及停用重载验证通过，未传输数据或测试其他平台。停用即恢复原项。升级兼容条件见插件 README。

- 2026-12-19，基线 `7dee96b`（工作区未提交）。思源文档树 2.0.2 通过 titleEmojiApi v1 为 iconic-frontmatter 1.0.1 提供标题 Emoji 选择器。Iconic 运行时思源文档树让出文件列表。新增共存和回退测试，两插件 25 项测试通过。

## 2026-12-19 · Dragger 块前后插入空行

- 基线 `7dee96b（工作区未提交）`。新增本地桌面插件 `plugins/dragger-blank-line/` 1.0.0 的入口、测试、manifest、package、versions 和说明，在 README、`docs/plugin-registry.md` 和 CI 登记。仅部署和重载该插件。通过 Dragger 2.2.0 的 CM6 选择范围与 Obsidian 1.15.1 的菜单分区在顶部加两个加号项，保留 Block to Base 和 Iconic 的包装。波浪线围栏另核对 Obsidian 代码段及当前首尾行。停用该插件即可回退。
- 本插件 9 项、连同 Block to Base 共 13 项测试通过。验收时全仓 117 项测试、18 个插件校验、目标打包和部署文件比对通过。Mac 主库临时笔记合成点击验证文档首尾、父子列表、表格、标注、两种代码围栏和撤销。未实测物理鼠标、独立弹窗、冷启动或其他平台。

### 文件夹笔记快捷按钮 1.0.0

- 2026-12-19，基线 `7dee96b`（工作区未提交）。新增桌面插件 `plugins/folder-note-button/` 的源码、样式、测试、版本和说明，更新仓库 README、登记表与 CI。只在文件列表提供入口，Folder notes 1.8.29 自行创建并打开笔记。更新 Folder notes 后需核对 `getValidFolderPath` 和 `createNoteAndMark` 两个内部方法，版本或接口不符时隐藏按钮。
- Mac 主库已部署、启用及重载，临时长名称目录实测创建、关联、折叠保持和清理。目标 8 项、文件树相关 53 项、全仓 117 项测试通过。18 个插件校验、打包与部署比对通过。其他平台未验证。停用此插件即可撤去按钮，Folder notes 及笔记保持原状。

### 文件夹笔记快捷按钮 1.1.0

- 2026-12-19，基线 `a715b6c（工作区未提交）`。`plugins/folder-note-button/` 1.0.0 → 1.1.0：新增设置「在顶层文件夹显示按钮」，默认关闭，库根目录下的一级文件夹不显示「纸张＋」按钮；开启后顶层文件夹恢复显示。设置经 `loadData`/`saveData` 保存，切换后立即重排已挂载文件列表；无效数据按关闭处理，读取或保存失败记录一次警告。同步更新 manifest、package、versions、双语 README、登记表和测试。目标 9 项、全仓 18 项插件校验、定向部署与三份文件比对通过；Mac 1.15.1 重载后实测默认顶层文件夹 0 个按钮，内存切换开关后顶层 6 个可创建目录出现按钮、恢复后消失。停用插件或删除其 `data.json` 即回退默认；未测试其他平台。

## 2026-12-19 · 图钉悬停与展开动画

- 插件仓库起始基线 `7dee96b`，验收时为 `a715b6c`（工作区未提交）。`plugins/quick-peek-pin/` 1.1.1 更新 main.js、styles.css、manifest、package、versions，新增 README、main.test.cjs，更新插件登记表和 CI。Quick Peek 1.0.5 刷新布局后仍按实际悬停及最近一次离开时间处理自动收起。左右图钉展开位置稳定，手动折叠、独立固定逻辑保留。
- 目标 8 项、联合 sidebar-name-peek 和 neo-fusion 共 20 项测试通过，18 个插件校验、打包、定向部署和三份文件比对通过。Mac 1.15.1 合成事件验证见主库当月日志。未做实体鼠标、其他主题及移动端验证。回退见插件 README。

## 2026-12-19 · 标签页笔记图标改用经典面板

- 起始基线 `a715b6c`（工作区未提交）。`plugins/siyuan-tree/` 2.0.2 → 2.0.3 新增 `iconEditorApi` v1，供已加载 Iconic 的桌面端为真实 Markdown 笔记打开经典图标面板；`plugins/iconic-frontmatter/` 1.0.1 → 1.0.2 在标签页图标捕获点击时调用该接口，缺失、非 Markdown 或调用失败仍交回 Iconic，标题 Emoji、文件树、属性读写与颜色逻辑不变。同步更新版本、双语 README、登记表与测试。
- 两插件 27 项测试通过，18 个插件校验、定向部署和三份运行文件比对通过。Mac Obsidian 1.15.1 重载后点击《欢迎》标签页图标，仅打开经典「更换文档图标」面板（9 个分类入口、30 个常用表情），取消关闭且前后 SHA-256 一致。未测试保存、实体鼠标或其他平台；Android 未改。

### 2026-12-19 · Dragger 块图标上下插行 1.1.0

- 基线 `a715b6c（工作区未提交）`。修正 1.0.0 的入口位置。更新 `plugins/dragger-blank-line/` 的 main.js、main.test.cjs、manifest、package、versions、README，新增 styles.css，并更新仓库 README、登记表和 CI 测试名称。移除菜单包装，参照思源横排块标，在 Dragger 图标上下显示短横线，悬停对应侧变加号。CM6 只读匹配当前 gutter marker，按钮在编辑器外独立命中。接口和回退见插件 README。
- 本插件 9 项、含 Block to Base 共 13 项、全仓 129 项测试通过。18 个插件校验、目标打包、三文件部署比对通过。Mac 主库 Obsidian 1.15.1 与 Dragger 2.2.0 验证上下插行、撤销、原菜单和握把启动拖动后取消。未实测物理鼠标、完整拖放重排、独立弹窗、冷启动或其他平台。停用本插件即可撤去按钮。

## 2026-12-19 · 选区工具栏融合

插件仓库起始基线 `7dee96b`，收尾基线 `a715b6c（工作区未提交）`。新增 `plugins/selection-toolbar-fusion/` 1.0.0 的 main.js、styles.css、main.test.cjs、manifest.json、package.json、versions.json、README.md，更新根 README、docs/plugin-registry.md 与 .github/workflows/ci.yml。仅部署到 Mac 主库。按 Editing Toolbar 4.1.16、True Recall 2.12.1 的原生 DOM 与 Markdown 选区坐标合并显示，单独停用可恢复。专项 9 项和插件仓库 127 项测试、18 个插件校验、目标打包及部署比对通过。Mac Obsidian 1.15.1 实测同一行 19 个按钮中心命中，模拟窄窗格、顶部跨行选区和关闭清理通过。未执行制卡、写笔记和复制操作，未实测多窗口、其他主题或移动端。截图、布局和回退见主库 ADR-0005 及当月日志。

## 2026-12-19 · 选区工具栏融合 1.0.1 消除原生单栏闪烁

- 插件仓库基线 `a715b6c（工作区未提交）`。更新 `plugins/selection-toolbar-fusion/` 的 main.js、styles.css、main.test.cjs、README、manifest、package、versions（1.0.0 → 1.0.1），同步 `docs/plugin-registry.md`；仅定向部署 Mac 主库，不改第三方插件、笔记或库中其他启用项。
- 原因是 True Recall 在选区变化后的下一帧挂载，而 Editing Toolbar 的跟随栏在 mouseup 后延迟 100ms 显示；旧实现要求两栏都可见才合并，因此先绘制原生制卡栏，或先绘制原生跟随栏，再切换融合版。现在制卡栏挂载时用已构建的跟随栏立即融合；跟随栏先出现时暂以 `stf-pending` 隐藏至制卡栏下一帧到达，120ms 未到达则恢复原生栏。只显示一栏、短选区、非 Markdown 和显式隐藏跟随栏保持原行为。
- 专项 15 项测试、全仓校验/打包/部署比对通过；Mac Obsidian 1.15.1 实测首帧即融合、键盘选区在微任务内隐藏跟随栏并下一帧融合、19 个按钮中心命中、短选区保持原生、取消后无残留。未实测实体鼠标拖动、其他主题、多窗口或移动端；Android 未改。

## 2026-12-19 · 侧栏长名称浮出 1.0.2 修复文件夹原位展开

- 起始基线 `a715b6c（工作区未提交）`。更新 `plugins/sidebar-name-peek/` 的 main.js、main.test.cjs、README、manifest、package、versions（1.0.1 → 1.0.2），同步 `docs/plugin-registry.md`；仅定向部署 Mac 主库并重载，未改其他插件与配置。
- 文件列表适配器跳过直接位于标签后的行尾 `button`（仍与 `.qt-handle` 一样保留在原行），不再因 `folder-note-button` 的 `button.fnb-create` 触发 `beside` 行侧显示。文件夹名称原位展开，指针移到按钮或手柄即清除浮层；未知徽标、交互式标签与 Folder Git 操作区仍保持行侧避让。
- 目标 11 项测试、全仓 18 项插件校验、目标打包、三份部署文件比对与全仓 140 项测试通过。Mac Obsidian 1.15.1 实测文件夹行文字起点 154 px 前后一致，按钮位置不变且指向时浮层清除。未实测实体鼠标、其他主题或移动端。回退：部署上一版本或停用插件。

## 2026-12-19 · Mac 主库文件树、快速切换和未链接提及

基线 `a715b6c（工作区未提交）`。保留已有 1.0.2 标题和标签页改动。仅升级 `plugins/iconic-frontmatter`、`plugins/assets-switcher-filter`、`plugins/workspace-performance` 至 1.1.0，各改 main.js、main.test.cjs、manifest.json、package.json、versions.json 和 README.md，更新 docs/plugin-registry.md，CI 增加快速切换测试。按已挂载行调用 Iconic 1.1.11 的文件树渲染，Obsidian 1.15.1 的快速切换输入时提前排除根 assets，Better Backlinks 1.8.0 复用有界内存位图预筛并合并重绘。适配范围、降级和回退详见各插件 README。

三项插件测试 31 项、全仓 178 项、20 个插件校验通过，已打包、定向部署并重载，7 份运行文件与源码及打包产物一致。Mac 实测文件树 77 行刷新中位数 27.6 → 2.1 ms，快速切换 36 组配对查询中位数 12.30 → 9.05 ms，独立反链扫描六组结果与原生逐篇检查一致。未重启工作区，未测试实体输入、完整绘制或其他系统。未改白板、同步及第三方插件。

## 2026-12-19 · Canvas Pan Mode 1.2.1

- 插件仓库基线 `a715b6c（工作区未提交）`。沿用工作区 1.2.0 的工具栏首项和右下主题按钮，在 `plugins/canvas-pan-mode/` 更新 `main.js`、`main.test.cjs`、`manifest.json`、`package.json`、`versions.json`、`README.md` 及仓库 `docs/plugin-registry.md`。只观察画布根部面板变化、主题属性及两个面板的结构。状态不变跳过图标绘制，移动控件时断开监听。保留无 Miro 时的左下单按钮。
- Mac Obsidian 1.15.1 和 Miro Canvas 0.3.5 隔离对照中，1.2.0 的一次变更在 31 次回调后由测试保护器中止，1.2.1 一次回调收敛。实板平移缩放 120 步，按钮额外重绘 0 次。13 项目标测试覆盖 SVG 更新、100 次卡片变化、延迟挂载、面板重建、主题更新和卸载等。最终全仓 179 项测试、20 个插件校验、目标打包通过。仅定向部署和重载该插件，三个运行文件与源码逐字节一致，保留 data.json。
- 关闭本插件可恢复 Miro 选择按钮。升级时按插件 README 核对面板结构。Mac 上另有 Neo 页头 CSS 修复，见主库 ADR-0008。未验证其他系统、实体鼠标和完整冷启动，未发布。

## 2026-12-19 · Quick Peek 侧栏自动收起 1.2.1

- 插件仓库基线 `a715b6c（工作区未提交）`。从 Mac 已运行的 1.2.0 继续，保留 Ribbon 左右独立按钮和命令。更新 `plugins/quick-peek-pin/` 的 main.js、main.test.cjs、README.md、manifest.json、package.json、versions.json 和 `docs/plugin-registry.md`。styles.css 沿用 1.2.0。仅定向部署并重载 quick-peek-pin。
- Quick Peek Sidebar 1.0.5 触发区直返正文会漏掉离开，菜单或编辑跨过收起期限后也会丢失请求。按侧计时，重新进入或固定即取消，操作结束复查，保留原生收起。后台输入框静默失焦时一次延时检查并监听窗口焦点。停用本插件可回退，使用限制见插件 README。
- 专项 17 项、含 sidebar-name-peek 和 neo-fusion 的联合测试 30 项、全仓 179 项、20 个插件校验、目标打包和三份部署资产比对通过。Mac 1.15.1 实际画布窗口内合成鼠标与按键，验证左右边缘直返、右键「更改图标……」后 Esc、移回、移出窗口、固定和取消、原生收起及临时输入框失焦。实体鼠标、多窗口、其他主题及移动端未测。

## 2026-12-20 · Miro Canvas 性能优化 1.1.0

- 插件仓库基线 `a715b6c（工作区未提交）`。更新 `plugins/miro-canvas-performance/` 的 main.js、main.test.cjs、manifest.json、package.json、versions.json、README.md，新增 styles.css，更新仓库 README、docs/plugin-registry.md 和本记录。保留 Miro 0.3.5 的原有三项优化。
- 桌面端在活动 Miro 视图内复用 Iconic 1.1.11 同一帧读取的标签名，条目按当前图标与颜色独立生成。桌面 Obsidian 1.15.1 限制倍率变量向 Miro 工具栏、控制栏和非编辑 Markdown 卡片正文传递。两个开关可独立关闭，其他版本与失配场景见插件 README。
- Mac 主库定向部署并重载，三份运行文件与打包产物及源码逐字节相同。目标 18 项、全仓 190 项测试、20 个插件校验和目标打包通过。01 分板标签优化单独部署时，单次热打开全库读取从 70 次降为 4 次，25 个预览有文字从 2786 降为 1943 ms。最终版本 4988 个标签与原结果一致。每轮 60 步的三轮缩放帧间隔中位数，关闭时为 27、19、16 ms，开启时为 15、15、13 ms。开关前后可见卡片、标签、连线和手柄几何一致，切出白板后解除接入。未验证实体鼠标、冷启动、多窗口、其他主题或移动端，未发布。见主库 ADR-0008 和当月日志。

## 2026-12-20 · 精读白板自动排版

基线 `a715b6c（工作区未提交）`。新增桌面插件 `plugins/canvas-block-fit/` 1.0.0 的 main.js、styles.css、main.test.cjs、manifest.json、package.json、versions.json 与 README，登记到根 README、docs/plugin-registry.md 和 .github/workflows/ci.yml。仅为 7 张开题报告精读分板提供按字号、块内容和宽度自动排版。适配 Obsidian 1.15.1 与 Miro Canvas 0.3.5，保留列宽和连接，非目标结构及只读会话跳过。接口与回退见插件 README。

Mac 主库已定向部署、启用、重载。专项 11 项与全仓 191 项测试、20 个插件校验、单插件打包及三份部署文件比对通过。实测正文 19→17→23→19、Miro 单卡 17→26→17、内嵌编辑、低缩放与 180 张卡片可见区域，见主库 ADR-0010 及当月日志。原稿内容增删只在模拟数据测试。未验证冷启动、独立窗口、移动端或其他主题。停用即停止排版，保留已经保存的几何尺寸。
