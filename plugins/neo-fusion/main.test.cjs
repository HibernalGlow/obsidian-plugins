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
  const { summaryFields, watchProperties } = new Function(
    "module", "require", "ResizeObserver", "MutationObserver", "getComputedStyle",
    source + "\nreturn {summaryFields, watchProperties};"
  )(mod, () => ({ Plugin: class {} }), Observer, Observer, () => ({ marginBottom: "0px" }));
  const properties = [
    ["title", "Test"], ["banner", "cover.jpg"], ["类型", "[[课程|选课]]"],
    ["累计", 21], ["因素", ["学业"]], ["created", "2025-02-24T00:01"],
    ["updated", "2026-08-22 12:00"], ["hidden", "private"]
  ].map(([key, value]) => ({ key, value }));
  const propertyListEl = { children: properties.map(({key}) =>
    ({dataset:{propertyKey:key}, offsetHeight:key === "hidden" ? 0 : 40})) };
  return { summaryFields, watchProperties, observers, editor: {properties, propertyListEl} };
}

test("summary keeps visible values and dates, excluding duplicate title, artwork and hidden rows", () => {
  const {summaryFields, editor} = fixture();
  assert.deepEqual(summaryFields(editor), {
    fields: [{name:"类型", text:"选课"}, {name:"累计", text:"21"}, {name:"因素", text:"学业"}],
    dates: [{name:"创建", text:"2025-02-24"}, {name:"更新", text:"2026-08-22"}]
  });
  editor.properties[2].value = false;
  editor.properties[3].value = 0;
  assert.deepEqual(summaryFields(editor).fields.map(f => f.text), ["否", "0", "学业"]);
});

function element(textContent = "") {
  const attributes = new Map();
  return {
    children: [], textContent, offsetHeight: 36, clientWidth: 285,
    style: {setProperty(key, value) { this[key] = value; }},
    getAttribute: key => attributes.get(key) ?? null,
    setAttribute: (key, val) => attributes.set(key, val),
    removeAttribute: key => attributes.delete(key),
    addEventListener(type, fn) { this[type] = fn; },
    removeEventListener(type) { delete this[type]; },
    replaceChildren() { this.children.length = 0; },
    createSpan({text}) {
      const child = element(text);
      child.remove = () => this.children.splice(this.children.indexOf(child), 1);
      this.children.push(child);
      return child;
    }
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
  const heading = editor.headingEl = element();
  editor.contentEl = {getBoundingClientRect:() => ({top:350}), scrollHeight:750, matches:() => false};
  const view = {file:{}, metadataEditor:editor, contentEl:scroller};
  const watcher = watchProperties(view);
  const refresh = () => { watcher.schedule(); step(); };
  refresh();
  const [action, summary] = heading.children;
  assert.equal(action.textContent, "展开全部");
  assert.equal(summary.children[0].style["--neo-columns"], 3);
  assert.equal(summary.children[0].children.length, 3);
  const click = () => heading.click({type:"click", preventDefault(){}, stopImmediatePropagation(){}});
  click();
  refresh();
  assert.equal(action.textContent, "精简显示");
  assert.equal(classes.has("neo-properties-compact"), false);
  click();
  assert.ok(classes.has("neo-properties-compact"));
  scroller.clientHeight = 1650;
  refresh();
  assert.equal(classes.size, 0);
  scroller.clientHeight = 820;
  classes.add("is-collapsed");
  refresh();
  assert.deepEqual([...classes], ["is-collapsed"]);
  classes.clear();
  view.canShowProperties = () => false;
  refresh();
  assert.equal(classes.size, 0);
  watcher.dispose();
  assert.equal(observers.size, 0);
  assert.equal(heading.children.length, 0);
  assert.equal(heading.getAttribute("role"), null);
  assert.equal(heading.click, undefined);
});
