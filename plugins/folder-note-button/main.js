const { Plugin, PluginSettingTab, Setting, TFolder, Notice, setIcon } = require("obsidian");

const ROW = ".nav-folder-title[data-path]";
const BUTTON = "button.fnb-create";
const EDITING = 'input, textarea, [contenteditable]:not([contenteditable="false"])';
const DEFAULT_SETTINGS = { showTopLevelFolders: false };

function normalizeSettings(data) {
  return { showTopLevelFolders: data?.showTopLevelFolders === true };
}

// Folder notes' menu also omits creation for exclusions that only disable sync.
// getValidFolderPath alone does not cover those or every detached folder.
function excluded(rules, path) {
  return rules.some(rule => {
    if (rule.type !== "pattern") {
      return rule.path === path || (rule.path && rule.subFolders && path.startsWith(rule.path + "/"));
    }
    const spec = rule.string?.trim();
    if (!spec) return false;
    const names = path.split("/");
    if (!rule.includeSubfolders) names.splice(0, names.length - 1);
    if (spec.startsWith("{regex}")) {
      const source = spec.slice(7).trim();
      if (!source) return false;
      try {
        const regex = new RegExp(source);
        return names.some(name => regex.test(name));
      } catch { return false; }
    }
    if (spec.startsWith("*") && spec.endsWith("*")) return names.some(n => n.includes(spec.slice(1, -1)));
    if (spec.startsWith("*")) return names.some(n => n.endsWith(spec.slice(1)));
    if (spec.endsWith("*")) return names.some(n => n.startsWith(spec.slice(0, -1)));
    return false;
  });
}

/**
 * Folder notes API 1.x exposes lookup and conversion of an existing file only.
 * Use the checked 1.8.29 folder-click entry for creation, never change selection
 * to trick an active-folder command. Return null if the adapter cannot run.
 * @returns {{folder: TFolder, path: string, create: () => void} | null}
 */
function targetFor(app, row, settings = DEFAULT_SETTINGS) {
  const path = row.dataset.path;
  if (!path || path === "/" || (settings.showTopLevelFolders !== true && !path.includes("/")) ||
      /^(?:assets|_思源原档)(?:\/|$)/.test(path) ||
      row.classList.contains("has-folder-note") || row.classList.contains("is-being-renamed") ||
      row.querySelector(EDITING)) return null;
  const fn = app.plugins.getPlugin("folder-notes");
  const cfg = fn?.settings;
  if (fn?.manifest?.version !== "1.8.29" || !/^1\./.test(fn.api?.version) ||
      typeof fn.api.getEnabledFolderNote !== "function" ||
      typeof fn.getValidFolderPath !== "function" || fn.getValidFolderPath.length !== 1 ||
      typeof fn.createNoteAndMark !== "function" || fn.createNoteAndMark.length !== 1 ||
      cfg?.folderNoteType !== ".md" || !cfg.supportedFileTypes?.includes("md") ||
      !["parentFolder", "insideFolder"].includes(cfg.storageLocation) || !cfg.folderNoteName ||
      !Array.isArray(cfg.excludeFolders) || excluded(cfg.excludeFolders, path)) return null;
  const folder = app.vault.getAbstractFileByPath(path);
  if (!(folder instanceof TFolder) || fn.getValidFolderPath(row) !== path ||
      fn.api.getEnabledFolderNote(path) !== null) return null;
  // Prevent a collision before the plugin starts its fire-and-forget creation.
  const name = cfg.folderNoteName.replace("{{folder_name}}", folder.name);
  if (!name || /[\\/]/.test(name) || name === "." || name === "..") return null;
  const parent = cfg.storageLocation === "parentFolder" ? folder.parent : folder;
  if (!parent) return null;
  const note = (parent.path === "/" ? "" : parent.path + "/") + name + ".md";
  if (app.vault.getAbstractFileByPath(note) || app.vault.getAbstractFileByPathInsensitive?.(note)) return null;
  return { folder, path, create: () => fn.createNoteAndMark(path) };
}

function affectsRows(change) {
  if (change.type === "attributes") {
    if (change.attributeName !== "class") return true;
    if (!change.target.matches(ROW)) return false;
    const before = (change.oldValue || "").split(/\s+/);
    return ["has-folder-note", "is-being-renamed"].some(c =>
      before.includes(c) !== change.target.classList.contains(c));
  }
  return [...change.addedNodes, ...change.removedNodes].some(n => n.nodeType === 1 &&
    (n.matches(ROW + ", " + EDITING) || n.querySelector(ROW + ", " + EDITING)));
}

function makeButton(row, folder) {
  const button = row.ownerDocument.createElement("button");
  button.type = "button";
  // Baseline's Cupertino controls reserve 10px on each side of .clickable-icon.
  button.className = "fnb-create";
  button.draggable = false;
  button.setAttribute("aria-label", "为「" + folder.name + "」创建文件夹笔记");
  button.setAttribute("data-tooltip-position", "top");
  setIcon(button, "file-plus-2");
  row.insertBefore(button, row.querySelector(":scope > .qt-handle"));
  return button;
}

/** Each explorer owns its buttons, including rows cached outside the DOM. */
function mountExplorer(root, owner) {
  const win = root.ownerDocument.defaultView;
  const rows = new Map();
  const listeners = new win.AbortController();
  const options = { capture: true, signal: listeners.signal };
  const remove = row => {
    rows.get(row)?.button.remove();
    rows.delete(row);
  };
  function update(row) {
    const previous = rows.get(row);
    const target = owner.lookup(row);
    if (previous && (previous.path !== target?.path || previous.folder !== target?.folder ||
        previous.button.parentElement !== row)) remove(row);
    if (!target) return;
    if (!rows.has(row)) {
      const button = makeButton(row, target.folder);
      rows.set(row, { button, path: target.path, folder: target.folder });
    }
    rows.get(row).button.disabled = owner.pending.has(target.path);
  }
  function render() {
    for (const row of rows.keys()) if (!root.contains(row) || !row.matches(ROW)) remove(row);
    for (const row of root.querySelectorAll(ROW)) update(row);
  }
  function handle(event) {
    const button = event.target?.closest?.(BUTTON);
    if (!button) return;
    const row = button.parentElement;
    const entry = rows.get(row);
    if (entry?.button !== button || !root.contains(row)) return;
    if (event.type === "keydown" || event.type === "keyup") {
      // Native buttons synthesize a click for Enter and Space.
      if (event.key === "Enter" || event.key === " ") {
        event.stopPropagation();
        if (event.repeat) event.preventDefault();
      }
      return;
    }
    if (event.button !== 0) return;
    event.stopPropagation();
    if (event.type !== "click") {
      if (event.type === "mousedown") event.preventDefault();
      return;
    }
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (event.detail > 1 || event.isComposing || event.metaKey || event.altKey ||
        event.shiftKey || event.ctrlKey || button.disabled || root.classList.contains("qt-dragging")) return;
    const target = owner.lookup(row);
    if (!target || target.folder !== entry.folder || target.path !== entry.path) {
      owner.schedule();
      return;
    }
    owner.create(target);
  }
  const observer = new win.MutationObserver(changes => {
    if (changes.some(affectsRows)) owner.schedule();
  });
  const dispose = () => {
    listeners.abort();
    observer.disconnect();
    for (const row of rows.keys()) remove(row);
  };
  try {
    // Folder notes handles clicks in document capture. Catch this one button first.
    win.addEventListener("click", handle, options);
    for (const name of ["mousedown", "pointerdown", "dblclick", "keydown", "keyup"])
      root.addEventListener(name, handle, options);
    // Folder notes has no settings event for a change to an unlinked folder.
    root.addEventListener("pointerover", event => {
      const row = event.target?.closest?.(ROW);
      if (!row || (event.relatedTarget?.nodeType && row.contains(event.relatedTarget))) return;
      try { update(row); }
      catch { remove(row); owner.warn("file-explorer"); }
    }, options);
    observer.observe(root, {
      subtree: true, childList: true, attributes: true, attributeOldValue: true,
      attributeFilter: ["class", "data-path", "contenteditable"]
    });
    return { render, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

class FolderNoteButtonSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName("在顶层文件夹显示按钮")
      .setDesc("默认关闭，库根目录下的一级文件夹不显示创建按钮；开启后顶层文件夹也显示。")
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.showTopLevelFolders)
        .onChange(async value => {
          this.plugin.settings = normalizeSettings({ showTopLevelFolders: value });
          try { await this.plugin.saveData(this.plugin.settings); }
          catch { this.plugin.warn("settings"); }
          this.plugin.schedule();
        }));
  }
}

module.exports = class FolderNoteButton extends Plugin {
  async onload() {
    this.stopped = false;
    this.warned = new Set();
    this.views = new Map();
    this.pending = new Map();
    this.frame = 0;
    this.settings = { ...DEFAULT_SETTINGS };
    this.schedule = () => {
      if (this.stopped || this.frame || !this.app.workspace.layoutReady) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.refresh();
      });
    };
    this.register(() => {
      this.stopped = true;
      cancelAnimationFrame(this.frame);
      for (const view of this.views.values()) view.dispose();
      this.views.clear();
      for (const timer of this.pending.values()) clearTimeout(timer);
      this.pending.clear();
    });
    let data = null;
    try { data = await this.loadData(); }
    catch { this.warn("settings"); }
    this.settings = normalizeSettings(data);
    if (this.stopped) return;
    this.addSettingTab(new FolderNoteButtonSettingTab(this.app, this));
    const { workspace, vault, plugins } = this.app;
    for (const name of ["layout-change", "window-open", "window-close", "css-change"])
      this.registerEvent(workspace.on(name, this.schedule));
    for (const name of ["create", "delete", "rename"])
      this.registerEvent(vault.on(name, this.schedule));
    if (typeof plugins.on === "function" && typeof plugins.offref === "function")
      this.registerEvent(plugins.on("changed", this.schedule));
    workspace.onLayoutReady(this.schedule);
  }

  warn(part) {
    if (this.warned.has(part)) return;
    this.warned.add(part);
    console.warn("[folder-note-button] " + part + " unavailable");
  }

  lookup(row) {
    try { return targetFor(this.app, row, this.settings); }
    catch { this.warn("folder-notes lookup"); return null; }
  }

  create(target) {
    const { path } = target;
    if (this.pending.has(path) || this.stopped) return;
    const release = () => {
      this.pending.delete(path);
      this.schedule();
    };
    this.pending.set(path, setTimeout(release, 1500));
    try {
      target.create();
      this.schedule();
    } catch {
      clearTimeout(this.pending.get(path));
      release();
      this.warn("folder-notes create");
      new Notice("未能创建文件夹笔记，请使用 Folder notes 右键菜单。");
    }
  }

  refresh() {
    const live = new Set();
    for (const leaf of this.app.workspace.getLeavesOfType("file-explorer")) {
      const root = leaf.view?.navFileContainerEl;
      if (leaf.isDeferred || !root?.ownerDocument?.defaultView) continue;
      live.add(root);
      try {
        if (!this.views.has(root)) this.views.set(root, mountExplorer(root, this));
        this.views.get(root).render();
      } catch {
        this.views.get(root)?.dispose();
        this.views.delete(root);
        this.warn("file-explorer");
      }
    }
    for (const [root, view] of this.views) {
      if (live.has(root)) continue;
      view.dispose();
      this.views.delete(root);
    }
  }
};
