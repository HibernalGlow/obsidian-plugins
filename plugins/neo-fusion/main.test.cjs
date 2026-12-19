const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

function fixture() {
  const source = fs.readFileSync(require.resolve("./main.js"), "utf8");
  const mod = {};
  const observers = new Set();
  class Observer {
    constructor() { observers.add(this); }
    observe() {}
    disconnect() { observers.delete(this); }
  }
  const { cardLayout, watchProperties } = new Function(
    "module", "require", "ResizeObserver", "MutationObserver", "getComputedStyle",
    source + "\nreturn {cardLayout, watchProperties};"
  )(mod, () => ({ Plugin: class {} }), Observer, Observer, () => ({ marginBottom: "0px" }));
  const properties = [
    ["title", "Test"], ["banner", "cover.jpg"], ["类型", ["选课"]],
    ["累计", 21], ["因素", ["学业"]], ["created", "2025-02-24T00:01"],
    ["updated", "2026-08-22 12:00"], ["hidden", "private"]
  ].map(([key, value]) => ({ key, value }));
  const propertyListEl = { children: properties.map(({key}) =>
    ({dataset:{propertyKey:key}, offsetHeight:key === "hidden" ? 0 : 40})) };
  return { cardLayout, watchProperties, observers, editor: {properties, propertyListEl} };
}

test("layout reuses native rows and preserves long and multi-value fields", () => {
  const {cardLayout, editor} = fixture();
  const rows = editor.propertyListEl.children;
  const cards = cardLayout(editor);
  assert.deepEqual(cards.map(([row, kind]) => [row.dataset.propertyKey, kind]), [
    ["类型", "short"], ["累计", "short"], ["因素", "short"], ["created", "date"], ["updated", "date"]
  ]);
  assert.equal(cards[0][0], rows[2]);
  editor.properties[2].value = ["选课", "课程"];
  editor.properties[3].value = 0;
  editor.properties[4].value = "[[课程|选课]]";
  assert.deepEqual(cardLayout(editor).map(([, kind]) => kind), ["wide", "short", "wide", "date", "date"]);
  editor.properties[3].value = false;
  assert.equal(cardLayout(editor)[1][1], "short");
  for (const row of rows.slice(2)) row.offsetHeight = 0;
  assert.deepEqual(cardLayout(editor), []);
});

function element() {
  const attributes = new Map();
  return {
    offsetHeight: 36,
    setAttribute: (key, val) => attributes.set(key, val),
    addEventListener(type, fn) { this[type] = fn; },
    removeEventListener(type) { delete this[type]; },
    remove() { this.removed = true; }
  };
}

test("short panes keep three fields visible, allow editing and restore the native layout", () => {
  const {watchProperties, observers, editor} = fixture();
  const classes = new Set();
  let step;
  const win = {requestAnimationFrame(fn) { step = fn; return 1; }, cancelAnimationFrame() {}};
  const scroller = {scrollTop:0, clientHeight:820, getBoundingClientRect:() => ({top:0})};
  editor.containerEl = {
    classList: {contains: key => classes.has(key), toggle: (key, active) =>
      active ? classes.add(key) : classes.delete(key), remove: (...keys) => keys.forEach(k => classes.delete(k))},
    ownerDocument:{defaultView:win}, closest:() => scroller
  };
  const action = element();
  editor.containerEl.createEl = () => action;
  editor.headingEl = {offsetHeight:28, after:node => assert.equal(node, action)};
  let focused = false;
  editor.contentEl = {...element(), getBoundingClientRect:() => ({top:350}), scrollHeight:750, matches:() => focused};
  const view = {file:{}, metadataEditor:editor, contentEl:scroller};
  const watcher = watchProperties(view);
  const refresh = () => { watcher.schedule(); step(); };
  refresh();
  const rows = editor.propertyListEl.children;
  assert.equal(action.textContent, "展开全部");
  assert.equal(rows.filter(row => row.dataset.neoCard === "short").length, 3);
  assert.equal(rows[0].dataset.neoCard, undefined);
  action.click();
  refresh();
  assert.equal(action.textContent, "精简显示");
  assert.equal(classes.has("neo-properties-compact"), false);
  assert.ok(rows.every(row => !row.dataset.neoCard));
  action.click();
  assert.ok(classes.has("neo-properties-compact"));
  focused = true;
  scroller.clientHeight = 1650;
  refresh();
  assert.ok(classes.has("neo-properties-compact"));
  focused = false;
  editor.contentEl.focusout();
  step();
  assert.equal(classes.size, 0);
  scroller.clientHeight = 820;
  classes.add("is-collapsed");
  refresh();
  assert.deepEqual([...classes], ["is-collapsed"]);
  classes.clear();
  view.canShowProperties = () => false;
  refresh();
  assert.equal(classes.size, 0);
  view.canShowProperties = () => true;
  refresh();
  watcher.dispose();
  assert.equal(observers.size, 0);
  assert.equal(action.removed, true);
  assert.equal(action.click, undefined);
  assert.equal(editor.contentEl.focusout, undefined);
  assert.equal(classes.size, 0);
  assert.ok(rows.every(row => !row.dataset.neoCard));
});
