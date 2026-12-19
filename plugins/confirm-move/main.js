"use strict";

const { Modal, Notice, Plugin, TFolder, normalizePath } = require("obsidian");

function parent(path) {
  return path.slice(0, path.lastIndexOf("/") + 1);
}

class MoveModal extends Modal {
  constructor(app, { file, from, to }, finish) {
    super(app);
    this.finish = finish;
    this.modalEl.addClass("confirm-move-modal");
    const folder = file instanceof TFolder;
    this.setTitle(folder ? "确认移动文件夹？" : "确认移动文件？");
    for (const [label, path] of [["原路径", from], ["目标路径", to]]) {
      this.contentEl.createDiv({ cls: "confirm-move-label", text: label });
      this.contentEl.createDiv({ cls: "confirm-move-path", text: "/" + path });
    }
    if (folder) this.contentEl.createEl("p", { text: "文件夹内的所有内容都会一起移动。" });
    const buttons = this.contentEl.createDiv("modal-button-container");
    this.cancel = buttons.createEl("button", { text: "取消" });
    this.cancel.onclick = () => this.close();
    buttons.createEl("button", { cls: "mod-cta", text: "确认移动" }).onclick = () => {
      this.confirmed = true;
      this.close();
    };
  }

  onOpen() { this.cancel.focus(); }
  onClose() { this.finish(this.confirmed === true); }
}

// Only show one request at a time. A queued request retains the original source.
function createGate(app) {
  let disposed = false;
  let current;
  let tail = Promise.resolve();

  function ask(request) {
    return new Promise(resolve => {
      try {
        current = new MoveModal(app, request, resolve);
        current.open();
      } catch (error) {
        console.error("[confirm-move/modal] Open failed", error);
        resolve(false);
        current?.close();
        new Notice("无法显示确认框，已取消移动。");
      }
    });
  }

  return {
    /** Run the original operation only after the displayed move is approved. */
    guard(file, to, run) {
      const from = file.path;
      const valid = () => !disposed && file.path === from &&
        app.vault.getAbstractFileByPath(from) === file;
      const answer = tail.then(async () => {
        if (!valid()) return false;
        const approved = await ask({ file, from, to });
        current = undefined;
        return approved;
      });
      tail = answer.catch(() => {});
      return answer.then(approved => {
        if (!approved || disposed) return;
        if (valid()) return run();
        new Notice("原路径已变化，已取消移动。");
      });
    },
    dispose() {
      disposed = true;
      current?.close();
    }
  };
}

/** Wrap a single instance, preserving any later wrapper on teardown. */
function wrap(host, key, intercept) {
  const original = host[key];
  const own = Object.getOwnPropertyDescriptor(host, key);
  let active = true;
  function wrapped(...args) {
    const run = () => original.apply(this, args);
    return active ? intercept(args, run) : run();
  }
  host[key] = wrapped;
  return () => {
    active = false;
    if (host[key] !== wrapped) return;
    if (own) Object.defineProperty(host, key, own);
    else delete host[key];
  };
}

// Quiet Tree 0.6.0 persists order after renameFile resolves. Cancel upstream,
// before it opens that transaction. Match only its own move and rollback.
function mountQuietTree(tree, app, gate) {
  if (tree?.manifest?.version !== "0.6.0" || tree.move?.length !== 3 ||
      !(tree.ownRenames instanceof Map)) return;
  const approved = new Map();
  let active = true;
  const restore = wrap(tree, "move", ([, path, target], run) => {
    const file = app.vault.getAbstractFileByPath(path);
    const folder = target?.parentId ?? "/";
    if (!file || file.parent?.path === folder || typeof folder !== "string") return run();
    const to = folder === "/" ? file.name : folder + "/" + file.name;
    return gate.guard(file, to, async () => {
      if (!active) return;
      approved.set(file, { from: path, to });
      try { return await run(); }
      finally { approved.delete(file); }
    });
  });
  return {
    owns(file, destination) {
      const move = approved.get(file);
      return move && tree.ownRenames.get(file.path) === destination &&
        ((file.path === move.from && destination === move.to) ||
         (file.path === move.to && destination === move.from));
    },
    dispose() { active = false; restore(); }
  };
}

module.exports = class ConfirmMove extends Plugin {
  onload() {
    const { app } = this;
    const gate = createGate(app);
    let tree, adapter, restore, disposed = false;
    const sync = () => {
      if (disposed) return;
      try {
        const next = app.plugins?.getPlugin?.("quiet-tree");
        if (tree === next) return;
        adapter?.dispose();
        adapter = undefined;
        tree = next;
        adapter = mountQuietTree(tree, app, gate);
      } catch (error) {
        console.warn("[confirm-move/quiet-tree] Adapter unavailable", error);
      }
    };

    try {
      if (typeof app.vault?.rename !== "function") throw new Error("Missing vault.rename");
      // Native multi-selection skips FileManager.renameFile and calls Vault.rename directly.
      restore = wrap(app.vault, "rename", ([file, path], run) => {
        if (!file?.path || typeof path !== "string" ||
            app.vault.getAbstractFileByPath(file.path) !== file) return run();
        const to = normalizePath(path);
        if (parent(file.path) === parent(to) || adapter?.owns(file, to)) return run();
        return gate.guard(file, to, run);
      });
    } catch (error) {
      console.error("[confirm-move/vault] Cannot install guard", error);
      new Notice("移动前确认未能启用，请检查 Obsidian 版本。");
      return;
    }

    this.register(() => {
      disposed = true;
      restore();
      adapter?.dispose();
      gate.dispose();
    });
    sync();
    if (app.plugins?.on) this.registerEvent(app.plugins.on("changed", sync));
    app.workspace.onLayoutReady(sync);
  }
};
