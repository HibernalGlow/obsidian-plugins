/* eslint-disable @typescript-eslint/no-var-requires */
"use strict";

const { Plugin, Menu, MarkdownView } = require("obsidian");

const FOLDED_CLASS = "emg-folded";
const EDITOR_MENU_TTL_MS = 1000;

const DEFAULT_SETTINGS = {
  groups: [
    {
      id: "copy-link",
      title: "复制链接",
      icon: "link",
      section: "emg-groups",
      items: [
        "Copy block link",
        "Copy block embed",
        "Copy block link as footnote",
        "Copy anchor link",
        "Copy block URL",
        "Copy block link with selection as caption",
        "Copy Block as Link",
        "Copy Block as Embed",
        "复制行链接（adv-uri）"
      ],
      commands: []
    },
    {
      id: "delete",
      title: "删除",
      icon: "trash-2",
      section: "emg-groups",
      items: [
        "删除当前章节",
        "选择删除范围…"
      ],
      commands: [
        { id: "sectionals:delete-current-section", title: "删除当前章节", icon: "trash-2" },
        { id: "sectionals:delete-current-heading-block", title: "删除当前标题块", icon: "heading" },
        { id: "sectionals:delete-current-fenced-code-block", title: "删除当前代码块", icon: "code" },
        { id: "sectionals:delete-current-callout", title: "删除当前 Callout", icon: "message-square" },
        { id: "sectionals:delete-current-blockquote", title: "删除当前引用块", icon: "quote" },
        { id: "sectionals:delete-current-structure", title: "选择删除范围…", icon: "eraser" }
      ]
    },
    {
      id: "more",
      title: "更多",
      icon: "more-horizontal",
      section: "emg-groups",
      items: [
        "Create folder note"
      ],
      commands: []
    }
  ]
};

function getItemTitle(item) {
  if (!item) return "";
  if (typeof item.menuHiderTitle === "string" && item.menuHiderTitle.trim()) {
    return item.menuHiderTitle.trim();
  }
  const domTitle = item.dom?.querySelector?.(".menu-item-title")?.textContent?.trim();
  if (domTitle) return domTitle;
  const elTitle = item.titleEl?.textContent?.trim();
  return elTitle || "";
}

function getItemIcon(item) {
  const svg = item?.dom?.querySelector?.(".menu-item-icon svg");
  if (!svg) return "";
  const dataIcon = svg.getAttribute("data-icon");
  if (dataIcon) return dataIcon;
  for (const cls of Array.from(svg.classList || [])) {
    if (cls.startsWith("lucide-")) return cls.slice(7);
  }
  return svg.closest?.("[data-icon]")?.getAttribute?.("data-icon") || "";
}

function isCommandAvailable(app, cmdId, editor, view) {
  const cmd = app?.commands?.commands?.[cmdId];
  if (!cmd) return false;
  try {
    if (typeof cmd.editorCheckCallback === "function") {
      if (!editor || !view) return false;
      return Boolean(cmd.editorCheckCallback(true, editor, view));
    }
    if (typeof cmd.checkCallback === "function") {
      return Boolean(cmd.checkCallback(true));
    }
    if (typeof cmd.editorCallback === "function") {
      return Boolean(editor && view);
    }
    return typeof cmd.callback === "function";
  } catch (err) {
    return false;
  }
}

function executeCommand(app, cmdId) {
  try {
    app?.commands?.executeCommandById?.(cmdId);
  } catch (err) {
    console.error("[editor-menu-groups] executeCommand failed:", cmdId, err);
  }
}

function collapseSeparators(menuDom) {
  if (!menuDom) return;
  const scrollEl = menuDom.querySelector?.(".menu-scroll") || menuDom;
  if (!scrollEl?.children) return;

  for (const groupEl of Array.from(scrollEl.querySelectorAll(".menu-group"))) {
    const visibleItems = groupEl.querySelectorAll(
      `.menu-item:not(.${FOLDED_CLASS}):not(.menu-hider-hidden)`
    );
    if (visibleItems.length === 0) {
      groupEl.classList.add(FOLDED_CLASS);
    }
  }

  let prevWasSep = true;
  let lastVisibleSep = null;
  for (const child of Array.from(scrollEl.children)) {
    if (child.classList.contains(FOLDED_CLASS) || child.classList.contains("menu-hider-hidden")) {
      continue;
    }
    if (child.classList.contains("menu-separator")) {
      if (prevWasSep) {
        child.classList.add(FOLDED_CLASS);
      } else {
        prevWasSep = true;
        lastVisibleSep = child;
      }
    } else if (child.classList.contains("menu-item") || child.classList.contains("menu-group")) {
      prevWasSep = false;
      lastVisibleSep = null;
    }
  }
  if (lastVisibleSep) {
    lastVisibleSep.classList.add(FOLDED_CLASS);
  }
}

function applyGroupsToMenu(app, menu, settings, context) {
  if (!menu || !Array.isArray(menu.items) || !settings?.groups?.length) return;
  if (menu.dom?.dataset?.emgGrouped === "1") return;
  if (menu.dom?.dataset) menu.dom.dataset.emgGrouped = "1";

  const editor = context?.editor || null;
  const view = context?.view || null;
  const existingItems = [...menu.items];

  const itemByTitle = new Map();
  for (const item of existingItems) {
    if (!item || typeof item.setTitle !== "function" || item.submenu) continue;
    const title = getItemTitle(item);
    if (title && !itemByTitle.has(title)) {
      itemByTitle.set(title, item);
    }
  }

  for (const group of settings.groups) {
    if (!group || !group.title) continue;
    const entries = [];
    const seenTitles = new Set();

    for (const targetTitle of group.items || []) {
      const matched = itemByTitle.get(targetTitle);
      if (!matched) continue;
      if (matched.dom?.classList?.contains("menu-hider-hidden")) continue;
      matched.dom?.classList?.add(FOLDED_CLASS);
      const icon = getItemIcon(matched);
      entries.push({
        type: "item",
        title: targetTitle,
        icon,
        onClick: () => matched.dom?.click?.()
      });
      seenTitles.add(targetTitle);
    }

    for (const cmdDef of group.commands || []) {
      if (!cmdDef || !cmdDef.id || !cmdDef.title) continue;
      if (seenTitles.has(cmdDef.title)) continue;
      if (!isCommandAvailable(app, cmdDef.id, editor, view)) continue;
      entries.push({
        type: "command",
        title: cmdDef.title,
        icon: cmdDef.icon || "",
        onClick: () => executeCommand(app, cmdDef.id)
      });
      seenTitles.add(cmdDef.title);
    }

    if (entries.length === 0) continue;

    menu.addItem((subParent) => {
      subParent.setTitle(group.title);
      if (group.icon) subParent.setIcon(group.icon);
      if (group.section) subParent.setSection(group.section);
      subParent.dom?.classList?.add("emg-group-parent");
      const submenu = typeof subParent.setSubmenu === "function" ? subParent.setSubmenu() : null;
      if (!submenu) return;
      for (const entry of entries) {
        submenu.addItem((child) => {
          child.setTitle(entry.title);
          if (entry.icon) child.setIcon(entry.icon);
          child.onClick(() => entry.onClick());
        });
      }
    });
  }
}

class EditorMenuGroupsPlugin extends Plugin {
  constructor() {
    super(...arguments);
    this.settings = DEFAULT_SETTINGS;
    this.pendingEditorContext = null;
    this.pendingExpiresAt = 0;
    this.originalShowAtPosition = null;
    this.wrappedShowAtPosition = null;
  }

  async onload() {
    await this.loadSettings();

    this.registerEvent(
      this.app.workspace.on("editor-menu", (_menu, editor, view) => {
        this.pendingEditorContext = {
          editor,
          view: view instanceof MarkdownView ? view : view || null
        };
        this.pendingExpiresAt = Date.now() + EDITOR_MENU_TTL_MS;
      })
    );

    this.patchMenu();
  }

  onunload() {
    if (
      this.originalShowAtPosition &&
      Menu.prototype.showAtPosition === this.wrappedShowAtPosition
    ) {
      Menu.prototype.showAtPosition = this.originalShowAtPosition;
    }
    this.originalShowAtPosition = null;
    this.wrappedShowAtPosition = null;
    this.pendingEditorContext = null;
  }

  patchMenu() {
    const proto = Menu.prototype;
    const orig = proto.showAtPosition;
    const plugin = this;
    const wrapped = function (...args) {
      let context = null;
      try {
        if (
          !this.parentMenu &&
          plugin.pendingEditorContext &&
          Date.now() <= plugin.pendingExpiresAt
        ) {
          context = plugin.pendingEditorContext;
          plugin.pendingEditorContext = null;
          applyGroupsToMenu(plugin.app, this, plugin.settings, context);
        }
      } catch (err) {
        console.error("[editor-menu-groups] beforeShow failed:", err);
      }

      const result = orig.apply(this, args);

      try {
        if (context && this.dom) {
          collapseSeparators(this.dom);
        }
      } catch (err) {
        console.error("[editor-menu-groups] afterShow failed:", err);
      }
      return result;
    };

    this.originalShowAtPosition = orig;
    this.wrappedShowAtPosition = wrapped;
    proto.showAtPosition = wrapped;
  }

  async loadSettings() {
    const saved = await this.loadData();
    if (saved && typeof saved === "object" && Array.isArray(saved.groups)) {
      this.settings = saved;
    } else {
      this.settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    }
  }
}

module.exports = EditorMenuGroupsPlugin;
module.exports.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
module.exports.applyGroupsToMenu = applyGroupsToMenu;
module.exports.collapseSeparators = collapseSeparators;
