const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const obsidian = {
  Plugin: class {}, apiVersion: "1.15.1",
  Component: class { load() {} unload() {} },
  MarkdownRenderer: { render(_app, text, el) {
    el.textContent = text;
    el.offsetHeight = Math.ceil(text.length / 10) * 30;
  } }
};
const context = { module: {}, require: () => obsidian };
vm.runInNewContext(fs.readFileSync(require.resolve("./main.js"), "utf8") +
  "\nthis.exports = { rowsFor, layout, apply, canFit, typography, sources, mount, writable };", context);
const { rowsFor, layout, apply, canFit, typography, sources, mount, writable } = context.exports;
const path = "path/开题报告精读-拓扑版-分板/01-背景与意义-拓扑版.canvas";
const make = (id, x, y, height, type = "file") => ({
  id, type, x, y, height, width: 120,
  ...type === "file" ? { subpath: "#^" + id, file: "a.md" } : { text: id }
});
function fixture() {
  const nodes = [
    make("frame", 0, 0, 610, "group"), make("title", 0, 30, 80, "text"),
    make("kp-one", 200, 158, 220), make("an-a", 0, 158, 101),
    make("an-b", 0, 277, 101), make("cm-a", 400, 208, 120),
    make("heading", 0, 392, 62, "text"), make("kp-two", 200, 468, 100),
    make("an-c", 0, 468, 100)
  ];
  const edges = [["an-a", "kp-one"], ["kp-one", "cm-a"], ["an-b", "kp-one"], ["an-c", "kp-two"]]
    .map(([fromNode, toNode]) => ({ fromNode, toNode }));
  const localOverrides = Object.fromEntries(nodes.map(n => [n.id, { typography: { fontSize: 17 } }]));
  return { nodes, edges, miroCanvas: { schemaVersion: 1, localOverrides } };
}
function reflow(data, size) {
  const board = rowsFor(data);
  const changes = layout(board, new Map(board.body.map(n => [n.id, size])));
  for (const edit of changes) Object.assign(data.nodes.find(n => n.id === edit.id), edit);
  return changes.length;
}

test("grows and shrinks in rows, preserving margins and links without cumulative drift", () => {
  const d = fixture(), original = structuredClone(d);
  assert.ok(reflow(d, 150));
  const large = structuredClone(d);
  assert.equal(d.nodes[2].height, 318);
  assert.equal(d.nodes[4].y, 326);
  assert.equal(d.nodes[5].y, 242);
  assert.equal(d.nodes[6].y, 490);
  assert.equal(d.nodes[0].height - d.nodes[7].y - 150, 42);
  assert.equal(reflow(d, 150), 0);
  reflow(d, 65);
  assert.ok(d.nodes[0].height < original.nodes[0].height);
  reflow(d, 150);
  assert.deepEqual(d, large);
  assert.deepEqual(d.edges, original.edges);
  assert.deepEqual(d.miroCanvas, original.miroCanvas);
  assert.deepEqual(d.nodes[1], original.nodes[1]);
});

test("reference row matches tallest cell, review row includes unconnected number", () => {
  const d = fixture();
  d.nodes[7].subpath = "#^kp-ref-04";
  const b = rowsFor(d), sizes = new Map(b.body.map(n => [n.id, n.id === "an-c" ? 125 : 85]));
  const changes = layout(b, sizes);
  assert.equal(changes.find(n => n.id === "kp-two").height, 125);
  const review = fixture();
  review.nodes = [review.nodes[0], make("01", 0, 180, 224, "text"),
    make("question", 180, 180, 224, "text"), make("cm-a", 360, 180, 224), make("an-a", 520, 180, 224)];
  review.edges = [{ fromNode: "question", toNode: "cm-a" }, { fromNode: "cm-a", toNode: "an-a" }];
  review.miroCanvas.localOverrides["01"] = review.miroCanvas.localOverrides.question = { typography: {} };
  reflow(review, 160);
  assert.deepEqual(review.nodes.slice(1).map(n => n.height), [160, 160, 160, 160]);
});

test("skips unsupported, locked, unlinked and incomplete inputs", () => {
  const d = fixture();
  assert.equal(layout(rowsFor(d), new Map()), undefined);
  d.miroCanvas.localOverrides.frame.locked = true;
  assert.equal(rowsFor(d), undefined);
  delete d.miroCanvas.localOverrides.frame.locked;
  d.miroCanvas.localOverrides["an-c"].locked = true;
  assert.equal(rowsFor(d), undefined);
  delete d.miroCanvas.localOverrides["an-c"].locked;
  d.edges.pop();
  assert.equal(rowsFor(d), undefined);
  assert.equal(rowsFor({ nodes: [], edges: [] }), undefined);
});

test("only the active valid Miro authoring session may save", () => {
  const view = {}, data = fixture();
  const session = { view, policy: { valid: true }, isViewing: () => false };
  assert.ok(writable(view, session, data));
  assert.ok(!writable(view, undefined, data));
  for (const patch of [{ view: {} }, { policy: {} }, { policy: { valid: false } },
    { policy: { valid: true, reviewMode: true } }, { isViewing: () => true },
    { interactionBlock: "unavailable" }, { pointerHeld: true }]) {
    assert.ok(!writable(view, { ...session, ...patch }, data));
  }
  data.miroCanvas.settings = { reviewMode: true };
  assert.ok(!writable(view, session, data));
});

test("only mounted, writable target boards on the supported Miro version", () => {
  let miro;
  const app = { plugins: { getPlugin: () => miro } };
  const view = { canvas: { wrapperEl: {}, nodes: new Map(), getData() {}, requestSave() {}, importData() {} }, file: { path } };
  assert.ok(!canFit(app, view));
  miro = { manifest: { version: "0.3.5" } };
  assert.ok(canFit(app, view));
  view.file.path = "开题报告精读-拓扑版.canvas";
  assert.ok(!canFit(app, view));
  view.file.path = path;
  view.canvas.readonly = true;
  assert.ok(!canFit(app, view));
  view.canvas.readonly = false;
  miro.manifest.version = "1.0.0";
  assert.ok(!canFit(app, view));
});

test("template follows device, explicit Miro sizes remain per-card", () => {
  const d = fixture(), n = d.nodes[2], styles = d.miroCanvas.localOverrides;
  assert.equal(typography(n, styles).size, "var(--font-text-size)");
  styles[n.id].typography.fontSize = 25;
  assert.equal(typography(n, styles).size, "25px");
});

test("reads each source once and supports list anchors and missing blocks", async () => {
  const file = {}, text = "1. abc\n2. def\n\n^kp-one";
  let count = 0;
  const app = {
    vault: { getAbstractFileByPath: () => file, cachedRead: async () => { count++; return text; } },
    metadataCache: { getFileCache: () => ({ blocks: {
      "kp-one": { position: { start: { offset: 0 }, end: { offset: text.length } } },
      "kp-two": { position: { start: { offset: 0 }, end: { offset: 13 } } }
    } }) }
  };
  const nodes = fixture().nodes;
  const result = await sources(app, [nodes[2], nodes[7], nodes[8]]);
  assert.equal(count, 1);
  assert.equal(result[0], "1. abc\n2. def");
  assert.equal(result[1], result[0]);
  assert.equal(result[2], undefined);
});

test("native batch saves once and refuses edits during a gesture", () => {
  const node = { x: 12, width: 55, y: 20, height: 70, moveAndResize(v) { Object.assign(this, v); } };
  let saves = 0;
  const canvas = { nodes: new Map([["a", node]]), requestSave() { saves++; } };
  const edits = [{ id: "a", y: 40, height: 80 }];
  const data = { nodes: [{ id: "a", x: 12, y: 20, width: 55, height: 70 }] };
  canvas.importData = ({ nodes }, remove) => {
    assert.equal(remove, false);
    for (const n of nodes) canvas.nodes.get(n.id).moveAndResize(n);
  };
  node.isEditing = true;
  assert.equal(apply(canvas, edits, data), false);
  node.isEditing = false;
  canvas.isDragging = true;
  assert.equal(apply(canvas, edits, data), false);
  canvas.isDragging = false;
  assert.equal(apply(canvas, edits, data), true);
  assert.equal(apply(canvas, []), false);
  assert.equal(saves, 1);
  assert.deepEqual([node.x, node.width, node.y, node.height], [12, 55, 40, 80]);
});

test("a rejected node rolls back the earlier geometry without saving", () => {
  const node = { y: 20, height: 70, moveAndResize(v) { Object.assign(this, v); } };
  const fail = { ...node, moveAndResize() {} };
  const canvas = { nodes: new Map([["a", node], ["b", fail]]), requestSave: assert.fail };
  canvas.importData = ({ nodes }) => {
    for (const n of nodes) canvas.nodes.get(n.id).moveAndResize(n);
  };
  const data = { nodes: ["a", "b"].map(id => ({ id, y: 20, height: 70 })) };
  assert.throws(() => apply(canvas, ["a", "b"].map(id => ({ id, y: 10, height: 50 })), data));
  assert.equal(node.y, 20);
  assert.equal(node.height, 70);
});

test("repeated mount and disposal leave no root listeners, watches or queued fits", () => {
  const listeners = new Set(), timers = new Set();
  let disconnected = 0;
  const win = { ResizeObserver: class { disconnect() { disconnected++; } },
    setTimeout(f) { timers.add(f); return f; }, clearTimeout(f) { timers.delete(f); } };
  const root = { ownerDocument: { defaultView: win },
    addEventListener(k) { listeners.add(k); }, removeEventListener(k) { listeners.delete(k); } };
  for (let i = 0; i < 2; i++) {
    const state = mount({}, { file: { path }, canvas: { wrapperEl: root } }, assert.fail);
    state.schedule(true);
    assert.equal(timers.size, 1);
    state.dispose();
    state.dispose();
    state.schedule();
    assert.equal(listeners.size + timers.size, 0);
  }
  assert.equal(disconnected, 2);
});

test("source changes refit virtualized cards after editing, ignoring unrelated files and own saves", async () => {
  const data = fixture(), jobs = new Set(), handlers = {};
  const win = {
    setTimeout(fn) { jobs.add(fn); return fn; }, clearTimeout(fn) { jobs.delete(fn); },
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    ResizeObserver: class { disconnect() {} }
  };
  const doc = { defaultView: win, createElement: () => ({
    ownerDocument: doc, offsetParent: {}, appendChild() {}, remove() {}, setAttribute() {},
    classList: { add() {} }, style: { setProperty() {} }
  }) };
  const root = Object.assign(doc.createElement(), {
    isConnected: true, clientWidth: 800, clientHeight: 600,
    addEventListener(e, f) { handlers[e] = f; }, removeEventListener(e) { delete handlers[e]; }
  });
  const file = { path: "a.md" }, view = { file: { path } };
  const canvas = view.canvas = {
    wrapperEl: root, nodes: new Map(data.nodes.map(n => [n.id, n])), getData: () => data,
    importData({ nodes }) { for (const n of nodes) Object.assign(this.nodes.get(n.id), n); },
    requestSave() { handlers.modify(view.file); }
  };
  const miro = { manifest: { version: "0.3.5" },
    m1Session: { view, isViewing: () => false, policy: { valid: true } } };
  let text = "short";
  const blocks = Object.fromEntries(data.nodes.filter(n => n.subpath).map(n =>
    [n.subpath.slice(2), { position: { start: { offset: 0 }, end: { offset: 500 } } }]));
  const plugin = new context.module.exports();
  const on = (e, f) => { handlers[e] = f; };
  plugin.app = {
    workspace: { on, getLeavesOfType: () => [{ view }], onLayoutReady: f => f() },
    plugins: { on, getPlugin: () => miro },
    vault: { on, getAbstractFileByPath: () => file, cachedRead: async () => text },
    metadataCache: { on, getFileCache: () => ({ blocks }) }
  };
  plugin.register = dispose => { plugin.cleanup = dispose; };
  plugin.registerEvent = () => {};
  const flush = async () => {
    const batch = [...jobs];
    jobs.clear();
    for (const job of batch) await job();
  };
  plugin.onload();
  const state = plugin.boards.get(view);
  await flush();
  await flush();
  const original = data.nodes[0].height;
  assert.equal(state.saves, 1);
  handlers.changed({ path: "unrelated.md" });
  assert.equal(jobs.size, 0);
  canvas.nodes.get("an-c").isEditing = true;
  text = "expanded paragraph ".repeat(6);
  handlers.changed(file);
  await flush();
  assert.equal(state.saves, 1);
  canvas.nodes.get("an-c").isEditing = false;
  handlers.focusout();
  await flush();
  assert.ok(data.nodes[0].height > original);
  text = "short";
  handlers.changed(file);
  await flush();
  await flush();
  assert.equal(data.nodes[0].height, original);
  assert.equal(state.saves, 3);
  assert.equal(state.runs, 3);
  plugin.cleanup();
  assert.equal(plugin.boards.size + jobs.size, 0);
});
