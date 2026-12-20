const { Plugin } = require("obsidian");

const FOLLOWING_BAR_SELECTOR = '.editingToolbarModalBar[data-toolbar-style="following"]';
const TOOLBAR_CHROME_SELECTOR = ".editingToolbarModalBar, .editingToolbarPopoverBar, .x-color-picker-wrapper, .menu";
const CANVAS_EDITOR_SELECTOR = ".canvas-wrapper .canvas-node .cm-content, .canvas-wrapper .canvas-node .markdown-source-view";
const IFRAME_SELECTOR = ".canvas-node iframe.embed-iframe, .canvas-node iframe";
const GAP_PX = 10;
const EDGE_MARGIN_PX = 8;

function isFollowingEnabled(etPlugin) {
  const s = etPlugin?.settings;
  if (!s || s.cMenuVisibility === false) return false;
  if (s.enableFollowingToolbar) return true;
  if (!s.enableTopToolbar && !s.enableFixedToolbar) {
    const pos = etPlugin.positionStyle || s.positionStyle;
    return pos === "following";
  }
  return false;
}

function getToolbarHeight(etPlugin) {
  const s = etPlugin?.settings || {};
  const styleCfg = (s.appearanceByStyle && s.appearanceByStyle.following) || {};
  const aesthetic = styleCfg.aestheticStyle || s.aestheticStyle || "default";
  if (aesthetic === "tiny") return 30;
  const iconSize = Number(styleCfg.toolbarIconSize ?? etPlugin?.toolbarIconSize ?? s.toolbarIconSize ?? 18);
  return (Number.isFinite(iconSize) && iconSize > 0 ? iconSize : 18) + 14;
}

function getElementFromNode(node) {
  if (!node) return null;
  return node.nodeType === 1 ? node : node.parentElement || null;
}

function isSelectionInsideCanvasEditor(selection, isIframe) {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
  const text = typeof selection.toString === "function" ? selection.toString() : "";
  if (!text || text.length === 0) return false;
  const anchorEl = getElementFromNode(selection.anchorNode);
  const focusEl = getElementFromNode(selection.focusNode);
  if (!anchorEl && !focusEl) return false;
  if (isIframe) {
    return Boolean(
      anchorEl?.closest?.(".cm-content, .markdown-source-view, [contenteditable]") ||
      focusEl?.closest?.(".cm-content, .markdown-source-view, [contenteditable]")
    );
  }
  return Boolean(
    anchorEl?.closest?.(CANVAS_EDITOR_SELECTOR) ||
    focusEl?.closest?.(CANVAS_EDITOR_SELECTOR)
  );
}

/**
 * Converts a selection range's DOMRect into main-window viewport coordinates.
 * Handles Canvas CSS zoom when the selection lives inside an embedded iframe.
 */
function getViewportSelectionRect(selection, iframeEl) {
  if (!selection || selection.rangeCount === 0) return null;
  let range;
  try {
    range = selection.getRangeAt(0);
  } catch {
    return null;
  }
  if (!range || typeof range.getBoundingClientRect !== "function") return null;
  let rect = range.getBoundingClientRect();
  if ((!rect || (rect.width === 0 && rect.height === 0)) && typeof range.getClientRects === "function") {
    const rects = range.getClientRects();
    if (rects && rects.length > 0) rect = rects[0];
  }
  if (!rect || (rect.width === 0 && rect.height === 0)) return null;

  if (!iframeEl) {
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height
    };
  }

  const iframeRect = iframeEl.getBoundingClientRect();
  const scaleX = iframeEl.offsetWidth > 0 ? iframeRect.width / iframeEl.offsetWidth : 1;
  const scaleY = iframeEl.offsetHeight > 0 ? iframeRect.height / iframeEl.offsetHeight : 1;
  const left = iframeRect.left + rect.left * scaleX;
  const top = iframeRect.top + rect.top * scaleY;
  const right = iframeRect.left + rect.right * scaleX;
  const bottom = iframeRect.top + rect.bottom * scaleY;
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

/**
 * Computes bar (left, top) relative to its offsetParent, preferring above the selection
 * and flipping below if too close to the top edge.
 */
function computeBarPosition(selRect, parentRect, barWidth, barHeight, viewportWidth) {
  const safeBarW = barWidth > 0 ? barWidth : 280;
  const safeBarH = barHeight > 0 ? barHeight : 32;
  const maxRight = Math.min(parentRect.width || viewportWidth, viewportWidth - parentRect.left);

  const centerX = (selRect.left + selRect.right) / 2 - parentRect.left;
  let left = centerX - safeBarW / 2;
  left = Math.min(left, maxRight - safeBarW - EDGE_MARGIN_PX);
  left = Math.max(EDGE_MARGIN_PX, left);

  let top = selRect.top - parentRect.top - safeBarH - GAP_PX;
  if (selRect.top - safeBarH - GAP_PX < EDGE_MARGIN_PX) {
    top = selRect.bottom - parentRect.top + GAP_PX;
  }
  top = Math.max(EDGE_MARGIN_PX, top);

  return { left: Math.round(left), top: Math.round(top) };
}

class CanvasEditingToolbarBridgePlugin extends Plugin {
  onload() {
    this.stopped = false;
    this.boundWrappers = new Map(); // wrapperEl -> { observer, cleanups }
    this.boundIframes = new Map(); // iframeEl -> { cleanup }
    this.boundDocs = new Map(); // doc -> { cleanup }
    this.rafId = null;

    this.register(() => {
      this.stopped = true;
      this.cancelScheduled();
      this.hideAllBridgedBars();
      this.unbindAll();
    });

    const sync = () => this.refresh();
    for (const ev of ["layout-change", "active-leaf-change", "window-open", "window-close"]) {
      this.registerEvent(this.app.workspace.on(ev, sync));
    }
    this.app.workspace.onLayoutReady(sync);
    sync();
  }

  getEditingToolbarPlugin() {
    return this.app?.plugins?.getPlugin?.("editing-toolbar") || null;
  }

  ensureFollowingBar(doc, etPlugin) {
    let bar = doc.querySelector(FOLLOWING_BAR_SELECTOR);
    if (!bar && typeof etPlugin?.handleeditingToolbar === "function") {
      try {
        etPlugin.handleeditingToolbar();
        bar = doc.querySelector(FOLLOWING_BAR_SELECTOR);
      } catch {
        // Ignore if Editing Toolbar cannot initialize yet.
      }
    }
    return bar || null;
  }

  hideBridgedBar(doc) {
    if (!doc) return;
    const bar = doc.querySelector(FOLLOWING_BAR_SELECTOR);
    if (!bar || bar.dataset?.cetbActive !== "true") return;
    delete bar.dataset.cetbActive;
    bar.style.visibility = "hidden";
  }

  hideAllBridgedBars() {
    for (const doc of this.boundDocs.keys()) {
      this.hideBridgedBar(doc);
    }
  }

  cancelScheduled() {
    if (this.rafId !== null) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(this.rafId);
      else clearTimeout(this.rafId);
      this.rafId = null;
    }
  }

  scheduleUpdate(mainDoc, sourceDoc, iframeEl) {
    if (this.stopped) return;
    this.cancelScheduled();
    const run = () => {
      this.rafId = null;
      if (!this.stopped) this.updateForSelection(mainDoc, sourceDoc, iframeEl);
    };
    if (typeof requestAnimationFrame === "function") {
      this.rafId = requestAnimationFrame(run);
    } else {
      this.rafId = setTimeout(run, 0);
    }
  }

  updateForSelection(mainDoc, sourceDoc, iframeEl) {
    const etPlugin = this.getEditingToolbarPlugin();
    if (!isFollowingEnabled(etPlugin)) {
      this.hideBridgedBar(mainDoc);
      return;
    }

    const selection = sourceDoc?.getSelection?.() || sourceDoc?.defaultView?.getSelection?.();
    const isIframe = Boolean(iframeEl);

    if (!isSelectionInsideCanvasEditor(selection, isIframe)) {
      this.hideBridgedBar(mainDoc);
      return;
    }

    const selRect = getViewportSelectionRect(selection, iframeEl);
    if (!selRect) {
      this.hideBridgedBar(mainDoc);
      return;
    }

    const bar = this.ensureFollowingBar(mainDoc, etPlugin);
    if (!bar) return;

    const barHeight = getToolbarHeight(etPlugin);
    bar.dataset.cetbActive = "true";
    bar.style.display = "";
    bar.style.height = `${barHeight}px`;
    bar.classList.add("editingToolbarFlex");
    bar.classList.remove("editingToolbarGrid");

    const offsetParent = bar.offsetParent || mainDoc.body;
    const parentRect = offsetParent?.getBoundingClientRect?.() || { left: 0, top: 0, width: mainDoc.defaultView?.innerWidth || 1200 };
    const viewportWidth = mainDoc.defaultView?.innerWidth || parentRect.width || 1200;
    const barWidth = bar.offsetWidth || 280;

    const pos = computeBarPosition(selRect, parentRect, barWidth, barHeight, viewportWidth);
    bar.style.left = `${pos.left}px`;
    bar.style.top = `${pos.top}px`;
    bar.style.visibility = "visible";
  }

  bindDocument(doc) {
    if (!doc || this.boundDocs.has(doc)) return;
    const onSelection = () => this.scheduleUpdate(doc, doc, null);
    const onPointerDown = (event) => {
      const target = getElementFromNode(event.target);
      if (target?.closest?.(TOOLBAR_CHROME_SELECTOR)) return;
      if (target?.closest?.(CANVAS_EDITOR_SELECTOR)) return;
      this.hideBridgedBar(doc);
    };

    doc.addEventListener("selectionchange", onSelection);
    doc.addEventListener("mouseup", onSelection);
    doc.addEventListener("keyup", onSelection);
    doc.addEventListener("pointerdown", onPointerDown, true);

    this.boundDocs.set(doc, {
      cleanup: () => {
        doc.removeEventListener("selectionchange", onSelection);
        doc.removeEventListener("mouseup", onSelection);
        doc.removeEventListener("keyup", onSelection);
        doc.removeEventListener("pointerdown", onPointerDown, true);
      }
    });
  }

  bindIframe(iframeEl, mainDoc) {
    if (!iframeEl || this.boundIframes.has(iframeEl)) return;
    let docCleanup = null;

    const attachContentDoc = () => {
      if (docCleanup) {
        docCleanup();
        docCleanup = null;
      }
      let idoc;
      try {
        idoc = iframeEl.contentDocument;
      } catch {
        return;
      }
      if (!idoc) return;

      const onSelection = () => this.scheduleUpdate(mainDoc, idoc, iframeEl);
      const onBlur = () => {
        setTimeout(() => {
          if (this.stopped) return;
          const active = mainDoc.activeElement;
          if (active && active.closest?.(TOOLBAR_CHROME_SELECTOR)) return;
          const sel = idoc.getSelection?.();
          if (!sel || sel.isCollapsed) this.hideBridgedBar(mainDoc);
        }, 50);
      };

      idoc.addEventListener("selectionchange", onSelection);
      idoc.addEventListener("mouseup", onSelection);
      idoc.addEventListener("keyup", onSelection);
      idoc.defaultView?.addEventListener?.("blur", onBlur);

      docCleanup = () => {
        idoc.removeEventListener("selectionchange", onSelection);
        idoc.removeEventListener("mouseup", onSelection);
        idoc.removeEventListener("keyup", onSelection);
        idoc.defaultView?.removeEventListener?.("blur", onBlur);
      };
    };

    iframeEl.addEventListener("load", attachContentDoc);
    attachContentDoc();

    this.boundIframes.set(iframeEl, {
      cleanup: () => {
        iframeEl.removeEventListener("load", attachContentDoc);
        if (docCleanup) docCleanup();
      }
    });
  }

  scanIframes(wrapperEl, mainDoc) {
    const found = new Set(wrapperEl.querySelectorAll?.(IFRAME_SELECTOR) || []);
    for (const iframe of found) {
      this.bindIframe(iframe, mainDoc);
    }
    for (const [iframe, entry] of this.boundIframes) {
      if (!iframe.isConnected && !found.has(iframe)) {
        entry.cleanup();
        this.boundIframes.delete(iframe);
      }
    }
  }

  bindWrapper(wrapperEl) {
    if (!wrapperEl || this.boundWrappers.has(wrapperEl)) return;
    const mainDoc = wrapperEl.ownerDocument;
    if (!mainDoc) return;
    this.bindDocument(mainDoc);
    this.scanIframes(wrapperEl, mainDoc);

    const win = mainDoc.defaultView;
    let observer = null;
    if (typeof win?.MutationObserver === "function") {
      observer = new win.MutationObserver(() => this.scanIframes(wrapperEl, mainDoc));
      observer.observe(wrapperEl, { childList: true, subtree: true });
    }

    this.boundWrappers.set(wrapperEl, {
      mainDoc,
      cleanup: () => {
        if (observer) observer.disconnect();
      }
    });
  }

  unbindAll() {
    for (const entry of this.boundIframes.values()) entry.cleanup();
    this.boundIframes.clear();
    for (const entry of this.boundWrappers.values()) entry.cleanup();
    this.boundWrappers.clear();
    for (const entry of this.boundDocs.values()) entry.cleanup();
    this.boundDocs.clear();
  }

  refresh() {
    if (this.stopped) return;
    const liveWrappers = new Set();
    const liveDocs = new Set();

    for (const leaf of this.app.workspace.getLeavesOfType("canvas")) {
      if (leaf.isDeferred) continue;
      const view = leaf.view;
      const wrapperEl = view?.canvas?.wrapperEl || view?.contentEl?.querySelector?.(".canvas-wrapper");
      if (!wrapperEl) continue;
      liveWrappers.add(wrapperEl);
      if (wrapperEl.ownerDocument) liveDocs.add(wrapperEl.ownerDocument);
      this.bindWrapper(wrapperEl);
    }

    for (const [wrapperEl, entry] of this.boundWrappers) {
      if (liveWrappers.has(wrapperEl)) continue;
      entry.cleanup();
      this.boundWrappers.delete(wrapperEl);
    }

    for (const [doc, entry] of this.boundDocs) {
      if (liveDocs.has(doc)) continue;
      this.hideBridgedBar(doc);
      entry.cleanup();
      this.boundDocs.delete(doc);
    }

    // Hide our bridged bar if the user switched away to a non-canvas active leaf.
    const activeLeaf = this.app.workspace.activeLeaf;
    const activeType = activeLeaf?.view?.getViewType?.();
    if (activeType && activeType !== "canvas") {
      this.hideAllBridgedBars();
    }
  }
}

CanvasEditingToolbarBridgePlugin._internals = {
  isFollowingEnabled,
  getToolbarHeight,
  isSelectionInsideCanvasEditor,
  getViewportSelectionRect,
  computeBarPosition
};

module.exports = CanvasEditingToolbarBridgePlugin;
