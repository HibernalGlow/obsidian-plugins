const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function node() {
  const attrs = new Map(), classes = new Set();
  return Object.assign(new EventTarget(), {
    matches() { return !!this.hover; },
    setAttribute(k, v) { attrs.set(k, v); },
    getAttribute(k) { return attrs.get(k); },
    style: { setProperty: (k, v) => attrs.set(k, v), getPropertyValue: k => attrs.get(k) || "", removeProperty: k => attrs.delete(k) },
    classList: {
      contains: k => classes.has(k), add: k => classes.add(k),
      remove: k => classes.delete(k),
      toggle: (k, on) => on ? classes.add(k) : classes.delete(k),
    },
    insertBefore(button, toggle) {
      button.remove();
      this.button = button;
      button.parentElement = this;
      button.nextElementSibling = toggle;
    },
    remove() {
      this.removed = true;
      if (this.parentElement) delete this.parentElement.button;
      this.parentElement = null;
    },
    querySelector() { return this.header || null; },
    fire(type) { this.dispatchEvent(new Event(type)); },
  });
}

function makeSplit() {
  const containerEl = node();
  containerEl.header = node();
  return {
    containerEl,
    size: 300,
    collapsed: false,
    collapse() { this.collapsed = true; },
    expand() { this.collapsed = false; },
  };
}

function fixture(configure = () => {}) {
  let time = 0;
  const timers = new Map(), warnings = [], cleanups = [], commands = [], ribbons = [];
  const observers = new Map();
  const document = Object.assign(node(), {
    body: node(), defaultView: node(), createElement: node, blockers: [], hasFocus: () => true,
    querySelectorAll() { return this.blockers; },
    notify(target, record) {
      for (const [observer, nodes] of [...observers]) {
        if (nodes.has(target)) observer.callback([record]);
      }
    },
  });
  const ctx = {
    module: {}, document, performance: { now: () => time },
    setTimeout(fn, ms) { timers.set(fn, time + ms); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
    console: { warn: (...args) => warnings.push(args) },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe(el, options) {
        if (!observers.has(this)) observers.set(this, new Map());
        observers.get(this).set(el, options);
      }
      disconnect() { observers.delete(this); }
    },
    require: () => ({ Plugin: class {
      register(fn) { cleanups.push(fn); }
      registerEvent() {}
      registerDomEvent(el, type, fn) { el.addEventListener(type, fn); }
      addCommand(cmd) { commands.push(cmd); return cmd; }
      addRibbonIcon(icon, title, cb) {
        const el = node();
        el.icon = icon;
        el.title = title;
        el.setAttribute("aria-label", title);
        el.addEventListener("click", cb);
        ribbons.push(el);
        return el;
      }
    } }),
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("./main.js"), "utf8"), ctx);
  const plugin = new ctx.module.exports();
  const workspace = {
    rootSplit: makeSplit(), containerEl: node(),
    leftSplit: makeSplit(), rightSplit: makeSplit(), leftRibbon: { containerEl: node() },
    onLayoutReady(fn) { fn(); }, on() {}, requestResize() {},
  };
  const peek = {
    manifest: { version: "1.0.5" },
    settings: { leftSidebar: true, rightSidebar: true, sidebarDelay: 1200 },
    isPinnedLeft: false, isPinnedRight: false, rightTriggerZoneEl: node(),
    collapseLeft() { if (!this.isPinnedLeft) workspace.leftSplit.collapse(); },
    collapseRight() { if (!this.isPinnedRight) workspace.rightSplit.collapse(); },
    isActivelyEditing() { return this.editing; },
  };
  const plugins = { "quick-peek-sidebar": peek };
  configure(peek, plugins);
  const original = peek.collapseLeft;
  plugin.app = { workspace, plugins: { plugins }, loadLocalStorage() {}, saveLocalStorage() {} };
  plugin.onload();
  return {
    plugin, peek, plugins, workspace, original, timers, warnings, commands, ribbons, document, observers,
    left: workspace.leftSplit.containerEl, right: workspace.rightSplit.containerEl,
    leftRibbonBtn: ribbons[0], rightRibbonBtn: ribbons[1],
    runCommand(id, checking = false) {
      const cmd = commands.find(c => c.id === id);
      assert.ok(cmd, `missing command ${id}`);
      return cmd.checkCallback(checking);
    },
    advance(ms) {
      time += ms;
      for (const [fn, deadline] of [...timers]) {
        if (time >= deadline) { timers.delete(fn); fn(); }
      }
    },
    unload() { plugin.onunload(); cleanups.forEach(fn => fn()); },
  };
}

test("header pin buttons are not injected and ribbon icons have distinct left/right icons", () => {
  const { left, right, leftRibbonBtn, rightRibbonBtn, commands } = fixture();
  assert.equal(left.header.button, undefined);
  assert.equal(right.header.button, undefined);
  assert.equal(leftRibbonBtn.icon, "panel-left");
  assert.equal(rightRibbonBtn.icon, "panel-right");
  assert.notEqual(leftRibbonBtn.icon, rightRibbonBtn.icon);
  assert.equal(leftRibbonBtn.getAttribute("aria-label"), "固定/取消固定左侧栏");
  assert.equal(rightRibbonBtn.getAttribute("aria-label"), "固定/取消固定右侧栏");
  assert.deepEqual(commands.map(c => c.id), ["toggle-left-pin", "toggle-right-pin", "toggle-both-pins"]);
});

test("ribbon clicks and commands toggle independent pins and expand collapsed sidebars on pin", () => {
  const { left, right, leftRibbonBtn, rightRibbonBtn, peek, workspace, runCommand } = fixture();
  workspace.leftSplit.collapse();
  assert.equal(workspace.leftSplit.collapsed, true);

  leftRibbonBtn.fire("click");
  assert.equal(peek.isPinnedLeft, true);
  assert.equal(workspace.leftSplit.collapsed, false);
  assert.ok(left.classList.contains("quick-peek-docked"));
  assert.ok(leftRibbonBtn.classList.contains("quick-peek-pin-active"));
  assert.equal(leftRibbonBtn.getAttribute("aria-pressed"), "true");
  assert.equal(rightRibbonBtn.getAttribute("aria-pressed"), "false");
  // Stable title so ribbon-organizer IDs never churn.
  assert.equal(leftRibbonBtn.getAttribute("aria-label"), "固定/取消固定左侧栏");

  workspace.rightSplit.collapse();
  assert.equal(runCommand("toggle-right-pin", true), true);
  runCommand("toggle-right-pin", false);
  assert.equal(peek.isPinnedRight, true);
  assert.equal(workspace.rightSplit.collapsed, false);
  assert.ok(right.classList.contains("quick-peek-docked"));
  assert.ok(rightRibbonBtn.classList.contains("quick-peek-pin-active"));

  // Toggle both unpins both when all enabled sides are pinned, and pins both otherwise.
  runCommand("toggle-both-pins", false);
  assert.equal(peek.isPinnedLeft, false);
  assert.equal(peek.isPinnedRight, false);
  assert.equal(left.classList.contains("quick-peek-docked"), false);
  assert.equal(right.classList.contains("quick-peek-docked"), false);

  runCommand("toggle-both-pins", false);
  assert.equal(peek.isPinnedLeft, true);
  assert.equal(peek.isPinnedRight, true);
});

test("pin path survives a layout reset and old close calls on either side", () => {
  const { left, right, peek, workspace, advance } = fixture();
  left.fire("mouseenter");
  right.fire("mouseenter");
  peek.isHoveringLeft = peek.isHoveringRight = false;
  advance(1900);
  peek.collapseLeft();
  peek.collapseRight();
  assert.equal(workspace.leftSplit.collapsed, false);
  assert.equal(workspace.rightSplit.collapsed, false);
  workspace.leftSplit.collapse();
  assert.equal(workspace.leftSplit.collapsed, true);
});

test("live hover works on reload, ribbon, and a recreated right trigger", () => {
  const { left, peek, workspace } = fixture();
  left.hover = true;
  peek.collapseLeft();
  assert.equal(workspace.leftSplit.collapsed, false);
  left.hover = false;
  workspace.leftRibbon.containerEl.hover = true;
  peek.rightTriggerZoneEl = Object.assign(node(), { hover: true });
  peek.collapseLeft();
  peek.collapseRight();
  assert.equal(workspace.leftSplit.collapsed || workspace.rightSplit.collapsed, false);
});

test("rapid re-entry restarts the full delay and only one retry remains", () => {
  const { left, peek, workspace, advance, timers } = fixture();
  left.fire("mouseleave");
  advance(900);
  left.fire("mouseenter");
  advance(200);
  left.fire("mouseleave");
  advance(100);
  peek.collapseLeft();
  peek.collapseLeft();
  assert.equal(timers.size, 1);
  advance(1099);
  assert.equal(workspace.leftSplit.collapsed, false);
  advance(1);
  assert.equal(workspace.leftSplit.collapsed, true);
  assert.equal(timers.size, 0);
});

test("editing, pinning, and returning cancel stale close attempts", () => {
  for (const reason of ["editing", "pin", "return"]) {
    const { left, leftRibbonBtn, peek, workspace, advance } = fixture();
    left.fire("mouseleave");
    peek.collapseLeft();
    if (reason === "editing") peek.editing = true;
    if (reason === "pin") leftRibbonBtn.fire("click");
    if (reason === "return") left.fire("mouseenter");
    advance(1300);
    assert.equal(workspace.leftSplit.collapsed, false);
  }
});

test("missing or incompatible Quick Peek and disabled sides hide ribbon icons and disable commands", () => {
  const missing = fixture((p, list) => delete list["quick-peek-sidebar"]);
  assert.ok(missing.leftRibbonBtn.classList.contains("quick-peek-pin-hidden"));
  assert.ok(missing.rightRibbonBtn.classList.contains("quick-peek-pin-hidden"));
  assert.equal(missing.runCommand("toggle-left-pin", true), false);
  assert.equal(missing.runCommand("toggle-both-pins", true), false);

  for (const change of [p => p.manifest.version = "2", p => p.settings.leftSidebar = false,
                        p => p.collapseLeft = undefined, p => p.collapseLeft = x => x]) {
    const { peek, original } = fixture(change);
    assert.equal(peek.collapseLeft, original);
  }
});

test("replacement, repeated sync, and unload clean up only owned resources", () => {
  const { plugin, peek, left, leftRibbonBtn, rightRibbonBtn, workspace, original, timers, unload } = fixture();
  const first = peek.collapseLeft;
  plugin.sync();
  assert.equal(peek.collapseLeft, first);
  left.fire("mouseleave");
  peek.collapseLeft();
  workspace.leftSplit = makeSplit();
  plugin.sync();
  assert.equal(timers.size, 0);
  assert.notEqual(peek.collapseLeft, first);
  const later = peek.collapseRight = () => 2;
  unload();
  assert.equal(peek.collapseLeft, original);
  assert.equal(peek.collapseRight, later);
  assert.equal(leftRibbonBtn.removed, true);
  assert.equal(rightRibbonBtn.removed, true);
});

test("failures fall back to original context, arguments and return without disabling the other dock", () => {
  const { left, right, peek, workspace, original, warnings } = fixture(p => {
    p.collapseLeft = function (...args) { return [this, ...args]; };
  });
  left.matches = () => { throw Error("missing DOM"); };
  assert.deepEqual(peek.collapseLeft(1, 2), [peek, 1, 2]);
  assert.equal(peek.collapseLeft, original);
  assert.equal(warnings.length, 1);
  right.fire("mouseenter");
  peek.collapseRight();
  assert.equal(workspace.rightSplit.collapsed, false);
});

test("leaving either trigger directly closes the overlay despite stale Quick Peek hover flags", () => {
  const { workspace, peek, advance, timers } = fixture();
  peek.isHoveringLeft = peek.isHoveringRight = true;
  workspace.leftRibbon.containerEl.fire("mouseleave");
  peek.rightTriggerZoneEl = node();
  const event = new Event("mouseout");
  Object.defineProperty(event, "target", { value: peek.rightTriggerZoneEl });
  workspace.containerEl.dispatchEvent(event);
  assert.equal(timers.size, 2);
  advance(200);
  workspace.rootSplit.containerEl.fire("mouseenter");
  advance(999);
  assert.equal(workspace.leftSplit.collapsed || workspace.rightSplit.collapsed, false);
  advance(1);
  assert.equal(workspace.leftSplit.collapsed && workspace.rightSplit.collapsed, true);
  assert.equal(timers.size, 0);
});

test("root re-entry recovers a missed leave, returning to a dock cancels its close", () => {
  const { workspace, peek, left, advance } = fixture();
  left.fire("mouseenter");
  peek.isHoveringLeft = true;
  workspace.rootSplit.containerEl.fire("mouseenter");
  advance(800);
  left.fire("mouseenter");
  advance(600);
  assert.equal(workspace.leftSplit.collapsed, false);
  workspace.rootSplit.containerEl.fire("mouseenter");
  advance(1200);
  assert.equal(workspace.leftSplit.collapsed, true);
});

test("a menu spanning the deadline resumes on dismissal without a second mouse move", () => {
  const { left, workspace, advance, document, observers, peek, timers } = fixture();
  const menu = Object.assign(node(), { parentElement: document.body });
  document.blockers = [menu];
  peek.editing = true;
  left.fire("mouseleave");
  advance(1200);
  assert.equal(workspace.leftSplit.collapsed, false);
  assert.equal(timers.size, 0);
  assert.equal(observers.size, 2);
  const submenu = Object.assign(node(), { parentElement: document.body });
  document.blockers = [submenu];
  document.notify(document.body, { type: "childList", removedNodes: [menu] });
  advance(0);
  assert.equal(workspace.leftSplit.collapsed, false);
  peek.editing = false;
  document.blockers = [];
  document.notify(document.body, { type: "childList", removedNodes: [submenu] });
  advance(0);
  assert.equal(workspace.leftSplit.collapsed, true);
  assert.equal(observers.size, 1);
});

test("rename completion and sidebar input blur recheck without polling", () => {
  for (const reason of ["rename", "input"]) {
    const { left, workspace, advance, document, peek, timers } = fixture();
    const input = Object.assign(node(), { tagName: "INPUT", parentElement: left, matches: () => reason === "rename" });
    if (reason === "rename") document.blockers = [input];
    else document.activeElement = input;
    peek.editing = true;
    left.fire("mouseleave");
    advance(9000);
    assert.equal(workspace.leftSplit.collapsed, false);
    assert.equal(timers.size, 0);
    peek.editing = false;
    if (reason === "rename") document.notify(input, { type: "attributes", target: input });
    else document.fire("focusout");
    advance(0);
    assert.equal(workspace.leftSplit.collapsed, true);
  }
});

test("background input losing focus silently gets one recheck, then waits for window focus", () => {
  for (const late of [false, true]) {
    const { left, workspace, advance, document, peek, timers } = fixture();
    document.activeElement = Object.assign(node(), { tagName: "INPUT", parentElement: left });
    document.hasFocus = () => false;
    peek.editing = true;
    left.fire("mouseleave");
    advance(1200);
    if (late) {
      advance(600);
      assert.equal(timers.size, 0);
      assert.equal(workspace.leftSplit.collapsed, false);
    }
    document.activeElement = document.body;
    peek.editing = false;
    if (late) document.defaultView.fire("focus");
    else advance(600);
    advance(0);
    assert.equal(workspace.leftSplit.collapsed, true);
    document.defaultView.fire("focus");
    assert.equal(timers.size, 0);
  }
});

test("pin, return, native collapse or unload disposes the pending menu wait", () => {
  for (const reason of ["pin", "return", "native", "unload"]) {
    const { left, leftRibbonBtn, plugin, workspace, advance, document, observers, peek, unload, timers } = fixture();
    peek.editing = true;
    document.blockers = [Object.assign(node(), { parentElement: document.body })];
    left.fire("mouseleave");
    advance(1200);
    assert.equal(observers.size, 2);
    if (reason === "pin") leftRibbonBtn.fire("click");
    if (reason === "return") left.fire("mouseenter");
    if (reason === "native") { workspace.leftSplit.collapse(); plugin.sync(); }
    if (reason === "unload") unload();
    peek.editing = false;
    document.fire("focusout");
    assert.equal(observers.size, reason === "unload" ? 0 : 1);
    assert.equal(timers.size, 0);
    assert.equal(workspace.leftSplit.collapsed, reason === "native");
  }
});

test("unpin outside the dock schedules a full delay, unpin inside keeps the dock open", () => {
  const { workspace, left, runCommand, advance } = fixture();
  runCommand("toggle-both-pins");
  left.fire("mouseenter");
  runCommand("toggle-both-pins");
  advance(1199);
  assert.equal(workspace.rightSplit.collapsed, false);
  advance(1);
  assert.equal(workspace.rightSplit.collapsed, true);
  assert.equal(workspace.leftSplit.collapsed, false);
  left.fire("mouseleave");
  advance(1200);
  assert.equal(workspace.leftSplit.collapsed, true);
});

test("focus-only mode, disabled sides and other wrappers retain control", () => {
  const { workspace, peek, left, document, advance } = fixture();
  peek.settings.onlyWhenFocused = true;
  document.hasFocus = () => false;
  left.fire("mouseleave");
  advance(1800);
  assert.equal(workspace.leftSplit.collapsed, false);
  document.hasFocus = () => true;
  left.fire("mouseleave");
  peek.settings.leftSidebar = false;
  advance(1800);
  assert.equal(workspace.leftSplit.collapsed, false);
  peek.settings.leftSidebar = true;
  left.fire("mouseleave");
  peek.collapseLeft = () => assert.fail("later wrapper should not be called");
  advance(1800);
  assert.equal(workspace.leftSplit.collapsed, false);
});
