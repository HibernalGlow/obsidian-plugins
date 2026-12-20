const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function makeIcon() {
  const classes = new Set();
  const icon = {
    tagName: "SPAN",
    dataset: {},
    attributes: {},
    children: [],
    removed: false,
    textContent: "",
    tabIndex: 0,
    title: "",
    classList: {
      add: (...names) => names.forEach(name => classes.add(name)),
      remove: (...names) => names.forEach(name => classes.delete(name)),
      contains: name => classes.has(name),
    },
    set className(value) {
      classes.clear();
      for (const name of String(value).split(/\s+/).filter(Boolean)) classes.add(name);
    },
    get className() { return [...classes].join(" "); },
    setAttribute(name, value) { icon.attributes[name] = value; },
    append(...nodes) { icon.children.push(...nodes); },
    remove() { icon.removed = true; },
    querySelector() { return null; },
  };
  return icon;
}

function makeRow(path, folder) {
  const classes = new Set(folder ? ["nav-folder-title", "tree-item-self"] : ["nav-file-title", "tree-item-self"]);
  const toggled = [];
  const row = {
    dataset: { path },
    icon: null,
    inner: {},
    toggled,
    classList: {
      add: name => classes.add(name),
      remove: name => classes.delete(name),
      contains: name => classes.has(name),
      toggle: (name, force) => { toggled.push(name); return !!force; },
    },
    parentElement: { classList: { toggle: () => {} } },
    querySelector(selector) {
      if (selector === ":scope > .sy-tree-icon") return row.icon && !row.icon.removed ? row.icon : null;
      if (selector === ":scope > .tree-item-inner") return row.inner;
      return null;
    },
    insertBefore(node) {
      row.icon = node;
      node.closest = selector => {
        if (selector === ".sy-tree-icon[role=button]" && node.attributes.role === "button") return node;
        if (selector === ".nav-files-container") return row.root;
        if (selector === ".tree-item-self[data-path]") return row;
        return null;
      };
      return node;
    },
  };
  return row;
}

async function fixture({folderNotes = [], api = true, apiThrows = false, data = {notebooks: {Book: ""}}} = {}) {
  const events = {}, cleanup = [], frames = new Set(), roots = new Set(), icons = [];
  const warnings = [], panels = [], notices = [], saves = [];
  const on = (key, fn) => (events[key] ??= []).push(fn);
  const emit = (key, file) => (events[key] || []).forEach(callback => callback(file));
  const flush = () => { for (const fn of [...frames]) { frames.delete(fn); fn(); } };
  class TFile {
    constructor(path, frontmatter) {
      this.path = path;
      this.extension = "md";
      this.frontmatter = frontmatter;
    }
  }
  class TFolder { constructor(path) { this.path = path; } }
  class Plugin {
    loadData() { return data; }
    saveData(value) { saves.push(value); }
    register(fn) { cleanup.push(fn); }
    registerDomEvent() {}
    registerEvent() {}
  }
  const note = new TFile("Book/Note.md", {siyuan_id: "abc", icon: "📖"});
  const page = new TFile("Book/Page.md", {icon: "📝"});
  const files = new Map([
    ["Book", new TFolder("Book")],
    ["assets", new TFolder("assets")],
    ["Book/Note", new TFolder("Book/Note")],
    ["Book/Note.md", note],
    ["Book/Plain", new TFolder("Book/Plain")],
    ["Book/Empty", new TFolder("Book/Empty")],
    ["Book/Page.md", page],
  ]);
  const rows = [
    makeRow("Book", true),
    makeRow("assets", true),
    makeRow("Book/Note", true),
    makeRow("Book/Note.md", false),
    makeRow("Book/Plain", true),
    makeRow("Book/Empty", true),
    makeRow("Book/Page.md", false),
    makeRow("/", true),
  ];
  const document = {
    body: {tagName: "BODY", classList: {contains: () => false}},
    querySelectorAll: selector =>
      selector === ".sy-tree-icon" ? icons.filter(icon => !icon.removed) : [],
    createElement: () => {
      const icon = makeIcon();
      icons.push(icon);
      return icon;
    },
  };
  const listeners = {click: new Set(), keydown: new Set()};
  document.defaultView = {
    document,
    addEventListener(type, fn, capture) { assert.equal(capture, true); listeners[type].add(fn); },
    removeEventListener(type, fn, capture) { assert.equal(capture, true); listeners[type].delete(fn); }
  };
  const activate = (target, extra = {}) => {
    const event = {target, type: "click", button: 0, ...extra,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }};
    for (const fn of listeners[event.type]) fn(event);
    return !!(event.defaultPrevented && event.stopped);
  };
  class Modal {
    constructor(app) { this.app = app; this.modalEl = {isConnected: false}; }
    open() { this.modalEl.isConnected = true; panels.push(this); }
    close() { this.modalEl.isConnected = false; this.onClose?.(); }
  }
  const tree = { calls: 0, applySearchFilter() { this.calls++; } };
  const view = {
    navFileContainerEl: {
      ownerDocument: document,
      querySelectorAll: selector => selector === ".tree-item-self[data-path]" ? rows : document.querySelectorAll(selector),
    },
    fileItems: {},
    tree,
  };
  for (const row of rows) row.root = view.navFileContainerEl;
  const context = {
    module: {}, document, window: {}, console: {warn: (...args) => warnings.push(args)},
    require: () => ({TFile, TFolder, Plugin, Modal, setIcon() {}, getIcon: () => null,
      Notice: class { constructor(message) { notices.push(message); } }}),
    MutationObserver: class {
      constructor(fn) { this.notify = fn; }
      observe(root, options) { roots.add(root); root.observed = options; }
      disconnect() { roots.clear(); }
    },
    requestAnimationFrame(fn) { frames.add(fn); return fn; },
    cancelAnimationFrame(fn) { frames.delete(fn); },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("./main.js"), "utf8"), context);
  const p = new context.module.exports();
  let apiCalls = 0;
  const folderNotesPlugin = api ? {
    api: {
      version: "1.0.0",
      getEnabledFolderNote(path) {
        apiCalls++;
        if (apiThrows) throw new Error("incompatible");
        return folderNotes.includes(path) ? files.get(path + ".md") ?? null : null;
      },
    },
  } : {};
  const titleClicks = new Set();
  const containerEl = {
    ownerDocument: document,
    addEventListener(type, fn, capture) {
      if (type === "click" && capture) titleClicks.add(fn);
    },
    removeEventListener(type, fn, capture) {
      if (type === "click" && capture) titleClicks.delete(fn);
    }
  };
  p.app = {
    workspace: {
      on, onLayoutReady(fn) { fn(); }, getLeavesOfType: () => [{view}],
      containerEl, getActiveFile() { return null; },
    },
    plugins: {plugins: {"folder-notes": folderNotesPlugin}},
    metadataCache: {
      on, initialized: true,
      getFileCache: file => file.frontmatter ? {frontmatter: file.frontmatter} : null,
    },
    vault: {on, getAbstractFileByPath: path => files.get(path)},
    fileManager: {processFrontMatter(file, write) { write(file.frontmatter); }},
  };
  await p.onload();
  flush();
  return {
    p, view, tree, rows, icons, roots, frames, warnings, note, page, emit, flush, document, titleClicks,
    files, listeners, panels, activate, notices, saves, folderNotesPlugin,
    getApiCalls: () => apiCalls,
    row: path => rows.find(row => row.dataset.path === path),
    dispose() { cleanup.reverse().forEach(fn => fn()); },
  };
}

test("icons come from Folder notes API folder notes or native rows without touching the explorer filter", async () => {
  const {row, tree, rows, dispose} = await fixture({
    data: {notebooks: {Book: ""}, folders: {"Book/Plain": "🎀"}},
    folderNotes: ["Book/Note"],
  });
  const folderNote = row("Book/Note").icon;
  assert.equal(folderNote.textContent, "📖");
  assert.equal(JSON.parse(folderNote.dataset.key)[2], "Book/Note.md");
  assert.equal(row("Book/Plain").icon.textContent, "🎀");
  assert.equal(row("Book/Empty").icon.textContent, "📁");
  assert.equal(row("Book/Page.md").icon.textContent, "📝");
  assert.equal(row("/").icon, null);
  assert.equal(tree.calls, 0);
  for (const row of rows) assert.equal(row.toggled.length, 0);
  dispose();
});

test("missing or failing Folder notes API falls back to plain folder icons", async () => {
  const missing = await fixture({
    api: false,
    data: {notebooks: {Book: ""}, folders: {"Book/Note": "📚"}},
  });
  assert.equal(missing.row("Book/Note").icon.textContent, "📚");
  missing.dispose();

  const broken = await fixture({apiThrows: true});
  assert.equal(broken.row("Book/Note").icon.textContent, "📁");
  assert.equal(broken.row("Book/Plain").icon.textContent, "📁");
  assert.ok(broken.getApiCalls() > 1);
  assert.equal(broken.warnings.length, 1);
  broken.dispose();
});

test("edits refresh icons, injected icons are ignored and unload cleans up", async () => {
  const harness = await fixture({folderNotes: ["Book/Note"]});
  const {p, row, note, icons, roots, frames, emit, flush, dispose} = harness;
  assert.equal(row("Book/Note").icon.textContent, "📖");
  note.frontmatter = {siyuan_id: "abc", icon: "📘"};
  emit("changed", note);
  flush();
  assert.equal(row("Book/Note").icon.textContent, "📘");

  p.observer.notify([{addedNodes: [{nodeType: 1, classList: {contains: name => name === "sy-tree-icon"}}]}]);
  assert.equal(frames.size, 0);
  p.observer.notify([{type: "attributes"}]);
  assert.equal(frames.size, 1);
  flush();
  assert.equal(icons.filter(icon => !icon.removed).length > 0, true);

  dispose();
  assert.equal(roots.size, 0);
  assert.equal(frames.size, 0);
  assert.equal(icons.every(icon => icon.removed), true);
});

test("honors enable, detach and late load without inferring links from sibling files or the notebook", async () => {
  const links = [];
  const {row, p, frames, flush, document, view, note, dispose} = await fixture({
    data: {notebooks: {Book: "🌇"}}, folderNotes: links,
  });
  const folder = row("Book/Note");
  assert.equal(row("Book").icon.textContent, "🌇");
  assert.equal(folder.icon.textContent, "📁");
  assert.equal(row("assets").icon.attributes.role, undefined);
  assert.ok(view.navFileContainerEl.observed.attributeFilter.includes("class"));
  assert.ok(!document.body.observed.subtree);
  const changed = (target, oldValue) => p.observer.notify([
    {type: "attributes", attributeName: "class", target, oldValue},
  ]);
  changed(folder, "nav-folder-title qt-sortable");
  assert.equal(frames.size, 0);
  note.frontmatter = {};
  links.push("Book/Note");
  folder.classList.add("has-folder-note");
  changed(folder, "nav-folder-title");
  changed(document.body, "folder-notes-plugin");
  assert.equal(frames.size, 1);
  flush();
  assert.equal(folder.icon.textContent, "📑");
  links.pop();
  folder.classList.remove("has-folder-note");
  changed(folder, "nav-folder-title has-folder-note");
  flush();
  assert.equal(folder.icon.textContent, "📁");
  dispose();
});

test("uses the API target even with a custom filename, ignores incompatible APIs and stale files", async () => {
  const {row, p, page, folderNotesPlugin, files, dispose} = await fixture();
  const folder = row("Book/Note");
  const api = folderNotesPlugin.api;
  api.getEnabledFolderNote = path => path === "Book/Note" ? page : null;
  p.render();
  assert.equal(folder.icon.textContent, "📝");
  assert.equal(JSON.parse(folder.icon.dataset.key)[2], page.path);
  api.version = "2.0.0";
  p.render();
  assert.equal(folder.icon.textContent, "📁");
  api.version = "1.0.0";
  page.extension = "canvas";
  p.render();
  assert.equal(folder.icon.textContent, "📁");
  page.extension = "md";
  files.delete(page.path);
  p.render();
  assert.equal(folder.icon.textContent, "📁");
  dispose();
});

test("only an icon opens the editor and a changed Folder notes target blocks stale writes in both directions", async () => {
  const links = ["Book/Note"];
  const {row, activate, panels, notices, note, saves, dispose} = await fixture({folderNotes: links});
  const folder = row("Book/Note");
  for (const target of [folder, folder.inner, {closest: () => null}, row("assets").icon])
    assert.equal(activate(target), false);
  for (const extra of [{button: 2}, {type: "keydown", key: "ArrowDown"}, {defaultPrevented: true}])
    assert.equal(activate(folder.icon, extra), false);
  assert.equal(activate(folder.icon), true);
  assert.equal(panels[0].file, note);
  links.pop();
  await panels[0].apply("🍃");
  assert.match(notices[0], /关联已变更/);
  assert.equal(note.frontmatter.icon, "📖");
  panels[0].close();
  // The DOM still carries the former note's key before the next frame.
  assert.equal(activate(folder.icon, {type: "keydown", key: "Enter"}), true);
  assert.equal(panels[1].file.path, "Book/Note");
  links.push("Book/Note");
  await panels[1].apply("🍃");
  assert.match(notices[1], /关联已变更/);
  assert.equal(saves.length, 0);
  panels[1].close();
  assert.equal(activate(folder.icon, {type: "keydown", key: " "}), true);
  await panels[2].apply("🎀");
  assert.deepEqual(note.frontmatter, {siyuan_id: "abc", icon: "🎀"});
  assert.equal(saves.length, 0);
  dispose();
});

test("a replaced explorer releases listeners and dialogs, and remounting adds only one handler", async () => {
  const {p, row, view, activate, panels, listeners, dispose} = await fixture();
  const root = view.navFileContainerEl;
  activate(row("Book/Plain").icon);
  view.navFileContainerEl = null;
  p.render();
  assert.equal(panels[0].modalEl.isConnected, false);
  assert.equal(listeners.click.size, 0);
  assert.equal(listeners.keydown.size, 0);
  view.navFileContainerEl = root;
  p.render();
  p.render();
  assert.equal(listeners.click.size, 1);
  assert.equal(listeners.keydown.size, 1);
  assert.ok(activate(row("Book/Plain").icon));
  assert.equal(panels.length, 2);
  dispose();
  assert.equal(listeners.click.size, 0);
  assert.equal(listeners.keydown.size, 0);
  assert.equal(panels[1].modalEl.isConnected, false);
});

function titlePanel() {
  const panels = [], notices = [], listeners = new Set();
  class TFile {}
  class Modal {
    constructor(app) { this.app = app; this.modalEl = {isConnected:false}; }
    open() { this.modalEl.isConnected = true; panels.push(this); }
    close() { this.modalEl.isConnected = false; this.onClose?.(); }
  }
  const context = {
    module:{}, require:()=>({ TFile, Modal, TFolder:class {}, Plugin:class {},
      Notice:class { constructor(message) { notices.push(message); } } })
  };
  const source = fs.readFileSync(require.resolve("./main.js"), "utf8");
  vm.runInNewContext(source + "\nthis.mount = mountTitleEmoji", context);
  const root = {
    addEventListener(type,cb,capture) { assert.equal(type,"click"); assert.equal(capture,true); listeners.add(cb); },
    removeEventListener(type,cb,capture) { if (type==="click" && capture) listeners.delete(cb); }
  };
  const file = Object.assign(new TFile(),{extension:"md", path:"Book/Note.md"});
  const fm = {icon:"💥",title:"Unchanged"};
  const view = {file, getViewType:()=>"markdown", contentEl:{}};
  const icon = {closest:()=>view.contentEl, querySelector:()=>({textContent:"💥"})};
  const app = {
    plugins:{getPlugin:()=>({settings:{enableIcon:true,iconProperty:"icon"}})},
    workspace:{activeLeaf:{view},getActiveFile:()=>file},
    vault:{getAbstractFileByPath:()=>file},
    metadataCache:{getFileCache:()=>({frontmatter:fm})},
    fileManager:{processFrontMatter(target,write) { assert.equal(target,file); write(fm); }}
  };
  function tap(options={}) {
    const event = {button:0, detail:1, target:{closest:()=>icon},
      preventDefault(){this.defaultPrevented=true;}, stopPropagation(){this.stopped=true;}, ...options};
    listeners.forEach(cb=>cb(event));
    return !!event.defaultPrevented && !!event.stopped;
  }
  const mount = () => context.mount({app},root);
  return {panels, notices, app, file, fm, icon, tap, mount, dispose:mount()};
}

test("title taps reuse the dialog, cancel without editing, release on unload and allow remount", () => {
  const {panels,tap,fm,dispose,mount} = titlePanel();
  assert.ok(tap());
  tap();
  assert.equal(panels.length,1);
  panels[0].close();
  assert.equal(fm.icon,"💥");
  assert.ok(tap());
  dispose(); dispose();
  assert.equal(panels[1].modalEl.isConnected,false);
  assert.equal(tap(),false);
  const again = mount();
  assert.ok(tap());
  assert.equal(panels.length,3);
  again();
});

test("unrelated, embedded, protected, stale and unsupported title taps keep their native behavior", () => {
  const {panels,tap,icon,file,fm,app,dispose} = titlePanel();
  for (const option of [{target:{}},{button:2},{ctrlKey:true},{detail:2},{defaultPrevented:true}])
    assert.equal(tap(option),false);
  const location = icon.closest;
  icon.closest = ()=>({});
  assert.equal(tap(),false);
  icon.closest = location;
  for (const value of ["date","📌","💥💥",null]) {
    fm.icon = value;
    assert.equal(tap(),false);
  }
  fm.icon = "💥";
  file.path = "_思源原档/Note.md";
  assert.equal(tap(),false);
  file.path = "Note.md";
  app.plugins = {};
  assert.equal(tap(),false);
  app.plugins = {getPlugin:()=>({settings:{enableIcon:false,iconProperty:"icon"}})};
  assert.equal(tap(),false);
  assert.equal(panels.length,0);
  dispose();
});

test("save writes only the current note icon and rejects an intervening edit", async () => {
  const {panels,tap,fm,notices,dispose} = titlePanel();
  tap();
  fm.icon = "🌱";
  await panels[0].apply("📚");
  assert.equal(fm.icon,"🌱");
  assert.match(notices[0],/图标已变更/);
  fm.icon = "💥";
  await panels[0].apply("📚");
  assert.deepEqual(fm,{icon:"📚",title:"Unchanged"});
  assert.equal(panels[0].modalEl.isConnected,false);
  dispose();
});

test("desktop loads the title picker, opens it for the active note and respects opt-out", async () => {
  const {p, note, titleClicks, panels, dispose} = await fixture();
  assert.equal(titleClicks.size, 1);
  const contentEl = {};
  p.app.workspace.activeLeaf = {view: {file: note, contentEl, getViewType: () => "markdown"}};
  p.app.workspace.getActiveFile = () => note;
  p.app.plugins.getPlugin = id => id === "pretty-properties"
    ? {settings: {enableIcon: true, iconProperty: "icon"}} : null;
  const icon = {closest: () => contentEl, querySelector: () => ({textContent: note.frontmatter.icon})};
  const click = {target: {closest: () => icon}, button: 0, detail: 1,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }};
  for (const handler of titleClicks) handler(click);
  assert.equal(panels.length, 1);
  assert.equal(panels[0].file, note);
  assert.ok(click.defaultPrevented && click.stopped);
  dispose();
  assert.equal(titleClicks.size, 0);
  assert.equal(panels[0].modalEl.isConnected, false);
  const off = await fixture({data: {titleEmoji: false}});
  assert.equal(off.titleClicks.size, 0);
  off.dispose();
});

test("Iconic tab API opens the classic picker only for live Markdown notes", async () => {
  const { p, note, files, panels, dispose } = await fixture();
  assert.equal(p.iconEditorApi.version, 1);
  const canvas = new note.constructor("a.canvas");
  canvas.extension = "canvas";
  files.set("a.canvas", canvas);
  const protectedNote = new note.constructor("assets/x.md");
  files.set("assets/x.md", protectedNote);
  for (const file of [files.get("Book"), canvas, protectedNote, new note.constructor("Book/Note.md")])
    assert.equal(p.iconEditorApi.open(file), false);
  assert.equal(panels.length, 0);
  assert.equal(p.iconEditorApi.open(note), true);
  assert.equal(panels.length, 1);
  assert.equal(panels[0].file, note);
  assert.equal(p.iconEditorApi.open(note), true);
  assert.equal(panels.length, 1);
  panels[0].close();
  assert.equal(p.iconEditorApi.open(note), true);
  assert.equal(panels.length, 2);
  dispose();
  assert.equal(p.iconEditorApi, undefined);
  assert.equal(panels[1].modalEl.isConnected, false);
});

test("Iconic owns the explorer, while title Emoji still use the classic picker", async () => {
  const { p, note, row, roots, titleClicks, panels, dispose } = await fixture();
  let iconic = {};
  p.app.plugins.getPlugin = id => id === "iconic" ? iconic :
    id === "pretty-properties" ? {settings: {enableIcon: true, iconProperty: "icon"}} : null;
  p.render();
  assert.equal(roots.size, 0);
  assert.equal(p.editors.size, 0);
  assert.equal(titleClicks.size, 1);
  const contentEl = {};
  p.app.workspace.activeLeaf = {view: {file: note, contentEl, getViewType: () => "markdown"}};
  p.app.workspace.getActiveFile = () => note;
  const icon = {closest: () => contentEl, querySelector: () => ({textContent: note.frontmatter.icon})};
  const event = {target: {closest: () => icon}, button: 0, detail: 1,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}};
  assert.equal(p.titleEmojiApi.version, 1);
  assert.ok(p.titleEmojiApi.open(event));
  for (const handler of titleClicks) handler(event);
  assert.equal(panels.length, 1);
  assert.equal(panels[0].file, note);
  iconic = null;
  p.render();
  assert.ok(roots.size);
  assert.ok(row("Book/Note.md").icon);
  dispose();
  assert.equal(p.titleEmojiApi, undefined);
  assert.equal(panels[0].modalEl.isConnected, false);
});
