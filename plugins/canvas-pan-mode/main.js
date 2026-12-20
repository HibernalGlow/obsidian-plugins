const { Plugin, PluginSettingTab, Setting, setIcon } = require("obsidian");

const MODES = new Set(["pan", "select"]);
const BOARD_THEMES = ["system", "light", "dark"];
const DEFAULT_SETTINGS = { mode: "pan" };
const DRAG_THRESHOLD_PX = 2;
const DOUBLE_TAP_WINDOW_MS = 400;
const DOUBLE_TAP_RADIUS_PX = 8;

const THEME_META = {
  system: { icon: "monitor", label: "白板主题：跟随系统（点击切换为浅色）" },
  light: { icon: "sun", label: "白板主题：浅色（点击切换为深色）" },
  dark: { icon: "moon", label: "白板主题：深色（点击切换为跟随系统）" }
};

// UI chrome, links, and active editors that stay interactive in Pan mode.
// Canvas nodes (including locked cards), edges, and empty background all pan.
const NON_PANNABLE_SELECTOR = [
  ".cpm-toggle-group",
  ".cpm-dock-theme-group",
  ".canvas-node.is-editing",
  ".canvas-controls",
  ".canvas-control-group",
  ".canvas-card-menu",
  ".canvas-menu",
  ".canvas-popup-menu",
  ".miro-canvas-toolbar",
  ".miro-canvas-tools",
  ".miro-canvas-quick-tools",
  ".miro-canvas-dock__bar",
  ".miro-canvas-dock__map",
  ".miro-canvas-dock__menu",
  ".miro-canvas-minimap",
  ".miro-canvas-panel",
  ".miro-canvas-search",
  ".miro-canvas-comments-panel",
  ".miro-canvas-comment-card",
  ".miro-canvas-comment-marker",
  ".miro-canvas-m2-tools",
  ".miro-canvas-local-tools-modal",
  ".miro-canvas-enhancement-dialog",
  ".miro-canvas-command-modal__dialog",
  ".miro-canvas-source-inspector__dialog",
  "button",
  "input",
  "textarea",
  "select",
  "a",
  '[role="button"]',
  '[role="toolbar"]',
  '[role="menu"]',
  '[role="dialog"]',
  '[contenteditable]:not([contenteditable="false"])',
  ".clickable-icon"
].join(", ");

function normalizeSettings(data) {
  const mode = typeof data?.mode === "string" && MODES.has(data.mode) ? data.mode : DEFAULT_SETTINGS.mode;
  return { mode };
}

function normalizeBoardTheme(theme) {
  return BOARD_THEMES.includes(theme) ? theme : "system";
}

function nextBoardTheme(current) {
  const idx = BOARD_THEMES.indexOf(normalizeBoardTheme(current));
  return BOARD_THEMES[(idx + 1) % BOARD_THEMES.length];
}

function resolveCanvas(view) {
  if (!view) return null;
  const canvas = view.canvas || view._canvas || null;
  const wrapperEl = canvas?.wrapperEl || view.contentEl?.querySelector?.(".canvas-wrapper") || null;
  if (!canvas || !wrapperEl) return null;
  return { canvas, wrapperEl };
}

function canPanCanvas(canvas) {
  if (!canvas || typeof canvas.setViewport !== "function") return false;
  if (!Number.isFinite(canvas.tx) || !Number.isFinite(canvas.ty)) return false;
  const zoom = Number.isFinite(canvas.tZoom) ? 2 ** canvas.tZoom : canvas.zoom;
  return Number.isFinite(zoom) && zoom > 0;
}

/**
 * Obsidian Canvas stores viewport center (tx, ty) and log2 zoom (tZoom).
 * Dragging the pointer right/down moves the viewport center left/up in board units.
 */
function panCanvas(canvas, dx, dy) {
  if (!canPanCanvas(canvas) || !Number.isFinite(dx) || !Number.isFinite(dy)) return false;
  const hasTZoom = Number.isFinite(canvas.tZoom);
  const zoom = hasTZoom ? 2 ** canvas.tZoom : canvas.zoom;
  const tZoom = hasTZoom ? canvas.tZoom : Math.log2(zoom);
  const nextTx = canvas.tx - dx / zoom;
  const nextTy = canvas.ty - dy / zoom;
  if (!Number.isFinite(nextTx) || !Number.isFinite(nextTy) || !Number.isFinite(tZoom)) return false;
  canvas.setViewport(nextTx, nextTy, tZoom);
  return true;
}

function getMiroSessionForView(app, view) {
  const miro = app?.plugins?.getPlugin?.("miro-canvas");
  const session = miro?.m1Session;
  if (!session) return null;
  if (view && miro.currentCanvasView && miro.currentCanvasView !== view) return null;
  return session;
}

function getBoardTheme(app, view, wrapperEl) {
  const session = getMiroSessionForView(app, view);
  if (session && typeof session.setTheme === "function") {
    const raw = session.appearance?.settings?.displayTheme;
    return { supported: true, theme: normalizeBoardTheme(raw), session };
  }
  const attr = wrapperEl?.getAttribute?.("data-miro-canvas-resolved-theme");
  return { supported: false, theme: normalizeBoardTheme(attr), session: null };
}

function isMiroNonSelectToolActive(app) {
  const miro = app?.plugins?.getPlugin?.("miro-canvas");
  const armedTool = miro?.m1Session?.armedTool;
  return typeof armedTool === "string" && armedTool.length > 0 && armedTool !== "select";
}

function disarmMiroTool(app, view, wrapperEl) {
  const session = getMiroSessionForView(app, view);
  if (session && typeof session.armTool === "function") {
    try { session.armTool("select"); return true; }
    catch { /* fall back to native button click */ }
  }
  const nativeSelect = wrapperEl?.querySelector?.('.miro-canvas-tools button[data-tool="select"]');
  if (nativeSelect && typeof nativeSelect.click === "function") {
    try { nativeSelect.click(); return true; }
    catch { /* ignore */ }
  }
  return false;
}

function getElementTarget(target) {
  if (!target) return null;
  return target.nodeType === 1 ? target : target.parentElement || null;
}

function closestCanvasNode(target, wrapperEl) {
  const el = getElementTarget(target);
  if (!el || typeof el.closest !== "function" || !wrapperEl?.contains(el)) return null;
  return el.closest(".canvas-node");
}

function isPannableCanvasTarget(target, wrapperEl) {
  if (!target || !wrapperEl || !wrapperEl.contains(target)) return false;
  const element = getElementTarget(target);
  if (!element || typeof element.closest !== "function") return false;
  return !element.closest(NON_PANNABLE_SELECTOR);
}

function createToggleControls(doc, owner, view, wrapperEl) {
  const group = doc.createElement("div");
  group.className = "cpm-toggle-group";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "画布快捷切换");

  const themeDockGroup = doc.createElement("span");
  themeDockGroup.className = "miro-canvas-dock__group cpm-dock-theme-group";

  const modeBtn = doc.createElement("button");
  modeBtn.type = "button";
  modeBtn.className = "cpm-toggle-btn cpm-mode-btn";
  modeBtn.setAttribute("data-tooltip-position", "top");
  modeBtn.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    if (isMiroNonSelectToolActive(owner.app)) {
      disarmMiroTool(owner.app, view, wrapperEl);
      if (owner.getMode() === "select") {
        syncModeButton();
        return;
      }
    }
    owner.toggleMode();
  });

  const themeBtn = doc.createElement("button");
  themeBtn.type = "button";
  themeBtn.className = "cpm-toggle-btn cpm-theme-btn";
  themeBtn.setAttribute("data-tooltip-position", "top");
  themeBtn.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    const state = getBoardTheme(owner.app, view, wrapperEl);
    if (!state.supported || !state.session) return;
    const next = nextBoardTheme(state.theme);
    try {
      state.session.setTheme(next);
    } catch {
      owner.warn("theme");
    }
    syncThemeButton();
  });

  const stop = event => event.stopPropagation();
  for (const el of [group, themeDockGroup, modeBtn, themeBtn]) {
    el.addEventListener("pointerdown", stop);
    el.addEventListener("mousedown", stop);
  }

  const syncModeButton = () => {
    const isPan = owner.getMode() === "pan";
    const mode = isPan ? "pan" : "select";
    if (modeBtn.dataset.mode === mode) return;
    modeBtn.dataset.mode = mode;
    modeBtn.classList.toggle("is-active", isPan);
    modeBtn.setAttribute("aria-pressed", String(isPan));
    modeBtn.setAttribute(
      "aria-label",
      isPan
        ? "当前：平移模式（点击切换为框选模式，双击卡片可编辑）"
        : "当前：框选模式（点击切换为平移模式）"
    );
    setIcon(modeBtn, isPan ? "hand" : "mouse-pointer-2");
  };

  const syncThemeButton = () => {
    const state = getBoardTheme(owner.app, view, wrapperEl);
    const hidden = !state.supported;
    if (themeBtn.hidden !== hidden) themeBtn.hidden = hidden;
    if (themeDockGroup.hidden !== hidden) themeDockGroup.hidden = hidden;
    // setIcon replaces SVG children. Repainting an unchanged icon from a
    // childList observer would keep the microtask queue busy indefinitely.
    if (!state.supported || themeBtn.dataset.theme === state.theme) return;
    const meta = THEME_META[state.theme] || THEME_META.system;
    themeBtn.dataset.theme = state.theme;
    themeBtn.setAttribute("aria-label", meta.label);
    setIcon(themeBtn, meta.icon);
  };

  const syncMountLocation = () => {
    const nativeSelectBtn = wrapperEl.querySelector?.('.miro-canvas-tools button[data-tool="select"]') || null;
    const dockBar = wrapperEl.querySelector?.(".miro-canvas-dock__bar") || null;

    // 1. Fuse Pan/Select toggle into Miro Canvas's first toolbar button slot.
    if (nativeSelectBtn && nativeSelectBtn.parentElement && typeof nativeSelectBtn.parentElement.insertBefore === "function") {
      if (modeBtn.parentElement !== nativeSelectBtn.parentElement) {
        nativeSelectBtn.parentElement.insertBefore(modeBtn, nativeSelectBtn);
      }
      modeBtn.classList.add("miro-canvas-toolbar__button", "cpm-integrated-mode");
      wrapperEl.classList.add("cpm-has-integrated-mode");
    } else {
      if (modeBtn.parentElement !== group) {
        group.appendChild(modeBtn);
      }
      modeBtn.classList.remove("miro-canvas-toolbar__button", "cpm-integrated-mode");
      wrapperEl.classList.remove("cpm-has-integrated-mode");
    }

    // 2. Dock Theme cycle button into Miro Canvas's bottom-right bar next to minimap/zoom.
    if (dockBar) {
      if (themeBtn.parentElement !== themeDockGroup) {
        themeDockGroup.appendChild(themeBtn);
      }
      if (themeDockGroup.parentElement !== dockBar) {
        dockBar.appendChild(themeDockGroup);
      }
      themeBtn.classList.add("miro-canvas-dock__button", "cpm-integrated-theme");
    } else {
      if (themeBtn.parentElement !== group) {
        group.appendChild(themeBtn);
      }
      if (themeDockGroup.parentElement) {
        themeDockGroup.remove();
      }
      themeBtn.classList.remove("miro-canvas-dock__button", "cpm-integrated-theme");
    }

    // Hide fallback floating group when no visible buttons remain inside it.
    const hasVisibleFallback =
      (modeBtn.parentElement === group && !modeBtn.hidden) ||
      (themeBtn.parentElement === group && !themeBtn.hidden);
    group.hidden = !hasVisibleFallback;
  };

  group.appendChild(modeBtn);
  group.appendChild(themeBtn);
  wrapperEl.appendChild(group);

  const dispose = () => {
    modeBtn.remove();
    themeBtn.remove();
    themeDockGroup.remove();
    group.remove();
    wrapperEl.classList.remove("cpm-has-integrated-mode");
  };

  return { group, themeDockGroup, modeBtn, themeBtn, syncModeButton, syncThemeButton, syncMountLocation, dispose };
}

// Miro 0.3.5 mounts both panels directly under the canvas wrapper. Never
// subscribe to the canvas subtree (cards, Markdown embeds and connector SVG).
function observeControls(win, wrapperEl, ui, signal) {
  const isPanel = el => el.classList?.contains("miro-canvas-tools") ||
    el.classList?.contains("miro-canvas-dock");
  const observePanels = () => {
    observer.observe(wrapperEl, {
      childList: true, attributes: true, attributeFilter: ["data-miro-canvas-theme"]
    });
    for (const child of wrapperEl.children) {
      if (isPanel(child)) observer.observe(child, { childList: true, subtree: true });
    }
  };
  const observer = new win.MutationObserver(records => {
    if (signal.aborted) return;
    const changed = records.some(record => {
      if (record.type !== "childList" || ui.themeBtn.contains(record.target) ||
          ui.modeBtn.contains(record.target)) return false;
      // Ignore label text and SVG updates inside toolbar buttons.
      if (record.target.closest?.("button")) return false;
      return [...record.addedNodes, ...record.removedNodes].some(node =>
        record.target === wrapperEl ? isPanel(node) : node.nodeType === 1);
    });
    if (!changed) {
      if (records.some(record => record.type === "attributes")) ui.syncThemeButton();
      return;
    }
    // Drop removed panels and don't observe our own button moves.
    observer.disconnect();
    try {
      ui.syncThemeButton();
      ui.syncMountLocation();
    } finally {
      if (!signal.aborted) observePanels();
    }
  });
  try {
    observePanels();
    return observer;
  } catch (error) {
    observer.disconnect();
    throw error;
  }
}

/**
 * Mounts Pan / Select toggle (fused into Miro Canvas's first toolbar button when available),
 * per-board theme cycling button (docked into Miro Canvas's bottom-right bar when available),
 * and pointer handling onto a single Canvas view.
 */
function mountCanvasView(view, owner) {
  const resolved = resolveCanvas(view);
  if (!resolved) return null;
  const { canvas, wrapperEl } = resolved;
  const doc = wrapperEl.ownerDocument;
  const win = doc?.defaultView;
  if (!doc || !win) return null;

  const listeners = new win.AbortController();
  const { signal } = listeners;
  const ui = createToggleControls(doc, owner, view, wrapperEl);

  let activeDrag = null;
  let suppressClickUntil = 0;
  let lastTap = null;
  let bypassDoubleClickUntil = 0;
  let observer = null;

  const matchesDoubleTap = (event, now) => {
    if (!lastTap) return false;
    if (now - lastTap.time > DOUBLE_TAP_WINDOW_MS) {
      lastTap = null;
      return false;
    }
    const node = closestCanvasNode(event.target, wrapperEl);
    if (!node || node !== lastTap.node) return false;
    return Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <= DOUBLE_TAP_RADIUS_PX;
  };

  const shouldInterceptPress = (event) => {
    if (owner.getMode() !== "pan") return false;
    if (event.button !== 0 || event.pointerType === "touch") return false;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
    if (isMiroNonSelectToolActive(owner.app)) return false;
    if (!isPannableCanvasTarget(event.target, wrapperEl)) return false;
    if (!canPanCanvas(canvas)) {
      owner.warn("viewport");
      return false;
    }
    return true;
  };

  const endDrag = (isPlainClick, tapInfo) => {
    if (!activeDrag) return;
    const { cleanup } = activeDrag;
    activeDrag = null;
    cleanup();
    wrapperEl.classList.remove("cpm-is-panning");
    if (!isPlainClick) {
      lastTap = null;
      return;
    }
    if (tapInfo?.node) {
      lastTap = tapInfo;
      return;
    }
    lastTap = null;
    const activeEl = doc.activeElement;
    if (activeEl && activeEl !== doc.body && wrapperEl.contains(activeEl) && typeof activeEl.blur === "function") {
      activeEl.blur();
    }
    if (typeof canvas.deselectAll === "function") {
      try { canvas.deselectAll(); }
      catch { owner.warn("deselect"); }
    }
  };

  const syncMode = () => {
    const isPan = owner.getMode() === "pan";
    wrapperEl.classList.toggle("cpm-mode-pan", isPan);
    if (!isPan) {
      endDrag(false);
      suppressClickUntil = 0;
      lastTap = null;
      bypassDoubleClickUntil = 0;
    }
    ui.syncModeButton();
    ui.syncThemeButton();
    ui.syncMountLocation();
  };

  const onMouseDown = (event) => {
    const now = Date.now();
    if (now <= bypassDoubleClickUntil || (event.detail >= 2 && closestCanvasNode(event.target, wrapperEl))) {
      return;
    }
    if (!activeDrag && !shouldInterceptPress(event)) return;
    if (!wrapperEl.contains(event.target)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  const onClick = (event) => {
    if (Date.now() > suppressClickUntil) return;
    if (!wrapperEl.contains(event.target)) return;
    suppressClickUntil = 0;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  const onPointerDown = (event) => {
    if (!shouldInterceptPress(event)) return;

    const now = Date.now();
    if (matchesDoubleTap(event, now)) {
      lastTap = null;
      bypassDoubleClickUntil = now + 350;
      return;
    }

    endDrag(false);
    event.preventDefault();
    event.stopImmediatePropagation();

    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    const startNode = closestCanvasNode(event.target, wrapperEl);
    let lastX = startX;
    let lastY = startY;
    let moved = false;

    const dragAbort = new win.AbortController();
    const dragOpts = { capture: true, signal: dragAbort.signal };

    const onPointerMove = (moveEvent) => {
      if (pointerId !== undefined && moveEvent.pointerId !== undefined && moveEvent.pointerId !== pointerId) return;
      const dx = moveEvent.clientX - lastX;
      const dy = moveEvent.clientY - lastY;
      if (!moved) {
        const dist = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY);
        if (dist < DRAG_THRESHOLD_PX) return;
        moved = true;
        lastTap = null;
        wrapperEl.classList.add("cpm-is-panning");
      }
      lastX = moveEvent.clientX;
      lastY = moveEvent.clientY;
      moveEvent.preventDefault();
      moveEvent.stopImmediatePropagation();
      try {
        if (!panCanvas(canvas, dx, dy)) {
          owner.warn("viewport");
          endDrag(false);
        }
      } catch {
        owner.warn("viewport");
        endDrag(false);
      }
    };

    const onPointerUp = (upEvent) => {
      if (pointerId !== undefined && upEvent.pointerId !== undefined && upEvent.pointerId !== pointerId) return;
      if (moved) {
        suppressClickUntil = Date.now() + 300;
        upEvent.preventDefault();
        upEvent.stopImmediatePropagation();
        endDrag(false);
        return;
      }
      endDrag(true, startNode ? { time: Date.now(), x: startX, y: startY, node: startNode } : null);
    };

    const onCancel = () => endDrag(false);

    win.addEventListener("pointermove", onPointerMove, dragOpts);
    win.addEventListener("pointerup", onPointerUp, dragOpts);
    win.addEventListener("pointercancel", onCancel, dragOpts);
    win.addEventListener("blur", onCancel, { signal: dragAbort.signal });

    activeDrag = { cleanup: () => dragAbort.abort() };
  };

  const dispose = () => {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    endDrag(false);
    suppressClickUntil = 0;
    lastTap = null;
    bypassDoubleClickUntil = 0;
    listeners.abort();
    wrapperEl.classList.remove("cpm-mode-pan", "cpm-is-panning");
    ui.dispose();
  };

  try {
    const captureOpts = { capture: true, signal };
    win.addEventListener("pointerdown", onPointerDown, captureOpts);
    win.addEventListener("mousedown", onMouseDown, captureOpts);
    win.addEventListener("click", onClick, captureOpts);

    syncMode();
    if (typeof win.MutationObserver === "function") {
      observer = observeControls(win, wrapperEl, ui, signal);
    }
    return { syncMode, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

class CanvasPanModeSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName("默认左键交互模式")
      .setDesc("控制打开 Canvas 时记住并自动恢复的模式。在 Miro Canvas 中已融合到工具栏首项，也可通过命令切换。")
      .addDropdown(dropdown => dropdown
        .addOption("pan", "平移模式 (Pan)")
        .addOption("select", "框选模式 (Select)")
        .setValue(this.plugin.getMode())
        .onChange(value => this.plugin.setMode(value)));
  }
}

class CanvasPanModePlugin extends Plugin {
  async onload() {
    this.stopped = false;
    this.warned = new Set();
    this.mounts = new Map();
    this.settings = { ...DEFAULT_SETTINGS };

    this.register(() => {
      this.stopped = true;
      for (const mount of this.mounts.values()) mount.dispose();
      this.mounts.clear();
    });

    let raw = null;
    try { raw = await this.loadData(); }
    catch { this.warn("settings-load"); }
    this.settings = normalizeSettings(raw);
    if (this.stopped) return;

    this.addSettingTab(new CanvasPanModeSettingTab(this.app, this));

    this.addCommand({
      id: "toggle-mode",
      name: "切换画布平移 / 框选模式",
      callback: () => this.toggleMode()
    });
    this.addCommand({
      id: "set-pan-mode",
      name: "切换到画布平移模式 (Pan)",
      callback: () => this.setMode("pan")
    });
    this.addCommand({
      id: "set-select-mode",
      name: "切换到画布框选模式 (Select)",
      callback: () => this.setMode("select")
    });
    this.addCommand({
      id: "cycle-board-theme",
      name: "切换当前白板主题（跟随系统 / 浅色 / 深色）",
      callback: () => this.cycleActiveBoardTheme()
    });

    const sync = () => this.refresh();
    for (const eventName of ["layout-change", "active-leaf-change", "window-open", "window-close", "css-change"]) {
      this.registerEvent(this.app.workspace.on(eventName, sync));
    }
    this.app.workspace.onLayoutReady(sync);
    sync();
  }

  getMode() {
    return this.settings.mode;
  }

  toggleMode() {
    const next = this.settings.mode === "pan" ? "select" : "pan";
    return this.setMode(next);
  }

  cycleActiveBoardTheme() {
    const activeView = this.app.workspace.getActiveViewOfType?.(Object) ||
      this.app.workspace.getLeavesOfType("canvas").find(l => l === this.app.workspace.activeLeaf)?.view ||
      null;
    const state = getBoardTheme(this.app, activeView, activeView?.canvas?.wrapperEl);
    if (!state.supported || !state.session) return false;
    try {
      state.session.setTheme(nextBoardTheme(state.theme));
      this.refresh();
      return true;
    } catch {
      this.warn("theme");
      return false;
    }
  }

  async setMode(nextMode) {
    const normalized = normalizeSettings({ mode: nextMode });
    if (normalized.mode === this.settings.mode) {
      for (const mount of this.mounts.values()) mount.syncMode();
      return;
    }
    this.settings = normalized;
    for (const mount of this.mounts.values()) mount.syncMode();
    try { await this.saveData(this.settings); }
    catch { this.warn("settings-save"); }
  }

  warn(part) {
    if (this.warned.has(part)) return;
    this.warned.add(part);
    console.warn("[canvas-pan-mode] " + part + " unavailable");
  }

  refresh() {
    if (this.stopped) return;
    const live = new Set();
    for (const leaf of this.app.workspace.getLeavesOfType("canvas")) {
      if (leaf.isDeferred) continue;
      const view = leaf.view;
      const resolved = resolveCanvas(view);
      if (!resolved) continue;
      const key = resolved.wrapperEl;
      live.add(key);
      if (!this.mounts.has(key)) {
        try {
          const mounted = mountCanvasView(view, this);
          if (mounted) this.mounts.set(key, mounted);
        } catch {
          this.warn("mount");
        }
      } else {
        this.mounts.get(key).syncMode();
      }
    }
    for (const [key, mount] of this.mounts) {
      if (live.has(key)) continue;
      mount.dispose();
      this.mounts.delete(key);
    }
  }
}

CanvasPanModePlugin._internals = {
  DEFAULT_SETTINGS,
  BOARD_THEMES,
  normalizeSettings,
  normalizeBoardTheme,
  nextBoardTheme,
  resolveCanvas,
  canPanCanvas,
  panCanvas,
  getBoardTheme,
  isMiroNonSelectToolActive,
  isPannableCanvasTarget,
  mountCanvasView
};

module.exports = CanvasPanModePlugin;
