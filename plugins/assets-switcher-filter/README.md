# 快速切换隐藏 assets

仅用于桌面版 Obsidian。启用后，快速切换结果会忽略根目录 `assets/` 中的文件及指向该目录的未创建链接。保留子目录中的同名文件夹、附件书签原有规则、其他附件和正文链接补全。插件没有配置项，不写入笔记或索引。

1.1.0 在 Obsidian 1.15.1 对输入了搜索词的请求提前过滤。只在核心 switcher 的 `QuickSwitcherModal` 继承单参数 `getSuggestions` 时使用当前调用独享的候选来源。每次从 Vault 获取最新文件，进入原生评分前排除根目录附件，仍对返回的文件和未创建链接执行原有过滤。空查询沿用最近文件逻辑。其他版本、已有实例类覆盖或提前过滤异常时仅做结果过滤。升级需复测候选顺序、别名、未创建链接、最近文件及普通链接补全。

在插件仓库执行 `node --test plugins/assets-switcher-filter/main.test.cjs`、`pnpm validate`、`node scripts/deploy-to-vault.mjs assets-switcher-filter`，然后在 Obsidian 中启用或重载该插件。停用恢复核心候选。要保留隐藏功能并撤销提前过滤，可重新部署 1.0.0。

2026-12-19，Mac 主库 36 组配对查询的候选计算中位数为 12.30 → 9.05 ms，结果、分数与排序一致。未验证其他系统。
