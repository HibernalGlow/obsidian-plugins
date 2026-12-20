const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

// Minimal Obsidian stub for isolated unit tests.
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "obsidian") {
    class Plugin {
      constructor(app, manifest) {
        this.app = app;
        this.manifest = manifest;
        this._cleanups = [];
        this._commands = [];
        this._settingTabs = [];
      }
      register(fn) { this._cleanups.push(fn); }
      registerEvent(ref) { this._cleanups.push(() => ref?.off?.()); }
      addCommand(cmd) { this._commands.push(cmd); return cmd; }
      addSettingTab(tab) { this._settingTabs.push(tab); }
      async loadData() { return this._stored ?? null; }
      async saveData(data) { this._stored = JSON.parse(JSON.stringify(data)); }
      unload() { while (this._cleanups.length) this._cleanups.pop()(); }
    }
    class PluginSettingTab {
      constructor(app, plugin) { this.app = app; this.plugin = plugin; }
    }
    class Setting {
      constructor() {}
      setName() { return this; }
      setDesc() { return this; }
      addDropdown(cb) {
        cb({ addOption() { return this; }, setValue() { return this; }, onChange() { return this; } });
        return this;
      }
    }
    const setIcon = (el, name) => {
      el.dataset.icon = name;
      el.iconWrites = (el.iconWrites || 0) + 1;
      // Obsidian replaces the SVG, which generates childList mutations.
      el.ownerDocument.iconChanged?.(el);
    };
    return { Plugin, PluginSettingTab, Setting, setIcon };
  }
  return origLoad.apply(this, arguments);
};

const CanvasPanModePlugin = require("./main.js");
const {
  normalizeSettings,
  nextBoardTheme,
  canPanCanvas,
  panCanvas,
  isMiroNonSelectToolActive,
  isPannableCanvasTarget
} = CanvasPanModePlugin._internals;

class FakeClassList {
  constructor() { this.set = new Set(); }
  add(...names) { for (const n of names) this.set.add(n); }
  remove(...names) { for (const n of names) this.set.delete(n); }
  toggle(name, force) {
    if (force === undefined) return this.set.has(name) ? (this.set.delete(name), false) : (this.set.add(name), true);
    if (force) this.set.add(name);
    else this.set.delete(name);
    return force;
  }
  contains(name) { return this.set.has(name); }
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName.toUpperCase();
    this.nodeType = 1;
    this.ownerDocument = ownerDocument;
    this.parentElement = null;
    this.children = [];
    this.classList = new FakeClassList();
    this.dataset = {};
    this.attributes = {};
    this._listeners = [];
    this.blurred = false;
    this.hidden = false;
  }
  set className(val) {
    this.classList.set = new Set(String(val).split(/\s+/).filter(Boolean));
  }
  get className() { return [...this.classList.set].join(" "); }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k] ?? null; }
  appendChild(child) {
    if (child.parentElement) child.remove();
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  insertBefore(child, ref) {
    if (child.parentElement) child.remove();
    child.parentElement = this;
    const idx = this.children.indexOf(ref);
    if (idx >= 0) this.children.splice(idx, 0, child);
    else this.children.push(child);
    return child;
  }
  querySelector(selector) {
    if (selector === '.miro-canvas-tools button[data-tool="select"]') {
      const tools = this._findByClass("miro-canvas-tools");
      if (!tools) return null;
      return tools._find(el => el.tagName === "BUTTON" && el.attributes["data-tool"] === "select");
    }
    if (selector === ".miro-canvas-dock__bar") {
      return this._findByClass("miro-canvas-dock__bar");
    }
    return null;
  }
  _findByClass(cls) {
    return this._find(el => el.classList.contains(cls));
  }
  _find(pred) {
    for (const c of this.children) {
      if (pred(c)) return c;
      const found = c._find(pred);
      if (found) return found;
    }
    return null;
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter(c => c !== this);
    this.parentElement = null;
  }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }
  matches(selector) {
    return selector.split(",").map(s => s.trim()).some(part => {
      if (part.includes(".") && !part.startsWith(".")) return false;
      if (part.startsWith(".")) {
        const classes = part.slice(1).split(".");
        return classes.every(c => this.classList.contains(c));
      }
      if (part.startsWith("[role=")) {
        const val = part.slice(7, -2);
        return this.attributes.role === val;
      }
      if (part.startsWith("[contenteditable]")) {
        return this.attributes.contenteditable !== undefined && this.attributes.contenteditable !== "false";
      }
      return this.tagName.toLowerCase() === part.toLowerCase();
    });
  }
  closest(selector) {
    let cur = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  addEventListener(type, fn, opts) {
    const capture = typeof opts === "boolean" ? opts : !!opts?.capture;
    const signal = typeof opts === "object" ? opts?.signal : null;
    const entry = { type, fn, capture };
    this._listeners.push(entry);
    if (signal) {
      signal.addEventListener("abort", () => {
        this._listeners = this._listeners.filter(l => l !== entry);
      }, { once: true });
    }
  }
  dispatch(event) {
    event.target = event.target || this;
    const win = this.ownerDocument.defaultView;
    const doc = this.ownerDocument;
    const path = [];
    let cur = this;
    while (cur) { path.push(cur); cur = cur.parentElement; }

    for (const host of [win, doc]) {
      for (const l of [...host._listeners]) {
        if (l.type === event.type && l.capture) {
          l.fn(event);
          if (event.immediateStopped) return;
        }
      }
      if (event.stopped) return;
    }
    for (let i = path.length - 1; i >= 0; i--) {
      for (const l of [...path[i]._listeners]) {
        if (l.type === event.type && l.capture) {
          l.fn(event);
          if (event.immediateStopped) return;
        }
      }
      if (event.stopped) return;
    }
    for (let i = 0; i < path.length; i++) {
      for (const l of [...path[i]._listeners]) {
        if (l.type === event.type && !l.capture) {
          l.fn(event);
          if (event.immediateStopped) return;
        }
      }
      if (event.stopped) return;
    }
  }
  blur() { this.blurred = true; }
}

function makeEvent(type, props = {}) {
  return {
    type,
    button: 0,
    pointerType: "mouse",
    pointerId: 1,
    clientX: 0,
    clientY: 0,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    defaultPrevented: false,
    stopped: false,
    immediateStopped: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.stopped = true; },
    stopImmediatePropagation() { this.stopped = true; this.immediateStopped = true; },
    ...props
  };
}

function createHarness(initialMode = undefined, miroPlugin = null) {
  const makeHost = () => ({
    _listeners: [],
    addEventListener(type, fn, opts) {
      const capture = typeof opts === "boolean" ? opts : !!opts?.capture;
      const signal = typeof opts === "object" ? opts?.signal : null;
      const entry = { type, fn, capture };
      this._listeners.push(entry);
      if (signal) {
        signal.addEventListener("abort", () => {
          this._listeners = this._listeners.filter(l => l !== entry);
        }, { once: true });
      }
    },
    dispatch(event) {
      for (const l of [...this._listeners]) {
        if (l.type === event.type) l.fn(event);
      }
    },
    listenerCount() { return this._listeners.length; }
  });

  const win = { ...makeHost(), AbortController };
  const doc = {
    ...makeHost(),
    defaultView: win,
    body: null,
    activeElement: null,
    createElement(tag) { return new FakeElement(tag, doc); }
  };
  doc.body = new FakeElement("body", doc);

  const makeLeaf = (tx = 0, ty = 0, tZoom = 0) => {
    const containerEl = new FakeElement("div", doc);
    containerEl.className = "view-content";
    const wrapperEl = new FakeElement("div", doc);
    wrapperEl.className = "canvas-wrapper";
    const canvasEl = new FakeElement("div", doc);
    canvasEl.className = "canvas";
    wrapperEl.appendChild(canvasEl);
    containerEl.appendChild(wrapperEl);

    const nodeEl = new FakeElement("div", doc);
    nodeEl.className = "canvas-node miro-canvas-locked";
    const nodeContentEl = new FakeElement("div", doc);
    nodeContentEl.className = "canvas-node-content";
    nodeEl.appendChild(nodeContentEl);
    canvasEl.appendChild(nodeEl);

    const calls = [];
    let deselected = 0;
    const canvas = {
      wrapperEl,
      tx,
      ty,
      tZoom,
      setViewport(nextTx, nextTy, nextZoom) {
        this.tx = nextTx;
        this.ty = nextTy;
        this.tZoom = nextZoom;
        calls.push({ tx: nextTx, ty: nextTy, tZoom: nextZoom });
      },
      deselectAll() { deselected++; }
    };
    return {
      isDeferred: false,
      view: { containerEl, contentEl: containerEl, canvas },
      wrapperEl,
      canvasEl,
      nodeEl,
      nodeContentEl,
      canvas,
      calls,
      getDeselected: () => deselected
    };
  };

  const leaf = makeLeaf(100, 200, 1); // zoom = 2^1 = 2
  const leaves = [leaf];
  const wsHandlers = [];
  const app = {
    plugins: { getPlugin: (id) => (id === "miro-canvas" ? miroPlugin : null) },
    workspace: {
      activeLeaf: leaf,
      on(name, cb) {
        const entry = { name, cb };
        wsHandlers.push(entry);
        return { off: () => { const i = wsHandlers.indexOf(entry); if (i >= 0) wsHandlers.splice(i, 1); } };
      },
      onLayoutReady(cb) { cb(); },
      getLeavesOfType(type) { return type === "canvas" ? leaves : []; }
    }
  };

  const plugin = new CanvasPanModePlugin(app, require("./manifest.json"));
  if (initialMode !== undefined) plugin._stored = { mode: initialMode };
  return { win, doc, app, plugin, leaf, leaves, makeLeaf };
}

test("normalizeSettings defaults invalid data to pan and preserves select", () => {
  assert.deepEqual(normalizeSettings(null), { mode: "pan" });
  assert.deepEqual(normalizeSettings({ mode: "unknown" }), { mode: "pan" });
  assert.deepEqual(normalizeSettings({ mode: "select" }), { mode: "select" });
  assert.deepEqual(normalizeSettings({ mode: "pan" }), { mode: "pan" });
});

test("nextBoardTheme cycles system -> light -> dark -> system", () => {
  assert.equal(nextBoardTheme("system"), "light");
  assert.equal(nextBoardTheme("light"), "dark");
  assert.equal(nextBoardTheme("dark"), "system");
  assert.equal(nextBoardTheme("invalid"), "light");
});

test("panCanvas converts screen deltas by log2 zoom and updates native viewport", () => {
  const calls = [];
  const canvas = {
    tx: 100,
    ty: 50,
    tZoom: 1,
    setViewport(tx, ty, tZoom) {
      this.tx = tx;
      this.ty = ty;
      this.tZoom = tZoom;
      calls.push([tx, ty, tZoom]);
    }
  };
  assert.equal(canPanCanvas(canvas), true);
  assert.equal(panCanvas(canvas, 40, -20), true);
  assert.deepEqual(calls, [[80, 60, 1]]);
});

test("isPannableCanvasTarget allows blank canvas and non-editing/locked nodes, rejects controls, links, and active editors", () => {
  const { doc, leaf } = createHarness();
  assert.equal(isPannableCanvasTarget(leaf.wrapperEl, leaf.wrapperEl), true);
  assert.equal(isPannableCanvasTarget(leaf.nodeContentEl, leaf.wrapperEl), true);

  const link = new FakeElement("a", doc);
  leaf.nodeContentEl.appendChild(link);
  assert.equal(isPannableCanvasTarget(link, leaf.wrapperEl), false);

  leaf.nodeEl.classList.add("is-editing");
  assert.equal(isPannableCanvasTarget(leaf.nodeContentEl, leaf.wrapperEl), false);
});

test("Pan mode runs ahead of document-level capture handlers on locked cards and suppresses trailing click", async () => {
  const { win, doc, plugin, leaf } = createHarness("pan");
  let docPointerSeen = 0;
  let docMouseSeen = 0;
  let docClickSeen = 0;
  doc.addEventListener("pointerdown", () => { docPointerSeen++; }, true);
  doc.addEventListener("mousedown", () => { docMouseSeen++; }, true);
  doc.addEventListener("click", () => { docClickSeen++; }, true);

  await plugin.onload();

  const down = makeEvent("pointerdown", { clientX: 50, clientY: 60 });
  leaf.nodeContentEl.dispatch(down);
  assert.equal(down.defaultPrevented, true);
  assert.equal(down.immediateStopped, true);
  assert.equal(docPointerSeen, 0);

  const mdown = makeEvent("mousedown", { clientX: 50, clientY: 60 });
  leaf.nodeContentEl.dispatch(mdown);
  assert.equal(mdown.defaultPrevented, true);
  assert.equal(docMouseSeen, 0);

  win.dispatch(makeEvent("pointermove", { clientX: 90, clientY: 40 }));
  assert.equal(leaf.wrapperEl.classList.contains("cpm-is-panning"), true);
  assert.equal(leaf.canvas.tx, 80);
  assert.equal(leaf.canvas.ty, 210);

  win.dispatch(makeEvent("pointerup", { clientX: 90, clientY: 40 }));
  assert.equal(leaf.wrapperEl.classList.contains("cpm-is-panning"), false);

  const trailingClick = makeEvent("click", { clientX: 90, clientY: 40 });
  leaf.nodeContentEl.dispatch(trailingClick);
  assert.equal(trailingClick.defaultPrevented, true);
  assert.equal(docClickSeen, 0);
});

test("Pan mode lets double-click on a card pass through to enter edit mode", async () => {
  const { win, doc, plugin, leaf } = createHarness("pan");
  let docPointerSeen = 0;
  let docMouseSeen = 0;
  let docDblClickSeen = 0;
  doc.addEventListener("pointerdown", () => { docPointerSeen++; }, true);
  doc.addEventListener("mousedown", () => { docMouseSeen++; }, true);
  doc.addEventListener("dblclick", () => { docDblClickSeen++; }, true);

  await plugin.onload();

  const tap1 = makeEvent("pointerdown", { clientX: 50, clientY: 60 });
  leaf.nodeContentEl.dispatch(tap1);
  assert.equal(tap1.defaultPrevented, true);
  win.dispatch(makeEvent("pointerup", { clientX: 50, clientY: 60 }));
  assert.equal(docPointerSeen, 0);

  const tap2 = makeEvent("pointerdown", { clientX: 52, clientY: 61 });
  leaf.nodeContentEl.dispatch(tap2);
  assert.equal(tap2.defaultPrevented, false);
  assert.equal(docPointerSeen, 1);

  const mdown2 = makeEvent("mousedown", { clientX: 52, clientY: 61, detail: 2 });
  leaf.nodeContentEl.dispatch(mdown2);
  assert.equal(mdown2.defaultPrevented, false);
  assert.equal(docMouseSeen, 1);

  const dbl = makeEvent("dblclick", { clientX: 52, clientY: 61, detail: 2 });
  leaf.nodeContentEl.dispatch(dbl);
  assert.equal(dbl.defaultPrevented, false);
  assert.equal(docDblClickSeen, 1);
});

test("Single mode button toggles pan <-> select and persists mode", async () => {
  const { plugin, leaf } = createHarness("pan");
  await plugin.onload();

  const group = leaf.wrapperEl.children.find(c => c.classList.contains("cpm-toggle-group"));
  assert.ok(group);
  const modeBtn = group.children.find(c => c.classList.contains("cpm-mode-btn"));
  assert.ok(modeBtn);
  assert.equal(modeBtn.dataset.mode, "pan");
  assert.equal(modeBtn.dataset.icon, "hand");

  modeBtn.dispatch(makeEvent("click"));
  assert.equal(plugin.getMode(), "select");
  assert.deepEqual(plugin._stored, { mode: "select" });
  assert.equal(modeBtn.dataset.mode, "select");
  assert.equal(modeBtn.dataset.icon, "mouse-pointer-2");
  assert.equal(leaf.wrapperEl.classList.contains("cpm-mode-pan"), false);

  modeBtn.dispatch(makeEvent("click"));
  assert.equal(plugin.getMode(), "pan");
  assert.equal(modeBtn.dataset.mode, "pan");
  assert.equal(modeBtn.dataset.icon, "hand");
});

test("Theme button cycles Miro board theme system -> light -> dark -> system and hides without Miro", async () => {
  const hNoMiro = createHarness("pan", null);
  await hNoMiro.plugin.onload();
  const groupNoMiro = hNoMiro.leaf.wrapperEl.children.find(c => c.classList.contains("cpm-toggle-group"));
  const themeBtnHidden = groupNoMiro.children.find(c => c.classList.contains("cpm-theme-btn"));
  assert.equal(themeBtnHidden.hidden, true);

  const history = [];
  const session = {
    armedTool: "select",
    appearance: { settings: { displayTheme: "system" } },
    setTheme(next) {
      history.push(next);
      this.appearance.settings.displayTheme = next;
    }
  };
  const miro = { m1Session: session, currentCanvasView: null };
  const { plugin, leaf } = createHarness("pan", miro);
  miro.currentCanvasView = leaf.view;
  await plugin.onload();

  const group = leaf.wrapperEl.children.find(c => c.classList.contains("cpm-toggle-group"));
  const themeBtn = group.children.find(c => c.classList.contains("cpm-theme-btn"));
  assert.equal(themeBtn.hidden, false);
  assert.equal(themeBtn.dataset.theme, "system");
  assert.equal(themeBtn.dataset.icon, "monitor");

  themeBtn.dispatch(makeEvent("click"));
  assert.equal(themeBtn.dataset.theme, "light");
  assert.equal(themeBtn.dataset.icon, "sun");

  themeBtn.dispatch(makeEvent("click"));
  assert.equal(themeBtn.dataset.theme, "dark");
  assert.equal(themeBtn.dataset.icon, "moon");

  themeBtn.dispatch(makeEvent("click"));
  assert.equal(themeBtn.dataset.theme, "system");
  assert.equal(themeBtn.dataset.icon, "monitor");
  assert.deepEqual(history, ["light", "dark", "system"]);
});

test("Coexists with Miro Canvas: yields when a non-select Miro tool is armed", async () => {
  const miro = { m1Session: { armedTool: "pen" } };
  const { plugin, leaf } = createHarness("pan", miro);
  await plugin.onload();

  assert.equal(isMiroNonSelectToolActive(plugin.app), true);
  const penDown = makeEvent("pointerdown", { clientX: 10, clientY: 10 });
  leaf.canvasEl.dispatch(penDown);
  assert.equal(penDown.defaultPrevented, false);

  miro.m1Session.armedTool = "select";
  assert.equal(isMiroNonSelectToolActive(plugin.app), false);
  const selectToolDown = makeEvent("pointerdown", { clientX: 10, clientY: 10 });
  leaf.canvasEl.dispatch(selectToolDown);
  assert.equal(selectToolDown.defaultPrevented, true);
});

test("Unload removes toggle UI, classes, and event listeners cleanly", async () => {
  const { win, plugin, leaf } = createHarness("pan");
  await plugin.onload();

  assert.ok(leaf.wrapperEl.children.some(c => c.classList.contains("cpm-toggle-group")));
  plugin.unload();

  assert.equal(leaf.wrapperEl.children.some(c => c.classList.contains("cpm-toggle-group")), false);
  assert.equal(leaf.wrapperEl.classList.contains("cpm-mode-pan"), false);
  assert.equal(win.listenerCount(), 0);
});

test("Fuses mode button into Miro toolbar first slot and docks theme button into bottom-right dock bar", async () => {
  const session = {
    armedTool: "select",
    appearance: { settings: { displayTheme: "system" } },
    setTheme(next) { this.appearance.settings.displayTheme = next; }
  };
  const miro = { m1Session: session, currentCanvasView: null };
  const { doc, plugin, leaf } = createHarness("pan", miro);
  miro.currentCanvasView = leaf.view;

  // Build simulated Miro toolbar + bottom-right dock
  const tools = new FakeElement("div", doc);
  tools.className = "miro-canvas-toolbar miro-canvas-tools";
  const bar = new FakeElement("div", doc);
  bar.className = "miro-canvas-toolbar__bar";
  const nativeSelect = new FakeElement("button", doc);
  nativeSelect.setAttribute("data-tool", "select");
  bar.appendChild(nativeSelect);
  tools.appendChild(bar);
  leaf.wrapperEl.appendChild(tools);

  const dockBar = new FakeElement("div", doc);
  dockBar.className = "miro-canvas-dock__bar";
  leaf.wrapperEl.appendChild(dockBar);

  await plugin.onload();

  assert.equal(leaf.wrapperEl.classList.contains("cpm-has-integrated-mode"), true);
  assert.equal(bar.children[0].classList.contains("cpm-mode-btn"), true);
  assert.equal(bar.children[1], nativeSelect);
  assert.equal(dockBar.children.length, 1);
  assert.equal(dockBar.children[0].classList.contains("cpm-dock-theme-group"), true);
  const fallbackGroup = leaf.wrapperEl.children.find(c => c.classList.contains("cpm-toggle-group"));
  assert.equal(fallbackGroup.hidden, true);

  plugin.unload();
  assert.equal(leaf.wrapperEl.classList.contains("cpm-has-integrated-mode"), false);
  assert.equal(bar.children.length, 1);
  assert.equal(dockBar.children.length, 0);
});

function observeHarness() {
  const session = { appearance: { settings: { displayTheme: "system" } }, setTheme() {} };
  const miro = { m1Session: session };
  const h = createHarness("pan", miro);
  miro.currentCanvasView = h.leaf.view;
  const watched = new Map();
  const pending = [];
  let callback;
  h.win.MutationObserver = class {
    constructor(fn) { callback = fn; }
    observe(el, options) { watched.set(el, options); }
    disconnect() { watched.clear(); pending.length = 0; }
  };
  function change(target, addedNodes = [], removedNodes = [], attributeName) {
    for (const [el, options] of watched) {
      if (el !== target && !(options.subtree && el.contains(target))) continue;
      if (attributeName ? !options.attributeFilter?.includes(attributeName) : !options.childList) continue;
      pending.push({ type: attributeName ? "attributes" : "childList", target, addedNodes, removedNodes });
      return;
    }
  }
  h.doc.iconChanged = el => change(el, [h.doc.createElement("svg")]);
  function flush() {
    let count = 0;
    while (pending.length) {
      assert.ok(++count <= 5, "icon redraw loop did not settle");
      callback(pending.splice(0));
    }
    return count;
  }
  return { ...h, session, watched, change, flush };
}

test("Miro icon updates settle and 100 board changes never reach the controls observer", async () => {
  const { leaf, plugin, doc, flush, watched, change } = observeHarness();
  await plugin.onload();
  const theme = leaf.wrapperEl._findByClass("cpm-theme-btn");
  const mode = leaf.wrapperEl._findByClass("cpm-mode-btn");
  change(leaf.wrapperEl, [doc.createElement("div")]);
  assert.equal(flush(), 1);
  for (let i = 0; i < 100; ++i) change(leaf.nodeContentEl, [doc.createElement("div")]);
  assert.equal(flush(), 0);
  plugin.refresh();
  assert.equal(theme.iconWrites, 1);
  assert.equal(mode.iconWrites, 1);
  assert.equal(flush(), 0);
  plugin.unload();
  assert.equal(watched.size, 0);
});

test("late Miro panels, theme attributes, panel rebuild and native fallback preserve controls", async () => {
  const { leaf, plugin, doc, session, flush, watched, change } = observeHarness();
  const root = leaf.wrapperEl;
  await plugin.onload();
  const mode = root._findByClass("cpm-mode-btn");
  const theme = root._findByClass("cpm-theme-btn");
  const tools = doc.createElement("div");
  tools.className = "miro-canvas-tools";
  const dock = doc.createElement("aside");
  dock.className = "miro-canvas-dock";
  root.appendChild(tools);
  root.appendChild(dock);
  change(root, [tools, dock]);
  flush();
  assert.equal(watched.size, 3);
  const select = doc.createElement("button");
  select.setAttribute("data-tool", "select");
  const bar = doc.createElement("div");
  bar.className = "miro-canvas-dock__bar";
  tools.appendChild(select);
  dock.appendChild(bar);
  change(tools, [select]);
  change(dock, [bar]);
  assert.equal(flush(), 1);
  assert.equal(tools.children[0], mode);
  assert.ok(bar.contains(theme));
  session.appearance.settings.displayTheme = "dark";
  change(root, [], [], "data-miro-canvas-theme");
  assert.equal(flush(), 2);
  assert.equal(theme.dataset.icon, "moon");
  change(root, [], [], "data-miro-canvas-theme");
  flush();
  assert.equal(theme.iconWrites, 2);
  const next = doc.createElement("div");
  next.className = bar.className;
  bar.remove();
  dock.appendChild(next);
  change(dock, [next], [bar]);
  flush();
  assert.ok(next.contains(theme));
  tools.remove();
  dock.remove();
  plugin.app.plugins.getPlugin("miro-canvas").m1Session = null;
  change(root, [], [tools, dock]);
  flush();
  assert.equal(watched.size, 1);
  assert.equal(mode.parentElement, root._findByClass("cpm-toggle-group"));
  assert.equal(theme.hidden, true);
  plugin.unload();
  assert.equal(watched.size, 0);
  assert.equal(root._findByClass("cpm-mode-btn"), null);
});
