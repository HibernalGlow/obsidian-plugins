const { Plugin, getIcon } = require("obsidian");

// Editing Toolbar 4.1.16 and True Recall 2.12.1. Do not move either
// toolbar. Both plugins locate, measure and dismiss their own DOM nodes.
const FORMAT = '#editingToolbarModalBar[data-toolbar-style="following"]';
const RECALL = ".true-recall-selection-toolbar-container:not(.tr-ask-ai-popover)";
const ACTIONS = new Map([
  ["Open in flashcard editor", ["square-pen", "编辑闪卡"]],
  ["Quick add as basic flashcard", ["square-plus", "快速添加闪卡"]],
  ["Wrap selection with ==highlight==", ["paintbrush", "高亮选区"]],
  ["Wrap selection with ==highlight== and tag it #card", ["tag", "高亮并标记为 #card"]],
  ["Copy selection", ["copy", "复制选区"]],
  ["Copied!", ["check", "已复制"]],
  ["Create a new note from selection", ["file-plus-2", "用选区新建笔记"]],
  ["Append selection to an existing note", ["file-input", "追加到已有笔记"]],
  ["Ask AI about selection", ["sparkles", "向 AI 提问"]],
  ["Create image occlusion card", ["image", "制作图片遮挡卡"]],
  ["Add an AI key in settings, or try True Recall Pro free", ["layers", "生成闪卡（需配置 AI 密钥或 Pro）"]],
  ["Select a model in settings", ["layers", "生成闪卡（需选择模型）"]]
]);

function actionFor(title) {
  if (title?.startsWith("Generate: ")) return ["layers", "生成闪卡 · " + title.slice(10)];
  return ACTIONS.get(title);
}

function decorate(button, icons) {
  const previous = icons.get(button);
  if (previous && !button.hasAttribute("title") && previous.svg.parentElement === button) return;
  if (previous) {
    previous.undo();
    icons.delete(button);
  }
  const title = button.getAttribute("title");
  const action = actionFor(title);
  if (!action || button.hasAttribute("aria-label")) return;
  const svg = getIcon(action[0]);
  if (!svg) return;
  svg.classList.add("stf-icon");
  svg.setAttribute("aria-hidden", "true");
  button.appendChild(svg);
  button.setAttribute("aria-label", action[1]);
  button.removeAttribute("title");
  icons.set(button, { svg, undo() {
    svg.remove();
    if (button.getAttribute("aria-label") === action[1]) button.removeAttribute("aria-label");
    if (!button.hasAttribute("title")) button.setAttribute("title", title);
  } });
}

const PAD = 5, DIVIDER = 13, GAP = 8;
const clamp = (n, min, max) => Math.max(min, Math.min(n, max));

/** All coordinates are viewport CSS pixels. A selection spanning the pane
 * can leave no empty edge. In that case keep the moving end accessible. */
function layout(area, selection, format, recall) {
  const stacked = format.width + DIVIDER + recall.width + 2 * PAD > area.right - area.left;
  const width = 2 * PAD + (stacked ? Math.max(format.width, recall.width) : format.width + DIVIDER + recall.width);
  const height = 2 * PAD + (stacked ? format.height + DIVIDER + recall.height : Math.max(format.height, recall.height));
  const x = Math.round(clamp(selection.center - width / 2, area.left, area.right - width));
  const above = selection.top - GAP - height, below = selection.bottom + GAP;
  const y = Math.round(above >= area.top ? above : below + height <= area.bottom ? below :
    selection.backwards ? area.bottom - height : area.top);
  return {
    x, y, width, height, stacked,
    divider: PAD + (stacked ? format.height : format.width) + Math.floor(DIVIDER / 2),
    fx: stacked ? x + (width - format.width) / 2 : x + PAD,
    fy: stacked ? y + PAD : y + (height - format.height) / 2,
    rx: stacked ? x + (width - recall.width) / 2 : x + PAD + format.width + DIVIDER,
    ry: stacked ? y + PAD + format.height + DIVIDER : y + (height - recall.height) / 2,
  };
}

function selectionBounds(view, doc) {
  const ed = view?.editor, root = ed?.containerEl;
  if (view?.getViewType?.() !== "markdown" || view.getMode?.() !== "source" ||
      root?.ownerDocument !== doc || !ed.somethingSelected() || !root.isConnected) return null;
  const from = ed.getCursor("from"), to = ed.getCursor("to"), head = ed.getCursor("head");
  const a = ed.coordsAtPos(from), b = ed.coordsAtPos(to);
  if (!a || !b) return null;
  const { innerWidth, innerHeight } = doc.defaultView;
  const rect = root.getBoundingClientRect();
  const area = {
    left: Math.max(0, rect.left) + GAP, right: Math.min(innerWidth, rect.right) - GAP,
    top: Math.max(0, rect.top), bottom: Math.min(innerHeight, rect.bottom) - GAP
  };
  const tabs = root.closest(".workspace-tabs");
  for (const el of [tabs?.querySelector(":scope > .workspace-tab-header-container"), view.containerEl.querySelector(".view-header")]) {
    const bar = el?.getBoundingClientRect();
    if (bar?.height && bar.top <= area.top + 1) area.top = Math.max(area.top, bar.bottom);
  }
  area.top += GAP;
  if (area.right - area.left < 120 || area.bottom - area.top < 100 ||
      b.bottom < area.top - GAP || a.top > area.bottom) return null;
  return { area, selection: {
    top: a.top, bottom: b.bottom,
    center: Math.abs(a.top - b.top) < 3 ? (a.left + b.right) / 2 : a.left,
    backwards: head.line === from.line && head.ch === from.ch
  } };
}

function selectedText(view) {
  const ed = view?.editor;
  if (!ed) return "";
  try {
    if (typeof ed.getSelection === "function") return ed.getSelection();
    const cm = ed.cm, main = cm?.state?.selection?.main;
    if (main && typeof cm.state.sliceDoc === "function") return cm.state.sliceDoc(main.from, main.to);
  } catch {}
  return "";
}

/** Editing Toolbar 4.1.16 settings decide whether the following bar may be
 * shown before its mouseup debounce fires. Unknown plugin state falls back to
 * the original visibility check. */
function followingEligible(app, view, format) {
  if (!format || view?.getViewType?.() !== "markdown" || view.getMode?.() !== "source") return false;
  const plugin = app.plugins?.plugins?.["editing-toolbar"], settings = plugin?.settings;
  if (!settings) return format.style.visibility === "visible";
  if (settings.cMenuVisibility === false) return false;
  if (typeof plugin.isFollowingToolbarActive === "function") return plugin.isFollowingToolbarActive();
  return !!(settings.enableFollowingToolbar ||
    (!settings.enableTopToolbar && !settings.enableFixedToolbar && settings.positionStyle === "following"));
}

/** True Recall 2.12.1 schedules its selection bar on the next animation frame
 * for three or more non-whitespace characters. */
function recallExpected(app, view) {
  const plugins = app.plugins?.plugins;
  const plugin = plugins?.["true-recall"];
  if (plugins && !plugin) return false;
  if (plugin?.settings?.pluginStates?.["selection-toolbar"] === false) return false;
  if (view?.getViewType?.() !== "markdown" || view.getMode?.() !== "source") return false;
  const ed = view.editor;
  if (!ed?.somethingSelected?.()) return false;
  const cm = ed.cm;
  if (cm && cm.hasFocus === false) return false;
  try {
    if (cm?.dom?.closest?.(".true-recall-review-card-container, .ep-card-browser, .true-recall-selection-toolbar-container, .tr-quick-editor-view, .tr-modal-quick-editor, .tr-popout-view")) return false;
  } catch {}
  return selectedText(view).trim().length >= 3;
}

function setPx(node, property, value) {
  const str = value + "px";
  if (node.style.getPropertyValue(property) !== str) node.style.setProperty(property, str);
}

function release(node, name) {
  node.classList.remove(name);
  for (const key of ["--stf-x", "--stf-y", "--stf-limit"]) node.style.removeProperty(key);
}

function mountPair(doc, format, recall) {
  const icons = new Map(), panel = doc.createElement("div");
  panel.className = "stf-surface";
  panel.setAttribute("aria-hidden", "true");
  return {
    format, recall,
    render({ area, selection }) {
      const actions = recall.querySelectorAll(".true-recall-st-btn");
      for (const [el, icon] of icons) {
        if (!recall.contains(el)) {
          icon.undo();
          icons.delete(el);
        }
      }
      for (const el of actions) decorate(el, icons);
      format.classList.add("stf-format");
      recall.classList.add("stf-recall");
      for (const el of [format, recall]) setPx(el, "--stf-limit", Math.floor(area.right - area.left - 2 * PAD));
      const f = format.getBoundingClientRect(), r = recall.getBoundingClientRect();
      if (!f.width || !r.width) return false;
      const box = layout(area, selection, f, r);
      panel.classList.toggle("stf-stacked", box.stacked);
      setPx(panel, "left", box.x);
      setPx(panel, "top", box.y);
      setPx(panel, "width", box.width);
      setPx(panel, "height", box.height);
      setPx(panel, "--stf-divider", box.divider);
      for (const [el, x, y] of [[format, box.fx, box.fy], [recall, box.rx, box.ry]]) {
        setPx(el, "--stf-x", x);
        setPx(el, "--stf-y", y);
      }
      if (!panel.isConnected) doc.body.appendChild(panel);
      return true;
    },
    dispose() {
      panel.remove();
      for (const icon of icons.values()) icon.undo();
      icons.clear();
      release(format, "stf-format");
      release(recall, "stf-recall");
    }
  };
}

// True Recall appends directly to body. Observe only that child list, the
// workspace mounting point and, while a selection exists, the two plugin nodes.
// Fusion is kept active across both plugins' different reveal schedules so
// neither native surface is painted before the shared panel.
function mountWindow(app, doc) {
  const win = doc.defaultView, listeners = new win.AbortController();
  let pair = null, watchedRecall = null, watchedFormat = null, observedRoot = null;
  let frame = 0, stopped = false, warned = false;
  let pendingFormat = null, pendingTimer = 0, pendingMode = null, pendingPos = "";
  let suppressedFormat = null, dragging = false;
  let sawFormatVisible = false, lastVisibility = null;

  const formatPos = node => `${node?.style?.left ?? ""}|${node?.style?.top ?? ""}`;

  function reset() {
    const old = pair;
    pair = null;
    old?.dispose();
  }
  function clearPending() {
    if (pendingTimer) {
      if (typeof win.clearTimeout === "function") win.clearTimeout(pendingTimer);
      pendingTimer = 0;
    }
    if (pendingFormat) {
      pendingFormat.classList.remove("stf-pending");
      pendingFormat = null;
    }
    pendingMode = null;
    pendingPos = "";
  }
  function holdFormat(format, mode, ms) {
    if (pendingFormat === format && pendingMode === mode && (ms === 0 ? !pendingTimer : !!pendingTimer)) return;
    clearPending();
    pendingFormat = format;
    pendingMode = mode;
    pendingPos = formatPos(format);
    format.classList.add("stf-pending");
    if (ms > 0) {
      pendingTimer = win.setTimeout(() => {
        pendingTimer = 0;
        if (stopped || pendingFormat !== format) return;
        format.classList.remove("stf-pending");
        pendingFormat = null;
        pendingMode = null;
        pendingPos = "";
        if (mode === "wait") suppressedFormat = format;
      }, ms);
    }
  }
  function schedule() {
    if (!frame && !stopped) frame = win.requestAnimationFrame(run);
  }

  const mounts = new win.MutationObserver(records => {
    if (stopped) return;
    let urgent = false;
    for (const record of records) {
      if (record.type !== "childList") continue;
      for (const node of [...record.addedNodes, ...record.removedNodes]) {
        if (node?.nodeType !== 1) continue;
        if (record.target === doc.body && node.matches?.(RECALL)) urgent = true;
        if (observedRoot && record.target === observedRoot && node.matches?.(FORMAT)) urgent = true;
      }
    }
    if (urgent) run(); else schedule();
  });
  const shape = new win.MutationObserver(records => {
    if (stopped) return;
    let urgent = false;
    if (watchedFormat) {
      const visible = watchedFormat.style.visibility;
      if (records.some(record => record.type === "attributes" && record.target === watchedFormat &&
          record.attributeName === "style") &&
          (visible !== lastVisibility ||
            (pendingFormat === watchedFormat && pendingMode === "stale" && formatPos(watchedFormat) !== pendingPos))) {
        urgent = true;
      }
    }
    if (!pair) {
      for (const record of records) {
        if (record.type !== "childList") continue;
        if (record.target === watchedFormat || record.target === watchedRecall ||
            watchedRecall?.contains?.(record.target)) {
          urgent = true;
          break;
        }
      }
    }
    if (urgent) run(); else schedule();
  });
  const resize = new win.ResizeObserver(schedule);

  function observeRoots() {
    if (!observedRoot) mounts.observe(doc.body, { childList: true });
    const root = doc.querySelector(".workspace-split.mod-root") || doc.querySelector(".workspace");
    if (root === observedRoot) return;
    mounts.disconnect();
    mounts.observe(doc.body, { childList: true });
    observedRoot = root;
    if (root) mounts.observe(root, { childList: true });
  }
  function watch(recall, format) {
    if (watchedRecall === recall && watchedFormat === format) return;
    const recallChanged = watchedRecall !== recall, formatChanged = watchedFormat !== format;
    shape.disconnect();
    resize.disconnect();
    reset();
    if (recallChanged) {
      clearPending();
      suppressedFormat = null;
    }
    if (recallChanged || formatChanged) {
      sawFormatVisible = !dragging && format?.style.visibility === "visible";
      lastVisibility = format?.style.visibility ?? null;
    }
    watchedRecall = recall;
    watchedFormat = format;
    if (format) {
      shape.observe(format, { attributes: true, attributeFilter: ["style", "data-toolbar-style"], childList: true });
      resize.observe(format);
    }
    if (recall) {
      shape.observe(recall, { childList: true, subtree: true, attributes: true, attributeFilter: ["title"] });
      resize.observe(recall);
    }
  }
  function run() {
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0;
    if (stopped) return;
    try {
      observeRoots();
      const recall = doc.body.querySelector(":scope > " + RECALL);
      const format = doc.querySelector(FORMAT);
      const formatVisibility = format?.style.visibility ?? null;
      const hadPair = !!pair;
      watch(recall, format);
      if (watchedFormat === format) lastVisibility = formatVisibility;
      if (format && formatVisibility === "visible" && !dragging) sawFormatVisible = true;
      if (dragging && formatVisibility !== "visible") sawFormatVisible = false;
      const view = app.workspace.activeLeaf?.view;
      const bounds = selectionBounds(view, doc);
      if (recall) {
        if (pendingFormat || suppressedFormat) {
          clearPending();
          suppressedFormat = null;
        }
        const usable = format && format.querySelector(":scope > button") &&
          followingEligible(app, view, format) &&
          (formatVisibility === "visible" || !sawFormatVisible);
        if (!bounds || !usable) return reset();
        pair ??= mountPair(doc, format, recall);
        if (!pair.render(bounds)) reset();
        return;
      }
      reset();
      if (!format) {
        clearPending();
        suppressedFormat = null;
        return;
      }
      if (formatVisibility !== "visible") {
        if (suppressedFormat === format) suppressedFormat = null;
        clearPending();
        return;
      }
      if (dragging && followingEligible(app, view, format)) {
        holdFormat(format, "stale", 0);
        return;
      }
      if (pendingFormat === format && pendingMode === "stale") {
        if (formatPos(format) !== pendingPos && !recallExpected(app, view)) {
          clearPending();
          return;
        }
        if (!pendingTimer) holdFormat(format, "stale", 140);
        return;
      }
      if (hadPair && followingEligible(app, view, format)) {
        holdFormat(format, "stale", 140);
        return;
      }
      if (!bounds || !format.querySelector(":scope > button") ||
          !followingEligible(app, view, format) || !recallExpected(app, view)) {
        clearPending();
        return;
      }
      if (suppressedFormat === format || pendingFormat === format) return;
      if (suppressedFormat) suppressedFormat = null;
      holdFormat(format, "wait", 120);
    } catch {
      reset();
      clearPending();
      if (!warned) console.warn("[selection-toolbar-fusion] Selection layout unavailable, using native toolbars.");
      warned = true;
    }
  }
  function dispose() {
    if (stopped) return;
    stopped = true;
    dragging = false;
    listeners.abort();
    mounts.disconnect();
    shape.disconnect();
    resize.disconnect();
    if (frame) win.cancelAnimationFrame(frame);
    clearPending();
    suppressedFormat = null;
    reset();
  }
  try {
    observeRoots();
    const update = () => { if (!stopped) schedule(); };
    const onSelectionChange = () => {
      if (stopped) return;
      if (!pair && watchedFormat?.style.visibility === "visible") run();
      else schedule();
    };
    const onMouseDown = event => {
      if (stopped || event?.button !== 0) return;
      const target = event.target;
      if (watchedFormat?.contains?.(target) || watchedRecall?.contains?.(target)) return;
      if (!target?.closest?.(".cm-editor")) return;
      dragging = true;
      if (!pair && watchedFormat?.style.visibility === "visible") run();
    };
    const onMouseUp = () => {
      if (!dragging) return;
      dragging = false;
      if (!stopped) run();
    };
    const onBlur = () => {
      dragging = false;
      update();
    };
    doc.addEventListener("selectionchange", onSelectionChange, { signal: listeners.signal });
    doc.addEventListener("mousedown", onMouseDown, { signal: listeners.signal });
    win.addEventListener("mouseup", onMouseUp, { signal: listeners.signal });
    win.addEventListener("resize", update, { signal: listeners.signal });
    doc.addEventListener("scroll", update, { capture: true, passive: true, signal: listeners.signal });
    doc.addEventListener("focusin", update, { signal: listeners.signal });
    win.addEventListener("blur", onBlur, { signal: listeners.signal });
    run();
    return { dispose, update };
  } catch (error) {
    dispose();
    throw error;
  }
}

module.exports = class SelectionToolbarFusion extends Plugin {
  onload() {
    const workspace = this.app.workspace, windows = new Map();
    let stopped = false;
    const attach = doc => {
      if (stopped || !doc?.body || windows.has(doc)) return;
      try { windows.set(doc, mountWindow(this.app, doc)); }
      catch { console.warn("[selection-toolbar-fusion] Could not attach window."); }
    };
    this.register(() => {
      stopped = true;
      for (const adapter of windows.values()) adapter.dispose();
      windows.clear();
    });
    this.registerEvent(workspace.on("window-open", (_, win) => attach(win.document)));
    this.registerEvent(workspace.on("window-close", (_, win) => {
      windows.get(win.document)?.dispose();
      windows.delete(win.document);
    }));
    for (const event of ["layout-change", "active-leaf-change", "css-change"]) {
      this.registerEvent(workspace.on(event, () => {
        for (const adapter of windows.values()) adapter.update();
      }));
    }
    workspace.onLayoutReady(() => {
      attach(workspace.containerEl.ownerDocument);
      workspace.iterateAllLeaves(leaf => attach(leaf.view?.containerEl?.ownerDocument));
    });
  }
};
