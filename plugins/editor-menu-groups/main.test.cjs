const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

class FakePlugin {}
class FakeMenu {}
class FakeMarkdownView {}

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "obsidian") {
    return { Plugin: FakePlugin, Menu: FakeMenu, MarkdownView: FakeMarkdownView };
  }
  return origLoad.apply(this, arguments);
};

const {
  DEFAULT_SETTINGS,
  applyGroupsToMenu,
  collapseSeparators
} = require("./main.js");

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
    contains: (c) => set.has(c)
  };
}

function makeItem(title, icon = "") {
  let clicked = 0;
  const dom = {
    classList: makeClassList(["menu-item"]),
    querySelector: (sel) => {
      if (sel === ".menu-item-title") return { textContent: title };
      if (sel === ".menu-item-icon svg" && icon) {
        return { getAttribute: (a) => (a === "data-icon" ? icon : null), classList: [] };
      }
      return null;
    },
    click: () => { clicked += 1; }
  };
  return {
    title,
    dom,
    menuHiderTitle: title,
    setTitle() { return this; },
    get clicked() { return clicked; }
  };
}

function makeMenu(initialItems) {
  const added = [];
  return {
    items: [...initialItems],
    dom: { dataset: {} },
    added,
    addItem(fn) {
      const subItems = [];
      const submenu = {
        addItem(subFn) {
          const child = {
            setTitle(t) { this.title = t; return this; },
            setIcon(i) { this.icon = i; return this; },
            onClick(cb) { this.cb = cb; return this; }
          };
          subFn(child);
          subItems.push(child);
        }
      };
      const parent = {
        dom: { classList: makeClassList(["menu-item"]) },
        setTitle(t) { this.title = t; return this; },
        setIcon(i) { this.icon = i; return this; },
        setSection(s) { this.section = s; return this; },
        setSubmenu() { this.submenu = submenu; return submenu; },
        subItems
      };
      fn(parent);
      added.push(parent);
    }
  };
}

test("folds matching items into submenus and forwards click handlers", () => {
  const copyLink = makeItem("Copy block link", "link");
  const copyEmbed = makeItem("Copy block embed");
  const delSection = makeItem("删除当前章节", "trash-2");
  const folderNote = makeItem("Create folder note", "edit");
  const nativeCut = makeItem("剪切", "scissors");

  const menu = makeMenu([copyLink, copyEmbed, delSection, folderNote, nativeCut]);
  const app = { commands: { commands: {}, executeCommandById() {} } };

  applyGroupsToMenu(app, menu, DEFAULT_SETTINGS, { editor: {}, view: {} });

  assert.equal(menu.added.length, 3);
  const copyGroup = menu.added.find((g) => g.title === "复制链接");
  assert.ok(copyGroup);
  assert.deepEqual(copyGroup.subItems.map((c) => c.title), ["Copy block link", "Copy block embed"]);
  assert.equal(copyLink.dom.classList.contains("emg-folded"), true);
  assert.equal(copyEmbed.dom.classList.contains("emg-folded"), true);
  assert.equal(nativeCut.dom.classList.contains("emg-folded"), false);

  copyGroup.subItems[0].cb();
  assert.equal(copyLink.clicked, 1);
});

test("skips empty groups and injects available sectionals commands", () => {
  const executed = [];
  const menu = makeMenu([makeItem("剪切")]);
  const app = {
    commands: {
      commands: {
        "sectionals:delete-current-section": { editorCheckCallback: () => true },
        "sectionals:delete-current-callout": { editorCheckCallback: () => false },
        "sectionals:delete-current-structure": { editorCallback: () => {} }
      },
      executeCommandById: (id) => executed.push(id)
    }
  };

  applyGroupsToMenu(app, menu, DEFAULT_SETTINGS, { editor: {}, view: {} });
  assert.equal(menu.added.length, 1);
  assert.equal(menu.added[0].title, "删除");
  assert.deepEqual(
    menu.added[0].subItems.map((c) => c.title),
    ["删除当前章节", "选择删除范围…"]
  );

  menu.added[0].subItems[1].cb();
  assert.deepEqual(executed, ["sectionals:delete-current-structure"]);
});

test("collapses empty groups and duplicate/trailing separators", () => {
  const sep1 = { classList: makeClassList(["menu-separator"]) };
  const itemA = { classList: makeClassList(["menu-item", "emg-folded"]) };
  const itemB = { classList: makeClassList(["menu-item"]) };
  const sep2 = { classList: makeClassList(["menu-separator"]) };
  const sep3 = { classList: makeClassList(["menu-separator"]) };
  const scroll = {
    children: [sep1, itemA, itemB, sep2, sep3],
    querySelectorAll: () => []
  };
  const menuDom = { querySelector: () => scroll };

  collapseSeparators(menuDom);
  assert.equal(sep1.classList.contains("emg-folded"), true);
  assert.equal(sep2.classList.contains("emg-folded"), true);
  assert.equal(sep3.classList.contains("emg-folded"), true);
});
