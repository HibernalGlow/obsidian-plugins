const { Plugin, PluginSettingTab, Setting, Notice, Platform, apiVersion } = require("obsidian");

const SUPPORTED = "0.3.5";
const ICONIC = "1.1.11";
const ZOOM_CLASS = "mcp-limit-zoom-inheritance";
const DEFAULTS = { lines: true, shareStyles: true, background: true, tags: true, zoom: true };
const noop = () => {};

// Shadow an instance method only. Never replace a DOM or plugin prototype.
// Leave a later wrapper installed by another plugin untouched.
function replaceMethod(obj, key, method) {
  const previous = Object.getOwnPropertyDescriptor(obj, key);
  Object.defineProperty(obj, key, { configurable: true, writable: true, value: method });
  return () => {
    if (Object.getOwnPropertyDescriptor(obj, key)?.value !== method) return;
    if (previous) Object.defineProperty(obj, key, previous);
    else delete obj[key];
  };
}

function measurePaths(scene) {
  const matrices = new Map();
  const read = el => {
    if (el?.isConnected && typeof el.getCTM === "function" && !matrices.has(el)) {
      const matrix = el.getCTM();
      if (matrix) matrices.set(el, matrix);
    }
  };
  const measure = path => {
    read(path);
    read(path?.ownerSVGElement);
  };
  for (const [id, item] of scene.descriptors) {
    if (item.kind !== "connector" || scene.nativeRoutes.has(id) || !scene.geometry.edges?.[id]) continue;
    const edge = scene.edges.get(id);
    if (!edge) continue;
    const group = edge.lineGroupEl ?? edge.edgeEl ?? edge.el;
    for (const path of group?.querySelectorAll?.("path") ?? []) {
      if (!path.closest("defs, marker")) measure(path);
    }
    measure(edge.pathEl ?? edge.lineEl);
  }
  return matrices;
}

function batchLines(renderer, stats) {
  const draw = renderer.drawLines;
  function drawLines(scene, ...args) {
    const render = () => draw.call(this, scene, ...args);
    if (!(scene?.edges?.size >= 8)) return render();
    const restore = [];
    try {
      // Miro 0.3.5 calls getCTM on each path and owner SVG between writes.
      // Its inverse() and multiply() leave the measured matrices unmodified.
      try {
        const matrices = measurePaths(scene);
        for (const [el, matrix] of matrices) {
          restore.push(replaceMethod(el, "getCTM", () => matrix));
        }
        if (matrices.size) stats.batches++;
      } catch (error) {
        // Unknown scene shape or non-extensible DOM. Fall back before drawing.
        while (restore.length) restore.pop()();
        stats.fallbacks++;
        if (stats.fallbacks === 1) console.warn("Miro Canvas 连线优化已回退", error);
      }
      return render();
    } finally {
      // A failed draw must never leave stale transforms on a live board.
      while (restore.length) restore.pop()();
    }
  }
  return replaceMethod(renderer, "drawLines", drawLines);
}

function reduceHiddenPolling(session, stats) {
  const poll = session.pollRefresh;
  let skipped = 0;
  return replaceMethod(session, "pollRefresh", function (...args) {
    const root = this.root;
    // Inspect inline state only. Measuring visibility can itself force layout.
    const hidden = root?.ownerDocument?.hidden ||
      root?.closest?.(".workspace-leaf")?.style?.display === "none";
    if (hidden && !this.pointerHeld && this.selectionMovePreview === undefined && skipped < 7) {
      skipped++;
      stats.skipped++;
      return;
    }
    skipped = 0;
    return poll.apply(this, args);
  });
}

// The host's zoom variable and the locations of the native labels and
// resizers are private CSS contracts. Opt out on other versions.
function canLimitZoom() {
  return Platform?.isDesktopApp && apiVersion === "1.15.1";
}

function watchSession(miro, stats, settings) {
  // Miro creates the renderer in the session constructor, then immediately
  // calls mount(). A file-open listener would miss the first draw.
  const original = Object.getOwnPropertyDescriptor(miro, "m1Session");
  if (!original?.configurable || !original.writable) throw new Error("无法监听画布会话");
  let session = original.value;
  let releaseLines = noop, releasePolling = noop, zoomRoot;
  function release() {
    if (zoomRoot) zoomRoot.classList.remove(ZOOM_CLASS);
    zoomRoot = undefined;
    releaseLines();
    releasePolling();
    releaseLines = releasePolling = noop;
    stats.attached = stats.polling = stats.zoom = false;
  }
  function set(next) {
    release();
    session = next;
    try {
      const root = next?.root;
      if (settings.zoom && canLimitZoom() && root?.classList && next.view?.canvas?.wrapperEl === root) {
        root.classList.add(ZOOM_CLASS);
        zoomRoot = root;
        stats.zoom = true;
      }
    } catch (error) {
      console.warn("Miro Canvas 缩放优化不可用", error);
    }
    try {
      if (settings.background && typeof next?.pollRefresh === "function") {
        releasePolling = reduceHiddenPolling(next, stats);
        stats.polling = true;
      }
    } catch (error) {
      console.warn("Miro Canvas 无法降低后台刷新频率", error);
    }
    try {
      const renderer = next?.sourceRenderer;
      if (settings.lines && typeof renderer?.drawLines === "function") {
        releaseLines = batchLines(renderer, stats);
        stats.attached = true;
      }
    } catch (error) {
      console.warn("Miro Canvas 无法优化当前画布", error);
    }
  }
  Object.defineProperty(miro, "m1Session", {
    configurable: true, enumerable: original.enumerable, get: () => session, set,
  });
  set(session);
  return () => {
    release();
    if (Object.getOwnPropertyDescriptor(miro, "m1Session")?.set === set) {
      Object.defineProperty(miro, "m1Session", { ...original, value: session });
    }
  };
}

function shareStyles(snippets) {
  // An empty isolation list leaves enabled vault CSS in force. Keep Miro's
  // own allowed set and its persisted preferences intact, even on CSS changes.
  const restore = replaceMethod(snippets, "getEntries", () => []);
  try {
    snippets.refresh();
  } catch (error) {
    restore();
    throw error;
  }
  return () => {
    restore();
    if (!snippets.disposed) {
      try { snippets.refresh(); }
      catch (error) { console.warn("Miro Canvas 恢复样式时刷新失败", error); }
    }
  };
}

// Iconic 1.1.11 enumerates the vault once per Markdown section, even on
// cards without tags. Only reuse names; callers can mutate their own items
// and defineTagItem reads current icon/color settings on every call.
function shareFrameTags(app, miro, iconic, stats) {
  const read = iconic.getTagItems;
  if (typeof read !== "function" || read.length !== 1 || Object.hasOwn(iconic, "getTagItems") ||
      typeof iconic.defineTagItem !== "function" || iconic.defineTagItem.length !== 2) return;
  let frame, stopped = false;
  const cleanups = [];
  const clear = () => {
    const previous = frame;
    frame = undefined;
    if (previous) {
      try {
        previous.doc.removeEventListener("visibilitychange", clear);
        previous.win.cancelAnimationFrame(previous.id);
      }
      catch { /* A popout may already have closed. */ }
    }
  };
  function dispose() {
    stopped = true;
    clear();
    while (cleanups.length) {
      try { cleanups.pop()(); }
      catch (error) { console.warn("Miro Canvas 清理标签监听失败", error); }
    }
  }
  function getTagItems(...args) {
    if (stopped || this !== iconic || args.length || iconic.getTagItems !== getTagItems) return read.apply(this, args);
    const session = miro.m1Session;
    const view = app.workspace.activeLeaf?.view;
    const root = session?.root;
    const win = root?.ownerDocument?.defaultView;
    if (!view || session?.view !== view ||
        !root?.isConnected || view.canvas?.wrapperEl !== root || root.ownerDocument.hidden ||
        typeof win?.requestAnimationFrame !== "function" || typeof win.cancelAnimationFrame !== "function") {
      clear();
      return read.apply(this, args);
    }
    if (frame && frame.session === session && frame.file === view.file && frame.win === win) {
      try {
        const items = frame.names.map(name => iconic.defineTagItem([name], undefined));
        stats.tagHits++;
        return items;
      } catch (error) {
        dispose();
        console.warn("Miro Canvas 标签复用已回退", error);
        return read.apply(this, args);
      }
    }
    clear();
    const items = read.apply(this, args);
    stats.tagReads++;
    if (stopped || !Array.isArray(items) || !items.every(item => typeof item?.name === "string")) return items;
    const entry = { session, file: view.file, win, doc: root.ownerDocument, names: items.map(item => item.name) };
    try {
      frame = entry;
      // Background windows can suspend animation frames until they reopen.
      entry.doc.addEventListener("visibilitychange", clear);
      entry.id = win.requestAnimationFrame(() => { if (entry === frame) clear(); });
    } catch (error) {
      dispose();
      console.warn("Miro Canvas 无法调度标签刷新", error);
    }
    return items;
  }
  try {
    for (const [source, key] of [[app.metadataCache, "changed"], [app.metadataCache, "deleted"],
      [app.metadataCache, "resolved"], [app.vault, "rename"]]) {
      if (!source?.on || !source.offref) { dispose(); return; }
      const ref = source.on(key, clear);
      cleanups.push(() => source.offref(ref));
    }
    cleanups.push(replaceMethod(iconic, "getTagItems", getTagItems));
    dispose.isActive = () => !stopped && iconic.getTagItems === getTagItems;
    return dispose;
  } catch (error) {
    dispose();
    throw error;
  }
}

class PerformanceSettings extends PluginSettingTab {
  display() {
    const { containerEl: el, plugin } = this;
    el.empty();
    const status = el.createEl("p", { text: plugin.status() });
    const toggle = (key, name, description) => {
      new Setting(el).setName(name).setDesc(description).addToggle(control => {
        control.setValue(plugin.settings[key]).onChange(async value => {
          plugin.settings[key] = value;
          plugin.sync();
          status.setText(plugin.status());
          await plugin.saveData(plugin.settings);
        });
      });
    };
    toggle("lines", "批量读取连线坐标", "在至少有 8 条连线的画布上，先测量再绘制，减少重复排版。");
    toggle("background", "降低隐藏画布刷新频率", "隐藏的画布每 8 次轮询刷新一次，约 6 秒。可见分屏和拖动时保持原频率。");
    toggle("shareStyles", "让画布沿用库样式", "跳过 Miro 的 CSS 片段隔离，包括将来新增的片段。若画布样式冲突，关闭此项即可恢复 Miro 的设置。");
    if (Platform?.isDesktopApp) toggle("tags", "合并同一帧的标签读取", "在活动 Miro 白板上，让 Iconic 1.1.11 共用一次标签列表。下一帧或笔记索引变化时重新读取。");
    if (canLimitZoom()) toggle("zoom", "减少缩放时的样式重算", "限制倍率变量向 Miro 工具栏、控制栏和 Markdown 卡片正文传递。若自定义样式依赖该倍率，关闭此项即可恢复。");
  }
}

module.exports = class MiroCanvasPerformance extends Plugin {
  async onload() {
    this.settings = { ...DEFAULTS, ...await this.loadData() };
    this.stats = { batches: 0, fallbacks: 0, skipped: 0, attached: false, polling: false, zoom: false, tagReads: 0, tagHits: 0 };
    this.addSettingTab(new PerformanceSettings(this.app, this));
    this.addCommand({ id: "status", name: "查看优化状态", callback: () => {
      this.sync();
      new Notice(this.status());
    } });
    const sync = () => this.sync();
    this.registerEvent(this.app.plugins.on("changed", sync));
    this.registerEvent(this.app.workspace.on("active-leaf-change", sync));
    this.register(() => this.detach());
    this.app.workspace.onLayoutReady(() => { if (this._loaded) sync(); });
    sync();
  }

  detach() {
    this.stopTags?.();
    this.stopTags = this.iconic = null;
    this.stopSession?.();
    this.stopSession = null;
    this.miro = null;
    const stop = this.stopStyles;
    this.stopStyles = null;
    stop?.();
  }

  sync() {
    const miro = this.app.plugins.getPlugin("miro-canvas");
    const supported = miro && !miro.shellDisposed && miro.manifest.version === SUPPORTED;
    if (this.miro && (this.miro !== miro || !supported)) this.detach();
    if (!supported) return;
    this.miro = miro;
    const iconic = this.settings.tags && Platform?.isDesktopApp &&
      this.app.workspace.activeLeaf?.view?.getViewType?.() === "canvas"
      ? this.app.plugins.getPlugin("iconic") : null;
    if (this.iconic && (iconic !== this.iconic || iconic?.manifest?.version !== ICONIC)) {
      this.stopTags?.();
      this.stopTags = this.iconic = null;
    }
    if (iconic?.manifest?.version === ICONIC && !this.iconic) {
      this.iconic = iconic;
      try { this.stopTags = shareFrameTags(this.app, miro, iconic, this.stats); }
      catch (error) { console.warn("Miro Canvas 标签复用不可用", error); }
    }
    const { lines, background } = this.settings;
    const zoom = this.settings.zoom && canLimitZoom();
    if (this.stopSession && (lines !== this.lines || background !== this.background || zoom !== this.zoom)) {
      this.stopSession();
      this.stopSession = null;
    }
    if (!this.settings.shareStyles && this.stopStyles) {
      this.stopStyles();
      this.stopStyles = null;
    }
    if ((lines || background || zoom) && !this.stopSession) {
      this.lines = lines;
      this.background = background;
      this.zoom = zoom;
      try { this.stopSession = watchSession(miro, this.stats, this.settings); }
      catch (error) { console.warn("Miro Canvas 会话优化不可用", error); }
    }
    const snippets = miro.canvasSnippets;
    if (this.settings.shareStyles && !this.stopStyles && typeof snippets?.getEntries === "function" && typeof snippets.refresh === "function") {
      try { this.stopStyles = shareStyles(snippets); }
      catch (error) { console.warn("Miro Canvas 样式优化不可用", error); }
    }
  }

  status() {
    const target = this.app.plugins.getPlugin("miro-canvas");
    if (!target || target.shellDisposed) return "等待启用 Miro Canvas";
    if (target.manifest.version !== SUPPORTED) return `当前 Miro Canvas 为 ${target.manifest.version}，仅适配 ${SUPPORTED}，优化已暂停。`;
    const { attached, batches, fallbacks } = this.stats;
    const lines = !this.settings.lines ? "关闭" : attached ? "已启用" :
      !this.stopSession || target.m1Session ? "未接入" : "等待画布";
    const background = !this.settings.background ? "已关闭后台降频" :
      !this.stopSession || (target.m1Session && !this.stats.polling) ? "后台降频未接入" :
      `已跳过 ${this.stats.skipped} 次后台轮询`;
    const styles = this.stopStyles ? "沿用库样式" : "由 Miro 管理样式";
    const tags = this.stopTags?.isActive() ? `标签读取 ${this.stats.tagReads} 次，复用 ${this.stats.tagHits} 次。` : "";
    const zoom = this.stats.zoom ? "已限制缩放样式重算。" : "";
    return `连线优化${lines}，本次已批量绘制 ${batches} 次，回退 ${fallbacks} 次。${background}。当前${styles}。${tags}${zoom}`;
  }
};
