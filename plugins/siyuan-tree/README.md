# 思源文档树

本地 Obsidian 插件。自 2.0.0 起只负责文档树图标：为 Markdown 文档、普通文件夹和文件夹笔记提供 Emoji/图标显示与编辑。文件夹笔记的创建、打开、折叠、隐藏笔记行和排序分别交给社区插件 Folder notes 与 Quiet Tree；本插件不再合并同名文件、不拦截文件夹文字点击，也不修改文件列表筛选。

两个插件均可单独停用：停用 Folder notes 后文件夹恢复原生点击展开，停用本插件后图标与 Emoji 选择器消失，磁盘上的文件、笔记属性和 Folder notes 配置不会改变。

## 配合 Folder notes

- 通过 Folder notes 1.8.29 的公开 API 1.0.0（`app.plugins.plugins["folder-notes"].api.getEnabledFolderNote(folderPath)`）识别文件夹笔记。Folder notes 未启用、API 缺失或不兼容时跳过文件夹笔记图标；出错只提示一次并回退为普通文件夹图标。
- 本库采用的 Folder notes 设置：Storage location = Parent folder，Folder note name = `{{folder_name}}`，Hide folder note = 开，Disable folder collapsing = 开（`enableCollapsing: false`），Supported file types 仅 `md`。这样 `Project/Thesis.md` 与 `Project/Thesis/` 组成思源式文档型文件夹：点击文件夹名打开父笔记，点击箭头展开；任意文件夹只要存在同级同名笔记即可生效，不再要求 `siyuan_id` 或顶层笔记本登记。
- 文件夹笔记的图标保存在父笔记 frontmatter 的 `icon` 属性，与 Pretty Properties 共用；普通文件夹和顶层笔记本的图标保存在本插件 `data.json`（`folders`、`notebooks`），恢复默认会删除文件夹自定义项。旧版留下的同名笔记、`siyuan_id`、`notebooks` 和 `folders` 配置继续有效，无需迁移。
- 点击目录行上的图标打开图标编辑器。Folder notes 在 document 捕获阶段监听点击，本插件改在 window 捕获阶段拦截图标点击并阻止继续传播，因此编辑图标不会同时打开文件夹笔记或折叠文件夹。
- 没有图标的文档、普通文件夹和文件夹笔记分别显示 📄、📁 和 📑。日期图标展示记录的日号；图标也支持联想 Lucide 图标、中文两字缩写、`[[assets/siyuan-icons/…]]` 图片与思源日历特殊值。`_思源原档` 和 `assets` 内不提供图标编辑。

## 操作和限制

- 文件名与文件夹重命名、创建、删除、属性变化会在下一帧刷新图标；文件夹重命名或删除时同步迁移/移除本插件 `data.json` 里的文件夹图标路径。搜索、拖拽排序和文件夹展开沿用 Obsidian、Folder notes 与 Quiet Tree 的原生逻辑。
- 在文件列表中按住 Quiet Tree 右侧六点手柄拖动排序；搜索时暂停排序，`assets` 和 `_思源原档` 内不排序。跨文件夹拖动会移动真实文件。父笔记和文件夹在磁盘上仍是两项。
- 点击左侧图标，选择或粘贴一个 Emoji 并保存。手机端可在页面标题的 Pretty Properties 图标上点击打开同一个选择器。

## Emoji 选择器

启用社区插件 Chinese Emoji Picker（`cn-emoji` 1.0.0）后，点击文件树里的图标，即可在原弹窗中按分类浏览或用中文、英文搜索。常用页会优先展示本次会话里保存过的图标。图标弹窗额外支持「论文」「法考」「学习」「笔记」「项目」「任务」和 `thesis`。

点击搜索框右侧的「随机」预览一个 Emoji。在常用页从全部表情里抽取，切换分类或搜索时只从当前结果里抽取。有多个候选时，再点一次会换一个。停用中文选择器时，随机范围为内置的 30 个常用图标。

单击表情或随机预览后，点「保存」确认。也可以用方向键移动，第一次回车选中，第二次回车保存。按 Esc 或点「取消」放弃修改。正文中输入两个全角冒号和关键词，例如 `：：开心`，可用社区插件直接插入表情。

图标弹窗使用了 `cn-emoji` 1.0.0 的内部接口。停用该插件或安装其他版本时，会回到 30 个常用图标和手动粘贴模式。已保存的图标不受影响。

## 沿用思源字体

在迁移仓库根目录运行下列命令。生成的独立 CSS 片段内嵌本机思源插件的 Twemoji COLR 字体和许可文本，适用于文件树、页头、图标选择器及正文。片段不会替换笔记中的 Unicode 字符。

```sh
PYTHONPATH=src python3 -m siyuan_to_obsidian.fonts \
  ../SiYuan/data/plugins/siyuan-ttf-LXGWWenKaiGB-and-Twemoji/Twemoji/twemoji-colr0-17.0.3.woff2 \
  ../Obsidian/.obsidian/snippets/siyuan-twemoji.css
```

在外观设置启用 siyuan-twemoji，将界面和文本字体设为 LXGW WenKai Screen，正文字号设为 17。中文字体需要在本机安装。切换字体时可直接修改外观设置。

## 首次导入

从旧版迁入的 `notebooks`、`folders` 图标数据可直接沿用。需要由思源数据生成文档树排序时使用 Quiet Tree 的配置和迁移工具：

```sh
PYTHONPATH=src python3 -m siyuan_to_obsidian.tree \
  --data ../SiYuan/data --vault ../Obsidian \
  --server reports/full-dec19/egolite --out reports/new-tree
```

先备份原有配置。首次安装时，将本目录的 main.js、manifest.json、styles.css 复制到库的 .obsidian/plugins/siyuan-tree/；已有 data.json 请单独保留。Quiet Tree 使用官方发布包，首次导入使用 quiet-tree.json 作为该插件的 data.json；已有手动排序时请在 Quiet Tree 里预览 order-backup.json 并按需恢复。

## 文件树刷新

普通编辑只刷新已挂载的图标；文件夹笔记关联、文件创建/删除/重命名和 Folder notes 提供的关联变化在文件列表下一次刷新时重绘。`window` 捕获的图标点击监听、文档 `keydown` 监听和文件列表 MutationObserver 在卸载时全部清理。

在仓库根目录运行 `node --test plugins/siyuan-tree/main.test.cjs` 检查图标来源、Folder notes API 回退、刷新合并与卸载清理。

## 手机标题 Emoji

从 1.3.2 起，手机上轻点当前 Markdown 笔记的标题 Emoji，可在阅读视图和实时预览中打开与文件树共用的「更换文档图标」面板。初次打开不弹出键盘，点搜索框可输入中英文关键词。选中或随机只更新预览，点「保存」写入当前笔记的 `icon`。如果图标已被其他操作修改，保存会提示重新打开。取消不会写入。

此入口适配 Pretty Properties 2.3.8 的标题节点和 `icon` 属性，需启用其图标功能。仅响应与笔记属性一致的单个 Emoji。嵌入、日历、图片图标、原档、非活动笔记及桌面沿用各自行为。缺少可用标题节点时可从文件树操作。完整搜索和分类由 Chinese Emoji Picker 1.0.0 提供。若要单独关闭标题入口，停用思源文档树，在本机插件的 `data.json` 保留已有字段并加入 `"titleEmoji": false`，再启用插件。删除该字段即可恢复。

Android 实测使用 1.3.2。2.0.0 保留标题入口，文件夹行为见上文。手机验收及回退文件在工作区的 `ObsidianSync/checks/mobile-layout/cover-20261219/`。
