const { Plugin, setIcon } = require("obsidian");
const storageKey = "quick-peek-pin:state";

const sides = [
  { name: "左侧栏", split: "leftSplit", pin: "isPinnedLeft", enabled: "leftSidebar" },
  { name: "右侧栏", split: "rightSplit", pin: "isPinnedRight", enabled: "rightSidebar" },
];

module.exports = class QuickPeekPin extends Plugin {
  onload() {
    this.buttons = new Map();
    this.state = this.app.loadLocalStorage(storageKey) || {};
    const workspace = this.app.workspace;
    workspace.onLayoutReady(() => {
      if (!this._loaded) return;
      const sync = () => this.sync();
      this.registerEvent(workspace.on("layout-change", sync));
      // Quick Peek 1.0.5's ribbon listener bypasses its own pin check.
      // Keep a manually collapsed, docked sidebar closed until the user opens it.
      this.registerDomEvent(document, "mouseenter", event => {
        if (event.target === workspace.leftRibbon?.containerEl &&
            workspace.leftSplit?.collapsed && this.peek?.isPinnedLeft) {
          event.stopPropagation();
        }
      }, true);
      // Quick Peek toggles pins on the second click of a document click pair.
      this.registerDomEvent(document, "click", event => {
        if (event.target.closest?.(".mod-sidedock")) queueMicrotask(sync);
      });
      const observer = new MutationObserver(sync);
      observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
      observer.observe(workspace.containerEl, { attributes: true, attributeFilter: ["class"] });
      this.register(() => observer.disconnect());
      sync();
    });
  }

  get peek() {
    return this.app.plugins.plugins["quick-peek-sidebar"];
  }

  makeButton(side) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "clickable-icon quick-peek-pin";
    button.setAttribute("data-tooltip-position", "bottom");
    setIcon(button, "pin");
    button.addEventListener("mousedown", event => event.stopPropagation());
    button.addEventListener("dblclick", event => event.stopPropagation());
    button.addEventListener("click", event => {
      event.stopPropagation();
      const peek = this.peek;
      if (typeof peek?.[side.pin] !== "boolean") return;
      peek[side.pin] = !peek[side.pin];
      this.sync();
    });
    return button;
  }

  sync() {
    if (!this._loaded) return;
    const peek = this.peek;
    const restore = peek !== this.currentPeek;
    let resized = false;
    for (const side of sides) {
      const split = this.app.workspace[side.split];
      const header = split?.containerEl.querySelector(".workspace-tab-header-container");
      let button = this.buttons.get(side);
      if (!header || !peek?.settings?.[side.enabled] || typeof peek[side.pin] !== "boolean") {
        button?.remove();
        split?.containerEl.classList.remove("quick-peek-docked");
        continue;
      }
      if (restore && this.state[side.pin] === true) peek[side.pin] = true;
      if (!button) {
        button = this.makeButton(side);
        this.buttons.set(side, button);
      }
      const toggle = header.querySelector(":scope > .sidebar-toggle-button");
      if (button.parentElement !== header || button.nextElementSibling !== toggle) {
        header.insertBefore(button, toggle);
      }
      const pinned = peek[side.pin];
      if (this.state[side.pin] !== pinned) {
        this.state[side.pin] = pinned;
        this.app.saveLocalStorage(storageKey, this.state);
      }
      if (split.containerEl.classList.contains("quick-peek-docked") !== pinned) {
        split.containerEl.classList.toggle("quick-peek-docked", pinned);
        resized = true;
      }
      button.setAttribute("aria-pressed", String(pinned));
      button.setAttribute("aria-label", (pinned ? "取消固定" : "固定") + side.name);
    }
    this.currentPeek = peek?.settings ? peek : undefined;
    if (resized) this.app.workspace.requestResize();
  }

  onunload() {
    for (const side of sides) {
      this.app.workspace[side.split]?.containerEl.classList.remove("quick-peek-docked");
    }
    for (const button of this.buttons.values()) button.remove();
    this.buttons.clear();
  }
};
