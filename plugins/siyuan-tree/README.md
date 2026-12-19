# 思源文档树

本地 Obsidian 插件，配合 Quiet Tree 0.6.0 使用。前者负责图标和合并显示，后者负责拖动排序。两个插件均可单独停用。关闭思源文档树后，父笔记与同名文件夹会重新分开显示。

## 初次导入

在迁移仓库根目录运行以下命令。输出目录必须尚未创建。server 目录内的 server-*.json 每个文件都将父文档或笔记本 ID 映射到有序的直接子文档 ID 数组。没有服务器返回值时按本地自定义排序记录和 ID 回退，其他排序方式需要提供实际顺序。

```sh
PYTHONPATH=src python3 -m siyuan_to_obsidian.tree \
  --data ../SiYuan/data --vault ../Obsidian \
  --server reports/full-dec19/egolite --out reports/new-tree
```

先备份原有配置。首次安装时，将本目录的 main.js、manifest.json、styles.css 复制到库的 .obsidian/plugins/siyuan-tree/，将生成的 siyuan-tree.json 复制为同目录的 data.json。Quiet Tree 使用官方发布包，首次导入使用 quiet-tree.json 作为该插件的 data.json。已有手动排序时请在 Quiet Tree 里预览 order-backup.json 并按需恢复，直接替换配置会丢失后来调整的顺序。

## 操作和限制

- 在文件列表中按住右侧六点手柄（鼠标 200 毫秒，触屏 500 毫秒），拖到同级两行之间，看到插入线后松开。已有 Quiet Tree 配置可在设置中选择手柄模式。搜索时暂停排序，assets 和 _思源原档 内不排序。跨文件夹拖动会移动真实文件。父笔记和文件夹在磁盘上仍是两项，跨目录移动或改名时请先关闭合并显示并分别处理。
- 点击左侧图标，选择或粘贴一个 Emoji 并保存。文档和合并的父笔记写入 icon 属性，与 Pretty Properties 共用。普通文件夹和笔记本的选择保存在本插件 data.json，恢复默认会移除文件夹自定义项。没有图标的文档、目录和父笔记分别显示 📄、📁 和 📑。默认图标只用于显示。原档目录内不提供图标编辑。
- 点击同名文件夹文字打开父笔记，点击箭头展开。搜索时显示实际文件。笔记必须有 siyuan_id 才会合并，图标取自 icon。日期图标展示记录的日号。
- 合并依赖 Obsidian 文件列表的内部筛选接口。若升级后出现异常，可以停用本插件，已有的文件和属性不会改变。

## Emoji 选择器

启用社区插件 Chinese Emoji Picker（`cn-emoji` 1.0.0）后，点击文件树里的图标，即可在原弹窗中按分类浏览或用中文、英文搜索。常用页会优先展示本次会话里保存过的图标。图标弹窗额外支持「论文」「法考」「学习」「笔记」「项目」「任务」和 `thesis`。

点击搜索框右侧的「随机」预览一个 Emoji。在常用页从全部表情里抽取，切换分类或搜索后只从当前结果里抽取。有多个候选时，再点一次会换一个。停用中文选择器时，随机范围为内置的 30 个常用图标。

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
