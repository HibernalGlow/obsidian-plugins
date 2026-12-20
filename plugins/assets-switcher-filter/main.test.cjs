const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

function install(QuickSwitcherModal, apiVersion = "1.15.1") {
  class Plugin {
    register(cleanup) { this.unload = cleanup; }
  }
  const module = {};
  const source = fs.readFileSync(require.resolve("./main.js"), "utf8");
  new Function("module", "require", source)(module, () => ({ Plugin, apiVersion }));
  const plugin = new module.exports();
  plugin.app = {
    workspace: { onLayoutReady: fn => fn() },
    internalPlugins: { getPluginById: () => ({ instance: { QuickSwitcherModal } }) }
  };
  plugin.onload();
  return plugin;
}

test("exclude only root assets paths and unresolved links, preserve link picker and order", () => {
  const keep = [
    { file: { path: "Project/assets/note.md" } },
    { file: { path: "assets-old/p.png" } },
    { file: { path: "note.md" }, linktext: "assets/alias" },
    { linktext: "other" }
  ];
  const all = [keep[0], { file: { path: "assets/a/b.png" } },
    { linktext: "assets/missing.jpg" }, ...keep.slice(1)];
  class Picker {
    getSuggestions(query) { return this.items[query]; }
    items = { test: all };
  }
  class Switcher extends Picker {}
  const plugin = install(Switcher);
  assert.deepEqual(new Switcher().getSuggestions("test"), keep);
  assert.equal(new Picker().getSuggestions("test"), all);
  plugin.unload();
  assert.equal(Object.hasOwn(Switcher.prototype, "getSuggestions"), false);
  assert.equal(new Switcher().getSuggestions("test"), all);
});

test("support async results and leave a later plugin's wrapper in place on unload", async () => {
  const all = [{ file: { path: "assets/doc.md" } }];
  class Switcher { async getSuggestions() { return all; } }
  const plugin = install(Switcher);
  const instance = new Switcher();
  const later = instance.getSuggestions.bind(instance);
  Switcher.prototype.getSuggestions = later;
  assert.deepEqual(await instance.getSuggestions(), []);
  plugin.unload();
  assert.equal(instance.getSuggestions, later);
  assert.equal(await instance.getSuggestions(), all);
});

test("only typed switcher queries prefilter files, preserving identity, order and live paths", () => {
  const files = [{path:"assets/p.png"}, {path:"a.md"}, {path:"nested/assets/p.png"}];
  const vault = { getFiles() { assert.equal(this, vault); return files; } };
  const seen = [];
  class Picker {
    app = { vault };
    getSuggestions(query) {
      const all = this.app.vault.getFiles();
      seen.push(all.length);
      return [...all.map(file => ({file})), {linktext:"assets/missing"}];
    }
  }
  class Switcher extends Picker {}
  const plugin = install(Switcher), modal = new Switcher();
  const result = modal.getSuggestions("p");
  assert.equal(result.length, 2);
  assert.equal(result[0].file, files[1]);
  assert.equal(result[1].file, files[2]);
  assert.equal(modal.app.vault, vault);
  assert.equal(modal.getSuggestions("  ").length, 2);
  assert.equal(new Picker().getSuggestions("p").length, 4);
  files[0].path = "p.png";
  assert.equal(modal.getSuggestions("p")[0].file, files[0]);
  plugin.unload();
  assert.equal(modal.getSuggestions("p").length, 4);
  assert.deepEqual(seen, [2, 3, 3, 3, 3]);
});

test("unknown versions and incompatible receivers retain result filtering", () => {
  for (const version of ["1.15.1", "1.16.0"]) {
    let attempts = 0;
    const app = {vault:{getFiles:()=>[{path:"assets/p.png"}]}};
    class Picker {
      app = app;
      getSuggestions(query) {
        if (this.app !== app) { attempts++; throw Error("unsupported"); }
        return app.vault.getFiles().map(file => ({file}));
      }
    }
    class Switcher extends Picker {}
    const plugin = install(Switcher, version);
    assert.deepEqual(new Switcher().getSuggestions("a"), []);
    assert.deepEqual(new Switcher().getSuggestions("b"), []);
    assert.equal(attempts, version === "1.15.1" ? 1 : 0);
    plugin.unload();
  }
});
