const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const source = fs.readFileSync(require.resolve("./main.js"), "utf8");
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup({ broken = false, missing = false } = {}) {
  const calls = [], dialogs = [], files = new Map(), notices = [];
  class Plugin {
    register(fn) { this.unload = fn; }
    registerEvent() {}
  }
  class TFolder {}
  class Modal {
    constructor() {
      this.modalEl = { addClass() {} };
      this.labels = [];
      this.buttons = {};
      this.contentEl = {
        createEl: () => {},
        createDiv: options => {
          if (options.text) this.labels.push(options.text);
          return { createEl: (_, { text }) => this.buttons[text] = {
            focus: () => { this.focus = text; }
          }};
        }
      };
    }
    setTitle(title) { this.title = title; }
    open() {
      if (broken) throw new Error("UI unavailable");
      dialogs.push(this);
      this.onOpen();
    }
    close() { this.onClose(); }
    confirm() { this.buttons["确认移动"].onclick(); }
  }
  const module = {};
  new Function("module", "require", "console", source)(module, () => ({
    Plugin, Modal, TFolder, normalizePath: s => s.replace(/^[/]+/, "").replaceAll("\\", "/"),
    Notice: class { constructor(s) { notices.push(s); } }
  }), { warn() {}, error() {} });
  function add(path, folder = false) {
    const file = Object.assign(folder ? new TFolder() : {}, {
      path, name: path.split("/").pop(), parent: { path: path.split("/").slice(0,-1).join("/") || "/" }
    });
    files.set(path, file);
    return file;
  }
  const original = async function(...args) { calls.push([this, ...args]); return 42; };
  const vault = Object.create(missing ? {} : { rename: original });
  vault.getAbstractFileByPath = path => files.get(path);
  const plugin = new module.exports();
  let tree, sync;
  plugin.app = {
    vault,
    workspace: { onLayoutReady: cb => cb() },
    plugins: { getPlugin: () => tree, on(_, cb) { sync = cb; } }
  };
  plugin.onload();
  return { add, calls, dialogs, vault, plugin, notices, original, files,
    attach(next) { tree = next; sync(); sync(); } };
}

test("root folder move shows both paths and defaults to cancel", async () => {
  const { add, vault, dialogs, calls } = setup();
  const p = vault.rename(add("Archive", true), "Project/Thesis/Archive");
  await tick();
  assert.equal(calls.length, 0);
  assert.equal(dialogs[0].focus, "取消");
  assert.equal(dialogs[0].title, "确认移动文件夹？");
  assert.deepEqual(dialogs[0].labels, ["原路径", "/Archive", "目标路径", "/Project/Thesis/Archive"]);
  dialogs[0].buttons["取消"].onclick();
  await p;
  assert.equal(calls.length, 0);
});

test("move to root forwards context, arguments and result once", async () => {
  const { add, vault, dialogs, calls } = setup();
  const file = add("a/n.md");
  const p = vault.rename(file, "n.md", 17);
  await tick();
  dialogs[0].confirm();
  assert.equal(await p, 42);
  assert.deepEqual(calls, [[vault, file, "n.md", 17]]);
});

test("rename, normalized same parent and external files pass through", async () => {
  const { add, vault, dialogs } = setup();
  assert.equal(await vault.rename(add("a.md"), "b.md"), 42);
  assert.equal(await vault.rename(add("a/a"), "/a/b"), 42);
  assert.equal(await vault.rename({ path: "x" }, "a/x"), 42);
  assert.equal(dialogs.length, 0);
});

test("close and unload cancel queued moves, restore inherited method", async () => {
  const { add, vault, dialogs, calls, plugin, original } = setup();
  const jobs = ["a","b","c"].map(name => vault.rename(add(name), "sub/" + name));
  await tick();
  assert.equal(dialogs.length, 1);
  dialogs[0].close();
  await tick();
  assert.equal(dialogs.length, 2);
  plugin.unload();
  plugin.unload();
  await Promise.all(jobs);
  assert.equal(dialogs.length, 2);
  assert.equal(calls.length, 0);
  assert.equal(vault.rename, original);
  assert.equal(Object.hasOwn(vault, "rename"), false);
});

test("replacement at same path while waiting invalidates approval", async () => {
  const { add, vault, dialogs, calls } = setup();
  const p = vault.rename(add("a"), "b/a");
  await tick();
  add("a");
  dialogs[0].confirm();
  await p;
  assert.equal(calls.length, 0);
});

test("missing API or modal failure never silently approves", async () => {
  assert.equal(setup({ missing: true }).notices.length, 1);
  const { add, vault, calls, notices } = setup({ broken: true });
  await vault.rename(add("a"), "b/a");
  assert.equal(calls.length, 0);
  assert.equal(notices.length, 1);
});

test("later wrapper remains and unloaded guard becomes inert", async () => {
  const { add, vault, plugin } = setup();
  const later = vault.rename.bind(vault);
  vault.rename = later;
  plugin.unload();
  assert.equal(vault.rename, later);
  assert.equal(await later(add("a"), "b/a"), 42);
});

test("Quiet Tree cancel precedes order changes, approval and rollback only prompt once", async () => {
  const { add, vault, calls, dialogs, attach, plugin, files } = setup();
  const file = add("Archive", true);
  let writes = 0;
  const tree = {
    manifest: { version: "0.6.0" }, ownRenames: new Map(),
    async move(view, path, target) {
      writes++;
      if (target.parentId === "/") return;
      const to = target.parentId + "/" + path;
      this.ownRenames.set(path, to);
      await vault.rename(file, to);
      files.delete(path);
      file.path = to;
      files.set(to, file);
      this.ownRenames.set(to, path);
      await vault.rename(file, path);
    }
  };
  const original = tree.move;
  attach(tree);
  await tree.move(null, file.path, { parentId: "/" });
  const move = () => tree.move(null, file.path, { parentId: "dest" });
  const cancel = move();
  await tick();
  dialogs[0].close();
  await cancel;
  assert.equal(writes, 1);
  const p = move();
  await tick();
  dialogs[1].confirm();
  await p;
  assert.equal(dialogs.length, 2);
  assert.equal(calls.length, 2);
  assert.equal(writes, 2);
  plugin.unload();
  assert.equal(tree.move, original);
});

test("unsupported and read-only adapters leave Vault.rename protected", async () => {
  const { add, vault, dialogs, attach, calls } = setup();
  attach({ manifest: { version: "0.7.0" } });
  attach(Object.freeze({ manifest: { version: "0.6.0" }, ownRenames: new Map(), move(a,b,c) {} }));
  const p = vault.rename(add("x"), "a/x");
  await tick();
  dialogs[0].close();
  await p;
  assert.equal(calls.length, 0);
});

test("native batch calling vault.rename directly gets a separate decision per item", async () => {
  const { add, vault, calls, dialogs } = setup();
  const a = add("a.md"), b = add("b.md");
  const batch = Promise.all([vault.rename(a, "folder/a.md"), vault.rename(b, "folder/b.md")]);
  await tick();
  assert.equal(dialogs.length, 1);
  dialogs[0].close();
  await tick();
  assert.equal(dialogs.length, 2);
  dialogs[1].confirm();
  await batch;
  assert.deepEqual(calls, [[vault, b, "folder/b.md"]]);
});
