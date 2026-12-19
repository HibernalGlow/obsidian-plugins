const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

async function fixture({ data = {}, version = "1.15.1", loaded = {}, views = [] } = {}) {
  let now = 0;
  const observers = new Map(), timers = new Map(), ready = [], enabled = [];
  const plugins = {
    enabledPlugins: new Set(["fakelink"]), on() {}, isEnabled: () => true,
    getPlugin: id => loaded[id],
    getPluginManifest: () => ({ version: "1.24.39" }),
    async enablePlugin(id) { enabled.push(id); loaded[id] = {}; return true; }
  };
  const workspace = {
    on() {}, onLayoutReady(fn) { ready.push(fn); },
    getLeavesOfType() { return views.map(view => ({ view })); }
  };
  class Plugin {
    register(fn) { this.dispose = fn; }
    registerEvent() {}
    loadData() { return data; }
    addSettingTab() {}
    addCommand() {}
  }
  const context = {
    module: {}, Map, console, Date: { now: () => now },
    require: () => ({ Plugin, PluginSettingTab: class {}, apiVersion: version }),
    MutationObserver: class {
      constructor(fn) { this.fn = fn; }
      observe(el) { observers.set(this, this.fn); }
      disconnect() { observers.delete(this); }
    },
    setTimeout(fn, ms) { timers.set(fn, now + ms); return fn; },
    clearTimeout(fn) { timers.delete(fn); }
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("./main.js"), "utf8"), context);
  const q = new context.module.exports();
  q.app = { plugins, workspace };
  const original = plugins.enablePlugin;
  await q.onload();
  return {
    q, plugins, enabled, original, observers,
    layout() { workspace.layoutReady = true; ready.forEach(fn => fn()); },
    async tick(ms) {
      const until = now + ms;
      while (true) {
        const [fn, time] = [...timers].sort((a,b) => a[1] - b[1])[0] ?? [];
        if (!fn || time > until) break;
        timers.delete(fn);
        now = time;
        await fn();
        await new Promise(resolve => setImmediate(resolve));
      }
      now = until;
    }
  };
}

test("only FakeLink waits for layout, original loader restored before flush", async () => {
  const f = await fixture();
  await f.plugins.enablePlugin("other");
  await f.plugins.enablePlugin("fakelink");
  assert.deepEqual(f.enabled, ["other"]);
  f.layout();
  assert.equal(f.plugins.enablePlugin, f.original);
  await f.tick(1799);
  assert.deepEqual(f.enabled, ["other"]);
  await f.tick(1);
  assert.deepEqual(f.enabled, ["other","fakelink"]);
  assert.equal(f.q.stats.index, "已分时加载");
  f.q.dispose();
  await f.tick(16000);
  assert.equal(f.enabled.length, 2);
});

test("manual load, disabled target, timeout and unload respect user's plugin selection", async () => {
  for (const mode of ["manual", "disable", "timeout", "unload", "toggle"]) {
    const f = await fixture();
    await f.plugins.enablePlugin("fakelink", mode === "manual");
    if (mode === "manual") assert.equal(f.enabled.length, 1);
    if (mode === "disable") f.plugins.enabledPlugins.clear();
    if (mode === "unload") f.q.dispose();
    if (mode === "toggle") { f.q.settings.stagger = false; f.q.sync(); }
    if (mode !== "timeout") f.layout();
    await f.tick(16000);
    assert.equal(f.plugins.enablePlugin, f.original);
    assert.equal(f.enabled.length, mode === "disable" ? 0 : 1, mode);
  }
});

test("skip unsupported versions and disabled settings", async () => {
  const f = await fixture({version:"1.16.0", loaded: {
    "better-backlinks": { _loaded:true, settings:{}, manifest:{version:"2"} }
  }});
  f.layout();
  assert.equal(f.plugins.enablePlugin, f.original);
  assert.ok(!f.q.links);
  const off = await fixture({data:{stagger:false}});
  assert.equal(off.plugins.enablePlugin, off.original);
});

test("only hidden stats pause, resume once on reveal and restore on unload", async () => {
  const t = {manifest:{version:"2.12.1"}}, leaf = {style:{display:"none"}};
  let opens = 0, closes = 0;
  const v = {
    plugin:t, _loaded:true, containerEl:{closest:()=>leaf},
    onOpen() { opens++; this.unmountPreact = () => closes++; }
  };
  v.leaf = {view:v};
  v.onOpen();
  const f = await fixture({loaded:{"true-recall":t}, views:[v]});
  f.layout();
  const update = [...f.observers.values()][0];
  update();
  assert.equal(closes,1);
  leaf.style.display = "";
  update(); update();
  assert.equal(opens,2);
  leaf.style.display = "none";
  update();
  f.q.dispose();
  assert.equal(opens,3);
  assert.equal(f.q.stats.paused,0);
  assert.equal(f.observers.size,0);
});

function vendor(count = 1) {
  const files = Array.from({ length: count }, (_,i) => ({path:String(i), stat:{mtime:1}}));
  const panels = [], target = {path:"target.md"};
  const b = {
    app:{vault:{getMarkdownFiles:()=>files, getFileByPath:path=>files[Number(path)]}},
    _loaded:true, manifest:{version:"1.8.0"}, panels:()=>panels, addChild:c=>c,
    settings:{showUnlinkedMentions:true, excludedNotes:[], excludedFolders:[]}
  };
  let reads = 0;
  function make() {
    const p = {
      target, _loaded:true, scanKey:"", scanToken:0, unlinkedSources:new Map(), refreshes:0,
      refresh() { this.refreshes++; this.startUnlinkedScan(this.target); },
      startUnlinkedScan() {}, render() {}, setTarget(file) { this.target = file; },
      async recheckUnlinked(note) { reads++; this.unlinkedSources.set(note.path, note); }
    };
    panels.push(p);
    return p;
  }
  return {loaded:{"better-backlinks":b}, b, make, panels, files, reads:()=>reads};
}

test("coalesce refreshes, share one scan, yield between batches and restore methods", async () => {
  const v = vendor(33), a = v.make(), b = v.make(), original = a.refresh;
  const f = await fixture(v);
  f.layout();
  a.refresh(); a.refresh();
  await f.tick(939);
  assert.equal(a.refreshes,1);
  assert.equal(v.reads(),0);
  await f.tick(1);
  assert.equal(v.reads(),32);
  assert.equal(b.unlinkedSources.size,32);
  const c = v.make();
  v.b.addChild({panel:c});
  await f.tick(100);
  assert.equal(v.reads(),33);
  assert.equal(c.unlinkedSources.size,33);
  assert.equal(f.q.stats.completed,1);
  f.q.dispose();
  assert.equal(a.refresh,original);
  assert.equal(f.q.links.jobs.size,0);
});

test("switching files discards stale asynchronous matches and closing the panel cancels work", async () => {
  const v = vendor(50), a = v.make();
  const f = await fixture(v);
  a.recheckUnlinked = async function(note) {
    await Promise.resolve();
    a.setTarget({path:"new.md"});
    this.unlinkedSources.set(note.path,note);
  };
  f.layout();
  await f.tick(1000);
  assert.equal(a.unlinkedSources.size,0);
  assert.equal(f.q.links.jobs.size,0);
  a.refresh();
  await f.tick(100);
  v.panels.length = 0;
  f.q.sync();
  await f.tick(1000);
  assert.equal(f.q.stats.scans,1);
  assert.equal(f.q.links.panels.size,0);
});
