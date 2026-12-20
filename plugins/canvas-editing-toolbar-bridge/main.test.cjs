const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "obsidian") {
    class Plugin {
      constructor(app, manifest) {
        this.app = app;
        this.manifest = manifest;
        this._cleanups = [];
      }
      register(fn) { this._cleanups.push(fn); }
      registerEvent(ref) { this._cleanups.push(() => ref?.off?.()); }
      unload() { while (this._cleanups.length) this._cleanups.pop()(); }
    }
    return { Plugin };
  }
  return origLoad.apply(this, arguments);
};

const BridgePlugin = require("./main.js");
const {
  isFollowingEnabled,
  getToolbarHeight,
  isSelectionInsideCanvasEditor,
  getViewportSelectionRect,
  computeBarPosition
} = BridgePlugin._internals;

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add(...xs) { xs.forEach(x => set.add(x)); },
    remove(...xs) { xs.forEach(x => set.delete(x)); },
    contains(x) { return set.has(x); }
  };
}

function makeFakeDoc() {
  const listeners = new Map();
  const doc = {
    activeElement: null,
    body: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1400, height: 900 }) },
    defaultView: {
      innerWidth: 1400,
      innerHeight: 900,
      addEventListener() {},
      removeEventListener() {}
    },
    _selection: null,
    _bar: null,
    getSelection() { return this._selection; },
    querySelector(sel) {
      if (sel.includes('data-toolbar-style="following"')) return this._bar;
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    emit(type, ev = {}) {
      for (const fn of [...(listeners.get(type) || [])]) fn(ev);
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0;
    }
  };
  return doc;
}

test("isFollowingEnabled respects cMenuVisibility and toolbar flags", () => {
  assert.equal(isFollowingEnabled(null), false);
  assert.equal(isFollowingEnabled({ settings: { cMenuVisibility: false, enableFollowingToolbar: true } }), false);
  assert.equal(isFollowingEnabled({ settings: { cMenuVisibility: true, enableFollowingToolbar: true } }), true);
  assert.equal(isFollowingEnabled({ settings: { cMenuVisibility: true, enableFollowingToolbar: false, positionStyle: "following" } }), true);
  assert.equal(isFollowingEnabled({ settings: { cMenuVisibility: true, enableFollowingToolbar: false, enableTopToolbar: true, positionStyle: "following" } }), false);
});

test("getToolbarHeight matches tiny and icon-based heights", () => {
  assert.equal(getToolbarHeight({ settings: { aestheticStyle: "tiny" } }), 30);
  assert.equal(getToolbarHeight({ settings: { aestheticStyle: "glass", toolbarIconSize: 18 } }), 32);
  assert.equal(getToolbarHeight({ settings: { appearanceByStyle: { following: { toolbarIconSize: 22 } } } }), 36);
});

test("getViewportSelectionRect scales iframe selection coordinates by Canvas zoom", () => {
  const selection = {
    rangeCount: 1,
    getRangeAt() {
      return {
        getBoundingClientRect: () => ({ left: 100, top: 50, right: 200, bottom: 70, width: 100, height: 20 })
      };
    }
  };
  // Simulated 50% Canvas zoom: offsetWidth=800, rendered width=400
  const iframe = {
    offsetWidth: 800,
    offsetHeight: 400,
    getBoundingClientRect: () => ({ left: 300, top: 200, width: 400, height: 200 })
  };
  const rect = getViewportSelectionRect(selection, iframe);
  assert.deepEqual(rect, { left: 350, top: 225, right: 400, bottom: 235, width: 50, height: 10 });
});

test("computeBarPosition centers above selection and flips below near top edge", () => {
  const parentRect = { left: 200, top: 0, width: 1000 };
  const above = computeBarPosition(
    { left: 500, top: 300, right: 600, bottom: 320 },
    parentRect,
    240,
    32,
    1200
  );
  // centerX = 550 - 200 = 350 -> left = 350 - 120 = 230, top = 300 - 32 - 10 = 258
  assert.deepEqual(above, { left: 230, top: 258 });

  const flipped = computeBarPosition(
    { left: 500, top: 20, right: 600, bottom: 40 },
    parentRect,
    240,
    32,
    1200
  );
  // top flips below selection: 40 + 10 = 50
  assert.deepEqual(flipped, { left: 230, top: 50 });
});

test("Bridges main-doc Canvas text card selection and iframe selection, then hides cleanly on collapse & unload", () => {
  const mainDoc = makeFakeDoc();
  const bar = {
    dataset: {},
    style: { visibility: "hidden", left: "", top: "", height: "", display: "" },
    offsetWidth: 260,
    offsetParent: { getBoundingClientRect: () => ({ left: 100, top: 0, width: 1300 }) },
    classList: makeClassList()
  };
  mainDoc._bar = bar;

  const iframeDoc = makeFakeDoc();
  const iframeEl = {
    isConnected: true,
    offsetWidth: 600,
    offsetHeight: 300,
    contentDocument: iframeDoc,
    getBoundingClientRect: () => ({ left: 400, top: 200, width: 600, height: 300 }),
    addEventListener() {},
    removeEventListener() {}
  };

  const wrapperEl = {
    ownerDocument: mainDoc,
    querySelectorAll: () => [iframeEl]
  };

  const leaf = {
    isDeferred: false,
    view: {
      getViewType: () => "canvas",
      canvas: { wrapperEl }
    }
  };

  const etPlugin = {
    settings: { cMenuVisibility: true, enableFollowingToolbar: true, aestheticStyle: "glass", toolbarIconSize: 18 }
  };

  const app = {
    plugins: { getPlugin: (id) => (id === "editing-toolbar" ? etPlugin : null) },
    workspace: {
      activeLeaf: leaf,
      on: () => ({ off() {} }),
      onLayoutReady: (cb) => cb(),
      getLeavesOfType: (t) => (t === "canvas" ? [leaf] : [])
    }
  };

  const plugin = new BridgePlugin(app, { id: "canvas-editing-toolbar-bridge", version: "1.0.0" });
  plugin.onload();

  // 1. Iframe selection shows and positions the bar
  const cmNode = { nodeType: 1, closest: (s) => (s.includes(".cm-content") ? cmNode : null) };
  iframeDoc._selection = {
    isCollapsed: false,
    rangeCount: 1,
    anchorNode: cmNode,
    focusNode: cmNode,
    toString: () => "行政处罚法",
    getRangeAt: () => ({
      getBoundingClientRect: () => ({ left: 100, top: 100, right: 200, bottom: 120, width: 100, height: 20 })
    })
  };

  plugin.updateForSelection(mainDoc, iframeDoc, iframeEl);
  assert.equal(bar.style.visibility, "visible");
  assert.equal(bar.dataset.cetbActive, "true");
  assert.equal(bar.style.height, "32px");
  assert.equal(bar.classList.contains("editingToolbarFlex"), true);

  // 2. Collapsing selection hides the bar
  iframeDoc._selection.isCollapsed = true;
  plugin.updateForSelection(mainDoc, iframeDoc, iframeEl);
  assert.equal(bar.style.visibility, "hidden");
  assert.equal(bar.dataset.cetbActive, undefined);

  // 3. Unload removes document listeners cleanly
  plugin.unload();
  assert.equal(mainDoc.listenerCount("selectionchange"), 0);
  assert.equal(iframeDoc.listenerCount("selectionchange"), 0);
});
