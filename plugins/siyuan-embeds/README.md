# 思源动态嵌入

在 Markdown 中写一个 `sy-embed` 围栏，内容为下表中的一个模式。处理器只识别固定模式，不解释原 SQL。

| 模式 | 来源 | 操作 |
| --- | --- | --- |
| daily / project | 日记列表项两条或 Project 内容块一条 | 换两条 / 换一条 |
| timeline | 同名目录下带日期和时间的引用 | 刷新、继续查看 |
| refs / flash / food | 正文反链、单次引用、用餐记录与下文 | 刷新、继续查看 |

来源名可跳回原块，Cmd / Ctrl 点击另开标签。普通随机块可直接编辑。汇总结果和标注块按需点「编辑」，点「完成」恢复渲染。嵌套标注在编辑时使用 Markdown 源码，以免实时预览把相邻行合并进来。含脚本或围栏的片段跳过随机抽取，汇总中只读展示。静态预览保留图片，笔记嵌入转为链接。

## 依赖和回退

在 Mac 主库启用本插件、Block Link Plus 2.0.21 和其嵌入块编辑选项。无 ID 的列表项使用 `inlineEditEngine` 内部接口按行挂载，保留行范围检查，源笔记不补 ID。只为当前实例提供范围解析器。升级后先复测新版接口再调整版本检查。依赖不兼容时仍可预览和跳转。原文发生变化且无法核对位置时，请刷新结果。

停用 Block Link Plus 可关闭原地编辑。停用本插件前可将围栏改回 `dataviewjs`，内容为 `await dv.view("Archive/思源迁移/嵌入视图", {"mode": "daily"});`，按原模式替换 daily。保留外层引用符号及查询锚点。

## 验证

从仓库根目录执行 `node --test plugins/siyuan-embeds/main.test.cjs`、`pnpm validate` 和 `pnpm deploy:vault -- siyuan-embeds`。仅重载此插件。用带图标且无封面的日记实测，确保测试容器位于 `.mod-root` 内以覆盖主库的 `siyuan-compat` 规则。检查嵌入编辑器的 `.cm-sizer` 上边距为零，原笔记页头保持不变。
