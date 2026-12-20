const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

class Element extends EventTarget {
  constructor() {
    super();
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.isConnected = true;
    this.offsetParent = this;
    this.scrollLeft = this.scrollTop = this.clientLeft = this.clientTop = 0;
    const names = new Set();
    this.classList = { add: n => names.add(n), remove: n => names.delete(n), contains: n => names.has(n) };
  }
  append(child) { this.children.push(child); }
  setAttribute(key, val) { this[key] = val; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 12, height: 22 }; }
  remove() { this.isConnected = false; }
}

function makeDoc(lines) {
  const starts = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  return {
    lines: lines.length,
    line(n) { return { number: n, from: starts[n - 1], text: lines[n - 1] }; },
    lineAt(pos) {
      let n = 1;
      for (let i = 0; i < starts.length; i++) if (starts[i] <= pos) n = i + 1;
      return { number: n };
    },
  };
}

function setup(version = "1.15.1") {
  const warnings = [], leaves = [];
  let Tracker, HighlightField;
  const context = {
    module: {}, console: { warn: s => warnings.push(s) },
    require: id => {
      if (id === "obsidian") return { Plugin: class {}, apiVersion: version };
      if (id === "@codemirror/view") {
        return {
          ViewPlugin: { fromClass: cls => cls },
          EditorView: { decorations: { from: field => field } },
          Decoration: {
            none: [],
            line: spec => ({ range: from => ({ from, class: spec.class }) }),
            set: items => Array.from(items, item => ({ from: item.from, class: item.class })),
          },
        };
      }
      if (id === "@codemirror/state") {
        return {
          StateEffect: {
            define: () => {
              const type = { of: value => ({ value, is: candidate => candidate === type }) };
              return type;
            },
          },
          StateField: { define: spec => spec },
        };
      }
      throw new Error(`Unexpected require: ${id}`);
    },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("./main.js"), "utf8"), context);
  const host = {
    dragger: { manifest: { version: "2.2.0" } },
    plugins: { getPlugin: id => id === "dragger" && host.dragger },
    workspace: { getLeavesOfType: () => leaves },
  };
  const plugin = new context.module.exports();
  plugin.app = host;
  plugin.registerEditorExtension = ext => {
    const items = Array.isArray(ext) ? ext : [ext];
    HighlightField = items[0];
    Tracker = items[items.length - 1];
  };
  plugin.onload();
  function pane(text) {
    const lines = text.split("\n");
    const rail = {}, gutter = { dom: rail, elements: [] };
    const win = new Element();
    win.clearTimeout = () => { win.timer = null; };
    win.setTimeout = (fn, ms) => { win.timer = [fn, ms]; };
    const dom = new Element();
    dom.parentElement = new Element();
    dom.ownerDocument = { createElement: () => new Element(), body: new Element(), defaultView: win };
    dom.contains = h => h.isConnected && gutter.elements.some(e => e.dom === h.parentElement);
    dom.querySelector = () => null;
    let decorations = HighlightField.create();
    const dispatches = [];
    const cm = {
      state: { doc: makeDoc(lines), selection: { ranges: [{}], main: { empty: true } } },
      dom, scrollDOM: new Element(), contentDOM: { isContentEditable: true },
      plugins: [{ value: { gutters: [gutter] } }],
      dispatch(tr) {
        dispatches.push(tr);
        const effects = Array.isArray(tr.effects) ? tr.effects : tr.effects ? [tr.effects] : [];
        decorations = HighlightField.update(decorations, {
          docChanged: Boolean(tr.docChanged),
          selection: tr.selection,
          effects,
          state: cm.state,
        });
      },
    };
    const edits = [];
    const editor = {
      cm, getLine: i => lines[i], focus() { this.focused = true; },
      transaction(change) {
        const [{ from, text }] = change.changes;
        const line = lines[from.line];
        lines.splice(from.line, 1, ...(line.slice(0, from.ch) + text + line.slice(from.ch)).split("\n"));
        edits.push([change.selection.from.line, change.selection.from.ch]);
        cm.state.doc = makeDoc(lines);
        decorations = HighlightField.update(decorations, { docChanged: true, effects: [], state: cm.state });
      },
    };
    const view = { editor, file: {}, getMode: () => "source" };
    leaves.push({ view });
    const tracker = new Tracker(cm);
    function handle(startLine, endLine) {
      const h = new Element();
      h.parentElement = {};
      h.dataset.blockStart = String(startLine);
      h.closest = s => s === ".md-dragger-handle" ? h : rail;
      h.querySelector = () => new Element();
      gutter.elements.push({ dom: h.parentElement, markers: [{}, { block: { lines: { startLine, endLine } } }] });
      return h;
    }
    function hover(target, extra = {}) {
      tracker.move({ target, pointerType: "mouse", ...extra });
      return tracker.layer;
    }
    function click(first, last, below = true) {
      hover(handle(first, last)).children[Number(below)].onclick({ button: 0 });
    }
    return {
      view, cm, editor, edits, lines, win, tracker, handle, hover, click, gutter,
      dispatches, getDecorations: () => decorations,
    };
  }
  return { pane, host, warnings, Tracker, HighlightField };
}

test("one layer per badge, two lines, one active plus, buffered exit", () => {
  const p = setup().pane("正文");
  const h = p.handle(1, 1), layer = p.hover(h);
  assert.equal(p.hover(h), layer);
  assert.equal(layer.style.left, "6px");
  assert.deepEqual(layer.children.map(b => b["aria-label"]), ["在上方插入空行", "在下方插入空行"]);
  assert.equal(layer.dataset.active, undefined);
  assert.deepEqual(p.getDecorations(), [{ from: 0, class: "dbl-hover-block dbl-hover-block-first dbl-hover-block-last" }]);
  for (const button of layer.children) {
    h.dispatchEvent(new Event("pointerleave"));
    assert.equal(p.win.timer[1], 200);
    button.onpointerenter({ pointerType: "mouse" });
    assert.equal(p.win.timer, null);
    assert.equal(layer.dataset.active, button.dataset.side);
    assert.equal(p.getDecorations().length, 1);
    button.onpointerleave();
    assert.equal(layer.dataset.active, undefined);
  }
  p.win.timer[0]();
  assert.equal(layer.isConnected, false);
  assert.equal(h.classList.contains("dbl-anchor"), false);
  assert.deepEqual(p.getDecorations(), []);
});

test("hover highlight spans multi-line blocks and switches cleanly without extra clear dispatch", () => {
  const p = setup().pane("- 父\n  - 子\n  - 子二\n单行");
  const h1 = p.handle(1, 3);
  const h2 = p.handle(4, 4);
  p.hover(h1);
  assert.deepEqual(p.getDecorations(), [
    { from: 0, class: "dbl-hover-block dbl-hover-block-first" },
    { from: 4, class: "dbl-hover-block" },
    { from: 10, class: "dbl-hover-block dbl-hover-block-last" },
  ]);
  const countBeforeSwitch = p.dispatches.length;
  p.hover(h2);
  assert.equal(p.dispatches.length, countBeforeSwitch + 1);
  assert.deepEqual(p.getDecorations(), [
    { from: 17, class: "dbl-hover-block dbl-hover-block-first dbl-hover-block-last" },
  ]);
});

test("hover highlight expands tilde fences and defers clear on viewport updates", () => {
  const { pane, host } = setup();
  host.metadataCache = { getFileCache: () => ({ sections: [
    { type: "code", position: { start: { line: 0 }, end: { line: 2 } } },
  ] }) };
  const p = pane("~~~js\nbody\n~~~");
  p.hover(p.handle(2, 2));
  assert.deepEqual(p.getDecorations(), [
    { from: 0, class: "dbl-hover-block dbl-hover-block-first" },
    { from: 6, class: "dbl-hover-block" },
    { from: 11, class: "dbl-hover-block dbl-hover-block-last" },
  ]);
  const beforeUpdate = p.dispatches.length;
  p.tracker.update({ viewportChanged: true });
  assert.equal(p.dispatches.length, beforeUpdate);
  assert.equal(p.win.timer[1], 0);
  p.win.timer[0]();
  assert.deepEqual(p.getDecorations(), []);
});

test("insertion focuses the correct line in one transaction, including nested blocks", () => {
  for (const [source, start, end, below, index] of [
    ["正文\n尾行", 1, 1, false, 0],
    ["末尾🌙", 1, 1, true, 1],
    ["引言\n~~~\na\n~~~\n尾", 2, 4, true, 4],
    ["- 父\n  - 子\n  - 子二\n- 同级", 1, 3, true, 3],
    ["前\n甲\n乙\n\n后", 2, 3, false, 1],
  ]) {
    const p = setup().pane(source);
    p.click(start, end, below);
    const expected = source.split("\n");
    expected.splice(index, 0, "");
    assert.deepEqual(p.lines, expected);
    assert.deepEqual(p.edits, [[index, 0]]);
    assert.ok(p.editor.focused);
    assert.deepEqual(p.getDecorations(), []);
  }
});

test("new handle replaces old target and cannot redirect across panes", () => {
  const { pane } = setup();
  const a = pane("A\nB"), b = pane("C");
  assert.ok(!a.hover(b.handle(1, 1)));
  const old = a.hover(a.handle(1, 1)), current = a.hover(a.handle(2, 2));
  assert.equal(old.isConnected, false);
  old.children[0].onclick({ button: 0 });
  current.children[1].onclick({ button: 0 });
  assert.deepEqual(a.edits, [[2, 0]]);
  assert.deepEqual(b.edits, []);
});

test("missing, changed and late-loaded Dragger, invalid bounds, incompatible host", () => {
  const { pane, host } = setup();
  const p = pane("x");
  for (const dep of [null, { manifest: { version: "2.3.0" } }]) {
    host.dragger = dep;
    assert.ok(!p.hover(p.handle(1, 1)));
  }
  host.dragger = { manifest: { version: "2.2.0" } };
  for (const r of [[0, 1], [1, 0], [1, 2], [1, 1.5]]) assert.ok(!p.hover(p.handle(...r)));
  const h = p.handle(1, 1);
  assert.ok(p.hover(h));
  p.tracker.hide();
  p.cm.plugins = [];
  assert.ok(!p.hover(h));
  assert.ok(!setup("1.14.0").Tracker);
});

test("reject stale, disconnected, composing and read-only targets at click time", () => {
  for (const invalidate of [
    p => p.view.file = {}, p => p.cm.state.doc = {}, p => p.cm.dom.isConnected = false,
    p => p.cm.composing = true, p => p.cm.state.readOnly = true, p => p.view.getMode = () => "preview",
    p => p.cm.contentDOM.isContentEditable = false, p => p.view.editor = {},
    p => p.gutter.elements = [], (p, host) => host.dragger = { manifest: { version: "2.2.0" } },
  ]) {
    const { pane, host } = setup();
    const p = pane("body"), layer = p.hover(p.handle(1, 1));
    invalidate(p, host);
    layer.children[1].onclick({ button: 0 });
    assert.deepEqual(p.edits, []);
  }
});

test("drag, touch, multi-select and embedded editors are ignored", () => {
  const { pane, host } = setup();
  const p = pane("body"), h = p.handle(1, 1);
  assert.ok(!p.hover(h, { buttons: 1 }));
  assert.ok(!p.hover(h, { pointerType: "touch" }));
  p.cm.state.selection.ranges.push({});
  assert.ok(!p.hover(h));
  p.cm.state.selection.ranges.pop();
  host.workspace.getLeavesOfType = () => [];
  assert.ok(!p.hover(h));
});

test("edits, scroll, original handle press and repeated destroy clear all controls", () => {
  for (const cleanup of [
    p => p.tracker.update({ docChanged: true }),
    p => p.cm.scrollDOM.dispatchEvent(new Event("scroll")),
    p => p.cm.dom.dispatchEvent(new Event("pointerdown")),
    p => p.tracker.destroy(),
  ]) {
    const p = setup().pane("body"), h = p.handle(1, 1), layer = p.hover(h);
    h.dispatchEvent(new Event("pointerleave"));
    cleanup(p);
    assert.equal(p.win.timer, null);
    assert.equal(layer.isConnected, false);
    layer.children[0].onclick({ button: 0 });
    assert.deepEqual(p.edits, []);
    p.tracker.destroy();
  }
});

test("adapter faults disable only one editor and warn once", () => {
  const { pane, warnings } = setup();
  const a = pane("A"), b = pane("B");
  a.cm.dom.querySelector = () => { throw Error("interface changed"); };
  for (let i = 0; i < 2; i++) a.hover(a.handle(1, 1));
  assert.equal(warnings.length, 1);
  b.click(1, 1);
  assert.deepEqual(b.edits, [[1, 0]]);
});

test("tilde fences use verified Obsidian sections even for a handle inside the block", () => {
  const { pane, host } = setup();
  host.metadataCache = { getFileCache: () => ({ sections: [
    { type: "paragraph", position: { start: { line: 0 } } },
    { type: "code", position: { start: { line: 1 }, end: { line: 3 } } },
  ] }) };
  for (const [start, below, index] of [[2, true, 4], [3, false, 1], [4, true, 4]]) {
    const p = pane("前\n~~~js\nbody\n~~~\n后");
    p.click(start, start, below);
    assert.deepEqual(p.edits, [[index, 0]]);
  }
  const changed = pane("前\n新行\nbody\n~~~\n后");
  changed.click(2, 2);
  assert.deepEqual(changed.edits, [[2, 0]]);
});
