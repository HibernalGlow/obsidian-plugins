const { Plugin } = require("obsidian");
const storageKey = "quick-peek-pin:state";

const sides = [
  {
    id: "left",
    name: "左侧栏",
    commandId: "toggle-left-pin",
    title: "固定/取消固定左侧栏",
    icon: "panel-left",
    split: "leftSplit",
    pin: "isPinnedLeft",
    enabled: "leftSidebar",
    close: "collapseLeft",
  },
  {
    id: "right",
    name: "右侧栏",
    commandId: "toggle-right-pin",
    title: "固定/取消固定右侧栏",
    icon: "panel-right",
    split: "rightSplit",
    pin: "isPinnedRight",
    enabled: "rightSidebar",
    close: "collapseRight",
  },
];

/**
 * Wait only while Quick Peek reports an active menu, rename or sidebar input.
 * Watch the affected elements and their immediate parents, never the full tree.
 */
function waitForEditingEnd(doc, resume) {
  const input = doc.activeElement;
  const blockers = [...doc.querySelectorAll(".menu, .is-being-renamed")];
  const editingInput = input?.isContentEditable || input?.tagName === "INPUT" || input?.tagName === "TEXTAREA";
  if (editingInput) blockers.push(input);
  const observer = new MutationObserver(records => {
    if (records.some(record => record.type === "attributes" ||
        Array.from(record.removedNodes).some(node => blockers.includes(node)))) resume();
  });
  for (const el of blockers) {
    if (el.parentElement) observer.observe(el.parentElement, { childList: true });
    if (el.matches(".is-being-renamed")) {
      observer.observe(el, { attributes: true, attributeFilter: ["class"] });
    }
  }
  // Background Electron windows can change activeElement without focusout.
  // Recheck once, then wait for the window to regain focus. Never poll.
  const recheck = () => {
    if (input !== doc.activeElement) resume();
  };
  const once = editingInput && !doc.hasFocus() ? setTimeout(recheck, 600) : undefined;
  doc.defaultView?.addEventListener("focus", resume);
  doc.addEventListener("focusout", resume, true);
  return () => {
    clearTimeout(once);
    observer.disconnect();
    doc.defaultView?.removeEventListener("focus", resume);
    doc.removeEventListener("focusout", resume, true);
  };
}

/**
 * Quick Peek 1.0.5 has enter-only edge triggers and drops close attempts during
 * edits. Keep one deadline per dock, independent of its cached hover flags.
 * Native controls and toggle commands still use split.collapse() directly.
 * @returns {{dispose: () => void, sync: () => void}}
 */
function mountHoverGuard({ peek, side, split, workspace }) {
  const key = side.close;
  const original = peek[key];
  const dock = split.containerEl;
  const doc = dock.ownerDocument || document;
  const left = side.id === "left";
  const ribbon = left ? workspace.leftRibbon?.containerEl : null;
  const root = workspace.rootSplit?.containerEl;
  const container = workspace.containerEl;
  const hadOwn = Object.hasOwn(peek, key);
  let active = true;
  let inside = false;
  let pinned = peek[side.pin];
  let leftAt = -Infinity;
  let timer, stopWaiting;

  function cancel() {
    clearTimeout(timer);
    timer = undefined;
    stopWaiting?.();
    stopWaiting = undefined;
  }
  function enter() {
    cancel();
    inside = true;
  }
  function enabled() {
    return active && workspace[side.split] === split && peek.settings?.[side.enabled] &&
      !peek[side.pin] && (!peek.settings.onlyWhenFocused || doc.hasFocus());
  }
  function schedule(ms, args = []) {
    cancel();
    timer = setTimeout(() => {
      timer = undefined;
      if (enabled() && !split.collapsed && peek[key] === guardedClose) {
        guardedClose.apply(peek, args);
      }
    }, Math.ceil(ms));
  }
  function leave() {
    inside = false;
    leftAt = performance.now();
    if (enabled()) schedule(peek.settings.sidebarDelay);
  }
  // The right trigger is recreated after every layout change.
  function leaveRightEdge(event) {
    if (event.target === peek.rightTriggerZoneEl) leave();
  }
  function enterRoot() {
    inside = false;
    if (!split.collapsed && timer === undefined && !stopWaiting) leave();
  }
  function sync() {
    if (pinned && !peek[side.pin] && !split.collapsed && !inside) leave();
    pinned = peek[side.pin];
    if (pinned || split.collapsed) cancel();
  }
  function guardedClose(...args) {
    if (active && this === peek && workspace[side.split] === split &&
        peek.settings?.[side.enabled] && !peek[side.pin] && !split.collapsed) {
      try {
        const edge = left ? ribbon : peek.rightTriggerZoneEl;
        if (inside || dock.matches(":hover") || edge?.matches?.(":hover")) return;
        const remaining = peek.settings.sidebarDelay - (performance.now() - leftAt);
        if (remaining > 0) {
          schedule(remaining, args);
          return;
        }
        cancel();
        if (peek.isActivelyEditing?.()) {
          // A focus transfer or submenu replacement can start another edit.
          stopWaiting = waitForEditingEnd(doc, () => schedule(0, args));
          return;
        }
      } catch (error) {
        dispose();
        console.warn("[quick-peek-pin] hover guard disabled", key, error);
      }
    }
    return original.apply(this, args);
  }
  function dispose() {
    if (!active) return;
    active = false;
    cancel();
    dock.removeEventListener("mouseenter", enter);
    dock.removeEventListener("mouseleave", leave);
    ribbon?.removeEventListener("mouseleave", leave);
    if (!left) container?.removeEventListener("mouseout", leaveRightEdge, true);
    root?.removeEventListener("mouseenter", enterRoot);
    if (peek[key] === guardedClose) {
      if (hadOwn) peek[key] = original;
      else delete peek[key];
    }
  }
  if (peek.manifest?.version !== "1.0.5" || typeof original !== "function" ||
      original.length !== 0 || typeof dock.matches !== "function") {
    return { dispose() {}, sync() {} };
  }
  try {
    dock.addEventListener("mouseenter", enter);
    dock.addEventListener("mouseleave", leave);
    ribbon?.addEventListener("mouseleave", leave);
    if (!left) container?.addEventListener("mouseout", leaveRightEdge, true);
    root?.addEventListener("mouseenter", enterRoot);
    peek[key] = guardedClose;
  } catch (error) {
    dispose();
    console.warn("[quick-peek-pin] cannot mount hover guard", key, error);
  }
  return { dispose, sync };
}

module.exports = class QuickPeekPin extends Plugin {
  onload() {
    this.ribbonButtons = new Map();
    this.guards = new Map();
    this.active = true;
    this.state = this.app.loadLocalStorage(storageKey) || {};

    for (const side of sides) {
      this.addCommand({
        id: side.commandId,
        name: side.title,
        checkCallback: checking => {
          if (!this.isSideAvailable(side)) return false;
          if (!checking) this.toggleSide(side);
          return true;
        },
      });
      if (typeof this.addRibbonIcon === "function") {
        const iconEl = this.addRibbonIcon(side.icon, side.title, event => {
          event?.stopPropagation?.();
          this.toggleSide(side);
        });
        if (iconEl) {
          iconEl.classList.add("quick-peek-pin-ribbon", `quick-peek-pin-ribbon-${side.id}`);
          iconEl.setAttribute("data-quick-peek-pin-side", side.id);
          iconEl.setAttribute("aria-pressed", "false");
          this.ribbonButtons.set(side, iconEl);
        }
      }
    }

    this.addCommand({
      id: "toggle-both-pins",
      name: "固定/取消固定双侧栏",
      checkCallback: checking => {
        const available = sides.filter(side => this.isSideAvailable(side));
        if (available.length === 0) return false;
        if (!checking) this.toggleBoth(available);
        return true;
      },
    });

    const workspace = this.app.workspace;
    workspace.onLayoutReady(() => {
      if (!this.active) return;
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
    return this.app.plugins?.plugins?.["quick-peek-sidebar"];
  }

  isSideAvailable(side) {
    const peek = this.peek;
    const split = this.app.workspace?.[side.split];
    return Boolean(split?.containerEl && peek?.settings?.[side.enabled] && typeof peek[side.pin] === "boolean");
  }

  toggleSide(side, forcePinned) {
    if (!this.isSideAvailable(side)) return;
    const peek = this.peek;
    const split = this.app.workspace[side.split];
    const next = typeof forcePinned === "boolean" ? forcePinned : !peek[side.pin];
    peek[side.pin] = next;
    if (next && split.collapsed && typeof split.expand === "function") {
      split.expand();
    }
    this.sync();
  }

  toggleBoth(available) {
    const peek = this.peek;
    if (!peek) return;
    const shouldPin = available.some(side => !peek[side.pin]);
    for (const side of available) {
      peek[side.pin] = shouldPin;
      const split = this.app.workspace[side.split];
      if (shouldPin && split?.collapsed && typeof split.expand === "function") {
        split.expand();
      }
    }
    this.sync();
  }

  releaseSide(side) {
    const guard = this.guards.get(side);
    if (!guard) return;
    guard.dispose();
    guard.dock.classList.remove("quick-peek-docked");
    this.guards.delete(side);
  }

  sync() {
    if (!this.active) return;
    const peek = this.peek;
    const restore = peek !== this.currentPeek;
    let resized = false;
    for (const side of sides) {
      const split = this.app.workspace[side.split];
      const dock = split?.containerEl;
      const prevGuard = this.guards.get(side);
      if (restore || prevGuard?.dock !== dock || prevGuard?.split !== split ||
          prevGuard?.ribbon !== this.app.workspace.leftRibbon?.containerEl ||
          prevGuard?.root !== this.app.workspace.rootSplit?.containerEl ||
          prevGuard?.container !== this.app.workspace.containerEl) this.releaseSide(side);
      const ribbonBtn = this.ribbonButtons.get(side);
      if (!dock || !peek?.settings?.[side.enabled] || typeof peek[side.pin] !== "boolean") {
        this.releaseSide(side);
        if (ribbonBtn) {
          ribbonBtn.classList.add("quick-peek-pin-hidden");
          ribbonBtn.classList.remove("quick-peek-pin-active");
          ribbonBtn.setAttribute("aria-pressed", "false");
        }
        continue;
      }
      if (!this.guards.has(side)) {
        const workspace = this.app.workspace;
        this.guards.set(side, {
          dock, split, ribbon: workspace.leftRibbon?.containerEl,
          root: workspace.rootSplit?.containerEl, container: workspace.containerEl,
          ...mountHoverGuard({ peek, side, split, workspace }),
        });
      }
      if (restore && this.state[side.pin] === true) peek[side.pin] = true;
      this.guards.get(side).sync();
      const pinned = peek[side.pin];
      if (this.state[side.pin] !== pinned) {
        this.state[side.pin] = pinned;
        this.app.saveLocalStorage(storageKey, this.state);
      }
      if (dock.classList.contains("quick-peek-docked") !== pinned) {
        dock.classList.toggle("quick-peek-docked", pinned);
        resized = true;
      }
      if (ribbonBtn) {
        ribbonBtn.classList.remove("quick-peek-pin-hidden");
        ribbonBtn.classList.toggle("quick-peek-pin-active", pinned);
        ribbonBtn.setAttribute("aria-pressed", String(pinned));
      }
    }
    this.currentPeek = peek?.settings ? peek : undefined;
    if (resized) this.app.workspace.requestResize();
  }

  onunload() {
    this.active = false;
    for (const side of sides) {
      this.releaseSide(side);
    }
    for (const btn of this.ribbonButtons.values()) btn.remove();
    this.ribbonButtons.clear();
  }
};
