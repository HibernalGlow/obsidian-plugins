const { Plugin, Component, MarkdownRenderer, apiVersion } = require("obsidian");

// Local template contract. No generic layout guessing on other boards.
const TARGET = /(?:^|\/)开题报告精读-拓扑版-分板\/0[0-6]-[^/]+-拓扑版\.canvas$/;
const BLOCK = /^#\^(?:kp|an|cm)-[\w-]+$/;
const byY = (a, b) => a.y - b.y;
const bottom = n => n.y + n.height;
const gap = 18;
const heightOf = column => column.reduce((sum, n) => sum + n.fit, 0) +
  Math.max(0, column.length - 1) * gap;

// Edges identify a paragraph and its notes even when a note is taller than
// the paragraph. The review board also has an unconnected number per row.
function rowsFor(data) {
  const { nodes, edges, miroCanvas } = data;
  const frames = nodes.filter(n => n.type === "group");
  if (frames.length !== 1 || miroCanvas?.schemaVersion !== 1) return;
  const frame = frames[0];
  const styles = miroCanvas.localOverrides;
  const body = nodes.filter(n => n !== frame && n.y >= frame.y + 132);
  if (!styles || styles[frame.id]?.locked || !body.some(n => BLOCK.test(n.subpath)) ||
      body.some(n => !Number.isFinite(n.width) || n.width < 75 ||
        !(n.type === "text" && n.text?.trim() && styles[n.id]?.typography ||
          n.type === "file" && n.file?.endsWith(".md") && BLOCK.test(n.subpath) && !styles[n.id]?.locked))) return;
  const neighbors = new Map(body.map(n => [n.id, []]));
  for (const { fromNode, toNode } of edges) {
    if (!neighbors.has(fromNode) || !neighbors.has(toNode)) continue;
    neighbors.get(fromNode).push(toNode);
    neighbors.get(toNode).push(fromNode);
  }
  const remaining = new Map(body.map(n => [n.id, n]));
  const rows = [];
  for (const first of body.filter(n => n.type === "file")) {
    if (!remaining.has(first.id)) continue;
    const queue = [first.id], members = [];
    while (queue.length) {
      const id = queue.pop(), node = remaining.get(id);
      if (!node) continue;
      members.push(node);
      remaining.delete(id);
      queue.push(...neighbors.get(id));
    }
    if (members.length < 2) return;
    const number = [...remaining.values()].find(n => n.type === "text" &&
      /^\d\d$/.test(n.text) && n.y === first.y && n.x < first.x);
    if (number) {
      remaining.delete(number.id);
      members.push(number);
    }
    rows.push(members);
  }
  for (const n of remaining.values()) rows.push([n]);
  const ordered = rows.map(items => {
    const lanes = new Map();
    for (const n of items.sort(byY)) {
      if (!lanes.has(n.x)) lanes.set(n.x, []);
      lanes.get(n.x).push(n);
    }
    const columns = [...lanes.values()].sort((a, b) => a[0].x - b[0].x);
    return { y: items[0].y, end: Math.max(...items.map(bottom)), columns };
  }).sort(byY);
  // An extra edge across paragraphs or a freehand overlay must not turn
  // user-placed material into one long column.
  if (ordered.some((r, i) => (i && ordered[i - 1].end > r.y) ||
    r.columns.some((col, j) => (j && col[0].x < r.columns[j - 1][0].x + r.columns[j - 1][0].width) ||
      col.filter(n => n.subpath?.startsWith("#^kp-")).length > 1))) return;
  return { frame, body, ordered, styles };
}

/** Return only y and height edits, leaving the original snapshot untouched. */
function layout(board, heights) {
  const edits = [];
  let delta = 0;
  const put = (n, y, height) => {
    if (n.y !== y || n.height !== height) edits.push({ id: n.id, y, height });
  };
  for (const { y, end, columns } of board.ordered) {
    const lanes = columns.map(col => col.map(n => ({ ...n, fit: heights.get(n.id) })));
    if (lanes.flat().some(n => !Number.isSafeInteger(n.fit) || n.fit < 1)) return;
    const h = Math.max(...lanes.map(heightOf));
    const equal = lanes.every(l => l.length === 1) &&
      (lanes.length === 4 || lanes.some(l => l[0].subpath?.startsWith("#^kp-ref-")));
    for (const lane of lanes) {
      const stretch = equal || lane.length === 1 && lane[0].subpath?.startsWith("#^kp-");
      let top = y + delta + (stretch ? 0 : Math.floor((h - heightOf(lane)) / 2));
      for (const n of lane) {
        put(n, top, stretch ? h : n.fit);
        top += n.fit + gap;
      }
    }
    delta += h - (end - y);
  }
  put(board.frame, board.frame.y, board.frame.height + delta);
  return edits;
}

function typography(n, styles) {
  const t = styles[n.id]?.typography;
  // The template writes 17 even on devices whose local body size differs.
  const size = t?.fontSize;
  return {
    size: Number.isFinite(size) && size > 0 && size !== 17 ? size + "px" : "var(--font-text-size)",
    leading: n.type === "text" && size !== 17 ? String(t?.lineHeight || 1.45) : "var(--line-height-normal)"
  };
}

function decorate(el, font) {
  el.classList.add("cbf-card");
  el.style.setProperty("--cbf-size", font.size);
  el.style.setProperty("--cbf-leading", font.leading);
}

function undecorate(el) {
  el.classList.remove("cbf-card");
  el.style.removeProperty("--cbf-size");
  el.style.removeProperty("--cbf-leading");
}

// A block may never have mounted at the current zoom. Resolve it through the
// same vault index as the embed, including list IDs on a separate line.
async function sources(app, body) {
  const reads = new Map();
  return Promise.all(body.map(async n => {
    if (n.type === "text") return n.text;
    const file = app.vault.getAbstractFileByPath(n.file);
    const pos = file && app.metadataCache.getFileCache(file)?.blocks?.[n.subpath.slice(2)]?.position;
    if (!pos) return;
    if (!reads.has(file)) reads.set(file, app.vault.cachedRead(file));
    const text = await reads.get(file);
    return text.slice(pos.start.offset, pos.end.offset).replace(/\s*\^[\w-]+\s*$/, "").trim();
  }));
}

function element(parent, classes) {
  const el = parent.ownerDocument.createElement("div");
  el.className = classes;
  parent.appendChild(el);
  return el;
}

async function measure(state, board, current) {
  const texts = await sources(state.app, board.body);
  if (!current() || texts.some(t => !t)) return;
  const host = element(state.root, "cbf-measure");
  host.setAttribute("aria-hidden", "true");
  host.inert = true;
  const component = new Component();
  component.load();
  let done = false;
  const release = () => {
    if (done) return;
    done = true;
    host.remove();
    component.unload();
  };
  state.release = release;
  try {
    const probes = board.body.map(n => {
      const card = element(host, "cbf-card");
      decorate(card, typography(n, board.styles));
      card.style.width = (n.width - 2) + "px";
      const preview = element(card, "markdown-preview-view markdown-rendered");
      return element(preview, "markdown-preview-sizer markdown-preview-section");
    });
    // Bounded batches avoid instantiating all 93 bibliography renders at once.
    for (let i = 0; i < probes.length; i += 12) {
      if (!current()) return;
      await Promise.all(probes.slice(i, i + 12).map((el, j) =>
        MarkdownRenderer.render(state.app, texts[i + j], el,
          board.body[i + j].file || state.path, component)));
    }
    if (!current() || host.offsetParent === null) return;
    const result = new Map();
    for (const [i, el] of probes.entries()) {
      const h = el.offsetHeight;
      if (!h || !el.textContent.trim()) return;
      result.set(board.body[i].id, h);
    }
    return result;
  } finally {
    release();
    if (state.release === release) state.release = null;
  }
}

// Obsidian Canvas 1.15.1. One native save per changed board, no file rewrite
// when the rendered dimensions already agree. Guard against a mid-batch error.
function apply(canvas, edits, data) {
  if (!edits?.length || canvas.readonly || canvas.isDragging) return false;
  const original = new Map(data.nodes.map(n => [n.id, n]));
  const before = edits.map(e => original.get(e.id));
  if (before.some(n => !n || !canvas.nodes.has(n.id) || canvas.nodes.get(n.id).isEditing)) return false;
  const nodes = edits.map((edit, i) => ({ ...before[i], ...edit }));
  try {
    // Import a partial layout as one operation, including the template's
    // section headings. Keep the lock flags, graph, selection and viewport.
    canvas.importData({ nodes }, false);
    for (const n of nodes) {
      const live = canvas.nodes.get(n.id);
      if (live.height !== n.height || live.y !== n.y) throw new Error("resize rejected");
    }
    canvas.requestSave();
    return true;
  } catch (err) {
    canvas.importData({ nodes: before }, false);
    throw err;
  }
}

function signature(data) {
  const styles = data.miroCanvas?.localOverrides;
  return JSON.stringify([data.nodes.map(n => [n.id, n.x, n.y, n.width, n.height,
    n.file, n.subpath, n.text, styles?.[n.id]?.typography, styles?.[n.id]?.locked]),
    data.edges.map(e => [e.fromNode, e.toNode])]);
}

function canFit(app, view) {
  const canvas = view?.canvas;
  const miro = app.plugins.getPlugin("miro-canvas");
  return apiVersion === "1.15.1" && miro?.manifest?.version === "0.3.5" &&
    TARGET.test(view?.file?.path) && canvas?.wrapperEl && canvas.nodes?.get &&
    typeof canvas.getData === "function" && typeof canvas.requestSave === "function" &&
    typeof canvas.importData === "function" &&
    !canvas.readonly;
}

function busy(canvas) {
  return canvas.isDragging || [...canvas.nodes.values()].some(n => n.isEditing);
}

/** Miro Canvas 0.3.5 exposes a single authoring session for the active board. */
function writable(view, session, data) {
  return session?.view === view && session.policy?.valid === true &&
    !session.policy.reviewMode && !data.miroCanvas.settings?.reviewMode &&
    session.isViewing?.() === false && !session.pointerHeld && !session.interactionBlock;
}

function markEditor(state, n, el) {
  const iframe = el?.querySelector("iframe.embed-iframe");
  const body = iframe?.contentDocument?.body;
  if (!body || !body.querySelector(".mod-inside-iframe")) return;
  const css = state.win.getComputedStyle(el.querySelector(".markdown-preview-view") || el);
  const local = state.win.getComputedStyle(state.root);
  const size = n.size.startsWith("var") ? local.getPropertyValue("--font-text-size") : n.size;
  const leading = n.leading.startsWith("var") ? local.getPropertyValue("--line-height-normal") : n.leading;
  const key = [size, leading, css.fontFamily].join("|");
  if (state.editor?.body === body && state.editor.key === key) return;
  state.editor?.remove();
  const style = body.ownerDocument.createElement("style");
  style.textContent = `
    body:has(.markdown-source-view.mod-inside-iframe),
    body .markdown-source-view.mod-inside-iframe,
    body .markdown-source-view.mod-inside-iframe :is(.cm-editor, .cm-scroller, .cm-content, .cm-line) {
      background-color: transparent !important;
      font-family: ${css.fontFamily} !important;
      font-size: ${size} !important;
      line-height: ${leading} !important;
    }`;
  body.appendChild(style);
  state.editor = { body, key, remove: () => style.remove() };
}

// One observer per board. Canvas detaches elements as the viewport moves.
// Track intrinsic sizer changes only, never transformed rectangles or zoom.
function mount(app, view, warn) {
  const canvas = view.canvas, root = canvas.wrapperEl, win = root.ownerDocument.defaultView;
  const state = { app, view, root, win, path: view.file.path, saves: 0, runs: 0 };
  let disposed = false, revision = 0, timer, cache, board, key, lastStamp;
  const watched = new Map();
  const liveHeights = new Map();
  const valid = () => !disposed && view.canvas === canvas && view.file?.path === state.path &&
    canFit(app, view) && root.isConnected;
  function schedule(invalidate = false) {
    if (disposed) return;
    if (invalidate) {
      revision++;
      cache = null;
      liveHeights.clear();
      state.release?.();
    }
    win.clearTimeout(timer);
    timer = win.setTimeout(() => run().catch(error => {
      if (!disposed) {
        warn("layout " + error.name + " " + error.stack?.split("\n")[1]?.trim());
        dispose();
      }
    }), 150);
  }
  const observer = new win.ResizeObserver(entries => {
    if (entries.some(e => e.contentRect.height > 0)) schedule();
  });
  const onFinish = () => schedule();
  const onFontLoad = () => schedule(true);
  const events = ["load", "focusout", "pointerup", "keyup", "change"];
  function unwatch() {
    observer.disconnect();
    for (const [el] of watched) undecorate(el);
    watched.clear();
    state.editor?.remove();
    state.editor = null;
  }
  function watch() {
    const keep = new Set();
    let editing = false;
    for (const n of board.body) {
      const node = canvas.nodes.get(n.id), el = node?.nodeEl;
      if (!el) continue;
      const font = typography(n, board.styles);
      keep.add(el);
      const sizer = node.contentEl?.querySelector(".markdown-preview-view > .markdown-preview-sizer");
      if (!watched.has(el)) decorate(el, font);
      if (node.isEditing) {
        editing = true;
        markEditor(state, font, el);
      }
      if (watched.get(el) !== sizer) {
        const prev = watched.get(el);
        if (prev) observer.unobserve(prev);
        if (sizer) observer.observe(sizer);
      }
      watched.set(el, sizer);
    }
    for (const [el, sizer] of watched) if (!keep.has(el)) {
      if (sizer) observer.unobserve(sizer);
      undecorate(el);
      watched.delete(el);
    }
    if (!editing && state.editor) {
      state.editor.remove();
      state.editor = null;
    }
  }
  function stamp() {
    const s = win.getComputedStyle(root);
    const cards = board.body.map(n => JSON.stringify([n.id, n.width,
      n.file, n.subpath, n.text, typography(n, board.styles)])).sort();
    return [s.getPropertyValue("--font-text-size"), s.getPropertyValue("--line-height-normal"),
      s.getPropertyValue("--font-text"), ...cards].join("|");
  }
  async function run() {
    if (!valid() || !root.clientWidth || !root.clientHeight || canvas.isDragging) return;
    const data = canvas.getData();
    const next = signature(data);
    if (key !== next) {
      board = rowsFor(data);
      key = next;
      if (!board) { unwatch(); lastStamp = null; return; }
    }
    if (!board) return;
    const nextStamp = stamp();
    if (nextStamp !== lastStamp) {
      unwatch();
      revision++;
      cache = null;
      state.release?.();
      liveHeights.clear();
      lastStamp = nextStamp;
    }
    watch();
    if (busy(canvas)) return;
    if (!cache) {
      if (state.release) return;
      const start = revision;
      const current = () => valid() && revision === start;
      const sizes = await measure(state, board, current);
      if (!current() || !sizes) return;
      cache = sizes;
      state.runs++;
      if (busy(canvas) || key !== signature(canvas.getData()) || stamp() !== lastStamp) {
        schedule();
        return;
      }
    }
    const heights = new Map();
    for (const n of board.body) {
      const el = watched.get(canvas.nodes.get(n.id)?.nodeEl);
      // Discard empty and virtualized preview sections. Extra link badges,
      // list indents and theme renderers can increase the actual line count.
      if (el?.isConnected && el.offsetHeight && el.querySelector(":scope > :not(.mod-header, .mod-footer, .markdown-preview-pusher)")) {
        liveHeights.set(n.id, el.offsetHeight);
      }
      const h = Math.max(cache.get(n.id), liveHeights.get(n.id) || 0);
      heights.set(n.id, Math.max(52, h + 28));
    }
    const edits = layout(board, heights);
    const session = app.plugins.getPlugin("miro-canvas")?.m1Session;
    if (valid() && !busy(canvas) && writable(view, session, data) &&
        apply(canvas, edits, data)) state.saves++;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    win.clearTimeout(timer);
    state.release?.();
    unwatch();
    for (const event of events) root.removeEventListener(event, onFinish, true);
    root.ownerDocument.fonts?.removeEventListener("loadingdone", onFontLoad);
  }
  for (const event of events) root.addEventListener(event, onFinish, true);
  root.ownerDocument.fonts?.addEventListener("loadingdone", onFontLoad);
  schedule();
  return Object.assign(state, { schedule, dispose, references: path =>
    board?.body.some(n => n.file === path) });
}

module.exports = class CanvasBlockFit extends Plugin {
  onload() {
    const { workspace, plugins, vault, metadataCache } = this.app;
    const boards = this.boards = new Map();
    let stopped = false;
    const warnings = new Set();
    const warn = part => {
      if (!warnings.has(part)) console.warn("[canvas-block-fit] " + part + " unavailable");
      warnings.add(part);
    };
    const sync = (refresh = false) => {
      if (stopped) return;
      const open = new Set(workspace.getLeavesOfType("canvas").map(l => l.view));
      for (const [view, state] of boards) {
        if (!open.has(view) || !canFit(this.app, view) || state.path !== view.file.path ||
            view.canvas.wrapperEl !== state.root) {
          state.dispose();
          boards.delete(view);
        }
      }
      for (const view of open) {
        try {
          if (!canFit(this.app, view)) continue;
          if (!boards.has(view)) boards.set(view, mount(this.app, view, warn));
          else boards.get(view).schedule(refresh);
        } catch { warn("mount"); }
      }
    };
    this.register(() => {
      stopped = true;
      for (const state of boards.values()) state.dispose();
      boards.clear();
    });
    for (const event of ["layout-change", "active-leaf-change", "file-open"])
      this.registerEvent(workspace.on(event, () => sync()));
    this.registerEvent(workspace.on("css-change", () => sync(true)));
    this.registerEvent(plugins.on("changed", () => sync()));
    this.registerEvent(metadataCache.on("changed", file => {
      for (const state of boards.values()) if (state.references(file.path)) state.schedule(true);
    }));
    this.registerEvent(vault.on("modify", file => {
      for (const state of boards.values()) if (state.path === file.path) state.schedule();
    }));
    workspace.onLayoutReady(() => sync());
  }
};
