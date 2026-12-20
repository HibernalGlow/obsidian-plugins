# Iconic Frontmatter

Use the Markdown note `icon` property with Iconic 1.1.11 on Obsidian desktop, including Folder notes associations, title icon clicks, SiYuan-style icons, and Chinese emoji search.

This repository is generated from the [obsidian-plugins monorepo](https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/iconic-frontmatter). Make changes in the monorepo; the market repository is a one-way mirror refreshed on each release.

## Features

- Stores note icons in the scalar `icon` frontmatter property for Markdown notes and Folder notes associations, and removes the property when cleared.
- Keeps folder icons, colors, rules, and bookmarks managed by Iconic; skips `assets/` and `_思源原档/`.
- Clicking a file tree icon or calling Iconic's change-icon command works as usual. Clicking a tab icon for a Markdown note or a title emoji opens SiYuan Doc Tree 2.0.3's classic picker when available, otherwise falls back to Iconic.
- Preserves SiYuan-style icon values (weekday, date, month, Chinese abbreviations, number keycaps, image paths) when opening, cancelling, or changing only the color.
- Provides 22 common emoji plus Chinese keyword search for 论文, 法考, 笔记, 项目, 任务, 学习, and thesis when the smiley toggle is on; optional Chinese Emoji Picker 1.0.0 broadens search.
- Rechecks file identity and icon value before writing; non-scalar properties are left unchanged. Disabling restores native Iconic behavior without changing existing note data. No network requests. UI labels are currently Chinese.

## Compatibility

Verified with Obsidian 1.15.1, Iconic 1.1.11, Folder notes 1.8.29, Pretty Properties 2.3.8, SiYuan Doc Tree 2.0.3, and optional Chinese Emoji Picker 1.0.0. If Iconic's version or internals differ, the adaptation skips instead of modifying unsupported fields. Rule editor and the Iconic icon management page are not adapted for note icons; edit icons from the file tree or note entry points.

## Development

Source of truth: https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/iconic-frontmatter

```sh
node --test plugins/iconic-frontmatter/main.test.cjs
pnpm validate
pnpm package -- iconic-frontmatter
pnpm deploy:vault -- iconic-frontmatter
pnpm market:publish -- iconic-frontmatter
```

## 中文说明

# Iconic · 笔记图标

在 Obsidian 桌面端配合 Iconic 1.1.11，使用 Markdown 笔记的 `icon` 属性。文件夹笔记关联由 Folder notes 1.x API 提供。仅匹配 Iconic 1.1.11。版本或必要接口不匹配时跳过适配。

## 点击标题 Emoji

在 Pretty Properties 2.3.8 中启用图标并使用 `icon` 属性。启用思源文档树 2.0.3 后，单击标题上方的 Emoji 或 Markdown 标签页的图标可打开经典「更换文档图标」面板，在常用和分类页选择，也可搜索「论文」或随机预览，按「保存」才写入。停用思源文档树即可恢复 Iconic 面板。文件树仍用 Iconic，点击结果会立即保存。

停用本插件并保留 Iconic 即可退出标题点击和笔记属性适配。保留原有笔记数据。与思源文档树共用时需要 2.0.3 或以上版本。测试命令为 `node --test plugins/iconic-frontmatter/main.test.cjs`。

## 文件树与笔记属性

Mac 主库启用 Iconic 的文件和文件夹默认图标，关闭精简文件夹图标和重复标题图标。点击文件树图标，或调用 Iconic 更改当前文件图标的命令；标签页中的 Markdown 笔记图标交给思源文档树的经典面板。图标和折叠箭头分开，文件夹笔记的图标点击优先转给 Iconic，文件夹名称仍由 Folder notes 处理。

- Markdown 和 Folder notes 关联的笔记共用 frontmatter 的标量 `icon`，例如 `🎓` 或 `lucide-star`。移除图标会删除该属性。批量选择同一文件夹和笔记时只改一次。没有安装时导入或批量改写。
- 文件夹关联来自 Folder notes 1.8.29 的 `api.getEnabledFolderNote`。未关联的普通文件夹、其他文件类型、颜色、规则和书签子路径仍由 Iconic 管理。根目录 `assets/` 和 `_思源原档/` 内的笔记不写属性。规则覆盖显示时可在 Iconic 中调整。
- 文件树兼容思源星期、日期、月份、中文缩写、数字键帽和 `[[assets/siyuan-icons/…]]`。这些值在 Iconic 选择器中可能用通用图标代替。打开、取消和仅改颜色保留原始值。图片和日历仍可从笔记属性编辑。
- 清空搜索框显示 22 个常用表情。笑脸开关打开时可用「论文」「法考」「笔记」「项目」「任务」「学习」和 `thesis`。普通中文关键词由 `cn-emoji` 1.0.0 的筛选器补充，最多显示 40 个结果。仅在 Iconic 原生结果中找到对应表情后才提交。
- 写入通过 `processFrontMatter` 复查文件身份、关联和原值。选图期间若笔记已被修改且图标值改变，重新打开再选。数组等非标量属性保持原样。Obsidian 的元数据缓存更新后，文件树与标签页会刷新。

## 接口与回退

桌面 Obsidian 1.15.1。按实例包装 Iconic 的文件、标签、书签读取方法，文件和书签单项及多项保存方法，以及文件管理器的 `refreshChildIcons`。只为已挂载的行补查元数据。Folder notes 的图标点击用 Iconic 实例的 `eventListeners`，标题点击优先调用思源文档树 `titleEmojiApi` v1 的 `open(event)`，Markdown 标签页图标调用 `iconEditorApi` v1 的 `open(file)`，缺失或未匹配时仍交给 Iconic；标题入口缺失时调用 `iconic:change-icon-current-file`。加载顺序和热重载通过工作区事件和插件管理器 `changed` 事件处理。卸载移除自己的节点和监听，恢复仍由自己包装的方法。升级 Iconic 前需复核这些内部接口。规则编辑器及未使用图标管理页没有做笔记属性编辑适配，请从文件树或笔记入口修改文档图标。

部署前运行 `node --test plugins/iconic-frontmatter/main.test.cjs` 和 `pnpm validate`，再运行 `node scripts/deploy-to-vault.mjs iconic-frontmatter`。恢复原文件树时先关闭本插件和 Iconic，再启用思源文档树。无需还原笔记或改动手机配置。

## Explorer performance in 1.1.0

The Iconic 1.1.11 explorer now builds items for mounted rows on each refresh and resolves children when a folder opens. The rule editor still receives the full native collection. Unexpected item shapes fall back to the regular tree refresh. Disable the plugin to restore Iconic or redeploy 1.0.2 to retain frontmatter support with the original refresh path.

## 1.1.0 文件树刷新

2026-12-19，Mac 主库仅在 Iconic 1.1.11 的文件管理器实例上适配单参数 `refreshIcons`、三参数 `refreshChildIcons` 和 `defineFileItem`。按已挂载行的路径取文件，文件夹用临时空子列表保留原生类型和配色，展开与延迟刷新时再解析实际子行。未修改真实目录、规则编辑器和全库枚举方法。方法签名或返回结构不符时退回原生枚举。77 行前后图标内容校验一致，9 次刷新中位数从 27.6 降到 2.1 ms。未实测其他系统及实体鼠标操作。重新部署 1.0.2 可保留笔记图标并撤销按需刷新。
