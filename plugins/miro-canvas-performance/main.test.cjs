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

const context = {
  module: {},
  require(name) {
    assert.equal(name, "obsidian");
    return { Plugin, PluginSettingTab: class {} };
  },
  console: { warn() {} },
};
vm.runInNewContext(fs.readFileSync(require.resolve("./main.js"), "utf8"), context);
const PerformancePlugin = context.module.exports;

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

async function load(miro, data) {
  const plugin = new PerformancePlugin();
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
