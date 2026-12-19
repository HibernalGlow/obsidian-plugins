const { Plugin, PluginSettingTab, Setting, Notice } = require("obsidian");

const SUPPORTED = "0.3.5";
const DEFAULTS = { lines: true, shareStyles: true, background: true };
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

function watchSession(miro, stats, settings) {
  // Miro creates the renderer in the session constructor, then immediately
  // calls mount(). A file-open listener would miss the first draw.
  const original = Object.getOwnPropertyDescriptor(miro, "m1Session");
  if (!original?.configurable || !original.writable) throw new Error("无法监听画布会话");
  let session = original.value;
  let releaseLines = noop, releasePolling = noop;
  function release() {
    releaseLines();
    releasePolling();
    releaseLines = releasePolling = noop;
    stats.attached = stats.polling = false;
  }
  function set(next) {
    release();
    session = next;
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
  }
}

module.exports = class MiroCanvasPerformance extends Plugin {
  async onload() {
    this.settings = { ...DEFAULTS, ...await this.loadData() };
    this.stats = { batches: 0, fallbacks: 0, skipped: 0, attached: false, polling: false };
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
    const { lines, background } = this.settings;
    if (this.stopSession && (lines !== this.lines || background !== this.background)) {
      this.stopSession();
      this.stopSession = null;
    }
    if (!this.settings.shareStyles && this.stopStyles) {
      this.stopStyles();
      this.stopStyles = null;
    }
    if ((lines || background) && !this.stopSession) {
      this.lines = lines;
      this.background = background;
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
    return `连线优化${lines}，本次已批量绘制 ${batches} 次，回退 ${fallbacks} 次。${background}。当前${styles}。`;
  }
};
