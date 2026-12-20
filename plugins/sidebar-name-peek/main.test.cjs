const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

async function fixture() {
  const cleanups = [], warnings = [], timers = new Set(), overlays = new Set();
  const context = {
    module: {}, console: { warn: (...args) => warnings.push(args) },
    require: () => ({
      PluginSettingTab: class {},
      Plugin: class {
        register(fn) { cleanups.push(fn); }
        loadData() { return {}; }
        registerEvent() {}
        addSettingTab() {}
      },
    }),
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("./main.js"), "utf8"), context);
  const win = Object.assign(new EventTarget(), {
    innerWidth: 800, innerHeight: 600, AbortController,
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
    matchMedia() { return { matches: !!win.reduced }; },
    getComputedStyle(el) { return { visibility: "visible", overflowX: "hidden", ...el.computed }; },
    ResizeObserver: class { observe() {} disconnect() {} },
    MutationObserver: class {
      constructor(fn) { this.fn = fn; }
      observe(row) { this.row = row; row.changed = this.fn; }
      disconnect() { delete this.row.changed; }
    },
  });
  const doc = Object.assign(new EventTarget(), {
    defaultView: win,
    body: { classList: { contains: () => false }, appendChild: el => overlays.add(el) },
    createElement(type) {
      return {
        style: {}, ownerDocument: doc, setAttribute() {},
        children: [], append(...nodes) { this.children.push(...nodes); },
        getBoundingClientRect: () => ({ width: type === "span" ? 200 : 210, height: 28 }),
        remove() { overlays.delete(this); },
        animate(frames, timing) {
          this.frames = frames;
          this.timing = timing;
          return this.animation = { currentTime: 30, play() {}, cancel() { this.cancelled = true; } };
        },
      };
    },
  });
  function view(type) {
    const git = type === "folder-git-source-control";
    const root = Object.assign(new EventTarget(), {
      dataset: { type }, ownerDocument: doc,
      contains: node => node === root || node === row,
      closest(selector) {
        if (root.fail) throw Error("changed markup");
        if (root.button && selector.includes("button")) return root;
        if (root.grip && selector.includes(".qt-handle")) return root;
        if (selector.includes(git ? ".folder-git-file-item" : ".nav-file-title")) return row;
        return null;
      },
    });
    const label = {
      clientWidth: 90, scrollWidth: 200, clientHeight: 18, textContent: "long <name>.md",
      getBoundingClientRect: () => ({ left: 100, right: 190, width: 90, top: 100, bottom: 118 }),
      querySelector: () => git && !root.stash,
    };
    const row = {
      ownerDocument: doc, isConnected: true, dataset: {}, contains: node => node === root,
      getBoundingClientRect: () => ({ right: 234, top: 95, bottom: 123, height: 28 }),
      querySelector(selector) {
        if (selector.startsWith("input")) return root.editing;
        if (selector.includes("actions")) return git;
        return label;
      },
    };
    const over = (props = {}) => root.dispatchEvent(Object.assign(new Event("pointerover"), props));
    const out = relatedTarget => root.dispatchEvent(Object.assign(new Event("pointerout"), { relatedTarget }));
    return { root, label, row, over, out, view: { containerEl: root } };
  }
  const tree = view("file-explorer"), git = view("folder-git-source-control");
  const leaves = [tree, git];
  const plugin = new context.module.exports();
  plugin.app = { workspace: {
    on() {}, onLayoutReady: fn => fn(),
    getLeavesOfType: type => leaves.filter(l => l.root.dataset.type === type),
  }};
  await plugin.onload();
  return { plugin, tree, git, leaves, view, warnings, win, doc, timers, overlays,
    flush() { for (const fn of [...timers]) { timers.delete(fn); fn(); } },
    unload() { cleanups.forEach(fn => fn()); },
    peek: () => [...overlays][0],
  };
}

function withRowButton(tree) {
  tree.label.textContent = "Miro Canvas - Getting started examples";
  tree.row.dataset.path = "Project/" + tree.label.textContent;
  const handle = { matches: selector => selector.includes(".qt-handle") };
  const button = { matches: selector => selector === "button", nextElementSibling: handle };
  tree.label.nextElementSibling = button;
  return { button, handle };
}

function withExtension(tree, ext = "canvas") {
  tree.label.textContent = "开题报告精读";
  tree.row.dataset.path = tree.label.textContent + "." + ext;
  const handle = { matches: selector => selector === ".qt-handle" };
  const tag = {
    textContent: ext, childElementCount: 0, nextElementSibling: handle,
    computed: { textTransform: "uppercase", padding: "0px 4px", font: "600 9px sans-serif" },
    matches(selector) {
      return selector === "div.nav-file-tag" || (this.button && selector !== "button" && selector.includes("button"));
    },
    getBoundingClientRect: () => ({ left: 193, width: 46, height: 14 }),
  };
  tree.label.nextElementSibling = tag;
  return tag;
}

test("Canvas reveals at the original text origin and moves the tag with the clipped edge", async () => {
  const { tree, peek, flush } = await fixture();
  const source = withExtension(tree);
  tree.over(); flush();
  const p = peek(), [name, tag] = p.children;
  assert.equal(p.style.left, "98px");
  assert.equal(p.style.top, "95px");
  assert.equal(name.textContent, tree.label.textContent);
  assert.equal(tag.textContent, "canvas");
  assert.equal(tag.className, "sidebar-name-peek-tag");
  assert.equal(tag.style.marginLeft, "3px");
  assert.equal(tag.style.font, source.computed.font);
  assert.equal(tag.style.textTransform, "uppercase");
  assert.match(p.frames[0].clipPath, /110px/);
  assert.match(name.frames[0].clipPath, /110px/);
  assert.equal(tag.frames[0].transform, "translateX(-110px)");
  assert.equal(tag.frames[1].transform, "translateX(0px)");
  assert.equal(tag.timing, p.timing);
  assert.equal(name.timing, p.timing);
  tree.out({ nodeType: 1 });
  for (const part of [p, name, tag]) assert.equal(part.animation.playbackRate, -2);
  p.animation.onfinish();
  for (const part of [p, name, tag]) assert.equal(part.animation.cancelled, true);
  assert.equal(peek(), undefined);
  assert.equal(tree.label.nextElementSibling, source);
});

test("other plain extensions follow the name and entering Quiet Tree's handle immediately clears it", async () => {
  const { tree, peek, flush, win, timers } = await fixture();
  withExtension(tree, "base");
  win.reduced = true;
  tree.over(); flush();
  assert.equal(peek().children[1].textContent, "base");
  assert.equal(peek().style.left, "98px");
  assert.equal(peek().children[1].animation, undefined);
  assert.equal(peek().animation, undefined);
  tree.root.grip = true;
  tree.over();
  assert.equal(peek(), undefined);
  assert.equal(timers.size, 0);
});

test("folder rows with a trailing action button expand in place and keep the button", async () => {
  const { tree, peek, flush, win } = await fixture();
  const { button, handle } = withRowButton(tree);
  win.reduced = true;
  tree.over(); flush();
  const p = peek();
  assert.equal(p.style.left, "98px");
  assert.equal(p.textContent, tree.label.textContent);
  assert.equal(p.children.length, 0);
  assert.equal(tree.label.nextElementSibling, button);
  assert.equal(button.nextElementSibling, handle);
  tree.root.button = true;
  tree.over(); assert.equal(peek(), undefined);
});

test("unknown badges, extra controls and interactive extension tags still trigger side placement", async () => {
  const { tree, peek, flush } = await fixture();
  for (const change of [
    { textContent: "custom" }, { childElementCount: 1 }, { button: true },
    { nextElementSibling: { matches: () => false } },
  ]) {
    Object.assign(withExtension(tree), change);
    tree.over(); flush();
    assert.equal(peek().style.left, "234px");
    assert.equal(peek().children.length, 0);
    tree.out(null);
  }
});

test("a hidden tag stays hidden and narrow windows move both parts below as a unit", async () => {
  const { tree, peek, flush, win } = await fixture();
  const tag = withExtension(tree);
  tag.computed.visibility = "hidden";
  tree.over(); flush();
  assert.equal(peek().textContent, tree.label.textContent);
  assert.equal(peek().children.length, 0);
  tree.out(null);
  tag.computed.visibility = "visible";
  win.innerWidth = 300;
  tree.over(); flush();
  assert.equal(peek().style.top, "123px");
  assert.equal(peek().children[1].textContent, "canvas");
  assert.equal(peek().children[1].animation, undefined);
  tree.row.changed();
  assert.equal(peek(), undefined);
});

test("short names, editing, controls, touch, drag and stash rows remain native", async () => {
  const { tree, git, flush, peek } = await fixture();
  tree.label.scrollWidth = 90;
  tree.over(); flush(); assert.equal(peek(), undefined);
  tree.label.scrollWidth = 200;
  for (const key of ["button", "editing"]) {
    tree.root[key] = true;
    tree.over(); flush(); assert.equal(peek(), undefined);
    tree.root[key] = false;
  }
  tree.over({ buttons: 1 }); flush(); assert.equal(peek(), undefined);
  tree.over({ pointerType: "touch" }); flush(); assert.equal(peek(), undefined);
  git.root.stash = true;
  git.over(); flush(); assert.equal(peek(), undefined);
});

test("original text origin stays fixed and an early exit reverses the current reveal", async () => {
  const { tree, peek, flush, timers } = await fixture();
  tree.over(); assert.equal(peek(), undefined);
  flush();
  const p = peek();
  assert.equal(p.textContent, tree.label.textContent);
  assert.equal(p.style.left, "98px");
  assert.match(p.frames[0].clipPath, /118px/);
  tree.out({ nodeType: 1 });
  assert.equal(p.animation.playbackRate, -2);
  p.animation.onfinish();
  assert.equal(peek(), undefined);
  assert.equal(timers.size, 0);
});

test("quick pass, row mutation, scroll and pointer down cancel pending and visible previews", async () => {
  const { tree, peek, flush, doc } = await fixture();
  tree.over(); tree.out(null); flush(); assert.equal(peek(), undefined);
  tree.over(); flush(); tree.row.changed(); assert.equal(peek(), undefined);
  for (const type of ["scroll", "pointerdown", "dragstart", "keydown", "contextmenu"]) {
    tree.over(); doc.dispatchEvent(new Event(type)); flush(); assert.equal(peek(), undefined);
    tree.over(); flush(); assert.ok(peek());
    doc.dispatchEvent(new Event(type)); assert.equal(peek(), undefined);
  }
});

test("Git avoids buttons, supports reduced motion, and moves below on narrow screens", async () => {
  const { git, peek, win, flush } = await fixture();
  win.reduced = true;
  git.over(); flush();
  assert.equal(peek().style.left, "234px");
  assert.equal(peek().animation, undefined);
  git.out({ nodeType: 1 }); assert.equal(peek(), undefined);
  win.innerWidth = 350;
  git.over(); flush();
  assert.equal(peek().style.top, "123px");
  assert.equal(peek().style.left, "134px");
});

test("a faulty explorer cannot disable Git or log repeatedly", async () => {
  const { tree, git, peek, flush, warnings, plugin } = await fixture();
  tree.root.fail = true;
  tree.over(); plugin.syncViews(); tree.over(); flush();
  assert.equal(warnings.length, 1);
  assert.equal(peek(), undefined);
  git.over(); flush(); assert.ok(peek());
  plugin.settings.folderGit = false;
  plugin.syncViews(); assert.equal(peek(), undefined);
});

test("deferred/replaced views and repeat unload leave no timers, listeners or overlays", async () => {
  const { plugin, view, tree, git, leaves, flush, timers, overlays, unload } = await fixture();
  for (let n = 0; n < 10; n++) plugin.syncViews();
  tree.over(); assert.equal(timers.size, 1);
  flush(); assert.equal(overlays.size, 1);
  leaves[0] = view("file-explorer");
  git.isDeferred = true;
  plugin.syncViews(); assert.equal(overlays.size, 0);
  tree.over(); git.over(); assert.equal(timers.size, 0);
  git.isDeferred = false; plugin.syncViews();
  git.over(); flush(); assert.equal(overlays.size, 1);
  leaves[0].over(); unload(); unload();
  plugin.syncViews(); git.over(); flush();
  assert.equal(timers.size + overlays.size + plugin.views.size, 0);
});
