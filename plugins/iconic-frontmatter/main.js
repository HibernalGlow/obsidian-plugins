const { Plugin, Notice, TFile, TFolder, getIconIds } = require("obsidian");

const excluded = path => /^(?:assets|_思源原档)(?:\/|$)/.test(path);
const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const emoji = value => /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u20e3]/u.test(value)
  && [...segments.segment(value)].length === 1;

function warnOnce() {
  const seen = new Set();
  return module => {
    if (seen.has(module)) return;
    seen.add(module);
    console.warn("[iconic-frontmatter] " + module + " unavailable");
  };
}

// Folder notes API 1.x is the authority for associations, including exclusions.
function noteFor(app, item, warn) {
  if (!item || !["file", "folder"].includes(item.category) || excluded(item.id)) return null;
  const vault = app.vault;
  let file = vault.getAbstractFileByPath(item.id);
  if (item.category === "folder" && file instanceof TFolder) {
    const api = app.plugins.getPlugin("folder-notes")?.api;
    if (!/^1\./.test(api?.version) || typeof api.getEnabledFolderNote !== "function") return null;
    try { file = api.getEnabledFolderNote(item.id); }
    catch { warn("folder-notes"); return null; }
  }
  return file instanceof TFile && file.extension === "md" && !excluded(file.path)
    && vault.getAbstractFileByPath(file.path) === file ? file : null;
}

// Preserve non-Iconic values on disk, including calendar labels and migrated images.
function display(raw, ids, path) {
  const month = /^Project\/Daily Note\/20\d\d\/(0[1-9]|1[0-2])$/.exec(path);
  if (month && (!raw || (path === "Project/Daily Note/2025/02" && raw === "📅")))
    raw = Number(month[1]) + "月";
  if (!raw || typeof raw !== "string") return { icon: null };
  if (/^3\d-fe0f-20e3$/i.test(raw)) return { icon: raw[1] + "️⃣" };
  if (emoji(raw)) return { icon: raw };
  if (ids.has(raw)) return { icon: raw };
  if (ids.has("lucide-" + raw)) return { icon: "lucide-" + raw };
  const image = /^\[\[(assets\/siyuan-icons\/[^\]]+)\]\]$/.exec(raw);
  if (image) return { icon: "lucide-image", image: image[1] };
  const day = /^周([日一二三四五六])$/.exec(raw);
  const label = /^(?:[1-9]|1[0-2])月$/.test(raw);
  if (day || label || /^\d{4}-\d\d-\d\d$/.test(raw)) {
    const index = day ? "日一二三四五六".indexOf(day[1]) : label ? parseInt(raw) : 1;
    return { icon: "lucide-calendar-days", text: day || label ? raw : raw.slice(-2), calendar: index };
  }
  return { icon: "lucide-type", text: raw.slice(0, 2) };
}

function decorate(app, row, value) {
  const el = row.querySelector(":scope > .iconic-icon:not(.collapse-icon)");
  if (!el) return;
  el.querySelector(":scope > .ifm-legacy")?.remove();
  if (!value) return;
  const doc = el.ownerDocument;
  const fallback = value.icon && emoji(value.icon) &&
    el.querySelector(".iconic-emoji")?.textContent !== value.icon;
  if (!value.text && !value.image && !fallback) return;
  const node = doc.createElement(value.image ? "img" : "span");
  node.className = "ifm-legacy";
  if (value.image) {
    const asset = app.vault.getAbstractFileByPath(value.image);
    if (!(asset instanceof TFile) || !asset.path.startsWith("assets/siyuan-icons/")) return;
    node.draggable = false;
    node.alt = "";
    node.onerror = () => node.remove();
    node.src = app.vault.getResourcePath(asset);
  } else {
    node.textContent = value.text || value.icon;
    if (fallback) node.classList.add("ifm-glyph");
    if (value.calendar != null) {
      node.classList.add("ifm-calendar");
      node.classList.add((value.text.endsWith("月") ? "sy-month-" : "sy-day-") + value.calendar);
    }
  }
  el.appendChild(node);
}

// Each picker item owns an immutable snapshot. Never read a second local icon
// for a note, or save a projected calendar/image placeholder as the real value.
class NoteIcons {
  constructor(app, refresh, warn) {
    this.app = app;
    this.refresh = refresh;
    this.warn = warn;
    this.ids = new Set(getIconIds());
    this.snapshots = new WeakMap();
    this.seen = new WeakMap();
    this.pending = new WeakSet();
    this.live = true;
  }

  read(item) {
    if (!item || !["file", "folder"].includes(item.category)) return item;
    item = this.snapshots.get(item)?.base ?? item;
    const file = noteFor(this.app, item, this.warn);
    const raw = file ? this.app.metadataCache.getFileCache(file)?.frontmatter?.icon : item.icon;
    if (file) this.seen.set(file, raw);
    const value = display(raw, this.ids, item.id);
    const projected = { ...item, icon: file || value.calendar != null ? value.icon : item.icon };
    this.snapshots.set(projected, { base: item, file, raw, value, shown: projected.icon, id: item.id });
    return projected;
  }

  changed(file, raw) {
    if (this.seen.has(file) && this.seen.get(file) !== raw) this.refresh();
  }

  // Native Iconic still saves colors and all non-note selections.
  save(original, owner, args, multiple) {
    const [selection, icon, color] = args;
    const items = multiple ? selection : [selection];
    const jobs = new Map();
    let routed = false, stale = false;
    const local = items.map(item => {
      const snap = this.snapshots.get(item);
      const file = noteFor(this.app, item, this.warn);
      if (!file && !snap?.file) return icon === undefined ? item : { ...item, icon };
      routed = true;
      if (!file || snap?.file !== file || snap.id !== item.id) {
        stale = true;
      } else if (icon !== undefined && icon !== snap.shown && !jobs.has(file)) {
        jobs.set(file, { item, snap, icon });
      }
      return { ...item, icon: null };
    });
    if (stale) return this.conflict();
    if (!routed) return original.apply(owner, args);
    const result = original.call(owner, multiple ? local : local[0], multiple ? undefined : null, color);
    for (const job of jobs.values()) void this.write(job);
    return result;
  }

  conflict() {
    new Notice("笔记或图标已变化，未写入。请重新打开图标选择器。");
    this.refresh();
  }

  async write({ item, snap, icon }) {
    const { file, raw } = snap;
    if (this.pending.has(file) || (raw != null && typeof raw !== "string") ||
        (icon !== null && (typeof icon !== "string" || !(emoji(icon) || this.ids.has(icon))))) {
      this.conflict();
      return;
    }
    this.pending.add(file);
    try {
      await this.app.fileManager.processFrontMatter(file, fm => {
        if (!this.live || noteFor(this.app, item, this.warn) !== file || fm.icon !== raw)
          throw new Error("stale");
        if (icon === null) delete fm.icon;
        else fm.icon = icon;
      });
    } catch (error) {
      if (this.live) {
        if (error.message === "stale") this.conflict();
        else new Notice("Iconic 无法写入笔记图标，请检查笔记属性和文件权限。");
      }
    } finally {
      this.pending.delete(file);
    }
  }
}

// Version-specific hooks are installed on this instance only. Do not replace
// a later wrapper on disposal, or retain an active adapter under it.
function wrap(owner, key, handler, cleanup) {
  const previous = owner[key];
  const descriptor = Object.getOwnPropertyDescriptor(owner, key);
  let active = true;
  function wrapped(...args) {
    return active ? handler(previous, this, args) : previous.apply(this, args);
  }
  Object.defineProperty(owner, key, { configurable: true, writable: true, value: wrapped });
  cleanup.push(() => {
    active = false;
    if (owner[key] !== wrapped) return;
    if (descriptor) Object.defineProperty(owner, key, descriptor);
    else delete owner[key];
  });
}

function supported(iconic) {
  if (iconic?.manifest?.version !== "1.1.11") return false;
  const signatures = { getFileItem: 2, defineTabItem: 2, defineBookmarkItem: 2,
    saveFileIcon: 3, saveFileIcons: 3, saveBookmarkIcon: 3, saveBookmarkIcons: 3 };
  return Object.entries(signatures).every(([k, n]) =>
    typeof iconic[k] === "function" && iconic[k].length === n)
    && typeof iconic.refreshManagers === "function"
    && iconic.fileIconManager?.refreshChildIcons?.length === 3;
}

// Iconic 1.1.11 builds each subtree once per ancestor in getFileItems().
// Only its explorer renderer can use a lazy child list. Rule editors and
// commands still need the complete native collection.
function explorerItems(iconic, notes, paths, children) {
  const items = [];
  for (const path of paths) {
    const file = notes.app.vault.getAbstractFileByPath(path);
    if (!file) continue; // Row removed or renamed during a tree update.
    const folder = file instanceof TFolder;
    // Preserve Iconic's own type checks, defaults, colors and file names.
    // Shadow children on a temporary object, never on the vault folder.
    const input = folder ? Object.create(file, { children: { value: [] } }) : file;
    const item = iconic.defineFileItem(input, path, false);
    if (item.id !== path || (folder && !Array.isArray(item.items))) throw Error("tree item");
    if (folder) item.items = children;
    items.push(item);
  }
  return items;
}

function mountIconic(iconic, notes, cleanup) {
  const manager = iconic.fileIconManager;
  for (const key of ["getFileItem", "defineTabItem", "defineBookmarkItem"]) {
    wrap(iconic, key, (fn, owner, args) => {
      const item = fn.apply(owner, args);
      if (args[1]) return item; // unloading
      try { return notes.read(item); }
      catch { notes.warn(key); return item; }
    }, cleanup);
  }
  // The same marker comes back through refreshChildIcons on expansion,
  // including Iconic's deferred redraw after the DOM rows have changed.
  const children = [];
  let lazy = manager.refreshIcons?.length === 1 && iconic.defineFileItem?.length === 3;
  if (lazy) wrap(manager, "refreshIcons", (fn, owner, args) => {
    if (!lazy || !notes.live || args[0] || !owner.containerEl?.findAll)
      return fn.apply(owner, args);
    const elements = owner.containerEl.findAll(":scope > .tree-item");
    if (elements) owner.refreshChildIcons(children, elements, args[0]);
  }, cleanup);

  wrap(manager, "refreshChildIcons", (fn, owner, args) => {
    const [files, elements, unloading] = args;
    if (unloading || !notes.live) return fn.apply(owner, args);
    let rows, projected;
    const overlays = [];
    try {
      rows = new Map();
      for (const el of elements) {
        const row = el.querySelector(":scope > .tree-item-self[data-path]");
        if (row) rows.set(row.dataset.path, row);
      }
      const items = files === children ? explorerItems(iconic, notes, rows.keys(), children) : files;
      projected = [];
      for (const item of items) {
        const row = rows.get(item.id);
        if (!row) continue;
        const current = notes.read(item);
        projected.push(current);
        overlays.push([row, current]);
      }
    } catch {
      notes.warn("tree");
      if (files === children) {
        lazy = false;
        return owner.refreshIcons(unloading);
      }
      return fn.apply(owner, args);
    }
    const result = fn.call(owner, projected, elements, unloading);
    try {
      for (const [row, item] of overlays) {
        const rule = iconic.ruleManager?.checkRuling(item.category, item.id);
        decorate(notes.app, row, rule ? null : notes.snapshots.get(item)?.value);
      }
    } catch { notes.warn("legacy"); }
    return result;
  }, cleanup);

  for (const key of ["saveFileIcon", "saveFileIcons", "saveBookmarkIcon", "saveBookmarkIcons"]) {
    wrap(iconic, key, (fn, owner, args) => notes.save(fn, owner, args, key.endsWith("Icons")), cleanup);
  }
}

const topics = {
  "论文": "🎓 📝 📄 📚 📑 🔬 ✍️", "法考": "⚖️ 📚 🧑‍⚖️ 📖 📝",
  "学习": "📚 📖 🎓 📝 🧠", "项目": "📁 🗂️ 🛠️ 🎯 💻",
  "笔记": "📝 📒 📓 📑 📖", "任务": "✅ 📋 🎯 📌 ⏳"
};

// cn-emoji 1.0.0 exposes its search through a popup. Borrow only the filter,
// with an isolated host, never the editor selection or document key handlers.
function chineseFilter(cn) {
  if (cn?.manifest?.version !== "1.0.0" || typeof cn.openPicker !== "function") return null;
  const host = {};
  try {
    cn.openPicker.call(host, { focus() {} }, "ifm-no-match", null);
    const { filter, currentCat } = host.popup;
    if (typeof filter !== "function") return null;
    return query => {
      const probe = { query, currentCat, renderGrid() {}, statusEl: { setText() {} } };
      filter.call(probe);
      return probe.filteredItems;
    };
  } finally { host.popup?.close(); }
}

function suggestions(query, filter) {
  const list = new Map();
  if (!query) {
    for (const char of "📄 📑 📝 📖 📚 📁 🗂️ 📌 🔖 💡 ⭐ 🎯 ✅ 🌱 ⚖️ 🎓 🔬 🔍 🧠 💻 🏠 ✨".split(" "))
      list.set(char, char);
    return list;
  }
  const topic = query === "thesis" ? "论文" : query;
  if (Object.hasOwn(topics, topic))
    for (const char of topics[topic].split(" ")) list.set(char, topic);
  for (const { char, name } of filter?.(query) || []) {
    if (list.size >= 40) break;
    if (emoji(char)) list.set(char, name);
  }
  return list;
}

// Verify the exact native result before delegating selection. Iconic retains
// control of colors, commands, multi-select, save/cancel and modal lifecycle.
function choose(field, char) {
  const modal = field.closest(".iconic-icon-picker");
  if (!modal) return;
  const query = field.value;
  const search = value => {
    field.value = value;
    field.dispatchEvent(new field.ownerDocument.defaultView.Event("input", { bubbles: true }));
  };
  const normalize = s => s.replace(/\ufe0f/g, "");
  search(char);
  const hit = [...modal.querySelectorAll(".iconic-search-result .iconic-emoji")]
    .find(node => normalize(node.textContent) === normalize(char));
  if (hit) hit.closest(".iconic-search-result").click();
  else {
    search(query);
    new Notice("Iconic 当前没有匹配的表情，请检查笑脸开关或换一个表情。");
  }
}

function mountWindow(app, iconic, win, warn) {
  const doc = win.document;
  let cn, filter, live = true;
  const search = event => {
    const field = event.target;
    if (!field.matches?.('.iconic-icon-picker input[type="search"]')) return;
    const modal = field.closest(".iconic-icon-picker");
    modal.querySelector(".ifm-matches")?.remove();
    if (event.isComposing) return;
    const query = field.value.trim().toLowerCase();
    if (query && !/\p{Script=Han}/u.test(query) && query !== "thesis") return;
    const native = modal.querySelector(".iconic-search-results");
    if (!native || !modal.querySelectorAll(".iconic-mode-button")[1]?.classList.contains("iconic-mode-selected")) return;
    const instance = app.plugins.getPlugin("cn-emoji");
    if (query && cn !== instance) {
      cn = instance;
      filter = null;
      try { filter = chineseFilter(cn); } catch { warn("cn-emoji"); }
    }
    const panel = doc.createElement("div");
    panel.className = "ifm-matches";
    if (!query) {
      const hint = doc.createElement("span");
      hint.textContent = "常用表情 · 可搜「论文」「法考」等中文关键词";
      panel.appendChild(hint);
    }
    try {
      for (const [char, name] of suggestions(query, filter)) {
        const button = doc.createElement("button");
        button.type = "button";
        button.textContent = char;
        button.title = name;
        button.setAttribute("aria-label", name);
        button.onclick = () => choose(field, char);
        panel.appendChild(button);
      }
    } catch { filter = null; warn("cn-emoji"); }
    if (panel.childElementCount) native.before(panel);
  };
  const modes = event => {
    const button = event.target.closest?.(".iconic-icon-picker .iconic-mode-button");
    const field = button?.closest(".iconic-icon-picker")?.querySelector('input[type="search"]');
    if (field) search({ target: field });
  };
  const click = event => {
    if (event.defaultPrevented || event.button !== 0 || event.detail > 1 ||
        event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const target = event.target;
    // Classic note-icon panel for tab headers while Iconic owns colors and
    // sibling entry points. Leave non-note tabs and missing APIs to Iconic.
    const tabIcon = target.closest?.(".workspace-tab-header-inner-icon.iconic-icon");
    if (tabIcon && typeof app.workspace?.iterateAllLeaves === "function") {
      let file = null;
      app.workspace.iterateAllLeaves(leaf => {
        if (!file && leaf.tabHeaderInnerIconEl === tabIcon) file = leaf.view?.file ?? null;
      });
      if (file && file.extension === "md" && !excluded(file.path)) {
        const api = app.plugins.getPlugin("siyuan-tree")?.iconEditorApi;
        if (api?.version === 1 && typeof api.open === "function") {
          let opened = false;
          try { opened = api.open(file); }
          catch { warn("tab-icon"); }
          if (opened) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
        }
      }
    }
    // A background BrowserWindow may not deliver the picker's focusin.
    if (target.closest?.(".nav-files-container .iconic-icon, .workspace-tab-header-inner-icon.iconic-icon")) {
      queueMicrotask(() => {
        if (!live) return;
        const field = doc.querySelector('.iconic-icon-picker input[type="search"]');
        if (field && !field.value) search({ target: field });
      });
    }
    // Folder notes consumes document-capture clicks before the native
    // Iconic handler. Forward only a direct icon hit on a linked folder.
    const icon = target.closest?.(".nav-files-container .nav-folder-title.has-folder-note > .iconic-sidekick.iconic-icon");
    if (icon) {
      const listener = iconic.fileIconManager.eventListeners?.get(icon)?.get("click")?.listener;
      if (typeof listener !== "function") return;
      try { listener.call(icon, event); }
      catch { warn("folder-click"); }
      return;
    }
    const pp = target.closest?.('.mod-root .workspace-leaf-content[data-type="markdown"] > .view-content.has-icon ' +
      ':is(.cm-scroller,.markdown-preview-view) > .icon-wrapper .pp-icon');
    if (!pp) return;
    const view = app.workspace.activeLeaf?.view;
    const file = view?.file;
    const settings = app.plugins.getPlugin("pretty-properties")?.settings;
    if (!settings?.enableIcon || settings.iconProperty !== "icon" || !file || excluded(file.path) ||
        file !== app.workspace.getActiveFile() || view.getViewType() !== "markdown" ||
        pp.closest(".view-content,.markdown-embed,.canvas-node") !== view.contentEl) return;
    // The classic picker accepts only a matching, top-level title Emoji.
    // Resolve per click so hot reloads and independent opt-out work.
    const picker = app.plugins.getPlugin("siyuan-tree")?.titleEmojiApi;
    if (picker?.version === 1 && typeof picker.open === "function") {
      try { if (picker.open(event)) return; }
      catch { warn("title-emoji"); }
    }
    if (app.commands.executeCommandById("iconic:change-icon-current-file")) event.stopPropagation();
  };
  win.addEventListener("click", click, true);
  const searchEvents = ["input", "compositionend", "focusin"];
  for (const type of searchEvents) doc.addEventListener(type, search);
  doc.addEventListener("click", modes);
  return () => {
    live = false;
    win.removeEventListener("click", click, true);
    for (const type of searchEvents) doc.removeEventListener(type, search);
    doc.removeEventListener("click", modes);
    doc.querySelectorAll(".ifm-matches,.ifm-legacy").forEach(el => el.remove());
  };
}

// Recheck on layout/style changes (including community plugin reloads).
// A single frame coalesces invalidations. Ordinary body edits do no tree work.
module.exports = class IconicFrontmatter extends Plugin {
  onload() {
    const app = this.app, workspace = app.workspace;
    const warn = warnOnce();
    let stopped = false, frame = 0, dirty = false, mounted = null;
    const windows = new Map();
    const detach = () => {
      const old = mounted;
      mounted = null;
      if (!old) return;
      old.notes.live = false;
      for (const dispose of old.cleanup.reverse()) dispose();
      for (const dispose of windows.values()) dispose();
      windows.clear();
    };
    const refresh = () => { dirty = true; schedule(); };
    const sync = () => {
      frame = 0;
      const iconic = app.plugins.getPlugin("iconic");
      const folders = app.plugins.getPlugin("folder-notes");
      if (mounted && (mounted.iconic !== iconic || mounted.manager !== iconic?.fileIconManager)) detach();
      if (!mounted) {
        if (!supported(iconic)) {
          if (iconic?.fileIconManager) warn("Iconic 1.1.11");
          return;
        }
        const notes = new NoteIcons(app, refresh, warn);
        mounted = { iconic, notes, manager: iconic.fileIconManager, folders, cleanup: [] };
        try { mountIconic(iconic, notes, mounted.cleanup); }
        catch { detach(); warn("mount"); return; }
        dirty = true;
      }
      if (mounted.folders !== folders) {
        mounted.folders = folders;
        dirty = true;
      }
      const live = new Set([window]);
      workspace.iterateAllLeaves(leaf => {
        const win = leaf.view?.containerEl?.ownerDocument?.defaultView;
        if (win) live.add(win);
      });
      for (const win of live) {
        if (!windows.has(win)) windows.set(win, mountWindow(app, iconic, win, warn));
      }
      for (const [win, dispose] of windows) {
        if (!live.has(win)) { dispose(); windows.delete(win); }
      }
      if (dirty) {
        dirty = false;
        try { iconic.refreshManagers("file", "folder"); }
        catch { warn("refresh"); }
      }
    };
    const schedule = () => {
      if (!stopped && !frame && workspace.layoutReady) frame = requestAnimationFrame(sync);
    };
    this.register(() => {
      stopped = true;
      cancelAnimationFrame(frame);
      const iconic = mounted?.iconic;
      detach();
      if (iconic && iconic === app.plugins.getPlugin("iconic")) {
        try { iconic.refreshManagers("file", "folder"); } catch { warn("unmount"); }
      }
    });
    // Obsidian 1.15.1 signals plugin reloads independently of the layout.
    if (typeof app.plugins.on === "function" && typeof app.plugins.offref === "function")
      this.registerEvent(app.plugins.on("changed", schedule));
    for (const event of ["layout-change", "css-change", "window-open", "window-close"])
      this.registerEvent(workspace.on(event, schedule));
    for (const event of ["create", "rename", "delete"]) {
      this.registerEvent(app.vault.on(event, file => {
        if (file instanceof TFolder || file.extension === "md") refresh();
      }));
    }
    this.registerEvent(app.metadataCache.on("changed", (file, _, cache) =>
      mounted?.notes.changed(file, cache?.frontmatter?.icon)));
    this.registerEvent(app.metadataCache.on("resolved", () => {
      if (!mounted) schedule();
    }));
    workspace.onLayoutReady(schedule);
  }
};
