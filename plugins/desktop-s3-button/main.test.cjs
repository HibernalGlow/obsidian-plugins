const test = require("node:test");
const assert = require("node:assert/strict");
const source = require("node:fs").readFileSync(require.resolve("./main.js"), "utf8");
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup({ mobile = false, remote = false, delayed = false } = {}) {
  const notices = [], calls = [], listeners = {}, module = {};
  let ready, observed = false;
  const bar = { contains: el => el === segment, querySelectorAll: () => [original] };
  const original = {
    isConnected: true, parentElement: bar, matches: sel => sel === ".status-bar-item.plugin-sync",
    after(el) { el.parentElement = bar; this.nextElementSibling = el; }
  };
  const sync = { enabled: true, statusBarEl: original, instance: {
    dataLoaded: true, getRemoteVaultId: () => remote ? "bound" : null
  }};
  const segment = { isConnected: true, matches: sel => sel === ".s3-sync-backup-sync",
    classList: { contains: () => false } };
  const s3 = { manifest: { version: "5.1.2" }, settings: { syncEnabled: true },
    statusBar: { syncSegmentEl: segment } };
  const command = { id: "simple-storage-sync-and-backup:sync-now",
    callback() { calls.push(this.id); } };
  const doc = { querySelector: () => bar, createElement: () => ({
    setAttribute(k, v) { this[k] = v; },
    addEventListener(k, fn) { listeners[k] = fn; },
    createDiv() { return { createSpan() { return {}; } }; },
    remove() { original.nextElementSibling = null; this.parentElement = null; }
  }) };
  class Observer {
    observe() { observed = true; }
    disconnect() { observed = false; }
  }
  new Function("module", "require", "MutationObserver", "console", source)(module, () => ({
    Platform: {isMobile: mobile}, Plugin: class { registerEvent() {} },
    Notice: class { constructor(msg) { notices.push(msg); } }, setIcon() {}
  }), Observer, {warn() {}});
  const plugin = new module.exports();
  plugin.app = {
    workspace: { containerEl: { ownerDocument: doc }, on() {},
      onLayoutReady(fn) { ready = fn; if (!delayed) fn(); } },
    internalPlugins: { getPluginById: () => sync },
    plugins: { getPlugin: id => id === "simple-storage-sync-and-backup" ? s3 : null },
    commands: { findCommand: id => id === command.id ? command : null }
  };
  plugin.onload();
  return { plugin, sync, s3, segment, command, original, notices, calls, listeners,
    ready, observed: () => observed };
}

test("only sync-now runs, concurrent and rapid repeated clicks are ignored", async () => {
  const {plugin, listeners, calls, command} = setup();
  let finish;
  const run = command.callback;
  command.callback = function () { run.call(this); return new Promise(r => { finish = r; }); };
  const first = listeners.click();
  assert.equal(plugin.button["aria-busy"], "true");
  await listeners.click();
  finish();
  await first;
  await listeners.click();
  assert.deepEqual(calls, ["simple-storage-sync-and-backup:sync-now"]);
  assert.equal(plugin.button["aria-label"], "S3 立即同步");
});

test("keyboard ignores unrelated keys and auto repeat", async () => {
  const {listeners, calls} = setup();
  const key = (key, repeat) => listeners.keydown({key, repeat, preventDefault() {}, stopPropagation() {}});
  key("a"); key("Enter", true); key(" ");
  await tick();
  assert.equal(calls.length, 1);
});

test("mobile, remote vault, missing or incompatible S3 leave the host alone", () => {
  assert.ok(!setup({mobile: true}).plugin.button);
  assert.ok(!setup({remote: true}).plugin.button);
  const {plugin, s3, original} = setup();
  s3.manifest.version = "6.0.0";
  plugin.refresh();
  assert.equal(original.nextElementSibling, null);
  plugin.app.plugins = null;
  plugin.refresh();
  assert.equal(plugin.button, null);
});

test("rechecks remote binding and stale commands at click time", async () => {
  const {plugin, listeners, sync, calls} = setup();
  sync.instance.getRemoteVaultId = () => "bound";
  await listeners.click();
  assert.equal(plugin.button, null);
  sync.instance.getRemoteVaultId = () => null;
  plugin.refresh();
  plugin.app.commands = null;
  await listeners.click();
  assert.equal(plugin.button, null);
  assert.equal(calls.length, 0);
});

test("sync from another entry disables the button until idle", async () => {
  const {plugin, segment, listeners, calls} = setup();
  segment.classList.contains = () => true;
  plugin.refresh();
  assert.equal(plugin.button["aria-disabled"], "true");
  await listeners.click();
  assert.equal(calls.length, 0);
  segment.classList.contains = () => false;
  plugin.refresh();
  await listeners.click();
  assert.equal(calls.length, 1);
});

test("adapter failure detaches, then remounts once and cleans up on unload", () => {
  const {plugin, sync, original, observed} = setup();
  sync.instance.getRemoteVaultId = () => { throw Error(); };
  plugin.refresh();
  assert.equal(original.nextElementSibling, null);
  sync.instance.getRemoteVaultId = () => null;
  plugin.refresh();
  const el = original.nextElementSibling;
  plugin.refresh();
  assert.ok(el && el === plugin.button);
  plugin.onunload(); plugin.onunload();
  assert.equal(original.nextElementSibling, null);
  assert.equal(observed(), false);
});

test("command failure releases busy state without exposing error details", async () => {
  const {plugin, command, listeners, notices} = setup();
  command.callback = async () => { throw Error("secret"); };
  await listeners.click();
  assert.equal(plugin.button["aria-busy"], "false");
  assert.equal(notices.length, 1);
  assert.doesNotMatch(notices[0], /secret/);
});

test("unload before layout or while syncing cannot recreate the button", async () => {
  const delayed = setup({delayed: true});
  delayed.plugin.onunload(); delayed.ready();
  assert.equal(delayed.observed(), false);
  const {plugin, listeners, original} = setup();
  const pending = listeners.click();
  plugin.onunload();
  await pending;
  assert.equal(original.nextElementSibling, null);
});
