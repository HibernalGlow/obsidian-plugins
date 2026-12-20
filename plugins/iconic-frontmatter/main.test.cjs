const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

function fixture() {
  class TFile {
    constructor(path) { this.path = path; this.extension = path.split(".").pop(); }
  }
  class TFolder { constructor(path) { this.path = path; } }
  const messages = [], writes = [], locals = [], fm = { icon: "📚", keep: true };
  let dirty = 0;
  const api = { version: "1.0.0", getEnabledFolderNote: path => path === "Book" ? vault.get(path + ".md") : null };
  const vault = new Map();
  for (const path of ["Book.md", "note.md", "assets/x.md", "_思源原档/x.md", "a.canvas"])
    vault.set(path, new TFile(path));
  for (const path of ["Book", "folder"]) vault.set(path, new TFolder(path));
  const app = {
    vault: { getAbstractFileByPath: path => vault.get(path) },
    plugins: { getPlugin: () => ({ api }) },
    metadataCache: { getFileCache: () => ({ frontmatter: fm }) },
    fileManager: { async processFrontMatter(file, edit) { edit(fm); writes.push(file.path); } }
  };
  const source = fs.readFileSync(require.resolve("./main.js"), "utf8");
  const load = new Function("module", "require", source +
    "\nreturn { NoteIcons, mountIconic, mountWindow, supported, display, chineseFilter, suggestions };");
  const helpers = load({}, () => ({ Plugin: class {}, TFile, TFolder,
    Notice: class { constructor(message) { messages.push(message); } },
    getIconIds: () => ["lucide-star", "lucide-image", "lucide-calendar-days"] }));
  const notes = new helpers.NoteIcons(app, () => dirty++, () => {});
  function native(file, icon, color) { locals.push([file, icon, color]); return this; }
  const manager = { refreshChildIcons(files, elements, unloading) { return files; } };
  const host = {
    manifest: { version: "1.1.11" }, fileIconManager: manager,
    getFileItem(id, unloading) {
      return { id, category: vault.get(id) instanceof TFolder ? "folder" : "file", icon: unloading ? null : "📎" };
    },
    defineTabItem(leaf, unloading) { return leaf; },
    defineBookmarkItem(item, unloading) { return item; },
    saveFileIcon: native, saveFileIcons: native, saveBookmarkIcon: native, saveBookmarkIcons: native,
    refreshManagers() {}
  };
  const cleanup = [];
  const mount = () => helpers.mountIconic(host, notes, cleanup);
  const dispose = () => { while (cleanup.length) cleanup.pop()(); };
  return { ...helpers, app, fm, api, vault, host, notes, messages, writes, locals,
    dirty: () => dirty, mount, dispose, manager };
}

test("file, tab, bookmark and parent folder project the same attribute", () => {
  const { host, mount, fm } = fixture();
  mount();
  assert.equal(host.getFileItem("Book").icon, fm.icon);
  assert.equal(host.getFileItem("Book.md").icon, fm.icon);
  for (const key of ["defineTabItem", "defineBookmarkItem"]) {
    const base = { category: "file", id: "Book.md", icon: null };
    assert.equal(host[key](base).icon, fm.icon);
    assert.equal(base.icon, null);
    assert.equal(host[key](base, true), base);
  }
  fm.icon = "star";
  assert.equal(host.getFileItem("Book.md").icon, "lucide-star");
  delete fm.icon;
  assert.equal(host.getFileItem("Book.md").icon, null);
});

test("native selection writes only icon, color stays local, remove deletes the key", () => {
  const { host, mount, fm, writes, locals } = fixture();
  mount();
  assert.equal(host.saveFileIcon(host.getFileItem("Book"), "🎯", "red"), host);
  assert.deepEqual(fm, { icon: "🎯", keep: true });
  assert.deepEqual(writes, ["Book.md"]);
  assert.deepEqual(locals[0].slice(1), [null, "red"]);
  host.saveFileIcon(host.getFileItem("Book"), "🎯", "blue");
  assert.equal(writes.length, 1);
  const other = host.getFileItem("note.md");
  host.saveBookmarkIcon(other, null, null);
  assert.deepEqual(fm, { keep: true });
});

test("mixed multi-selection deduplicates parent and note and preserves unrelated icons", () => {
  const { host, mount, fm, writes, locals } = fixture();
  mount();
  const selection = ["Book", "Book.md", "folder"].map(id => host.getFileItem(id));
  host.saveFileIcons(selection, undefined, "green");
  assert.equal(writes.length, 0);
  assert.deepEqual(locals[0][0].map(i => i.icon), [null, null, "📎"]);
  host.saveFileIcons(selection, "lucide-star", undefined);
  assert.deepEqual(writes, ["Book.md"]);
  assert.equal(fm.icon, "lucide-star");
  assert.deepEqual(locals[1][0].map(i => i.icon), [null, null, "lucide-star"]);
});

test("unrelated items, protected paths and missing Folder notes stay native", () => {
  const { host, mount, api, writes, locals } = fixture();
  mount();
  api.version = "2";
  for (const id of ["folder", "Book", "assets/x.md", "_思源原档/x.md", "Book.md#sub", "a.canvas"]) {
    const item = host.getFileItem(id);
    assert.equal(item.icon, "📎");
    host.saveFileIcon(item, "⭐", null);
    assert.deepEqual(locals.at(-1), [item, "⭐", null]);
  }
  api.version = "1.0";
  api.getEnabledFolderNote = () => { throw new Error(); };
  assert.equal(host.getFileItem("Book").icon, "📎");
  assert.equal(host.getFileItem("Book.md").icon, "📚");
  assert.equal(writes.length, 0);
});

test("stale attributes and association changes cannot overwrite a note", async () => {
  const { host, mount, api, fm, messages, writes, locals } = fixture();
  mount();
  const folder = host.getFileItem("Book");
  fm.icon = "⌚";
  host.saveFileIcon(folder, "🎨", null);
  await Promise.resolve();
  api.getEnabledFolderNote = () => null;
  host.saveFileIcon(folder, "📄", null);
  assert.equal(messages.length, 2);
  assert.equal(locals.length, 1);
  assert.equal(writes.length, 0);
  assert.equal(fm.icon, "⌚");
});

test("pending edits are cancelled on unload and array properties are protected", async () => {
  const { app, host, mount, notes, fm, writes } = fixture();
  mount();
  fm.icon = ["🎀"];
  host.saveFileIcon(host.getFileItem("Book.md"), "📄", null);
  assert.deepEqual(fm.icon, ["🎀"]);
  fm.icon = "🪻";
  const native = app.fileManager.processFrontMatter;
  app.fileManager.processFrontMatter = async (...args) => { await Promise.resolve(); return native(...args); };
  host.saveFileIcon(host.getFileItem("Book.md"), "📄", null);
  notes.live = false;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes.length, 0);
});

test("calendar labels, images, graphemes and legacy keycaps survive a color change", () => {
  const { display, notes, host, mount, fm, writes } = fixture();
  mount();
  assert.equal(display("周日", notes.ids, "").calendar, 0);
  assert.equal(display("", notes.ids, "Project/Daily Note/2024/05").text, "5月");
  assert.equal(display("35-fe0f-20e3", notes.ids, "").icon, "5️⃣");
  assert.equal(display("🧑‍⚖️", notes.ids, "").icon, "🧑‍⚖️");
  assert.equal(display("[[assets/siyuan-icons/a.png]]", notes.ids, "").image, "assets/siyuan-icons/a.png");
  for (const raw of ["周一", "[[assets/siyuan-icons/a.png]]", "合同编解释"]) {
    fm.icon = raw;
    const item = host.getFileItem("Book.md");
    host.saveFileIcon(item, item.icon, "blue");
    assert.equal(fm.icon, raw);
  }
  assert.equal(writes.length, 0);
});

test("tree adapts mounted rows only, and body edits do not schedule redraws", () => {
  const { mount, manager, notes, vault, dirty } = fixture();
  mount();
  const files = ["Book.md", "note.md"].map(id => ({ id, category: "file", icon: "📎" }));
  const row = { dataset: { path: "Book.md" }, querySelector: () => null };
  const result = manager.refreshChildIcons(files, [{ querySelector: () => row }]);
  assert.equal(result.length, 1);
  assert.equal(result[0].icon, "📚");
  notes.changed(vault.get("note.md"), "📋");
  notes.changed(vault.get("Book.md"), "📚");
  assert.equal(dirty(), 0);
  notes.changed(vault.get("Book.md"), undefined);
  assert.equal(dirty(), 1);
  assert.equal(manager.refreshChildIcons(files, [], true), files);
});

test("unsupported versions, later wrappers and multiple load/unload cycles", () => {
  const { host, supported, mount, dispose } = fixture();
  assert.equal(supported(host), true);
  assert.equal(supported({ ...host, manifest: { version: "1.2.0" } }), false);
  assert.equal(supported({ ...host, saveFileIcons: null }), false);
  const native = host.getFileItem;
  mount(); dispose(); dispose();
  assert.equal(host.getFileItem, native);
  mount();
  const inner = host.getFileItem;
  const later = (...args) => inner.apply(host, args);
  host.getFileItem = later;
  dispose();
  assert.equal(host.getFileItem, later);
  assert.equal(later("Book.md").icon, "📎");
});

test("Chinese topic aliases work without cn-emoji, isolated filter closes immediately", () => {
  const { chineseFilter, suggestions } = fixture();
  assert.equal(chineseFilter(undefined), null);
  assert.equal(suggestions("法考").has("⚖️"), true);
  let closed = false;
  const filter = chineseFilter({ manifest: { version: "1.0.0" }, openPicker() {
    this.popup = { close() { closed = true; }, filter() {
      this.filteredItems = [{ name: this.query, char: "🐈" }];
    } };
  } });
  assert.equal(closed, true);
  assert.equal(suggestions("猫", filter).get("🐈"), "猫");
});

test("one title Emoji click opens the current file picker and unload releases it", () => {
  const { app, vault, host, mountWindow } = fixture();
  const file = vault.get("Book.md");
  const view = { file, contentEl: {}, getViewType: () => "markdown" };
  const calls = [], handlers = new Set();
  app.workspace = { activeLeaf: { view }, getActiveFile: () => file };
  app.plugins.getPlugin = id => id === "pretty-properties"
    ? { settings: { enableIcon: true, iconProperty: "icon" } } : null;
  app.commands = { executeCommandById(id) { calls.push(id); return true; } };
  const win = {
    document: { addEventListener() {}, removeEventListener() {}, querySelectorAll: () => [] },
    addEventListener(type, fn) { if (type === "click") handlers.add(fn); },
    removeEventListener(type, fn) { if (type === "click") handlers.delete(fn); }
  };
  const dispose = mountWindow(app, host, win, assert.fail);
  const icon = { closest: () => view.contentEl, querySelector: () => ({ textContent: "📚" }) };
  function click(options = {}) {
    const event = {
      target: { closest: selector => selector.includes(".pp-icon") ? icon : null },
      button: 0, detail: 1, stopPropagation() { this.stopped = true; }, preventDefault() {}, ...options
    };
    for (const handler of handlers) handler(event);
    return !!event.stopped;
  }
  assert.ok(click());
  const getPlugin = app.plugins.getPlugin;
  let hits = 0;
  const picker = { version: 1, open(event) { hits++; event.stopPropagation(); return true; } };
  app.plugins.getPlugin = id => id === "siyuan-tree" ? { titleEmojiApi: picker } : getPlugin(id);
  assert.ok(click());
  assert.equal(hits, 1);
  assert.equal(calls.length, 1);
  picker.open = () => false;
  assert.ok(click());
  assert.equal(calls.length, 2);
  picker.open = () => { throw new Error("unexpected call"); };
  for (const options of [{ metaKey: true }, { button: 2 }, { detail: 2 }, { defaultPrevented: true }, { target: {} }])
    assert.equal(click(options), false);
  icon.closest = () => ({});
  assert.equal(click(), false);
  icon.closest = () => view.contentEl;
  view.file = vault.get("note.md");
  assert.equal(click(), false);
  view.file = file;
  dispose();
  assert.equal(click(), false);
  assert.deepEqual(calls, Array(2).fill("iconic:change-icon-current-file"));
});

test("tab note icon uses the classic picker, falls back to Iconic and cleans up", () => {
  const { app, vault, mountWindow } = fixture();
  const file = vault.get("Book.md");
  const other = vault.get("Book");
  const leaf = { tabHeaderInnerIconEl: {}, view: { file } };
  app.workspace = { iterateAllLeaves(fn) { fn(leaf); } };
  const calls = [], handlers = new Map();
  const win = {
    document: {
      addEventListener: (type, fn) => { if (type === "click") handlers.set("doc", fn); },
      removeEventListener: type => { if (type === "click") handlers.delete("doc"); },
      querySelectorAll: () => []
    },
    addEventListener: (type, fn) => handlers.set(type, fn),
    removeEventListener: type => handlers.delete(type)
  };
  let hooked = 0;
  app.plugins.getPlugin = id => id === "siyuan-tree" ? {
    iconEditorApi: { version: 1, open(target) {
      assert.equal(target, file);
      hooked++;
      if (target === other) throw new Error("wrong target");
      return true;
    } }
  } : null;
  const dispose = mountWindow(app, {}, win, () => {});
  const tabTarget = { closest: selector => selector === ".workspace-tab-header-inner-icon.iconic-icon"
    ? leaf.tabHeaderInnerIconEl : null };
  function click(options = {}) {
    const event = { target: options.target ?? tabTarget, button: 0, detail: 1,
      preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...options };
    for (const fn of [...handlers.values()]) fn(event);
    return !!event.stopped;
  }
  assert.ok(click());
  assert.equal(hooked, 1);
  assert.equal(calls.length, 0);
  assert.equal(click({ metaKey: true }), false);
  leaf.view.file = other;
  assert.equal(click(), false);
  leaf.view.file = file;
  const api = app.plugins.getPlugin;
  app.plugins.getPlugin = id => id === "siyuan-tree" ? { iconEditorApi: { version: 1, open() { throw new Error("broken"); } } } : api(id);
  assert.equal(click(), false);
  app.plugins.getPlugin = id => id === "siyuan-tree" ? { iconEditorApi: { version: 1, open() { return false; } } } : api(id);
  assert.equal(click(), false);
  dispose();
  assert.equal(handlers.size, 0);
});

test("folder capture forwards only the linked Iconic button and removes the hook", () => {
  const { app, host, mountWindow } = fixture();
  const icon = {}, handlers = new Map(), documentHandlers = new Map();
  const win = {
    document: {
      addEventListener: (k, fn) => documentHandlers.set(k, fn),
      removeEventListener: k => documentHandlers.delete(k), querySelectorAll: () => []
    },
    addEventListener: (k, fn) => handlers.set(k, fn), removeEventListener: k => handlers.delete(k)
  };
  let calls = 0;
  host.fileIconManager.eventListeners = new Map([[icon, new Map([["click", {
    listener(event) { assert.equal(this, icon); calls++; event.stopPropagation(); }
  }]])]]);
  const dispose = mountWindow(app, host, win, assert.fail);
  const target = { closest: key => key.includes(".iconic-sidekick") ? icon : null };
  const click = { target, button: 0, detail: 1, stopPropagation() { this.stopped = true; } };
  handlers.get("click")(click);
  assert.equal(click.stopped, true);
  handlers.get("click")({ ...click, target: { closest: () => null } });
  handlers.get("click")({ ...click, ctrlKey: true });
  host.fileIconManager.eventListeners.clear();
  handlers.get("click")(click);
  assert.equal(calls, 1);
  assert.ok(documentHandlers.has("compositionend"));
  dispose();
  assert.equal(handlers.size + documentHandlers.size, 0);
});

test("a re-render after detaching Folder notes recovers the original folder icon", () => {
  const { notes, api, suggestions } = fixture();
  const linked = notes.read({ id: "Book", category: "folder", icon: "🌍" });
  assert.equal(linked.icon, "📚");
  api.getEnabledFolderNote = () => null;
  assert.equal(notes.read(linked).icon, "🌍");
  assert.ok(suggestions("").has("📚"));
});

function explorerFixture() {
  const f = fixture();
  const { host, manager, vault } = f;
  const visits = [], native = [];
  const element = path => ({ querySelector: () => ({ dataset: { path }, querySelector: () => null }) });
  const roots = [element("Book"), element("missing"), element("a.canvas")];
  const folder = vault.get("Book");
  folder.children = [vault.get("note.md")];
  host.defineFileItem = function(file, id, unloading) {
    visits.push(id);
    return { id, category: file.children ? "folder" : "file", color: "red",
      items: file.children?.map(child => this.defineFileItem(child, child.path, unloading)) ?? null };
  };
  manager.containerEl = { findAll: () => roots };
  manager.refreshIcons = function(unloading) { native.push(unloading); return "native"; };
  manager.refreshChildIcons = function(files, elements, unloading) { this.last = files; return files; };
  return { ...f, visits, native, element, folder };
}

test("explorer resolves only mounted paths, including late children, without touching the folder", () => {
  const { manager, mount, dispose, folder, visits, native, element } = explorerFixture();
  const original = manager.refreshIcons;
  mount();
  manager.refreshIcons();
  assert.deepEqual(visits, ["Book", "a.canvas"]);
  assert.equal(folder.children.length, 1);
  const book = manager.last[0];
  assert.equal(book.icon, "📚");
  assert.equal(book.color, "red");
  assert.equal(manager.last[1].items, null);
  const branch = manager.refreshChildIcons(book.items, [element("note.md")]);
  assert.equal(branch[0].icon, "📚");
  assert.deepEqual(visits, ["Book", "a.canvas", "note.md"]);
  assert.equal(manager.refreshIcons(true), "native");
  assert.deepEqual(native, [true]);
  dispose();
  assert.equal(manager.refreshIcons, original);
});

test("unexpected tree types fall back once, missing methods and later wrappers stay native", () => {
  const { manager, host, mount, dispose, native } = explorerFixture();
  host.defineFileItem = function(file, id, unloading) { return { id }; };
  mount();
  manager.refreshIcons();
  manager.refreshIcons();
  assert.deepEqual(native, [undefined, undefined]);
  dispose();
  delete host.defineFileItem;
  const original = manager.refreshIcons;
  mount();
  assert.equal(manager.refreshIcons, original);
  dispose();
  host.defineFileItem = function(file, id, unloading) { throw Error("unused"); };
  mount();
  const prior = manager.refreshIcons;
  manager.refreshIcons = () => prior.call(manager);
  dispose();
  assert.equal(manager.refreshIcons(), "native");
});
