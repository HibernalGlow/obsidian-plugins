# obsidian-plugins

个人自研 Obsidian 插件 Monorepo：统一源码维护与校验，各插件保留独立版本号、独立产物与独立发布能力。

## 仓库结构

```text
obsidian-plugins/
├── plugins/                  # 独立 Obsidian 插件（每个目录即一个独立插件）
│   ├── assets-switcher-filter/ # 快速切换隐藏根目录 assets 下的候选
│   ├── block-to-base/        # 右键段落/文档一键挂载到任意 Obsidian Bases 数据库
│   ├── canvas-block-fit/     # 精读分板随字号、内容和列宽自动调整卡高与行位置
│   ├── canvas-pan-mode/      # Canvas 画布左键平移 / 框选模式切换与状态记忆
│   ├── iconic-frontmatter/   # 桌面端 Iconic 读写笔记图标、文件夹笔记映射和中文搜索
│   ├── confirm-move/         # 文件、文件夹跨目录移动前确认
│   ├── dragger-blank-line/   # Dragger 块图标上下短横线悬停变加号，点击插入空行
│   ├── desktop-s3-button/    # 桌面状态栏原位触发 S3 手动同步
│   ├── folder-note-button/   # 文件夹行内一键创建 Folder notes 笔记
│   ├── miro-canvas-performance/ # Miro Canvas 连线批量测量、后台降频、样式与缩放优化、Iconic 标签复用
│   ├── neo-fusion/           # 核心斜杠菜单多列布局标记与方向键导航
│   ├── pretty-bases-groups/  # Pretty Properties 配色接入 Bases 分组标题
│   ├── quick-peek-pin/        # Quick Peek Sidebar 左右侧栏固定按钮
│   ├── selection-toolbar-fusion/ # 合并 Markdown 编辑器的格式与制卡选区工具栏
│   ├── sidebar-name-peek/   # 文件树和 Folder Git 截断名称悬停浮出
│   ├── siyuan-embeds/       # 思源动态查询与原地编辑
│   ├── siyuan-references/   # 思源引用显示与 FakeLink 同目录、正则过滤
│   ├── siyuan-tree/          # 思源文档树图标（配合 Folder notes 的 Emoji/图标编辑）
│   ├── thesis-home/          # 论文首页 Bento Grid 卡片（个人 Vault 专属）
│   └── workspace-performance/ # 启动分时加载、反链扫描合并和隐藏统计页暂停
├── packages/                 # 预留给多插件共享工具与 UI 封装
├── docs/
│   ├── architecture/         # Monorepo 与发布架构说明
│   └── plugin-registry.md    # 插件清单、版本与发布策略
├── scripts/
│   ├── validate-plugins.mjs  # 校验 manifest / package / versions 一致性与 JS 语法
│   ├── deploy-to-vault.mjs   # 同步插件产物到本地 Obsidian Vault（保留 data.json）
│   └── package-plugin.mjs    # 打包单插件发布资产到 dist/<plugin-id>/
└── .github/workflows/
    ├── ci.yml                # Push / PR 自动校验全部插件
    └── release-plugin.yml    # 按 <plugin-id>@v<version> Tag 或手动触发独立发布
```

## 常用命令

```bash
# 校验全部插件（manifest / package / versions 一致性 + JS 语法检查）
pnpm validate

# 将全部插件部署到默认本地 Vault（保留各插件现有 data.json）
pnpm deploy:vault

# 仅部署单个插件
pnpm deploy:vault -- siyuan-tree

# 部署到自定义 Vault 路径
pnpm deploy:vault -- siyuan-tree --vault /path/to/vault

# 打包指定插件的独立发布产物到 dist/<plugin-id>/
pnpm package -- siyuan-tree
```

## 发布规范

- 每个插件在 `plugins/<id>/` 内独立维护 `manifest.json`、`package.json`、`versions.json`。
- 打 Tag 格式为 `<plugin-id>@v<version>`（例如 `siyuan-tree@v1.3.0`），`.github/workflows/release-plugin.yml` 会仅校验并打包该插件并创建独立 GitHub Release。
- 计划上架 Obsidian 社区市场的插件在 `plugins/<id>/` 内增加 `market.json`、英文 `README.md`、`LICENSE`，并在 `manifest.json` 使用真实 `author`、`authorUrl` 与不超过 250 字符的描述。
- 市场发布采用**主仓单向镜像**：`.github/workflows/publish-market-plugin.yml` 在同一个 `<plugin-id>@v<version>` Tag 或手动触发时，校验插件、将运行时文件与文档导出到 `dist/market/<id>/`，推送到 `market.json` 指定的独立公开仓库的 `main` 分支和与 `manifest.version` 相同的 Tag，再创建包含 `manifest.json`、`main.js`、`styles.css` 的 GitHub Release。需要的仓库 Secret 为 `MARKET_SYNC_TOKEN`（对镜像仓库有 Contents 读写权限）。
- 本地预览镜像产物：`pnpm market:publish -- <plugin-id>`；推送到镜像仓库需加 `--push`（或由 workflow 提供 `MARKET_SYNC_TOKEN`）。`market.json` 示例：`{"repo":"<owner>/<repo>","branch":"main","license":"MIT","author":"<name>"}`。
- 已接入并发布社区市场的插件：`sidebar-name-peek` 1.0.1、`block-to-base` 1.1.1、`neo-fusion` 1.3.1、`pretty-bases-groups` 1.0.0。主仓为 `HibernalGlow/obsidian-plugins`，镜像仓库命名为 `HibernalGlow/obsidian-<plugin-id>`，`MARKET_SYNC_TOKEN` Secret 已配置；公开页面均为 `https://community.obsidian.md/plugins/<plugin-id>`。
