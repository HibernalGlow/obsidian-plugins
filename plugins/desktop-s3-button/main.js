const { Plugin, Platform, Notice, setIcon } = require("obsidian");

const S3 = "simple-storage-sync-and-backup";
const COMMAND = S3 + ":sync-now";

// Obsidian 1.15.1 and S3 Sync + Backup 5.1.2. Recheck on every activation.
/** @returns {{original: HTMLElement, command: {callback: Function}, busy: boolean}|null} */
function resolveTarget(app, bar) {
  const sync = app.internalPlugins?.getPluginById?.("sync");
  const core = sync?.instance;
  const original = sync?.statusBarEl;
  if (!sync?.enabled || !core?.dataLoaded || typeof core.getRemoteVaultId !== "function"
    || core.getRemoteVaultId() || !original?.isConnected || original.parentElement !== bar
    || !original.matches(".status-bar-item.plugin-sync")) return null;

  const plugin = app.plugins?.getPlugin?.(S3);
  const segment = plugin?.statusBar?.syncSegmentEl;
  const command = app.commands?.findCommand?.(COMMAND);
  if (plugin?.manifest?.version !== "5.1.2" || !plugin.settings?.syncEnabled
    || !segment?.isConnected || !bar.contains(segment) || !segment.matches(".s3-sync-backup-sync")
    || command?.id !== COMMAND || typeof command.callback !== "function") return null;
  return { original, command,
    busy: !!plugin.manualSyncRunning || segment.classList.contains("is-syncing") };
}

function createButton(doc, activate) {
  const button = doc.createElement("div");
  button.className = "status-bar-item mod-clickable desktop-s3-button";
  button.setAttribute("role", "button");
  button.setAttribute("data-tooltip-position", "top");
  button.tabIndex = 0;
  const segment = button.createDiv("status-bar-item-segment");
  setIcon(segment.createSpan("status-bar-item-icon"), "refresh-cw");
  button.addEventListener("click", () => activate(button));
  button.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) activate(button);
  });
  return button;
}

function paint(button, busy) {
  button.setAttribute("aria-label", busy ? "S3 正在同步" : "S3 立即同步");
  button.setAttribute("aria-busy", String(busy));
  button.setAttribute("aria-disabled", String(busy));
}

module.exports = class DesktopS3Button extends Plugin {
  onload() {
    if (Platform.isMobile) return;
    this.stopped = false;
    this.nextTap = 0;
    this.app.workspace.onLayoutReady(() => {
      if (this.stopped) return;
      const refresh = () => this.refresh();
      this.observer = new MutationObserver(refresh);
      this.registerEvent(this.app.workspace.on("layout-change", refresh));
      refresh();
    });
  }

  // Watch only the main status bar and sync state, including delayed plugin loads.
  refresh() {
    if (this.stopped) return;
    this.observer.disconnect();
    try {
      const doc = this.app.workspace.containerEl.ownerDocument;
      const bar = doc.querySelector(".app-container > .status-bar");
      if (bar) {
        this.observer.observe(bar, { childList: true });
        for (const item of bar.querySelectorAll(":scope > .plugin-sync, :scope > .s3-sync-backup-status")) {
          this.observer.observe(item, {
            childList: true, subtree: true, attributes: true, attributeFilter: ["class", "aria-label"]
          });
        }
      }
      const target = bar && resolveTarget(this.app, bar);
      if (!target) {
        this.detach();
      } else {
        this.button ??= createButton(doc, button => this.activate(button));
        paint(this.button, !!this.running || target.busy);
        if (target.original.nextElementSibling !== this.button) target.original.after(this.button);
      }
      this.warned = false;
    } catch {
      this.detach();
      if (!this.warned) console.warn("[desktop-s3-button] status bar adapter unavailable");
      this.warned = true;
    }
  }

  async activate(button) {
    if (this.stopped || this.running || button !== this.button || Date.now() < this.nextTap) return;
    try {
      const target = resolveTarget(this.app, button.parentElement);
      if (!target || target.original.nextElementSibling !== button || target.busy) return;
      this.nextTap = Date.now() + 750;
      this.running = true;
      paint(button, true);
      await target.command.callback();
    } catch {
      if (!this.stopped) new Notice("S3 同步未完成，请检查插件状态和网络。");
    } finally {
      this.running = false;
      this.refresh();
    }
  }

  detach() {
    this.button?.remove();
    this.button = null;
  }

  onunload() {
    this.stopped = true;
    this.observer?.disconnect();
    this.detach();
  }
};
