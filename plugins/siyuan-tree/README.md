# SiYuan Doc Tree

Set emoji or Lucide icons for Markdown documents, ordinary folders, and Folder notes documents without taking over folder clicks, collapse, or sorting.

This repository is generated from the [obsidian-plugins monorepo](https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/siyuan-tree). Make changes in the monorepo; the market repository is a one-way mirror refreshed on each release.

## Features

- Adds an icon button to file tree rows for documents, folders, and folder notes. Click an icon to open the icon picker; choose an emoji, Lucide icon, Chinese abbreviation, image path, or SiYuan calendar value and save.
- Uses the Folder notes 1.8.29 public API 1.0.0 to recognize folder notes. When Folder notes is disabled or its API is missing, folder note icons are skipped while normal folders and documents keep working.
- Stores folder note icons in the parent note's `icon` frontmatter (shared with Pretty Properties); ordinary folder and notebook icons are saved in this plugin's `data.json`.
- Supports optional Chinese Emoji Picker 1.0.0 for categorized and Chinese/English emoji search, with a built-in 30-emoji fallback and random preview.
- Shows default 📄/📁/📑 icons, skips `assets/` and `_思源原档/`, and lets File explorer, Folder notes, Quiet Tree, and Iconic handle their own interactions. Since 2.0.0 it no longer merges same-name notes or modifies file explorer filtering.
- Provides `titleEmojiApi` v1 for companion plugins such as Iconic Frontmatter, and yields file tree icons when Iconic is loaded. Restores native behavior when disabled; no network requests.

## Compatibility

Obsidian 1.8.7 or later; verified with Obsidian 1.15.1, Folder notes 1.8.29, Quiet Tree 0.6.0, Pretty Properties 2.3.8, and optional Chinese Emoji Picker 1.0.0. Verified on macOS desktop; mobile was not tested for 2.0.x. UI labels are currently Chinese.

## Development

Source of truth: https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/siyuan-tree

```sh
node --test plugins/siyuan-tree/main.test.cjs
pnpm validate
pnpm package -- siyuan-tree
pnpm deploy:vault -- siyuan-tree
pnpm market:publish -- siyuan-tree
```

## 中文说明

# 思源文档树

自 2.0.0 起，思源文档树只提供文档和文件夹图标的显示与编辑。Folder notes 独立管理文件夹笔记的创建、关联、打开、折叠和隐藏重复行。Quiet Tree 负责排序。

**Mac 主库用思源文档树 2.0.3 显示经典标题 Emoji 面板和标签页笔记图标面板。** Iconic 已加载时，思源文档树自动让出文件列表，不挂载图标或目录点击监听。关闭 Iconic 后，思源文档树可恢复下述目录功能。单独停用思源文档树后，标题和标签页图标回到 Iconic。

## 配合 Folder notes

在 Mac 主库的文件列表中右键目标，打开 **Folder note commands**。

| 当前对象 | 选择命令 | 结果 |
| --- | --- | --- |
| 已有普通文件夹 | Create Markdown folder note | 在文件夹旁创建同名 Markdown 笔记 |
| 已有 Markdown 笔记，旁边尚无同名文件夹 | Create folder note | 建立同名文件夹，沿用原笔记 |
| 已关联的文件夹 | Open folder note 或 Detach folder note | 打开笔记或解除关联，解除时保留笔记和文件夹 |

主库的 Folder notes 1.8.29 使用 Parent folder、`{{folder_name}}` 和 `md`，开启单击打开和隐藏笔记行，关闭自动创建和点击名称折叠。以 `Project/Thesis/` 与同级的 `Project/Thesis.md` 为例，点名称打开笔记，点箭头展开或收起子项。已关联的文件夹无需重复创建。普通文件夹仍能单击展开。

### 可选的思源图标适配

- 通过 `app.plugins.getPlugin("folder-notes").api.getEnabledFolderNote(folderPath)` 查询关联，支持 API 1.x，已核对 1.0.0。排除、解除关联、依赖未启用、接口不兼容或返回失效文件时按普通文件夹显示。接口异常只记录一次警告。不会根据同名文件或 `siyuan_id` 自行配对。
- 文件夹笔记图标来自对应 Markdown 笔记的 `icon` 属性，与 Pretty Properties 共用。普通文件夹和顶层笔记本按完整路径读取本插件 `data.json` 的 `folders` 和 `notebooks`，子文件夹不继承顶层图标。恢复默认会删除该文件夹的自定义项。
- 在文件树所属窗口，仅对本插件的图标按钮处理单击、回车或空格。打开编辑器和保存时重新查询关联。期间若已解除关联或更换目标，取消写入并提示重新打开。文件夹名称、箭头、菜单和排序手柄沿用原有交互。
- 没有图标的文档、普通文件夹和文件夹笔记分别显示 📄、📁 和 📑。日期图标展示记录的日号；图标也支持联想 Lucide 图标、中文两字缩写、`[[assets/siyuan-icons/…]]` 图片与思源日历特殊值。`_思源原档` 和 `assets` 内不提供图标编辑。

## 操作和限制

- 文件名与文件夹重命名、创建、删除、属性变化会在下一帧刷新图标；文件夹重命名或删除时同步迁移/移除本插件 `data.json` 里的文件夹图标路径。搜索、拖拽排序和文件夹展开沿用 Obsidian、Folder notes 与 Quiet Tree 的原生逻辑。
- 在文件列表中按住 Quiet Tree 右侧六点手柄拖动排序；搜索时暂停排序，`assets` 和 `_思源原档` 内不排序。跨文件夹拖动会移动真实文件。父笔记和文件夹在磁盘上仍是两项。
- 点击左侧图标，选择或粘贴一个 Emoji 并保存。桌面和手机也可点击当前笔记标题上方的 Emoji，打开同一个选择器。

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

只刷新已挂载的文件列表。文件变化、文件夹行的 `has-folder-note` 标记变化及窗口的 `folder-notes-plugin` 状态变化会合并到下一帧处理。切换窗口或卸载时清理失效窗口上的点击和键盘监听、图标弹窗及观察器。

在仓库根目录运行 `node --test plugins/siyuan-tree/main.test.cjs` 检查图标来源、Folder notes API 回退、刷新合并与卸载清理。

## 桌面和手机标题 Emoji

手机从 1.3.2 起、桌面从 2.0.1 起，单击当前 Markdown 笔记标题上方的 Emoji，可在阅读视图和实时预览中打开与文件树共用的「更换文档图标」面板。桌面会聚焦搜索框，手机点搜索框才会弹出键盘。选中或随机只更新预览，点「保存」写入当前笔记的 `icon`。如果图标已被其他操作修改，保存会提示重新打开。取消不会写入。

此入口适配 Pretty Properties 2.3.8 的标题节点和 `icon` 属性，需启用其图标功能。仅响应与笔记属性一致的单个 Emoji。嵌入、日历、图片图标、原档、非活动笔记和带修饰键的点击沿用各自行为。缺少可用标题节点时可从文件树操作。完整搜索和分类由 Chinese Emoji Picker 1.0.0 提供。若要单独关闭标题入口，停用思源文档树，在本机插件的 `data.json` 保留已有字段并加入 `"titleEmoji": false`，再启用插件。删除该字段即可恢复。

Android 实测使用 1.3.2。2.0.0 保留标题入口，文件夹行为见上文。手机验收及回退文件在工作区的 `ObsidianSync/checks/mobile-layout/cover-20261219/`。

### 与 Iconic 共存

`titleEmojiApi` 版本 1 暴露 `open(event: MouseEvent): boolean`。早于工作区捕获点击的插件可传入原始事件。仅匹配当前笔记标题中与属性相符的单个 Emoji。已处理时返回真，其他情况调用方可使用自己的选择器。卸载或关闭标题功能后不提供此接口。

`iconEditorApi` 版本 1 暴露 `open(file: TFile): boolean`，为仍然存在的 Markdown 笔记打开同一个经典图标面板。非 Markdown、受保护路径、Stale 文件或已打开面板不会重复创建；卸载后不提供此接口。
