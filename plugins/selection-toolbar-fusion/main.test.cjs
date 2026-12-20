const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

function element() {
  const attrs = new Map(), classes = new Set(), styles = new Map();
  return {
    nodeType: 1,
    style: { getPropertyValue: k => styles.get(k), setProperty: (k, v) => styles.set(k, v),
      removeProperty: k => styles.delete(k) },
    classList: { add: k => classes.add(k), remove: k => classes.delete(k),
      contains: k => classes.has(k), toggle: (k, v) => v ? classes.add(k) : classes.delete(k) },
    getAttribute: k => attrs.get(k) ?? null, hasAttribute: k => attrs.has(k),
    setAttribute: (k, v) => attrs.set(k, v), removeAttribute: k => attrs.delete(k),
    matches() { return false; },
    appendChild(el) { el.parentElement = this; el.isConnected = true; },
    contains(el) { return el.parentElement === this; },
    remove() { this.parentElement = null; this.isConnected = false; }
  };
}

const load = new Function("module", "require", "console",
  fs.readFileSync(require.resolve("./main.js"), "utf8") +
  "\nreturn {layout, actionFor, decorate, selectionBounds, mountWindow, followingEligible, recallExpected, Plugin: module.exports}");
const warnings = [];
const { layout, actionFor, decorate, selectionBounds, mountWindow, followingEligible, recallExpected, Plugin } =
  load({}, () => ({ Plugin: class {}, getIcon: element }), { warn: m => warnings.push(m) });

const area = { left: 52, right: 996, top: 92, bottom: 800 };
const selection = { center: 450, top: 240, bottom: 260 };
const format = { width: 321, height: 28 };
const recall = { width: 224, height: 28 };

test("one surface aligns both groups with an 8px gap above a single line", () => {
  const b = layout(area, selection, format, recall);
  assert.deepEqual([b.x, b.y, b.width, b.height], [166, 194, 568, 38]);
  assert.equal(b.fy, b.ry);
  assert.equal(b.rx - b.fx - format.width, 13);
  assert.equal(b.y + b.height + 8, selection.top);
});

test("top selection extending across multiple lines clears the last line", () => {
  const b = layout(area, { center: 0, top: 105, bottom: 177 }, format, recall);
  assert.equal(b.y, 185);
  assert.equal(b.x, area.left);
  assert.equal(b.stacked, false);
});

test("narrow right edge centers both rows and keeps the whole panel visible", () => {
  const b = layout({ ...area, right: 426 }, { ...selection, center: 900 }, format, recall);
  assert.deepEqual([b.stacked, b.width, b.height, b.x], [true, 331, 79, 95]);
  assert.equal(b.ry - b.fy - format.height, 13);
  assert.equal(b.fx + format.width / 2, b.rx + recall.width / 2);
});

test("a viewport-spanning selection keeps the moving end clear", () => {
  const s = { center: 400, top: -100, bottom: 1000 };
  assert.equal(layout(area, s, format, recall).y, area.top);
  const b = layout(area, { ...s, backwards: true }, format, recall);
  assert.equal(b.y + b.height, area.bottom);
});

test("icons are idempotent, support copied state and restore native titles", () => {
  const b = element(), icons = new Map();
  b.setAttribute("title", "Copy selection");
  decorate(b, icons);
  const old = icons.get(b).svg;
  decorate(b, icons);
  assert.equal(icons.get(b).svg, old);
  assert.equal(b.getAttribute("aria-label"), "复制选区");
  b.setAttribute("title", "Copied!");
  decorate(b, icons);
  assert.equal(old.isConnected, false);
  assert.equal(b.getAttribute("aria-label"), "已复制");
  icons.get(b).undo();
  assert.equal(b.getAttribute("title"), "Copied!");
  assert.equal(b.hasAttribute("aria-label"), false);
  assert.equal(actionFor("Unknown action"), undefined);
  assert.deepEqual(actionFor("Generate: Test"), ["layers", "生成闪卡 · Test"]);
});

function fixture() {
  const frames = new Set(), timers = new Map(), observers = [], panels = [], events = new Map();
  let nextTimer = 0;
  class Observer {
    constructor(cb) { this.cb = cb; this.nodes = new Set(); observers.push(this); }
    observe(n) { this.nodes.add(n); }
    disconnect() { this.nodes.clear(); }
  }
  const win = {
    innerWidth: 1000, innerHeight: 900, AbortController, ResizeObserver: Observer, MutationObserver: Observer,
    addEventListener(k, cb, opts) {
      events.set(k, cb);
      opts.signal.addEventListener("abort", () => events.delete(k));
    },
    requestAnimationFrame(cb) { frames.add(cb); return cb; },
    cancelAnimationFrame(cb) { frames.delete(cb); },
    setTimeout(cb) { const id = ++nextTimer; timers.set(id, cb); return id; },
    clearTimeout(id) { timers.delete(id); },
    getComputedStyle: el => el.style
  };
  const btn = element(), et = element(), tr = element(), root = element(), body = element();
  btn.setAttribute("title", "Copy selection");
  tr.matches = selector => selector.includes("true-recall-selection-toolbar-container");
  et.matches = selector => selector.includes("editingToolbarModalBar");
  tr.appendChild(btn);
  tr.querySelector = () => btn;
  tr.querySelectorAll = () => [btn];
  et.querySelector = () => true;
  et.style.visibility = "hidden";
  tr.style.visibility = "visible";
  et.getBoundingClientRect = () => format;
  tr.getBoundingClientRect = () => recall;
  et.parentElement = root;
  const etPlugin = {
    settings: { cMenuVisibility: true, positionStyle: "following", enableFollowingToolbar: true,
      enableTopToolbar: false, enableFixedToolbar: false },
    isFollowingToolbarActive: () => true
  };
  const trPlugin = { settings: { pluginStates: { "selection-toolbar": true } } };
  const doc = {
    addEventListener: win.addEventListener, defaultView: win, body,
    querySelector: s => s.startsWith("#") ? doc.et : s.startsWith(".workspace") ? root : null,
    et, tr, createElement() { const p = element(); panels.push(p); return p; }
  };
  body.querySelector = () => doc.tr;
  const view = {
    getViewType: () => "markdown", getMode: () => "source", containerEl: { querySelector: () => null },
    editor: {
      containerEl: { ownerDocument: doc, isConnected: true, closest: () => null,
        getBoundingClientRect: () => area },
      somethingSelected: () => true, getSelection: () => "selected text",
      getCursor: k => ({ line: 1, ch: k === "from" ? 0 : 4 }),
      coordsAtPos: p => ({ top: 250, bottom: 270, left: 300 + p.ch * 10, right: 300 + p.ch * 10 })
    }
  };
  const app = {
    workspace: { activeLeaf: { view } },
    plugins: { plugins: { "editing-toolbar": etPlugin, "true-recall": trPlugin } }
  };
  return {
    app, doc, view, frames, timers, et, tr, btn, panels, events, observers, etPlugin, trPlugin,
    flush() {
      for (let pass = 0; pass < 5 && frames.size; pass++) {
        for (const cb of [...frames]) { frames.delete(cb); cb(); }
      }
    },
    flushTimers() {
      const pending = [...timers.values()];
      timers.clear();
      for (const cb of pending) cb();
    },
    fire(record) {
      for (const observer of observers) {
        if (observer.nodes.has(record.target)) observer.cb([record]);
      }
    },
    addNode(target, node) {
      this.fire({ type: "childList", target, addedNodes: [node], removedNodes: [] });
    },
    removeNode(target, node) {
      this.fire({ type: "childList", target, addedNodes: [], removedNodes: [node] });
    },
    attr(target, attributeName = "style") {
      this.fire({ type: "attributes", target, attributeName });
    }
  };
}

test("non-editor, wrong window, empty selection and missing dependency are untouched", () => {
  const f = fixture();
  f.view.getMode = () => "preview";
  assert.equal(selectionBounds(f.view, f.doc), null);
  f.view.getMode = () => "source";
  f.view.editor.somethingSelected = () => false;
  assert.equal(selectionBounds(f.view, f.doc), null);
  assert.equal(recallExpected(f.app, f.view), false);
  f.view.editor.somethingSelected = () => true;
  f.doc.et = null;
  const adapter = mountWindow(f.app, f.doc);
  assert.equal(f.panels.length, 0);
  f.attr(f.doc.body);
  adapter.dispose();
});

test("following eligibility follows Editing Toolbar settings", () => {
  const f = fixture();
  assert.equal(followingEligible(f.app, f.view, f.et), true);
  f.etPlugin.settings.cMenuVisibility = false;
  assert.equal(followingEligible(f.app, f.view, f.et), false);
  f.etPlugin.settings.cMenuVisibility = true;
  f.etPlugin.isFollowingToolbarActive = () => false;
  assert.equal(followingEligible(f.app, f.view, f.et), false);
});

test("recall toolbar fuses on its first mount even while the following bar is hidden", () => {
  const f = fixture();
  f.doc.tr = null;
  const adapter = mountWindow(f.app, f.doc);
  assert.equal(f.panels.length, 0);
  f.doc.tr = f.tr;
  f.addNode(f.doc.body, f.tr);
  assert.equal(f.panels.length, 1);
  assert.equal(f.panels[0].isConnected, true);
  assert.equal(f.et.classList.contains("stf-format"), true);
  assert.equal(f.tr.classList.contains("stf-recall"), true);
  assert.equal(f.et.style.visibility, "hidden");
  const formatX = parseInt(f.et.style.getPropertyValue("--stf-x"), 10);
  const recallX = parseInt(f.tr.style.getPropertyValue("--stf-x"), 10);
  assert.ok(Number.isFinite(formatX) && Number.isFinite(recallX));
  assert.ok(formatX < recallX);
  adapter.dispose();
});

test("a following bar that appears before recall stays hidden until fusion", () => {
  const f = fixture();
  f.doc.tr = null;
  const adapter = mountWindow(f.app, f.doc);
  f.et.style.visibility = "visible";
  f.attr(f.et);
  assert.equal(f.et.classList.contains("stf-pending"), true);
  assert.equal(f.panels.length, 0);
  f.doc.tr = f.tr;
  f.addNode(f.doc.body, f.tr);
  assert.equal(f.et.classList.contains("stf-pending"), false);
  assert.equal(f.et.classList.contains("stf-format"), true);
  assert.equal(f.panels.length, 1);
  adapter.dispose();
});

test("standalone bars keep native behavior when fusion is not expected", () => {
  const f = fixture();
  f.doc.tr = null;
  f.view.editor.getSelection = () => "ab";
  const adapter = mountWindow(f.app, f.doc);
  f.et.style.visibility = "visible";
  f.attr(f.et);
  assert.equal(f.et.classList.contains("stf-pending"), false);
  assert.equal(f.et.classList.contains("stf-format"), false);
  assert.equal(f.panels.length, 0);
  adapter.dispose();
});

test("pending following bar recovers to native if recall never mounts", () => {
  const f = fixture();
  f.doc.tr = null;
  const adapter = mountWindow(f.app, f.doc);
  f.et.style.visibility = "visible";
  f.attr(f.et);
  assert.equal(f.et.classList.contains("stf-pending"), true);
  f.flushTimers();
  assert.equal(f.et.classList.contains("stf-pending"), false);
  adapter.update();
  f.flush();
  assert.equal(f.et.classList.contains("stf-pending"), false);
  assert.equal(f.et.classList.contains("stf-format"), false);
  adapter.dispose();
});

test("an explicit hide after the following bar appeared releases the fused pair", () => {
  const f = fixture();
  const adapter = mountWindow(f.app, f.doc);
  assert.equal(f.panels.length, 1);
  f.et.style.visibility = "visible";
  f.attr(f.et);
  assert.equal(f.panels[0].isConnected, true);
  f.et.style.visibility = "hidden";
  f.attr(f.et);
  assert.equal(f.panels[0].isConnected, false);
  assert.equal(f.et.classList.contains("stf-format"), false);
  assert.equal(f.tr.classList.contains("stf-recall"), false);
  adapter.update();
  f.flush();
  assert.equal(f.panels.filter(panel => panel.isConnected).length, 0);
  adapter.dispose();
});

test("late mount, hide, reshow, repeated refresh and unload release the native nodes", () => {
  const f = fixture();
  f.doc.tr = null;
  const a = mountWindow(f.app, f.doc);
  assert.equal(f.panels.length, 0);
  f.et.style.visibility = "visible";
  f.attr(f.et);
  assert.equal(f.et.classList.contains("stf-pending"), true);
  f.doc.tr = f.tr;
  f.addNode(f.doc.body, f.tr);
  assert.equal(f.panels[0].isConnected, true);
  assert.equal(f.et.classList.contains("stf-format"), true);
  assert.equal(f.tr.classList.contains("stf-recall"), true);
  a.update(); a.update(); f.events.get("scroll")();
  assert.equal(f.frames.size, 1);
  f.flush();
  assert.equal(f.panels.length, 1);
  f.view.editor.somethingSelected = () => false;
  f.doc.tr = null;
  f.removeNode(f.doc.body, f.tr);
  assert.equal(f.panels[0].isConnected, false);
  assert.equal(f.et.classList.contains("stf-format"), false);
  assert.equal(f.et.classList.contains("stf-pending"), true);
  f.et.style.visibility = "hidden";
  f.attr(f.et);
  assert.equal(f.et.classList.contains("stf-pending"), false);
  f.view.editor.somethingSelected = () => true;
  f.doc.tr = f.tr;
  f.addNode(f.doc.body, f.tr);
  assert.equal(f.panels[1].isConnected, true);
  a.update();
  a.dispose(); a.dispose(); a.update();
  assert.equal(f.frames.size + f.events.size, 0);
  assert.ok(f.observers.every(o => !o.nodes.size));
  assert.equal(f.et.style.getPropertyValue("--stf-x"), undefined);
  assert.equal(f.tr.classList.contains("stf-recall"), false);
  assert.equal(f.panels[1].isConnected, false);
});

test("dragging from a short selection hides stale bar until reposition or fusion", () => {
  const f = fixture();
  f.doc.tr = null;
  f.view.editor.getSelection = () => "ab";
  f.et.style.left = "100px";
  f.et.style.top = "200px";
  const adapter = mountWindow(f.app, f.doc);
  f.et.style.visibility = "visible";
  f.attr(f.et);
  assert.equal(f.et.classList.contains("stf-pending"), false);
  const editorTarget = { closest: s => s === ".cm-editor" ? {} : null };
  f.events.get("mousedown")({ button: 0, target: editorTarget });
  assert.equal(f.et.classList.contains("stf-pending"), true);
  f.events.get("mouseup")();
  assert.equal(f.et.classList.contains("stf-pending"), true);
  f.et.style.left = "260px";
  f.et.style.top = "340px";
  f.attr(f.et);
  assert.equal(f.et.classList.contains("stf-pending"), false);
  adapter.dispose();
});

test("stale hide timer during drag does not break new fusion", () => {
  const f = fixture();
  f.doc.tr = null;
  const adapter = mountWindow(f.app, f.doc);
  f.et.style.visibility = "visible";
  f.attr(f.et);
  const editorTarget = { closest: s => s === ".cm-editor" ? {} : null };
  f.events.get("mousedown")({ button: 0, target: editorTarget });
  f.doc.tr = f.tr;
  f.addNode(f.doc.body, f.tr);
  assert.equal(f.panels.length, 1);
  assert.equal(f.panels[0].isConnected, true);
  f.et.style.visibility = "hidden";
  f.attr(f.et);
  assert.equal(f.panels[0].isConnected, true);
  f.events.get("mouseup")();
  adapter.dispose();
});

test("expanding a short selection to 3 chars hides native bar on selectionchange", () => {
  const f = fixture();
  f.doc.tr = null;
  f.view.editor.getSelection = () => "ab";
  const adapter = mountWindow(f.app, f.doc);
  f.et.style.visibility = "visible";
  f.attr(f.et);
  assert.equal(f.et.classList.contains("stf-pending"), false);
  f.view.editor.getSelection = () => "abc";
  f.events.get("selectionchange")();
  assert.equal(f.et.classList.contains("stf-pending"), true);
  f.doc.tr = f.tr;
  f.addNode(f.doc.body, f.tr);
  assert.equal(f.et.classList.contains("stf-pending"), false);
  assert.equal(f.et.classList.contains("stf-format"), true);
  assert.equal(f.panels.length, 1);
  adapter.dispose();
});

test("a failed adapter restores native UI, warns once and recovers after node replacement", () => {
  const f = fixture();
  const a = mountWindow(f.app, f.doc);
  f.tr.getBoundingClientRect = () => { throw Error("bad node"); };
  a.update(); f.flush(); a.update(); f.flush();
  assert.equal(warnings.length, 1);
  assert.equal(f.btn.getAttribute("title"), "Copy selection");
  assert.equal(f.et.classList.contains("stf-format"), false);
  f.doc.tr = fixture().tr;
  a.update(); f.flush();
  assert.equal(f.doc.tr.classList.contains("stf-recall"), true);
  f.doc.tr = null;
  a.update(); f.flush();
  assert.equal(f.panels.at(-1).isConnected, false);
  a.dispose();
});

test("plugin deduplicates windows and releases all adapters on unload", () => {
  const f = fixture(), other = fixture(), handlers = new Map();
  const plugin = new Plugin();
  const clean = [];
  Object.assign(f.app.workspace, {
    containerEl: { ownerDocument: f.doc }, on: (key, cb) => handlers.set(key, cb),
    onLayoutReady: cb => cb(),
    iterateAllLeaves: cb => cb({ view: { containerEl: { ownerDocument: f.doc } } })
  });
  plugin.app = f.app;
  plugin.register = cb => clean.push(cb);
  plugin.registerEvent = () => {};
  plugin.onload();
  handlers.get("window-open")(null, { document: other.doc });
  assert.equal(f.panels.length, 1);
  assert.equal(other.events.size, 7);
  handlers.get("window-close")(null, { document: other.doc });
  assert.equal(other.events.size, 0);
  clean.forEach(fn => fn());
  assert.equal(f.events.size, 0);
});
