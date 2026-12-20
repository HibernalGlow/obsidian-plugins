const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const source = fs.readFileSync(require.resolve("./main.js"), "utf8");

async function fixture(options = {}) {
  const calls = [], warnings = [], notices = [], cleanup = [], tabs = [], saved = [];
  const timers = new Set(), frames = new Set(), events = new Map(), files = new Map();
  const data = options.data ?? (options.showTopLevelFolders ? { showTopLevelFolders: true } : null);
  class TFolder {
    constructor(path) {
      this.path = path;
      this.name = path.split("/").pop();
      this.parent = { path: path.slice(0, -(this.name.length + 1)) || "/" };
    }
  }
  class Plugin {
    register(cb) { cleanup.push(cb); }
    registerEvent(cb) { cleanup.push(cb); }
    async loadData() { return data; }
    async saveData(value) { saved.push(value); }
    addSettingTab(tab) { tabs.push(tab); }
  }
  const settings = [];
  class Setting {
    constructor(containerEl) { this.containerEl = containerEl; this.record = {}; settings.push(this.record); }
    setName(name) { this.record.name = name; return this; }
    setDesc(desc) { this.record.desc = desc; return this; }
    addToggle(cb) {
      const toggle = {
        setValue(value) { this.record.value = value; return this; },
        onChange(fn) { this.record.onChange = fn; return this; }
      };
      toggle.record = this.record;
      cb(toggle);
      return this;
    }
  }
  const fn = {
    settings: { folderNoteType: ".md", storageLocation: "parentFolder",
      supportedFileTypes: ["md"], folderNoteName: "{{folder_name}}", excludeFolders: [] },
    manifest: { version: "1.8.29" },
    api: { version: "1.0.0", getEnabledFolderNote: path => files.get(path + ".md") || null },
    getValidFolderPath: row => row.dataset.path,
    createNoteAndMark(path) { calls.push(path); }
  };
  const load = new Function("module", "require", "console", "requestAnimationFrame", "cancelAnimationFrame",
    "setTimeout", "clearTimeout", source + "\nreturn {Button:module.exports,affectsRows,excluded,DEFAULT_SETTINGS,normalizeSettings};");
  const lib = load({}, () => ({ TFolder, Plugin, PluginSettingTab: class { constructor(app, plugin) { this.app = app; this.plugin = plugin; this.containerEl = { empty() {} }; } },
    Setting, Notice: class { constructor(n) { notices.push(n); } },
    setIcon: (el, name) => { el.icon = name; } }), { warn: msg => warnings.push(msg) },
    cb => { frames.add(cb); return cb; }, cb => frames.delete(cb),
    cb => { timers.add(cb); return cb; }, cb => timers.delete(cb));
  const on = (key, listener) => { events.set(key, listener); return () => events.delete(key); };
  const emit = key => events.get(key)?.();
  const flush = () => { for (const cb of [...frames]) { frames.delete(cb); cb(); } };
  const app = {
    plugins: { getPlugin: id => id === "folder-notes" && app.fn, on, offref() {} },
    fn, vault: { on, getAbstractFileByPath: path => files.get(path) },
    workspace: { on, layoutReady: true, onLayoutReady: cb => cb(), getLeavesOfType: () => leaves },
  };
  const leaves = [];
  function explorer() {
    const listeners = new Map(), rows = [];
    const add = (name, handler, opts) => {
      assert.equal(opts.capture, true);
      listeners.set(name, handler);
      opts.signal.addEventListener("abort", () => listeners.delete(name));
    };
    const win = { addEventListener: add, AbortController, MutationObserver: class {
      constructor(cb) { this.cb = cb; }
      observe(el) { el.observer = this; }
      disconnect() { this.closed = true; }
    } };
    const doc = { defaultView: win, createElement: () => ({
      setAttribute(k, v) { this[k] = v; },
      closest(sel) { return sel === "button.fnb-create" ? this : null; },
      remove() { this.parentElement.button = null; this.parentElement = null; }
    }) };
    const root = { ownerDocument: doc, addEventListener: add, querySelectorAll: () => rows,
      contains: row => rows.includes(row), classList: { contains: () => false } };
    const leaf = { view: { navFileContainerEl: root } };
    leaves.push(leaf);
    function addRow(path) {
      if (!files.has(path)) files.set(path, new TFolder(path));
      const row = { ownerDocument: doc, dataset: { path }, classes: new Set(), matches: () => true,
        classList: { contains: c => row.classes.has(c) }, querySelector: sel => sel.includes("input") && row.editing,
        insertBefore(button) { assert.ok(!this.button); this.button = button; button.parentElement = this; } };
      rows.push(row);
      return row;
    }
    function send(target, options = {}) {
      const e = { type: "click", button: 0, target, stopPropagation() { this.stopped = true; },
        preventDefault() { this.defaultPrevented = true; }, ...options };
      listeners.get(e.type)?.(e);
      return e;
    }
    return { addRow, root, rows, leaf, send, listeners };
  }
  const primary = explorer();
  const instance = new lib.Button();
  instance.app = app;
  const ready = instance.onload();
  const stop = () => { while (cleanup.length) cleanup.pop()(); };
  await ready;
  return { ...primary, ...lib, app, instance, fn, explorer, calls, notices, warnings, timers, files,
    frames, leaves, emit, flush, stop, tabs, saved, settings };
}

test("top-level folders are skipped by default and the setting can show them", async () => {
  const f = await fixture();
  const top = f.addRow("Book"), nested = f.addRow("Book/Topic");
  f.flush();
  assert.ok(!top.button && nested.button);
  assert.equal(f.tabs.length, 1);
  f.tabs[0].display();
  const toggle = f.settings.at(-1);
  assert.match(toggle.name, /顶层文件夹/);
  assert.equal(toggle.value, false);
  await toggle.onChange(true);
  f.flush();
  assert.deepEqual(f.saved, [{ showTopLevelFolders: true }]);
  assert.ok(top.button && nested.button);
  await toggle.onChange(false);
  f.flush();
  assert.ok(!top.button && nested.button);
  assert.deepEqual(f.normalizeSettings({ showTopLevelFolders: "yes" }), { showTopLevelFolders: false });
  f.stop();
});

test("creates once at the clicked folder, then removes the action on all mounted copies", async () => {
  const f = await fixture(), second = f.explorer();
  const row = f.addRow("Book/Topic"), other = second.addRow("Book/Topic");
  f.addRow("Other");
  f.flush();
  assert.equal(row.button.icon, "file-plus-2");
  assert.match(row.button["aria-label"], /Topic/);
  assert.ok(f.send(row.button).stopped);
  second.send(other.button);
  assert.deepEqual(f.calls, ["Book/Topic"]);
  f.files.set("Book/Topic.md", {});
  f.emit("create");
  f.flush();
  assert.ok(!row.button && !other.button);
  f.stop();
  assert.equal(f.timers.size, 0);
});

test("linked, detached, excluded, editing, protected and root folders stay untouched", async () => {
  const f = await fixture();
  f.fn.settings.excludeFolders = [{ path:"Book/Detached", detached:true },
    { path:"Book/Off", subFolders:true }, { type:"pattern", string:"tmp*", includeSubfolders:true },
    { type:"pattern", string:"{regex} ^skip[0-9]" }];
  const rows = ["/", "Book/Detached", "Book/Off/part", "tmp-01/page", "skip2", "assets/n",
    "_思源原档", "Book/Linked", "Book/Editing", "Book/Marked"].map(f.addRow);
  f.files.set("Book/Linked.md", {});
  rows.at(-1).classes.add("has-folder-note");
  rows.at(-2).editing = true;
  const normal = f.addRow("Book/Office");
  f.flush();
  assert.ok(rows.every(r => !r.button));
  assert.ok(normal.button);
});

test("fail closed on missing dependencies, incompatible adapters, invalid paths or API errors", async () => {
  const f = await fixture({ showTopLevelFolders: true }), row = f.addRow("Book");
  f.app.fn = null;
  f.flush();
  assert.ok(!row.button);
  f.app.fn = f.fn;
  f.emit("changed"); f.flush();
  assert.ok(row.button);
  for (const [obj, key, value] of [[f.fn.manifest,"version","1.9.0"], [f.fn.api,"version","2.0"],
      [f.fn,"createNoteAndMark", () => {}], [f.fn,"getValidFolderPath", row => null],
      [f.fn.settings,"folderNoteType",".canvas"], [f.fn.api,"getEnabledFolderNote", () => { throw Error(); }]]) {
    const saved = obj[key];
    obj[key] = value;
    f.instance.refresh(); f.instance.refresh();
    assert.ok(!row.button);
    obj[key] = saved;
  }
  assert.equal(f.warnings.length, 1);
  assert.deepEqual(f.calls, []);
});

test("checks the correct destination for custom folder names and case collisions", async () => {
  const f = await fixture(), row = f.addRow("Book/Topic");
  f.fn.settings.storageLocation = "insideFolder";
  f.fn.settings.folderNoteName = "index";
  f.app.vault.getAbstractFileByPathInsensitive = path => path === "Book/Topic/index.md" ? {} : null;
  f.flush();
  assert.ok(!row.button);
  f.fn.settings.folderNoteName = "summary";
  f.instance.refresh();
  assert.ok(row.button);
});

test("the title, arrow and grip stay native, modified clicks and key repeat do not create", async () => {
  const f = await fixture(), row = f.addRow("Book/Topic");
  f.flush();
  for (const cls of ["nav-folder-title-content", "collapse-icon", "qt-handle", "iconic-icon"])
    assert.ok(!f.send({ className:cls, closest: () => null }).stopped);
  for (const opts of [{button:1},{ctrlKey:true},{detail:2},{metaKey:true},{type:"mousedown"}])
    f.send(row.button, opts);
  assert.ok(f.send(row.button, {type:"keydown",key:"Enter",repeat:true}).defaultPrevented);
  assert.ok(!f.send(row.button, {type:"keydown",key:" "}).defaultPrevented);
  assert.deepEqual(f.calls, []);
  f.send(row.button, {detail:0});
  assert.deepEqual(f.calls, ["Book/Topic"]);
});

test("rechecks exclusions, link changes and recycled paths even before the next frame", async () => {
  const f = await fixture({ showTopLevelFolders: true }), row = f.addRow("Book");
  f.addRow("Other");
  f.flush();
  f.fn.settings.excludeFolders.push({path:"Book"});
  f.send(row.button);
  f.fn.settings.excludeFolders.length = 0;
  f.files.set("Book.md", {});
  f.send(row.button);
  row.dataset.path = "Other";
  f.send(row.button);
  f.flush();
  assert.deepEqual(f.calls, []);
  assert.match(row.button["aria-label"], /Other/);
});

test("a failed call releases the lock and keeps other folders usable", async () => {
  const f = await fixture({ showTopLevelFolders: true }), row = f.addRow("Book");
  f.flush();
  const saved = f.fn.createNoteAndMark;
  f.fn.createNoteAndMark = path => { throw Error(path); };
  f.send(row.button);
  assert.equal(f.timers.size, 0);
  assert.equal(f.notices.length, 1);
  f.fn.createNoteAndMark = saved;
  f.send(row.button);
  assert.deepEqual(f.calls, ["Book"]);
});

test("filters selection mutations, coalesces events, cleans replaced roots and unloads", async () => {
  const f = await fixture({ showTopLevelFolders: true }), row = f.addRow("Book");
  f.flush();
  const observer = f.root.observer;
  observer.cb([{type:"attributes", attributeName:"class", oldValue:"has-focus", target:row}]);
  assert.equal(f.frames.size, 0);
  row.classes.add("has-folder-note");
  observer.cb([{type:"attributes",attributeName:"class",oldValue:"",target:row}]);
  f.emit("layout-change"); f.emit("rename");
  assert.equal(f.frames.size, 1);
  f.flush();
  assert.ok(!row.button);
  row.classes.clear();
  f.instance.refresh();
  assert.ok(row.button);
  f.leaves.pop();
  const second = f.explorer(), rerendered = second.addRow("Book");
  f.emit("layout-change"); f.flush();
  assert.ok(observer.closed && !row.button && rerendered.button);
  assert.equal(f.listeners.size, 0);
  f.emit("delete"); f.stop(); f.stop();
  assert.ok(!rerendered.button && second.root.observer.closed);
  assert.equal(second.listeners.size + f.frames.size, 0);
});
