# SiYuan References

Compact long reference paths and scope FakeLink virtual references to the current document's folder and optional include/exclude regular expressions.

This repository is generated from the [obsidian-plugins monorepo](https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/siyuan-references). Make changes in the monorepo; the market repository is a one-way mirror refreshed on each release.

## Features

- Collapses long wiki-link paths to their target display text in live preview and reading view; source mode and the active selection keep the original path.
- Adds a settings tab to choose the FakeLink scope (same folder, current project folder, or custom folder list), minimum word length, include/exclude regular expressions, and connection status.
- Filters new FakeLink virtual matches by the source document's folder and by regular expressions, while explicit links stay available. Invalid regular expressions are rejected before saving.
- Uses the mounted editor's FakeLink shared index when available and checks version and method signatures; if FakeLink is missing or incompatible, native behavior is preserved. The path display feature works without FakeLink.
- Does not write notes, scan the whole vault, or poll. Disabling restores full paths and FakeLink's own scope rules. No network requests. UI labels are currently Chinese.

## Compatibility

Obsidian 1.15.1 and FakeLink 1.24.39 for virtual-reference filtering (the path display works independently). Includes a separate `siyuan-references.css` snippet for underline and count styling in the monorepo; the plugin itself does not write settings for other plugins. Other vault-specific FakeLink exclusions remain in FakeLink's own settings.

## Development

Source of truth: https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/siyuan-references

```sh
node --test plugins/siyuan-references/main.test.cjs
pnpm validate
pnpm package -- siyuan-references
pnpm deploy:vault -- siyuan-references
pnpm market:publish -- siyuan-references
```

## 中文说明

# 思源引用 1.0.0

Mac 主库的本地插件，配合独立片段 `siyuan-references.css`。文档路径显示可独立使用。虚拟引用需要 FakeLink 1.24.39 和 Obsidian 1.15.1。

## 使用

在「设置 → 思源引用」选择范围、最短词长和正则，点「保存并应用」。默认只匹配同一目录内其他 Markdown 笔记的名称和别名，最短 2 个字符。项目模式使用 FakeLink 的 `scopeCustom` 目录数组，覆盖其子目录，未划分的文档保留同目录规则。关闭模式过滤虚拟引用，显式链接仍可用。

包含和排除正则每行一条。裸表达式按 `iu` 编译，也可用 `/表达式/imu` 形式。表达式匹配候选词，包含条件留空即不限，排除优先。默认 `/[0-9]+/` 会排除所有含数字的词，包括年份和带编号术语。若只想排除纯数字，改成 `/^[0-9]+$/`。使用简短表达式，避免嵌套量词。无效输入在保存前拦截。

主库 FakeLink 已另行设置为忽略当前编辑行、每个目标仅标一次、关闭小标题索引和虚拟引用悬停预览、排除附件和常用词。单篇可用标签 `#linker-ignore` 或属性 `fakelink-exclude-keywords`。插件不写 FakeLink 配置。

实时预览对可见区的无别名 Wiki 链接收起路径，选区进入后展开，源码模式显示原文。阅读视图只缩短与默认目标文字一致的普通链接，保留原生锚点、链接属性、别名和计数。代码、嵌入和复杂格式不改。CSS 片段单独控制正文下划线和 Strange New Worlds 计数的颜色、底色与圆角。

## 接口与回退

- CM6 通过语法树与编辑器装饰处理可见范围，Markdown 后处理器只改普通链接的单个显示文本节点。无笔记写入、全库扫描或轮询。
- FakeLink 适配从已挂载的编辑器或阅读子组件取得当前插件共享的索引实例。仅在版本、设置对象和接口签名匹配时包装 `getCurrentMatchNodes` 和可用的 `findFuzzyMatches`，按传入来源过滤每个新建匹配的文件集合。来源未知时不产生候选，已过滤目标的二次查询原样返回。没有打开 Markdown 或依赖尚未加载时等待工作区事件。适配失效时保留原插件行为，设置页可检查连接状态。
- 停用插件恢复完整路径及 FakeLink 自身的范围规则，已有视图可切换阅读模式刷新。停用同名片段回退样式。如需完全停止虚拟引用，可直接在 FakeLink 关闭虚拟链接。原样保留其他插件及其配置。

## 验证与部署

从插件仓库根目录执行以下命令，首次部署后在第三方插件中启用「思源引用」。

```sh
node --test plugins/siyuan-references/main.test.cjs
node scripts/validate-plugins.mjs siyuan-references
pnpm validate
pnpm package -- siyuan-references
pnpm deploy:vault -- siyuan-references
obsidian plugin:reload id=siyuan-references
```

2026-12-19 在 Mac 主库实测同目录命中、跨目录和数字排除、当前行隐藏、手写别名和标题及块锚点、切换源码与阅读视图、设置校验与重载。未实测冷启动、输入法组合态及移动端。Strange New Worlds 2.3.7 对含任务清单的阅读区段会跳过角标，片段只修饰已有计数。
