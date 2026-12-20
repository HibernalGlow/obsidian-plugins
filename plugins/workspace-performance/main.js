const { Plugin, PluginSettingTab, Setting, Notice, apiVersion } = require("obsidian");

const defaults = { stagger: true, backlinks: true, charts: true };
const statsType = "true-recall-stats";
const warn = error => console.warn("工作区性能优化", error);

function wrap(object, key, build) {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  const fn = build(object[key]);
  Object.defineProperty(object, key, { value: fn, configurable: true, writable: true });
  return () => {
    if (object[key] !== fn) return;
    if (descriptor) Object.defineProperty(object, key, descriptor);
    else delete object[key];
  };
}

// Leave view providers and editing plugins in the normal startup sequence.
// FakeLink registers no workspace view. Its full index can wait until first paint.
function staggerIndex(app, stats) {
  const m = app.plugins, w = app.workspace, id = "fakelink";
  if (apiVersion !== "1.15.1" || w.layoutReady || m.getPlugin(id) ||
      m.getPluginManifest(id)?.version !== "1.24.39" || !m.enabledPlugins.has(id)) return;
  let timer, pending = false, stopped = false;
  const restore = wrap(m, "enablePlugin", original => async function (name, user, ...args) {
    if (stopped || name !== id || user || w.layoutReady || !this.enabledPlugins.has(id))
      return original.call(this, name, user, ...args);
    pending = true;
    stats.index = "等待工作区";
    return true;
  });
  const flush = async () => {
    stopped = true;
    clearTimeout(timer);
    restore();
    if (!pending) return;
    pending = false;
    if (!m.enabledPlugins.has(id) || m.getPlugin(id) || !m.isEnabled()) {
      stats.index = "由 Obsidian 管理";
      return;
    }
    stats.index = "加载中";
    try {
      const ok = await m.enablePlugin(id);
      stats.index = ok && m.getPlugin(id) ? "已分时加载" : "加载失败";
    } catch (error) {
      stats.index = "加载失败";
      warn(error);
    }
  };
  timer = setTimeout(() => flush().catch(warn), 15000);
  w.onLayoutReady(() => {
    clearTimeout(timer);
    restore();
    if (!stopped && pending) timer = setTimeout(() => flush().catch(warn), 1800);
  });
  return () => { flush().catch(warn); };
}

// A hidden statistics tab still rebuilds four charts on body class changes.
// Unmount only its presentation component. Leave the review engine alone.
function trackChart(view, stats) {
  const leaf = view.containerEl.closest(".workspace-leaf");
  if (!leaf || typeof view.onOpen !== "function" || !view._loaded) return;
  let paused = false;
  const resume = () => {
    if (!paused) return;
    paused = false;
    stats.paused--;
    if (view._loaded && view.leaf.view === view) Promise.resolve(view.onOpen()).catch(warn);
  };
  const update = () => {
    if (leaf.style.display !== "none") return resume();
    if (paused || !view._loaded || typeof view.unmountPreact !== "function") return;
    view.unmountPreact();
    view.unmountPreact = undefined;
    paused = true;
    stats.paused++;
  };
  const observer = new MutationObserver(update);
  observer.observe(leaf, { attributes: true, attributeFilter: ["style"] });
  update();
  return (restore = true) => {
    observer.disconnect();
    if (restore) resume();
    else if (paused) stats.paused--;
  };
}

// Better Backlinks 1.8.0 first requires text.toLocaleLowerCase().includes(
// basename.trim().toLocaleLowerCase()). A missing adjacent pair therefore
// rules out a match. Collisions only cost an extra native check.
function pairBits(text, bits, add) {
  const mask = bits.length * 32 - 1;
  for (let i = 1; i < text.length; i++) {
    const pair = (text.charCodeAt(i - 1) << 16) | text.charCodeAt(i);
    const hash = Math.imul(pair ^ (pair >>> 13), 0x9e3779b1);
    const a = hash & mask, b = (hash >>> 16) & mask;
    if (add) {
      bits[a >>> 5] |= 1 << (a & 31);
      bits[b >>> 5] |= 1 << (b & 31);
    } else if (!(bits[a >>> 5] & (1 << (a & 31))) ||
               !(bits[b >>> 5] & (1 << (b & 31)))) return false;
  }
  return true;
}

class MentionIndex {
  constructor(vault) {
    this.vault = vault;
    this.entries = new Map();
    this.bytes = this.revision = 0;
    this.refs = [];
    this.live = true;
    const invalidate = file => {
      this.revision++;
      const entry = this.entries.get(file);
      if (entry) {
        this.bytes -= entry.bits.byteLength;
        this.entries.delete(file);
      }
    };
    try {
      for (const type of ["modify", "rename", "delete", "create"])
        this.refs.push(vault.on(type, invalidate));
    } catch {
      this.dispose();
      warn("无法监听文件变化，未链接提及将逐篇检查");
    }
  }

  has(file) {
    const entry = this.entries.get(file);
    if (entry && entry.mtime === file.stat.mtime && entry.size === file.stat.size &&
        entry.path === file.path) return entry.bits;
  }

  async read(file) {
    const { path, stat: { mtime, size } } = file;
    const revision = this.revision;
    const text = await this.vault.cachedRead(file);
    if (!this.live || revision !== this.revision || this.has(file) || file.path !== path ||
        file.stat.mtime !== mtime || file.stat.size !== size || typeof text !== "string") return text;
    const bytes = Math.min(8192, Math.max(256, 2 ** Math.ceil(Math.log2(size / 8))));
    const prev = this.entries.get(file);
    const next = this.bytes - (prev?.bits.byteLength ?? 0) + bytes;
    if (next <= 12 * 1024 * 1024) {
      try {
        const bits = new Uint32Array(bytes / 4);
        pairBits(text.toLocaleLowerCase(), bits, true);
        this.entries.set(file, { path, mtime, size, bits });
        this.bytes = next;
      } catch {
        this.dispose();
        warn("未链接提及索引不可用，已恢复逐篇检查");
      }
    }
    return text;
  }

  dispose() {
    this.live = false;
    for (const ref of this.refs) this.vault.offref(ref);
    this.refs.length = 0;
    this.entries.clear();
    this.bytes = 0;
  }
}

class Backlinks {
  constructor(plugin, stats) {
    this.plugin = plugin;
    this.stats = stats;
    this.panels = new Map();
    this.jobs = new Map();
    // The vendor creates a new footer immediately before calling its sync().
    this.restore = wrap(plugin, "addChild", add => (child, ...args) => {
      const result = add.call(plugin, child, ...args);
      if (child.panel) this.attach(child.panel);
      return result;
    });
    this.sync();
    const vault = plugin.app.vault;
    if (["on", "offref", "cachedRead"].every(k => typeof vault[k] === "function"))
      this.index = new MentionIndex(vault);
  }

  sync() {
    const live = new Set(this.plugin.panels());
    for (const panel of live) this.attach(panel);
    for (const [panel, cleanup] of this.panels) if (!live.has(panel)) cleanup();
  }

  attach(panel) {
    if (this.panels.has(panel) || !panel || typeof panel.recheckUnlinked !== "function" ||
        typeof panel.setTarget !== "function" || typeof panel.render !== "function" ||
        typeof panel.startUnlinkedScan !== "function" || typeof panel.refresh !== "function" ||
        !(panel.unlinkedSources instanceof Map)) return;
    let timer, first;
    const unsubscribe = () => {
      clearTimeout(timer);
      first = undefined;
      for (const [key, job] of this.jobs) {
        if (job.panels.delete(panel) && !job.panels.size) {
          clearTimeout(job.timer);
          this.jobs.delete(key);
        }
      }
    };
    const releaseRefresh = wrap(panel, "refresh", original => () => {
      clearTimeout(timer);
      first ??= Date.now();
      timer = setTimeout(() => {
        first = undefined;
        if (panel._loaded) original.call(panel);
      }, Math.max(0, Math.min(90, first + 500 - Date.now())));
    });
    const releaseScan = wrap(panel, "startUnlinkedScan", () => file => {
      const { showUnlinkedMentions, excludedFolders, excludedNotes } = this.plugin.settings;
      const key = showUnlinkedMentions ? JSON.stringify([file.path, excludedFolders, excludedNotes]) : "";
      if (panel.scanKey === key && (!key || this.jobs.get(key)?.panels.has(panel))) return;
      unsubscribe();
      panel.scanKey = key;
      panel.scanToken++;
      panel.unlinkedSources.clear();
      if (!key) return;
      let job = this.jobs.get(key);
      if (!job) {
        job = { panels: new Set(), file };
        this.jobs.set(key, job);
        job.timer = setTimeout(() => this.scan(key, job).catch(warn), 850);
      } else {
        this.stats.shared++;
        const source = [...job.panels].find(p => p.target === file);
        if (source) for (const [path, match] of source.unlinkedSources) panel.unlinkedSources.set(path, match);
      }
      job.panels.add(panel);
    });
    const releaseTarget = wrap(panel, "setTarget", original => file => {
      if (file !== panel.target) {
        unsubscribe();
        panel.scanKey = "";
        panel.scanToken++;
        panel.unlinkedSources.clear();
      }
      return original.call(panel, file);
    });
    this.panels.set(panel, () => {
      unsubscribe();
      releaseTarget();
      releaseScan();
      releaseRefresh();
      this.panels.delete(panel);
    });
    panel.refresh();
  }

  async scan(key, job) {
    const { file, panels } = job;
    const alive = () => this.jobs.get(key) === job;
    if (!alive()) return;
    const files = this.plugin.app.vault.getMarkdownFiles();
    const template = panels.values().next().value;
    // Reuse the vendor's matching, exclusions and source format. Collect matches
    // in isolation so a tab switch during a read cannot publish stale results.
    const probe = Object.create(template);
    probe.target = file;
    probe.unlinkedSources = new Map();
    probe.render = () => {};
    const index = this.index?.live ? this.index : undefined;
    const query = file.basename?.trim().toLocaleLowerCase();
    if (index && query?.length >= 2) {
      // Only the isolated scan sees this read adapter. Other plugins, live
      // change events, previews and the vault itself keep their own methods.
      const app = this.plugin.app;
      const vault = Object.create(app.vault, { cachedRead: { value: note => index.read(note) } });
      Object.defineProperty(probe, "app", { value: Object.create(app, { vault: { value: vault } }) });
    }
    this.stats.scans++;
    let cursor = 0, lastRender, dirty = false;
    const batch = async () => {
      if (!alive()) return;
      const items = [], limit = Math.min(files.length, cursor + 512);
      while (cursor < limit && items.length < 32) {
        const note = files[cursor++];
        const bits = query?.length >= 2 && index?.has(note);
        if (bits && !pairBits(query, bits, false)) {
          this.stats.skipped = (this.stats.skipped ?? 0) + 1;
        } else items.push(note);
      }
      await Promise.all(items.map(async note => {
        const path = note.path, mtime = note.stat.mtime;
        try {
          await probe.recheckUnlinked(note);
        } catch (error) {
          this.stats.errors++;
          if (this.stats.errors === 1) warn(error);
        }
        if (note.path !== path || note.stat.mtime !== mtime ||
            this.plugin.app.vault.getFileByPath(path) !== note) probe.unlinkedSources.delete(path);
      }));
      if (!alive()) return;
      if (probe.unlinkedSources.size) {
        for (const panel of panels) {
          if (!panel._loaded || panel.target !== file || panel.scanKey !== key) continue;
          for (const [path, match] of probe.unlinkedSources) panel.unlinkedSources.set(path, match);
          dirty = true;
        }
        probe.unlinkedSources.clear();
      }
      if (dirty && (lastRender == null || Date.now() - lastRender >= 120 || cursor >= files.length)) {
        for (const panel of panels)
          if (panel._loaded && panel.target === file && panel.scanKey === key) panel.render();
        lastRender = Date.now();
        dirty = false;
      }
      if (cursor < files.length) job.timer = setTimeout(() => batch().catch(warn), 8);
      else {
        job.timer = undefined;
        this.stats.completed++;
      }
    };
    await batch();
  }

  dispose() {
    this.index?.dispose();
    this.restore();
    for (const [panel, cleanup] of this.panels) {
      cleanup();
      if (this.plugin._loaded && panel._loaded) {
        panel.scanKey = "";
        panel.refresh();
      }
    }
  }
}

class Settings extends PluginSettingTab {
  display() {
    const { containerEl, plugin } = this;
    containerEl.empty();
    const status = containerEl.createEl("p", { text: plugin.status() });
    for (const [key, title, desc] of [
      ["stagger", "延后虚拟链接索引", "下次启动时，工作区就绪约 1.8 秒后再加载 FakeLink。"],
      ["backlinks", "合并反向链接扫描", "切换笔记后先显示正文。停留约 1 秒后分批查找未链接提及，侧栏和正文共享扫描。"],
      ["charts", "暂停隐藏的统计图", "True Recall 统计页再次显示时会重新绘制，临时筛选可能重置。"],
    ]) {
      new Setting(containerEl).setName(title).setDesc(desc).addToggle(toggle =>
        toggle.setValue(plugin.settings[key]).onChange(async enabled => {
          plugin.settings[key] = enabled;
          plugin.sync();
          status.setText(plugin.status());
          await plugin.saveData(plugin.settings);
        }));
    }
  }
}

module.exports = class WorkspacePerformance extends Plugin {
  async onload() {
    this.settings = { ...defaults, ...await this.loadData() };
    this.stats = { index: "由 Obsidian 管理", paused: 0, scans: 0, shared: 0, completed: 0, errors: 0, skipped: 0 };
    this.charts = new Map();
    this.running = true;
    if (this.settings.stagger) this.flush = staggerIndex(this.app, this.stats);
    this.addSettingTab(new Settings(this.app, this));
    this.addCommand({ id: "status", name: "查看性能优化状态", callback: () => new Notice(this.status()) });
    const sync = () => { if (this.running) this.sync(); };
    this.registerEvent(this.app.plugins.on("changed", sync));
    this.registerEvent(this.app.workspace.on("layout-change", sync));
    this.app.workspace.onLayoutReady(sync);
    this.register(() => {
      this.running = false;
      this.flush?.();
      this.links?.dispose();
      for (const stop of this.charts.values()) stop();
      this.charts.clear();
    });
  }

  sync() {
    const { plugins, workspace } = this.app;
    if (!this.settings.stagger && this.flush) {
      this.flush();
      this.flush = undefined;
    }
    const b = plugins.getPlugin("better-backlinks");
    const supported = this.settings.backlinks && b?._loaded && b.settings &&
      b.manifest.version === "1.8.0" && typeof b.panels === "function";
    if (this.links && (!supported || this.links.plugin !== b)) {
      this.links.dispose();
      this.links = null;
    }
    if (supported) {
      if (!this.links) this.links = new Backlinks(b, this.stats);
      else this.links.sync();
    }
    const t = plugins.getPlugin("true-recall");
    const views = new Set();
    if (this.settings.charts && t?.manifest.version === "2.12.1") {
      for (const { view } of workspace.getLeavesOfType(statsType)) {
        if (view.plugin !== t) continue;
        views.add(view);
        if (!this.charts.has(view)) {
          const stop = trackChart(view, this.stats);
          if (stop) this.charts.set(view, stop);
        }
      }
    }
    for (const [view, stop] of this.charts) {
      if (views.has(view)) continue;
      stop(!this.settings.charts && view.plugin === t);
      this.charts.delete(view);
    }
  }

  status() {
    const s = this.stats;
    const mb = ((this.links?.index?.bytes ?? 0) / 1048576).toFixed(1);
    return `FakeLink ${s.index}。暂停 ${s.paused} 个统计页。反向链接${this.links ? "已接入" : "未接入"}，已完成 ${s.completed}/${s.scans} 次扫描，共享 ${s.shared} 次，跳过 ${s.skipped} 次检查，索引 ${mb} MiB，读取异常 ${s.errors} 次。`;
  }
};
