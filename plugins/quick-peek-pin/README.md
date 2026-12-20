# Quick Peek · 侧栏固定按钮

桌面端 Obsidian 1.15.1 和 Quick Peek Sidebar 1.0.5。开启 Quick Peek 的 Overlay Mode 及需要悬浮的侧栏。通过命令面板（`Cmd+P`）或左侧功能区（Ribbon）两个独立图标固定/取消固定左右侧栏，不再向侧栏顶部标签栏注入图钉按钮。固定后使用工作区的原生占位、调宽和折叠逻辑，取消固定恢复悬浮。左右状态独立，保存在本库本机的 `quick-peek-pin:state`。保留 Quick Peek 的双击开关。

## 入口与交互

- **命令面板（`Cmd+P`）**：
  - `固定/取消固定左侧栏`（`quick-peek-pin:toggle-left-pin`）
  - `固定/取消固定右侧栏`（`quick-peek-pin:toggle-right-pin`）
  - `固定/取消固定双侧栏`（`quick-peek-pin:toggle-both-pins`）
- **左侧功能区（Ribbon）**：
  - 左侧栏固定按钮使用 `panel-left` 图标，右侧栏固定按钮使用 `panel-right` 图标；固定时以主题强调色高亮，标题保持稳定以兼容 Ribbon Organizer 分组排序。
  - 若目标侧栏当前处于折叠状态，执行固定时会自动展开。

## 悬停与兼容性

- 1.2.1 让左右侧栏各自按 Quick Peek 的 `sidebarDelay` 收起。从左侧功能区、右侧触发区直接移回正文或移出窗口也会计时。回到侧栏或重新固定会取消收起。使用命令在栏外取消固定会开始计时。
- 菜单、重命名、侧栏输入期间保留浮层。若离开后已等满设定时间，关闭菜单或结束编辑时会重新检查悬停和固定状态，无需再移动鼠标。后台窗口可能漏发输入框失焦事件，此时 600 ms 后复查一次，之后在窗口重新获得焦点时检查。
- 当侧栏保持展开时，先看左侧功能区对应图标是否高亮。高亮表示已固定，单击可取消固定。看到「更改图标……」等右键菜单时可按 Esc 关闭菜单。原生收起按钮仍可手动折叠。
- 1.2.0 移除侧栏顶部图钉按钮，改为命令面板 + 左侧 Ribbon 独立左右图标入口，彻底避开悬浮展开动画对顶栏按钮的裁切与命中干扰；移除 `dock.animate` 补丁，保持宿主动画原生行为。
- 1.1.1 在侧栏内部跟踪进入、离开，自动收起前检查侧栏、左 Ribbon 或当前右触发区的悬停状态。布局刷新清空 Quick Peek 内部标记时仍能识别悬停。提前到达的收起请求只等到最近一次离开后的配置时限，期间移回即取消。编辑和菜单沿用 Quick Peek 的判定。
- 仅在 Quick Peek 1.0.5 提供兼容的无参 `collapseLeft`、`collapseRight` 时按侧包装实例方法。缺少依赖或该侧未启用时隐藏对应 Ribbon 图标并禁用命令，接口不兼容时跳过收起保护。节点更换或插件卸载时清除监听、计时器、Ribbon 图标和自己仍拥有的包装。

## 测试、部署与回退

在插件仓库根目录执行以下命令。

```sh
node --test plugins/quick-peek-pin/main.test.cjs
pnpm validate
pnpm deploy:vault -- quick-peek-pin
obsidian vault=Obsidian plugin:reload id=quick-peek-pin
```

停用本插件即可移除命令、Ribbon 图标和悬停保护。若需恢复 1.1.0，可从插件仓库提交 7dee96b 在独立临时工作树中部署同一插件并重载。无需更改 Quick Peek 配置。
