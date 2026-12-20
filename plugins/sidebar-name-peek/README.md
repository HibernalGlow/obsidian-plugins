# Sidebar Name Peek

Expand truncated file, folder, and Folder Git names in place on hover in Obsidian desktop. The original row keeps its layout and native interactions; a read-only overlay opens from the truncation point and does not take clicks or keyboard focus.

This repository is generated from the [obsidian-plugins monorepo](https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/sidebar-name-peek). Make changes in the monorepo; the market repository is a one-way mirror refreshed on each release.

## Install

- Community plugins (after acceptance): Settings → Community plugins → Browse → **Sidebar Name Peek**.
- Manual: copy `manifest.json`, `main.js`, and `styles.css` into `<vault>/.obsidian/plugins/sidebar-name-peek/`, then enable the plugin in Obsidian.

## Behavior

- Hover a truncated name for 125 ms to expand it. The overlay takes 130–200 ms depending on hidden length and retracts at twice the speed when the pointer leaves.
- Hovering another row, using a control, scrolling, using the keyboard, dragging, or changing focus clears the overlay immediately.
- The overlay shows text only. Icons, collapse arrows, drag handles, and menus stay with the original row. Pointing at a Quiet Tree drag handle restores the original row immediately.
- Since 1.0.1, plain file extension tags such as CANVAS and BASE travel with the revealed edge of the name. The start of the name stays fixed. Hidden tags stay hidden.
- Since 1.0.2, row-end action buttons such as the folder-note create button no longer push folder names into side placement. The name still expands from its original origin; moving the pointer onto the button clears the overlay and leaves the button usable.
- Interactive tags, extra badges, and Folder Git action buttons keep their space. In those rows the full name opens beside the row. If the window is too narrow, the preview moves above or below the row.
- Folder Git change rows show the file name and directory. Stash rows are ignored.
- Respects the system "Reduce motion" setting.

## Settings

The settings tab can disable the File explorer adapter and the Folder Git changes adapter independently. Settings labels are currently in Chinese. Disabling the whole plugin removes the overlay and all listeners without modifying notes, the original rows, the theme, or other plugin settings.

## Compatibility and fallback

No third-party code is imported. The native File explorer and Folder Git 1.3.4 use separate adapters; unsupported markup or a failing adapter is skipped without affecting the other views. Verified with Obsidian 1.15.1 on macOS desktop; mobile is not supported (`isDesktopOnly: true`). If an update changes a view's markup, disable that adapter in settings and check the view type, title, and action-area selectors.

Each adapter declares a stable `id`, display `title`, view `view`, and read-only `match(target)` that returns `{row, label, beside, tag?}` or `null`. The optional `tag` supplies the native extension text and styles. Each mounted view calls `mount({root, adapter})` and receives an idempotent cleanup function. Unknown targets are a no-op.

## Development

Source of truth: https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/sidebar-name-peek

```sh
node --test plugins/sidebar-name-peek/main.test.cjs
pnpm validate
pnpm package -- sidebar-name-peek
pnpm deploy:vault -- sidebar-name-peek
pnpm market:publish -- sidebar-name-peek
```

Publishing uses `.github/workflows/publish-market-plugin.yml` on a `<plugin-id>@v<version>` tag. The workflow mirrors the plugin files to the repository in `market.json` and creates a release whose assets are `manifest.json`, `main.js`, and `styles.css`. It requires a `MARKET_SYNC_TOKEN` secret with write access to the mirror repository.

## 中文说明

在桌面版 Obsidian 1.15.1 的文件列表中，鼠标停留 125 毫秒后，只有被截断的文件名或文件夹名才会展开。展开耗时随隐藏长度在 130 到 200 毫秒之间变化，移出视图时以两倍速度收回。快速切换行、操作按钮、滚动、键盘操作、拖动或切换焦点时立即清理。系统启用「减少动态效果」时直接显示和隐藏。

从 1.0.1 起，Canvas、Bases 等文件的原生扩展名标签随文件名末尾向右移动，展开和收回时文字起点固定。只读取与路径后缀匹配的纯文本标签，保留主题的字体、大小写和间距。主题隐藏的标签仍隐藏。

浮层不接管点击或键盘焦点。图标、折叠箭头、拖拽和菜单仍由原行处理。指向 Quiet Tree 拖拽手柄会立即还原原行。从 1.0.2 起，文件夹笔记创建按钮等行尾操作按钮不再把文件夹名称推到行右侧；名称仍从原位置展开，指针移到按钮上即清除浮层，按钮保持可点击。有交互式标签、额外徽标或 Folder Git 操作按钮时，完整名称在行右侧显示。窗口右侧空间不足时移到行下方或上方。Folder Git 变更列表显示文件名和目录，不处理储藏记录。

首次部署后在第三方插件列表启用。设置页可分别关闭「文件列表」或「Folder Git 变更列表」。停用整个插件会移除浮层和监听，不修改笔记、原行、主题及其他插件配置。原生文件列表和 Folder Git 1.3.4 使用各自的 DOM 结构，均无第三方代码依赖；升级后若结构改变，先单独关闭对应适配。
