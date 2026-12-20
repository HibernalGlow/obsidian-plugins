const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

class Plugin {
  register(fn) { this.cleanup = fn; }
  registerEvent() {}
  addSettingTab() {}
  addCommand() {}
  loadData() { return this.data; }
}

function buildPlugin(apiVersion = "1.15.1", isDesktopApp = true) {
  const context = {
    module: {},
    require(name) {
      assert.equal(name, "obsidian");
      return { Plugin, PluginSettingTab: class {}, Platform: { isDesktopApp }, apiVersion };
    },
    console: { warn() {} },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("./main.js"), "utf8"), context);
  return context.module.exports;
}
const PerformancePlugin = buildPlugin();

function vendor(m1Session = null) {
  return {
    m1Session,
    manifest: { version: "0.3.5" },
    canvasSnippets: {
      allowed: new Set(["example"]),
      getEntries() { return ["example", "another"]; },
      refresh() { this.count = this.getEntries().length; },
    },
  };
}

async function load(miro, data, Implementation = PerformancePlugin) {
  const plugin = new Implementation();
  const events = {};
  const on = (key, fn) => { events[key] = fn; };
  plugin.app = {
    plugins: { on, getPlugin: () => miro },
    workspace: { on, onLayoutReady() {} },
  };
  plugin.data = data;
  await plugin.onload();
  return { plugin, change(next) { miro = next; events.changed(); } };
}

function fixture() {
  const log = [];
  function element(name) {
    return Object.create({
      isConnected: true,
      closest: () => null,
      getCTM() { log.push(name); return { name }; },
    });
  }
  const svg = element("svg");
  const paths = Array.from({ length: 8 }, (_, id) =>
    Object.assign(element(id), { ownerSVGElement: svg }));
  const marker = Object.assign(element("marker"), { closest: () => true });
  const scene = {
    descriptors: new Map(paths.map((_, id) => [id, { kind: "connector" }])),
    nativeRoutes: new Set(),
    geometry: { edges: paths.map(() => ({})) },
    edges: new Map(paths.map((path, id) => [id, {
      lineGroupEl: { querySelectorAll: () => [marker, path] }, pathEl: path,
    }])),
  };
  return { log, svg, paths, scene };
}

test("measures paths before writes, reads shared SVG once and expires matrices after each draw", async () => {
  const { scene, paths, svg, log } = fixture();
  const miro = vendor();
  const { plugin } = await load(miro);
  const renderer = {
    drawLines(input, value) {
      assert.equal(this, renderer);
      assert.equal(input, scene);
      for (const [id, path] of paths.entries()) {
        log.push("write");
        assert.equal(path.getCTM().name, id);
        assert.equal(svg.getCTM().name, "svg");
      }
      return value;
    },
  };
  miro.m1Session = { sourceRenderer: renderer };
  for (let pass = 0; pass < 2; pass++) {
    log.length = 0;
    assert.equal(renderer.drawLines(scene, pass), pass);
    assert.deepEqual(log, [0, "svg", 1, 2, 3, 4, 5, 6, 7, ...Array(8).fill("write")]);
    for (const el of [...paths, svg]) assert.equal(Object.hasOwn(el, "getCTM"), false);
  }
  assert.equal(plugin.stats.batches, 2);
});

test("skips small boards, native routes, missing geometry and disconnected paths", async () => {
  const { scene, paths, log } = fixture();
  const renderer = { drawLines() {} };
  await load(vendor({ sourceRenderer: renderer }));
  scene.nativeRoutes.add(0);
  scene.descriptors.get(1).kind = "card";
  delete scene.geometry.edges[2];
  paths[3].isConnected = false;
  renderer.drawLines(scene);
  assert.deepEqual(log.filter(Number.isInteger), [4, 5, 6, 7]);
  scene.edges.delete(7);
  log.length = 0;
  renderer.drawLines(scene);
  assert.deepEqual(log, []);
});

test("failed draw propagates once and leaves the original DOM descriptors intact", async () => {
  const { scene, paths, svg } = fixture();
  paths[0].getCTM = () => ({});
  const original = Object.getOwnPropertyDescriptor(paths[0], "getCTM");
  let count = 0;
  const renderer = { drawLines() { count++; throw Error("draw failed"); } };
  await load(vendor({ sourceRenderer: renderer }));
  assert.throws(() => renderer.drawLines(scene), /draw failed/);
  assert.equal(count, 1);
  assert.deepEqual(Object.getOwnPropertyDescriptor(paths[0], "getCTM"), original);
  assert.equal(Object.hasOwn(svg, "getCTM"), false);
});

test("non-extensible path restores partial patches before falling back", async () => {
  const { scene, paths, svg } = fixture();
  Object.preventExtensions(paths[2]);
  let count = 0;
  const renderer = { drawLines() {
    count++;
    for (const el of [...paths, svg]) assert.equal(Object.hasOwn(el, "getCTM"), false);
  } };
  const { plugin } = await load(vendor({ sourceRenderer: renderer }));
  renderer.drawLines(scene);
  assert.equal(count, 1);
  assert.equal(plugin.stats.fallbacks, 1);
});

test("session change, toggles and unload restore the latest session and styles", async () => {
  const draw = () => {};
  const first = { sourceRenderer: { drawLines: draw } };
  const second = { sourceRenderer: { drawLines: draw }, pollRefresh() {} };
  const miro = vendor(first);
  const snippets = miro.canvasSnippets;
  const getter = snippets.getEntries;
  const original = Object.getOwnPropertyDescriptor(miro, "m1Session");
  const { plugin } = await load(miro);
  assert.notEqual(first.sourceRenderer.drawLines, draw);
  assert.equal(snippets.count, 0);
  miro.m1Session = second;
  assert.equal(first.sourceRenderer.drawLines, draw);
  assert.notEqual(second.sourceRenderer.drawLines, draw);
  plugin.settings.lines = plugin.settings.shareStyles = false;
  plugin.sync();
  assert.equal(second.sourceRenderer.drawLines, draw);
  assert.equal(snippets.count, 2);
  assert.equal(snippets.getEntries, getter);
  assert.deepEqual([...snippets.allowed], ["example"]);
  plugin.settings.lines = plugin.settings.shareStyles = true;
  plugin.sync();
  plugin.cleanup();
  assert.equal(snippets.getEntries, getter);
  assert.equal(second.sourceRenderer.drawLines, draw);
  assert.deepEqual(Object.getOwnPropertyDescriptor(miro, "m1Session"), { ...original, value: second });
});

test("hidden tabs poll once per eight ticks, visible views and drags remain live", async () => {
  let calls = 0;
  const style = { display: "none" };
  const session = {
    root: { closest: () => ({ style }), ownerDocument: { hidden: false } },
    pollRefresh() { assert.equal(this, session); return ++calls; },
  };
  const original = session.pollRefresh;
  const { plugin } = await load(vendor(session), { lines: false });
  for (let i = 0; i < 16; i++) session.pollRefresh();
  assert.equal(calls, 2);
  assert.equal(plugin.stats.skipped, 14);
  session.pointerHeld = true;
  assert.equal(session.pollRefresh(), 3);
  session.pointerHeld = false;
  style.display = "";
  assert.equal(session.pollRefresh(), 4);
  session.root.ownerDocument.hidden = true;
  assert.equal(session.pollRefresh(), undefined);
  plugin.settings.background = false;
  plugin.sync();
  assert.equal(session.pollRefresh, original);
});

test("late load, replacement and unsupported upgrades detach safely", async () => {
  const { plugin, change } = await load(null);
  const first = vendor();
  const next = vendor();
  change(first);
  assert.equal(first.canvasSnippets.count, 0);
  change(next);
  assert.equal(first.canvasSnippets.count, 2);
  assert.equal(next.canvasSnippets.count, 0);
  next.manifest.version = "0.4.0";
  change(next);
  assert.equal(next.canvasSnippets.count, 2);
  assert.equal(Object.getOwnPropertyDescriptor(next, "m1Session").set, undefined);
  assert.match(plugin.status(), /已暂停/);
  change(null);
  assert.match(plugin.status(), /等待启用/);
});

test("missing session access and a failing stylesheet refresh leave vendor functions intact", async () => {
  const miro = vendor();
  Object.freeze(miro);
  const original = miro.canvasSnippets.getEntries;
  miro.canvasSnippets.refresh = () => { throw Error("unsupported"); };
  const { plugin } = await load(miro);
  assert.equal(miro.canvasSnippets.getEntries, original);
  assert.equal(plugin.stats.attached, false);
  plugin.cleanup();
});

function zoomSession() {
  const classes = new Set(["miro-canvas-root"]);
  const root = { classList: { add: c => classes.add(c), remove: c => classes.delete(c) } };
  return { root, classes, view: { canvas: { wrapperEl: root } } };
}

test("zoom scope follows the Miro root, survives toggles and leaves no classes on unload", async () => {
  const first = zoomSession(), second = zoomSession(), miro = vendor(first);
  const { plugin } = await load(miro, { lines: false, background: false });
  const css = fs.readFileSync(require.resolve("./styles.css"), "utf8");
  const key = "mcp-limit-zoom-inheritance";
  assert.ok(first.classes.has(key));
  assert.match(plugin.status(), /已限制缩放/);
  assert.ok(css.includes("." + key));
  plugin.sync();
  miro.m1Session = second;
  assert.deepEqual([...first.classes], ["miro-canvas-root"]);
  assert.ok(second.classes.has(key));
  plugin.settings.zoom = false;
  plugin.sync();
  assert.equal(plugin.stats.zoom, false);
  assert.equal(plugin.stopSession, null);
  assert.deepEqual([...second.classes], ["miro-canvas-root"]);
  plugin.settings.zoom = true;
  plugin.sync();
  assert.ok(second.classes.has(key));
  plugin.cleanup();
  assert.deepEqual([...second.classes], ["miro-canvas-root"]);
});

test("unverified hosts, mismatched roots and unavailable CSS scope bypass zoom independently", async () => {
  for (const Implementation of [buildPlugin("1.16.0"), buildPlugin("1.15.1", false)]) {
    const session = zoomSession();
    const { plugin } = await load(vendor(session), {}, Implementation);
    assert.equal(session.classes.size, 1);
    assert.equal(plugin.stats.zoom, false);
    plugin.cleanup();
  }
  const initial = zoomSession();
  initial.view.canvas.wrapperEl = {};
  const miro = vendor(initial);
  const { plugin } = await load(miro);
  assert.equal(initial.classes.size, 1);
  const broken = zoomSession();
  broken.root.classList.add = () => { throw Error("unavailable"); };
  broken.pollRefresh = () => {};
  miro.m1Session = broken;
  assert.equal(plugin.stats.zoom, false);
  assert.equal(plugin.stats.polling, true);
  plugin.cleanup();
});

async function tagFixture(prepare = () => {}, Implementation = PerformancePlugin) {
  const listeners = new Map(), frames = new Map();
  let cursor = 0;
  const win = {
    requestAnimationFrame(fn) { frames.set(++cursor, fn); return cursor; },
    cancelAnimationFrame(id) { frames.delete(id); },
  };
  const visibility = new Set();
  const root = { isConnected: true, ownerDocument: {
    defaultView: win, hidden: false,
    addEventListener(name, fn) { assert.equal(name, "visibilitychange"); visibility.add(fn); },
    removeEventListener(name, fn) { assert.equal(name, "visibilitychange"); visibility.delete(fn); },
  } };
  const view = { file: {}, canvas: { wrapperEl: root }, getViewType: () => "canvas" };
  const miro = vendor({ view, root });
  class Iconic {
    constructor() {
      this.manifest = { version: "1.1.11" };
      this.calls = 0;
      this.names = ["#one", "#two"];
      this.icon = "moon";
    }
    defineTagItem([name], plain) { return { name, icon: plain ? null : this.icon }; }
    getTagItems(plain) {
      this.calls++;
      return this.names.map(name => this.defineTagItem([name], plain));
    }
  }
  const source = {
    on(key, fn) { listeners.set(key, fn); return key; },
    offref(key) { listeners.delete(key); },
  };
  const iconic = new Iconic(), plugin = new Implementation();
  const instances = { "miro-canvas": miro, iconic };
  plugin.app = {
    metadataCache: source, vault: source,
    workspace: { activeLeaf: { view }, on() {}, onLayoutReady() {} },
    plugins: { getPlugin: id => instances[id], on() {} },
  };
  prepare({ instances, iconic, plugin });
  await plugin.onload();
  return { plugin, miro, view, root, listeners, frames, iconic, instances, Iconic, visibility };
}

test("70 tag requests share one enumeration per frame with independent, fresh Iconic items", async () => {
  const { iconic, plugin, frames } = await tagFixture();
  const first = iconic.getTagItems();
  first[0].name = "mutated";
  first.pop();
  iconic.icon = "sun";
  for (let i = 1; i < 70; i++) {
    const current = iconic.getTagItems();
    assert.equal(current.length, 2);
    assert.equal(current[0].name, "#one");
    assert.equal(current[0].icon, "sun");
    current[0].icon = null;
  }
  assert.equal(iconic.calls, 1);
  assert.equal(plugin.stats.tagHits, 69);
  assert.equal(frames.size, 1);
  frames.forEach(fn => fn());
  frames.clear();
  iconic.getTagItems();
  assert.equal(iconic.calls, 2);
  plugin.cleanup();
  assert.equal(frames.size, 0);
});

test("invalidate names on cache events, rename, file or Miro session change", async () => {
  const { iconic, listeners, view, miro, plugin } = await tagFixture();
  iconic.getTagItems();
  for (const key of ["changed", "deleted", "resolved", "rename"]) {
    iconic.names = ["#" + key];
    listeners.get(key)();
    assert.equal(iconic.getTagItems()[0].name, "#" + key);
  }
  view.file = {};
  iconic.getTagItems();
  miro.m1Session = { ...miro.m1Session };
  iconic.getTagItems();
  assert.equal(iconic.calls, 7);
  plugin.cleanup();
  assert.equal(listeners.size, 0);
});

test("bypass non-default calls, hidden documents, detached or unrelated views", async () => {
  const { iconic, plugin, root, miro, view, Iconic } = await tagFixture();
  assert.equal(iconic.getTagItems(true)[0].icon, null);
  iconic.getTagItems(undefined);
  root.ownerDocument.hidden = true;
  iconic.getTagItems();
  iconic.getTagItems();
  root.ownerDocument.hidden = false;
  root.isConnected = false;
  iconic.getTagItems();
  root.isConnected = true;
  miro.m1Session.view = {};
  iconic.getTagItems();
  assert.equal(iconic.calls, 6);
  assert.equal(plugin.stats.tagReads, 0);
  miro.m1Session.view = view;
  plugin.app.workspace.activeLeaf = { view: { getViewType: () => "markdown" } };
  plugin.sync();
  assert.equal(iconic.getTagItems, Iconic.prototype.getTagItems);
  plugin.cleanup();
});

test("toggle, unload, replacement and later third-party wrapper preserve ownership", async () => {
  const { plugin, iconic, Iconic, frames, instances, listeners } = await tagFixture();
  iconic.getTagItems();
  plugin.settings.tags = false;
  plugin.sync();
  assert.equal(frames.size, 0);
  assert.equal(listeners.size, 0);
  assert.equal(iconic.getTagItems, Iconic.prototype.getTagItems);
  plugin.settings.tags = true;
  plugin.sync();
  const next = instances.iconic = new Iconic();
  plugin.sync();
  assert.equal(iconic.getTagItems, Iconic.prototype.getTagItems);
  const wrapped = next.getTagItems;
  next.getTagItems = function later() { return wrapped.call(this); };
  plugin.cleanup();
  assert.equal(next.getTagItems.name, "later");
  next.getTagItems();
  next.getTagItems();
  assert.equal(next.calls, 2);
  assert.equal(frames.size, 0);
});

test("unknown Iconic, another wrapper or partial setup leave the other optimizations usable", async () => {
  for (const prepare of [
    ({ iconic }) => { iconic.manifest.version = "1.2.0"; },
    ({ iconic }) => { iconic.getTagItems = function other(option) { return [option]; }; },
    ({ plugin }) => { plugin.app.vault = { on() { throw Error("unsupported"); }, offref() {} }; },
    ({ instances }) => { delete instances.iconic; },
  ]) {
    const { plugin, listeners } = await tagFixture(prepare);
    assert.equal(listeners.size, 0);
    assert.ok(!plugin.stopTags);
    assert.ok(plugin.stopSession);
    plugin.cleanup();
  }
});

test("frame failure returns the original result once and releases the hooks", async () => {
  const { iconic, Iconic, listeners, root, plugin, visibility } = await tagFixture();
  root.ownerDocument.defaultView.requestAnimationFrame = () => { throw Error("closed"); };
  assert.equal(iconic.getTagItems().length, 2);
  assert.equal(iconic.calls, 1);
  assert.equal(listeners.size, 0);
  assert.equal(visibility.size, 0);
  assert.doesNotMatch(plugin.status(), /标签读取/);
  assert.equal(iconic.getTagItems, Iconic.prototype.getTagItems);
  plugin.cleanup();
});

test("a hidden and reopened window cannot reuse names from a suspended frame", async () => {
  const { iconic, root, frames, plugin, visibility } = await tagFixture();
  iconic.getTagItems();
  assert.equal(visibility.size, 1);
  root.ownerDocument.hidden = true;
  visibility.forEach(fn => fn());
  assert.equal(visibility.size, 0);
  assert.equal(frames.size, 0);
  iconic.names = ["#new"];
  root.ownerDocument.hidden = false;
  assert.equal(iconic.getTagItems()[0].name, "#new");
  frames.forEach(fn => fn());
  assert.equal(visibility.size, 0);
  plugin.cleanup();
});

test("mobile and later wrappers use Iconic directly even during a cached frame", async () => {
  const mobile = await tagFixture(undefined, buildPlugin("1.15.1", false));
  assert.equal(mobile.iconic.getTagItems, mobile.Iconic.prototype.getTagItems);
  mobile.plugin.cleanup();
  const { iconic, plugin } = await tagFixture();
  iconic.getTagItems();
  const previous = iconic.getTagItems;
  iconic.getTagItems = function later() { return previous.call(this); };
  iconic.getTagItems();
  assert.equal(iconic.calls, 2);
  assert.doesNotMatch(plugin.status(), /标签读取/);
  plugin.cleanup();
});
