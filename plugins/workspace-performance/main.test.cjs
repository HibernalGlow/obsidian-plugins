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

function indexed(texts) {
  const v = vendor(texts.length), panel = v.make(), vault = v.b.app.vault;
  const events = new Map(), reads = [];
  vault.on = (name, fn) => { events.set(name, fn); return name; };
  vault.offref = name => events.delete(name);
  vault.cachedRead = async file => { reads.push(file.path); return texts[file.path]; };
  for (const file of v.files) file.stat.size = texts[file.path].length * 3;
  panel.target.basename = "民法";
  panel.app = v.b.app;
  panel.recheckUnlinked = async function(file) {
    const text = await this.app.vault.cachedRead(file);
    if (text.toLocaleLowerCase().includes(this.target.basename.trim().toLocaleLowerCase()))
      this.unlinkedSources.set(file.path, file);
  };
  const visit = async (f, name) => {
    panel.setTarget({ path: name + ".md", basename: name });
    panel.refresh();
    await f.tick(1100);
    return [...panel.unlinkedSources.keys()];
  };
  return { ...v, panel, events, reads, visit, texts };
}

test("index is populated by native reads, negatives skipped across targets and changes invalidate", async () => {
  const v = indexed(["民法", "Hello 👩‍🚀", "一二三", "A\n\n民法"]);
  const f = await fixture(v);
  f.layout();
  await f.tick(1000);
  assert.deepEqual(v.reads, ["0", "1", "2", "3"]);
  assert.deepEqual([...v.panel.unlinkedSources.keys()], ["0", "3"]);
  v.reads.length = 0;
  assert.deepEqual(await v.visit(f, "  HELLO 👩‍🚀 "), ["1"]);
  assert.deepEqual(v.reads, ["1"]);
  assert.equal(f.q.stats.skipped, 3);
  v.texts[2] = "民法典";
  v.events.get("modify")(v.files[2]); // same size and mtime
  assert.deepEqual(await v.visit(f, "民法"), ["0", "2", "3"]);
  v.texts[0] = "修改";
  v.files[0].stat.mtime++;
  assert.deepEqual(await v.visit(f, "修改"), ["0"]);
  v.events.get("rename")(v.files[1]);
  v.events.get("delete")(v.files[0]);
  assert.equal(f.q.links.index.entries.size, 2);
  const index = f.q.links.index;
  f.q.dispose();
  assert.equal(v.events.size, 0);
  assert.equal(index.bytes, 0);
});

test("in-flight changes and unload never publish old bitsets, native reads stay intact", async () => {
  const v = indexed(["旧标题"]);
  let release;
  const vault = v.b.app.vault;
  const read = vault.cachedRead = () => new Promise(resolve => { release = resolve; });
  const f = await fixture(v);
  f.layout();
  const index = f.q.links.index;
  const pending = index.read(v.files[0]);
  v.events.get("modify")(v.files[0]);
  release("旧标题");
  assert.equal(await pending, "旧标题");
  assert.equal(index.entries.size, 0);
  const second = index.read(v.files[0]);
  f.q.dispose();
  release("旧标题");
  await second;
  assert.equal(index.entries.size, 0);
  assert.equal(vault.cachedRead, read);
});

test("bitmap budget falls back to native matching and final render flushes sparse results", async () => {
  const v = indexed(Array(100).fill("民法"));
  let renders = 0, count = 0;
  v.panel.render = function() { renders++; count = this.unlinkedSources.size; };
  const f = await fixture(v);
  f.layout();
  f.q.links.index.bytes = 12 * 1024 * 1024;
  await f.tick(1100);
  assert.equal(v.reads.length, 100);
  assert.equal(f.q.links.index.entries.size, 0);
  assert.equal(count, 100);
  assert.equal(renders, 2);
  f.q.dispose();
});

test("case folding and arbitrary UTF-16 pairs keep every substring candidate", async () => {
  const corpus = "🎓👩‍🚀ＡＢ甲乙abcdefİß \u0000\uffff";
  const v = indexed([corpus]);
  const f = await fixture(v);
  f.layout();
  await f.tick(1000);
  const text = corpus.toLocaleLowerCase();
  for (let i = 0; i < text.length - 1; i++) {
    const name = text.slice(i, i + 2);
    assert.deepEqual(await v.visit(f, name), ["0"]);
  }
  f.q.dispose();
});

test("partial listener setup is released and the ordinary scan still completes", async () => {
  const v = indexed(["民法", "测试"]);
  const on = v.b.app.vault.on;
  v.b.app.vault.on = (type, fn) => {
    if (type === "delete") throw Error("unavailable");
    return on(type, fn);
  };
  const f = await fixture(v);
  f.layout();
  await f.tick(1100);
  assert.equal(v.events.size, 0);
  assert.equal(f.q.links.index.live, false);
  assert.equal(f.q.stats.errors, 0);
  assert.deepEqual([...v.panel.unlinkedSources.keys()], ["0"]);
  assert.deepEqual(await v.visit(f, "测试"), ["1"]);
  assert.equal(v.reads.length, 4);
  f.q.dispose();
});
