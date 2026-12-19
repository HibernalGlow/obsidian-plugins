const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

function install(QuickSwitcherModal) {
  class Plugin {
    register(cleanup) { this.unload = cleanup; }
  }
  const module = {};
  const source = fs.readFileSync(require.resolve("./main.js"), "utf8");
  new Function("module", "require", source)(module, () => ({ Plugin }));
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
