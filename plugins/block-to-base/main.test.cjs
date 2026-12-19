const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function fixture(version = "2.2.0") {
  const handlers = {}, timers = [], cleanup = [], actions = [];
  const document = {
    addEventListener(name, fn) { handlers[name] = fn; },
    removeEventListener(name) { delete handlers[name]; },
  };
  class GestureShell {
    lockedDocument = null;
    lastPress = null;
    locks = [];
    onTouchMove() {}
    consume() {}
    setLock(v) { this.locks.push(v); }
  }
  const shell = new GestureShell();
  const cm = { dom: {}, plugins: [{ value: shell }] };
  shell.view = cm;
  let cursor = { line: 0, ch: 1 };
  const editor = {
    cm, getCursor: () => cursor, setCursor: pos => { cursor = pos; },
    getLine: () => "line", lineCount: () => 10,
  };
  const view = { file: {}, editor, leaf: {} };
  const workspace = {
    activeLeaf: view.leaf, on() {}, iterateAllLeaves() {},
    getLeavesOfType: () => [{ view }],
    getActiveViewOfType: () => view,
    trigger(event, menu, ed, source) {
      assert.equal(source, view);
      assert.equal(ed, editor);
      assert.equal(plugin._suppressSelfEditorMenu, true);
      actions.push([event, ed.getCursor().line]);
      menu.addItem(item => item.setTitle("Other"));
    },
  };
  class Menu {
    constructor(dragger = false) {
      this.dom = { querySelector: () => null };
      this.items = dragger ? [{ titleEl: {
        querySelector: selector => selector === ".d-block-type-submenu-title-label",
      } }] : [];
    }
    addSeparator() { this.items.push({}); }
    addItem(fn) {
      const item = {
        setTitle(title) { this.title = title; return this; },
        setIcon() { return this; },
        onClick(cb) { this.click = cb; return this; },
        setSubmenu() { return this.submenu = new Menu(); },
      };
      this.items.push(item);
      fn(item);
    }
    sort() { return this.items.map(i => i.title).filter(Boolean); }
    showAtPosition() { return this.items.length ? this.sort() : []; }
  }
  const original = Menu.prototype.showAtPosition;
  const context = {
    module: {}, document, console, setTimeout: fn => timers.push(fn),
    require: () => ({
      Menu, Platform: { isDesktop: true }, Plugin: class {}, FuzzySuggestModal: class {},
      PluginSettingTab: class {}, Modal: class {},
    }),
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("./main.js"), "utf8"), context);
  const plugin = new context.module.exports();
  plugin.app = {
    workspace, plugins: { getPlugin: () => ({ manifest: { version } }) },
    commands: { executeCommandById: id => actions.push([id, cursor.line]) },
  };
  plugin.settings = { integrateDraggerMenu: true, includeEditorMenuSubmenu: true };
  plugin.register = fn => cleanup.push(fn);
  plugin.registerEvent = () => {};
  for (const method of ["promptAndAddBlock", "copyBlockEmbed", "extractBlockToNewNote"]) {
    plugin[method] = (ed, file, line) => {
      assert.equal(ed, editor);
      assert.equal(file, view.file);
      actions.push([method, line]);
    };
  }
  plugin.installDraggerMenuHook();
  const press = (pointerType = "mouse", dom = cm.dom) => {
    const handle = { dataset: { blockStart: "7" }, closest: () => dom };
    const event = {
      button: 0, pointerType, eventPhase: 1, currentTarget: document,
      target: { closest: s => s.startsWith(".md-dragger-handle") ? handle : null },
    };
    handlers.pointerdown(event);
    event.currentTarget = dom;
    return event;
  };
  return { plugin, Menu, editor, actions, press, shell, timers, handlers, dispose() {
    plugin.onunload();
    cleanup.forEach(fn => fn());
    assert.equal(Menu.prototype.showAtPosition, original);
    assert.equal(handlers.pointerdown, undefined);
  } };
}

test("detached Dragger titles identify the root and all actions use the handle line", () => {
  const { Menu, editor, press, actions, dispose } = fixture();
  press();
  const m = new Menu(true);
  const titles = ["添加到数据库…", "复制块嵌入", "折叠 / 展开", "提取为新笔记", "更多右键菜单"];
  assert.deepEqual(m.showAtPosition(), titles);
  assert.deepEqual(m.showAtPosition(), titles);
  assert.equal(editor.getCursor().line, 0);
  assert.deepEqual(actions, []);
  for (const item of m.items) item.click?.();
  assert.deepEqual(actions, [
    ["promptAndAddBlock", 6], ["copyBlockEmbed", 6],
    ["editor:toggle-fold", 6], ["extractBlockToNewNote", 6],
  ]);
  dispose();
});

test("third-party items load only once on opening a desktop or sheet submenu", () => {
  for (const isSheet of [false, true]) {
    const { Menu, press, actions, plugin } = fixture();
    press();
    const m = new Menu(true);
    m.presenter = { isSheet };
    m.showAtPosition();
    const sub = m.items.at(-1).submenu;
    assert.deepEqual(actions, []);
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(isSheet ? sub.sort() : sub.showAtPosition(), ["Other"]);
    }
    assert.deepEqual(actions, [["editor-menu", 6]]);
    assert.equal(plugin._suppressSelfEditorMenu, false);
  }
});

test("unrelated menus, unknown editors and both opt-outs stay isolated", () => {
  const { Menu, press, plugin, shell } = fixture();
  press("mouse", {});
  assert.deepEqual(new Menu(true).showAtPosition(), []);
  plugin.settings.integrateDraggerMenu = false;
  press();
  assert.deepEqual(new Menu(true).showAtPosition(), []);
  assert.equal(Object.hasOwn(shell, "setLock"), false);
  plugin.settings.integrateDraggerMenu = true;
  plugin.settings.includeEditorMenuSubmenu = false;
  press();
  const normal = new Menu();
  normal.addItem(i => i.setTitle("ordinary"));
  assert.deepEqual(normal.showAtPosition(), ["ordinary"]);
  assert.equal(new Menu(true).showAtPosition().length, 4);
});

test("only desktop mouse press skips the temporary lock, drag and release resume immediately", () => {
  const { press, shell, timers } = fixture();
  const event = press();
  shell.setLock(true);
  shell.setLock(true);
  assert.deepEqual(shell.locks, []);
  event.currentTarget = null;
  shell.setLock(true);
  shell.setLock(false);
  assert.deepEqual(shell.locks, [true, false]);
  timers.shift()();
  assert.equal(Object.hasOwn(shell, "setLock"), false);
  press("touch");
  assert.equal(Object.hasOwn(shell, "setLock"), false);
  const other = fixture("2.3.0");
  other.press();
  assert.equal(Object.hasOwn(other.shell, "setLock"), false);
});
