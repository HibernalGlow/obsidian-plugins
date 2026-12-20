const { Plugin, apiVersion } = require("obsidian");
const { Decoration, EditorView, ViewPlugin } = require("@codemirror/view");
const { StateEffect, StateField } = require("@codemirror/state");

const setHoverBlock = StateEffect.define();

function buildHighlight(doc, range) {
  if (!range) return Decoration.none;
  const start = Math.max(1, range.first + 1);
  const end = Math.min(doc.lines, range.last + 1);
  if (start > end) return Decoration.none;
  const decorations = [];
  for (let lineNo = start; lineNo <= end; lineNo++) {
    const classes = ["dbl-hover-block"];
    if (lineNo === start) classes.push("dbl-hover-block-first");
    if (lineNo === end) classes.push("dbl-hover-block-last");
    decorations.push(Decoration.line({ class: classes.join(" ") }).range(doc.line(lineNo).from));
  }
  return Decoration.set(decorations);
}

const hoverHighlightField = StateField.define({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    if (tr.docChanged || tr.selection) return Decoration.none;
    for (const effect of tr.effects) {
      if (effect.is(setHoverBlock)) return buildHighlight(tr.state.doc, effect.value);
    }
    return decorations;
  },
  provide: field => EditorView.decorations.from(field),
});

// Dragger 2.2.0 / CM6 in Obsidian 1.15.1. Read only the marker belonging
// to this editor, gutter cell and one-based block start. Ranges are inclusive.
function bounds(cm, handle) {
  if (!cm.dom.contains(handle)) return null;
  const rail = handle.closest(".md-dragger-gutter");
  if (!rail) return null;
  const gutter = cm.plugins?.find?.(p => Array.isArray(p.value?.gutters) &&
    p.value.gutters.some(g => g.dom === rail))?.value.gutters.find(g => g.dom === rail);
  const cell = gutter?.elements?.find?.(e => e.dom === handle.parentElement);
  const start = Number(handle.dataset.blockStart);
  const lines = cell?.markers?.find?.(m => m.block?.lines?.startLine === start)?.block.lines;
  if (!lines || !Number.isInteger(start) || !Number.isInteger(lines.endLine) ||
      start < 1 || start > lines.endLine || lines.endLine > cm.state.doc.lines) return null;
  return { first: start - 1, last: lines.endLine - 1 };
}

// Dragger splits tilde fences into individual handles. Only use a cached
// code section if its opening and closing fences still match the live note.
function includeTildeFence(cache, range) {
  const { view, file, doc } = range;
  if (range.first !== range.last) return range;
  const sections = cache?.getFileCache(file)?.sections;
  if (!sections?.length) return range;
  let lo = 0, hi = sections.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sections[mid].position.start.line <= range.first) lo = mid + 1;
    else hi = mid;
  }
  const section = sections[lo - 1];
  if (section?.type !== "code") return range;
  const first = section.position.start.line, last = section.position.end.line;
  if (last < range.last || last >= doc.lines || first >= last) return range;
  const opening = /^ {0,3}(~{3,})/.exec(view.editor.getLine(first));
  const closing = /^ {0,3}(~{3,})[ \t]*$/.exec(view.editor.getLine(last));
  return opening && closing && closing[1].length >= opening[1].length ? { first, last } : range;
}

function canEdit({ view, file, cm, doc, owner }) {
  return file && view.file === file && view.editor?.cm === cm &&
    view.getMode() === "source" && cm.dom.isConnected && cm.dom.ownerDocument === owner &&
    cm.state.doc === doc && !cm.state.readOnly && cm.contentDOM.isContentEditable &&
    !cm.composing && typeof view.editor.transaction === "function";
}

function insert(view, { first, last }, below) {
  const editor = view.editor;
  const from = below ? { line: last, ch: editor.getLine(last).length } : { line: first, ch: 0 };
  editor.transaction({
    changes: [{ from, text: "\n" }],
    selection: { from: { line: below ? last + 1 : first, ch: 0 } },
  }, "dragger-blank-line");
  editor.focus();
}

function targetFor(app, cm, handle) {
  const instance = app.plugins?.getPlugin?.("dragger");
  if (instance?.manifest?.version !== "2.2.0" || cm.dom.ownerDocument.body.classList.contains("d-dragging") ||
      cm.dom.querySelector(".md-dragger-handle.is-selected")) return null;
  const { ranges, main } = cm.state.selection;
  if (ranges.length !== 1 || (!main.empty &&
      cm.state.doc.lineAt(main.from).number !== cm.state.doc.lineAt(main.to).number)) return null;
  const range = bounds(cm, handle);
  if (!range) return null;
  const view = app.workspace.getLeavesOfType("markdown").find(l => l.view.editor?.cm === cm)?.view;
  const target = { ...range, handle, instance, view, file: view?.file, cm,
    owner: cm.dom.ownerDocument, doc: cm.state.doc };
  return canEdit(target) ? target : null;
}

// Keep both hit areas outside the capsule and outside CM's captured drag
// events. The active badge stays visible when Dragger sees pointerleave.
function render(target, run, hold, leave) {
  const { handle, owner, cm } = target;
  const icon = handle.querySelector(".d-handle-badge")?.getBoundingClientRect();
  const capsule = handle.querySelector(".d-handle-capsule")?.getBoundingClientRect();
  if (!icon?.width || !capsule?.height) return null;
  const layer = owner.createElement("div");
  layer.className = "dbl-insert";
  for (const side of ["above", "below"]) {
    const button = owner.createElement("button");
    button.type = "button";
    button.tabIndex = -1;
    button.dataset.side = side;
    button.setAttribute("aria-label", side === "above" ? "在上方插入空行" : "在下方插入空行");
    button.onpointerenter = e => {
      if (e.pointerType !== "mouse" || e.buttons) return;
      hold();
      layer.dataset.active = side;
    };
    button.onpointerleave = () => {
      delete layer.dataset.active;
      leave();
    };
    button.onpointerdown = e => {
      if (e.button === 0) e.preventDefault();
    };
    button.onclick = e => {
      if (e.button === 0 && !e.ctrlKey) run(side === "below");
    };
    layer.append(button);
  }
  cm.dom.parentElement.append(layer);
  const parent = layer.offsetParent;
  if (!parent) {
    layer.remove();
    return null;
  }
  const rect = parent.getBoundingClientRect();
  layer.style.left = (icon.left + icon.width / 2 - rect.left + parent.scrollLeft - parent.clientLeft) + "px";
  layer.style.top = (capsule.top - rect.top + parent.scrollTop - parent.clientTop) + "px";
  layer.style.height = capsule.height + "px";
  return layer;
}

/** One CM6 ViewPlugin per editor. CM owns destruction on reconfigure/unload. */
function extension(app) {
  return [
    hoverHighlightField,
    ViewPlugin.fromClass(class {
      constructor(cm) {
        this.cm = cm;
        this.win = cm.dom.ownerDocument.defaultView;
        this.highlighted = false;
        this.hold = () => this.win.clearTimeout(this.timer);
        this.setHighlight = range => {
          const active = Boolean(range);
          if (!active && !this.highlighted) return;
          this.highlighted = active;
          if (typeof this.cm.dispatch === "function") {
            this.cm.dispatch({ effects: setHoverBlock.of(range) });
          }
        };
        this.scheduleClear = () => {
          this.win.setTimeout(() => {
            if (!this.target && this.highlighted && this.cm.dom.isConnected) {
              this.setHighlight(null);
            }
          }, 0);
        };
        this.leave = () => {
          this.hold();
          this.timer = this.win.setTimeout(this.hide, 200);
        };
        this.hide = (options = {}) => {
          this.hold();
          const deferClear = Boolean(options?.deferClear);
          const skipClear = Boolean(options?.skipClear);
          if (this.target) {
            this.target.handle.classList.remove("dbl-anchor");
            this.target.handle.removeEventListener("pointerleave", this.leave);
            this.layer.remove();
            this.layer = this.target = null;
          }
          if (!skipClear && this.highlighted) {
            if (deferClear) this.scheduleClear();
            else this.setHighlight(null);
          }
        };
        this.move = event => {
          if (event.pointerType !== "mouse" || event.buttons || this.failed) return;
          const handle = event.target.closest?.(".md-dragger-handle");
          if (!handle) return;
          this.hold();
          if (this.target?.handle === handle) return;
          this.hide({ skipClear: true });
          try {
            const target = targetFor(app, cm, handle);
            if (!target) {
              this.setHighlight(null);
              return;
            }
            const layer = render(target, below => this.run(target, below), this.hold, this.leave);
            if (!layer) {
              this.setHighlight(null);
              return;
            }
            this.layer = layer;
            this.target = target;
            handle.classList.add("dbl-anchor");
            handle.addEventListener("pointerleave", this.leave);
            this.setHighlight(includeTildeFence(app.metadataCache, target));
          } catch { this.fail(); }
        };
        cm.dom.addEventListener("pointermove", this.move);
        cm.dom.addEventListener("pointerdown", this.hide, true);
        cm.scrollDOM.addEventListener("scroll", this.hide);
        this.win.addEventListener("blur", this.hide);
      }
      run(target, below) {
        if (this.target !== target) return;
        this.hide();
        try {
          const live = targetFor(app, this.cm, target.handle);
          if (!live || live.instance !== target.instance || live.view !== target.view ||
              live.first !== target.first || live.last !== target.last || !canEdit(target)) return;
          insert(target.view, includeTildeFence(app.metadataCache, target), below);
        } catch { this.fail(); }
      }
      fail() {
        this.failed = true;
        this.destroy();
        console.warn("[dragger-blank-line] 当前编辑器的 Dragger 适配已暂停，请检查接口。");
      }
      update(update) {
        const stateReset = Boolean(update.docChanged || update.selectionSet);
        if (stateReset) this.highlighted = false;
        if (this.target && (stateReset || update.geometryChanged ||
            update.viewportChanged || !this.target.handle.isConnected)) {
          this.hide({ skipClear: stateReset, deferClear: !stateReset });
        }
      }
      destroy() {
        this.hide({ skipClear: true });
        this.highlighted = false;
        this.cm.dom.removeEventListener("pointermove", this.move);
        this.cm.dom.removeEventListener("pointerdown", this.hide, true);
        this.cm.scrollDOM.removeEventListener("scroll", this.hide);
        this.win.removeEventListener("blur", this.hide);
      }
    }),
  ];
}

module.exports = class DraggerBlankLine extends Plugin {
  onload() {
    if (apiVersion === "1.15.1") this.registerEditorExtension(extension(this.app));
  }
};
