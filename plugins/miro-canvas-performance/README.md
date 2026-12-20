# Miro Canvas · 性能优化

适用于 Obsidian 1.15.0 及以上版本和 Miro Canvas 0.3.5。已在 macOS 桌面版 Obsidian 1.15.1 验证，移动端尚未实测。

在第三方插件中同时启用 Miro Canvas 和本插件。通过命令面板的「查看优化状态」检查接入情况、批量绘制次数、回退次数和跳过的轮询次数。1.1.0 还会在对应优化接入时显示缩放状态，以及标签列表的实际读取和复用次数。计数在本插件重新加载后清零。没有打开画布时显示「等待画布」。

## 设置与恢复

五个选项默认开启，可以单独关闭。后两项只在相应桌面环境显示。

- **批量读取连线坐标**。画布有至少 8 条连线时，在本轮绘制前集中读取 SVG 坐标变换，减少读写交替引发的排版。跳过原生路由。若测量或安装临时方法失败，本轮使用原绘制流程。无论绘制成功与否都会清理本轮缓存。
- **降低隐藏画布刷新频率**。文档隐藏或画布标签被隐藏时，保留每 8 次定时轮询中的 1 次，间隔约 6 秒。后台状态更新可能延后。分屏可见、拖动、手动刷新均保留原行为。
- **让画布沿用库样式**。绕过 Miro 对 CSS 片段的隔离，减少全库选择器重写。以后新增的片段也会影响画布。出现布局或配色冲突时关闭此项，Miro 会重新使用自己的允许清单。
- **合并同一帧的标签读取**。在活动 Miro 白板上，Iconic 1.1.11 渲染多张 Markdown 卡片时会多次枚举全库标签。桌面端只保留第一次读取的名称和顺序，后续无参数调用仍按当前图标和颜色生成独立条目。作用范围包含同帧其他无参数调用。下一个动画帧、窗口可见性变化、索引变动或文件重命名时清空，切换文件、窗口或会话后不会沿用旧列表。切出 Canvas 或关闭选项会撤销接入。没有安装 Iconic、版本或方法不匹配、其他插件已经接管时保留原调用。
- **减少缩放时的样式重算**。仅支持桌面 Obsidian 1.15.1。只在当前 Miro 会话的画布根元素上添加 `mcp-limit-zoom-inheritance`。插件的 `styles.css` 将两种 Miro 工具栏、控制栏和非编辑 Markdown 卡片正文的 `--zoom-multiplier` 设为 1，卡片依然随画布变换缩放。外层节点、标签、连线和调整手柄继续读取实际倍率。自定义主题或嵌入组件若在这些区域依赖该变量，可单独关闭此项。

停用本插件即可撤销运行时改动。插件只保存自己的开关，不写入白板，也不修改 Miro 或 Iconic 的源码和配置。其他自动排版插件可能在白板打开后独立保存布局。

## 维护与验证

在仓库根目录运行以下命令。

```sh
node --test plugins/miro-canvas-performance/main.test.cjs
pnpm validate
pnpm package -- miro-canvas-performance
pnpm deploy:vault -- miro-canvas-performance
obsidian vault=Obsidian plugin:reload id=miro-canvas-performance
```

发布目录为 `dist/miro-canvas-performance/`。运行文件包括 `main.js`、`manifest.json` 和 `styles.css`。首次部署后需在 Obsidian 中启用插件。

本插件依赖 Miro 私有接口。遇到其他版本会暂停优化。适配新版前先核对以下行为，再更新 `main.js` 中的 `SUPPORTED` 和版本记录。

1. 确认 Miro 在挂载前赋值 `m1Session`，并且 `sourceRenderer.drawLines` 同步执行。核对连线路径的选取规则和 `getCTM()` 矩阵在单次绘制中是否仍可复用。
2. 确认 `pollRefresh` 仅用于周期性刷新，且 `canvasSnippets.getEntries` 返回空数组后调用 `refresh()` 能撤销旧的 CSS 隔离规则。
3. 在大白板上检查显示路径和点击区域、缩放、拖动、切换标签、分屏及关闭白板。分别测试两种插件加载顺序、停用恢复与重新启用。用相同的插件列表、缩放和同步状态比较主线程长任务，并核对白板文件。
4. 升级 Iconic 前检查实例的 `getTagItems(plain)` 无参结果是否仍可由每项的 `name` 和 `defineTagItem([name], undefined)` 完整生成。用同一张白板对照关闭和开启后所有标签条目、图标、顺序与对象独立性。另记预览文字齐全的耗时，避免把控件出现时间当作内容就绪时间。
5. 升级 Obsidian 或更换样式后，先复核 `--zoom-multiplier` 的使用位置和 `view.canvas.wrapperEl` 结构。固定视口对照开关前后的卡片尺寸、标签位置、显示路径和点击区域，再用相同缩放轨迹比较帧间隔。核对后再放宽 `canLimitZoom()` 的版本限制。
