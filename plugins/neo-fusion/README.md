# Neo Fusion

Neo Fusion combines three focused workspace refinements for Obsidian:

- A compact layout for existing property cards when a note pane is short.
- A multi-column layout and arrow-key grid navigation for the core slash menu.
- A desktop left-ribbon layout that keeps the vault switcher and settings at the bottom.

This repository is generated from the [obsidian-plugins monorepo](https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/neo-fusion). Make changes in the monorepo; the market repository is a one-way mirror refreshed on each release.

## Features

### Responsive property cards

On mobile and desktop, Neo Fusion checks each pane's remaining height. When expanding properties would leave less than about one quarter of the screen for the note (minimum 160, maximum 260 CSS pixels), it groups short fields side by side and places created/updated dates below. The original icons, editable values, links and colored pills stay in place. Use “展开全部” to see title, cover and other presentation fields or add a property. Use “精简显示” to return. When there is enough space, the native layout returns automatically. Manually saved native collapsed state, source mode, and sidebar properties are left alone.

### Slash menu navigation

Adds the `.neo-slash` multi-column layout marker to the core slash-command menu and supports arrow-key navigation across the grid. Styling is included in `styles.css`.

### Left ribbon vault controls

On desktop, moves the native vault switcher and settings controls to the bottom of the left ribbon. The vault button shows the first character of the vault name and still opens the native menu. When the ribbon is short, the upper icons scroll independently.

## Compatibility and fallback

Verified on Obsidian 1.15.1 (desktop and mobile layout logic; mobile was not device-tested). The compact layout uses internal Markdown view `metadataEditor` nodes and the slash-menu integration reads the core `slash-command` suggest instance; if those interfaces are missing, Neo Fusion skips that feature and preserves native behavior. Disabling the plugin restores native property display, slash menu styling, and ribbon layout. It makes no network requests and has no third-party runtime dependencies. UI labels are currently Chinese.

## Development

Source of truth: https://github.com/HibernalGlow/obsidian-plugins/tree/main/plugins/neo-fusion

```sh
node --test plugins/neo-fusion/main.test.cjs
pnpm validate
pnpm package -- neo-fusion
pnpm deploy:vault -- neo-fusion
pnpm market:publish -- neo-fusion
```

Publishing uses `.github/workflows/publish-market-plugin.yml` on a `<plugin-id>@v<version>` tag. The workflow mirrors the plugin files to the repository in `market.json` and creates a release whose assets are `manifest.json`, `main.js`, and `styles.css`.

## 中文说明

移动端和桌面端按每个窗格的剩余高度切换笔记属性。展开后若留不出约四分之一屏正文（最少 160、最多 260 CSS 像素），就把短属性并排、创建和更新时间置于下方。沿用原有属性卡片、图标、彩色标签和编辑控件。点「展开全部」可查看标题、封面等字段及添加属性，点「精简显示」返回紧凑布局。空间充足时恢复原生布局。手动保存的原生折叠、源码模式和侧栏属性不受影响。

为核心斜杠菜单（`slash-command`）提供多列布局 CSS 标记（`.neo-slash`）与方向键网格导航支持。桌面端将原生仓库切换和设置按钮固定在左侧工具栏底部；仓库按钮仅显示名称的首字符，点击仍打开原生菜单；工具栏空间不足时上方图标可独立滚动。

在 Obsidian 1.15.1 上验证。紧凑布局依赖 Markdown 视图内部的 `metadataEditor` 和属性行节点，缺少所需接口时保留原生显示。停用插件可恢复原生属性显示、斜杠菜单与工具栏布局，不修改笔记或第三方插件配置。
