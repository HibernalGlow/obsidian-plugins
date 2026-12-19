# Miro Canvas · 性能优化

适用于 Obsidian 1.15.0 及以上版本和 Miro Canvas 0.3.5。已在 macOS 桌面版 Obsidian 1.15.1 验证，移动端尚未实测。

在第三方插件中同时启用 Miro Canvas 和本插件。通过命令面板的「查看优化状态」检查接入情况、批量绘制次数、回退次数和跳过的轮询次数。计数在本插件重新加载后清零。没有打开画布时显示「等待画布」。

## 设置与恢复

三个选项默认开启，可以单独关闭。

- **批量读取连线坐标**。画布有至少 8 条连线时，在本轮绘制前集中读取 SVG 坐标变换，减少读写交替引发的排版。跳过原生路由。若测量或安装临时方法失败，本轮使用原绘制流程。无论绘制成功与否都会清理本轮缓存。
- **降低隐藏画布刷新频率**。文档隐藏或画布标签被隐藏时，保留每 8 次定时轮询中的 1 次，间隔约 6 秒。后台状态更新可能延后。分屏可见、拖动、手动刷新均保留原行为。
- **让画布沿用库样式**。绕过 Miro 对 CSS 片段的隔离，减少全库选择器重写。以后新增的片段也会影响画布。出现布局或配色冲突时关闭此项，Miro 会重新使用自己的允许清单。

停用本插件即可撤销运行时改动。插件只保存自己的开关，不写入白板、Miro 源码或 Miro 配置。无需恢复旧文件。

## 维护与验证

在仓库根目录运行以下命令。

```sh
node --test plugins/miro-canvas-performance/main.test.cjs
pnpm validate
pnpm package -- miro-canvas-performance
pnpm deploy:vault -- miro-canvas-performance
obsidian plugin:reload id=miro-canvas-performance
```

发布目录为 `dist/miro-canvas-performance/`。首次部署后需在 Obsidian 中启用插件。

本插件依赖 Miro 私有接口。遇到其他版本会暂停优化。适配新版前先核对以下行为，再更新 `main.js` 中的 `SUPPORTED` 和版本记录。

1. 确认 Miro 在挂载前赋值 `m1Session`，并且 `sourceRenderer.drawLines` 同步执行。核对连线路径的选取规则和 `getCTM()` 矩阵在单次绘制中是否仍可复用。
2. 确认 `pollRefresh` 仅用于周期性刷新，且 `canvasSnippets.getEntries` 返回空数组后调用 `refresh()` 能撤销旧的 CSS 隔离规则。
3. 在大白板上检查显示路径和点击区域、缩放、拖动、切换标签、分屏及关闭白板。分别测试两种插件加载顺序、停用恢复与重新启用。用相同的插件列表、缩放和同步状态比较主线程长任务，并核对白板文件。
