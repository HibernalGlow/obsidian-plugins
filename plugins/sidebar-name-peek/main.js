const { Plugin, PluginSettingTab, Setting } = require("obsidian");

const DELAY = 125;
const CONTROLS = 'button, input, textarea, a, [role="button"], [contenteditable]:not([contenteditable="false"]), .clickable-icon, .collapse-icon';
const EDITING = 'input, textarea, [contenteditable]:not([contenteditable="false"])';

/**
 * @typedef {{row: HTMLElement, label: HTMLElement, beside: boolean, tag?: HTMLElement}} Match
 * @typedef {{id: string, title: string, view: string,
 *   match: (target: Element) => Match | null}} Adapter
 * Each adapter only reads its own view. Unknown markup is a no-op.
 */

/** @type {Adapter[]} */
const adapters = [
  {
    id: "explorer", title: "文件列表", view: "file-explorer",
    match(target) {
      if (target.closest(".qt-handle, .qt-dragging, .sy-tree-icon")) return null;
      const row = target.closest(".nav-files-container :is(.nav-file-title, .nav-folder-title)");
      const label = row?.querySelector(":scope > :is(.nav-file-title-content, .nav-folder-title-content)");
      if (!label) return null;
      // Only a plain, matching file extension can travel with the name.
      // Leave other badges and controls in view, even alongside a native tag.
      let tag;
      for (let el = label.nextElementSibling; el; el = el.nextElementSibling) {
        // Row-end buttons and the Quiet Tree grip stay in place and keep
        // receiving pointer events; the overlay clears as soon as they are hit.
        if (el.matches(".qt-handle") || el.matches("button")) continue;
        const ext = el.textContent?.trim().toLowerCase();
        if (tag || !el.matches("div.nav-file-tag") || el.childElementCount
          || el.matches(CONTROLS + ", [role], [tabindex], [draggable], [onclick]")
          || !ext || !row.dataset.path?.toLowerCase().endsWith("." + ext)) {
          return { row, label, beside: true };
        }
        tag = el;
      }
      return { row, label, beside: false, tag };
    },
  },
  {
    id: "folderGit", title: "Folder Git 变更列表", view: "folder-git-source-control",
    match(target) {
      if (target.closest(".folder-git-file-actions")) return null;
      const row = target.closest(".folder-git-file-item");
      const label = row?.querySelector(":scope > .folder-git-file-name");
      if (!label?.querySelector(".folder-git-file-basename")) return null;
      return { row, label, beside: !!row.querySelector(".folder-git-file-actions") };
    },
  },
];

function resolve(adapter, root, target) {
  if (!target?.closest || !root.contains(target) || target.closest(CONTROLS)) return null;
  const found = adapter.match(target);
  if (!found || !root.contains(found.row) || found.row.querySelector(EDITING)) return null;
  return found;
}

// Clip only the newly revealed area. Scaling the element would distort the
// existing glyphs. Reversing the same animation avoids a jump on early exit.
function animateName(popup, hidden, parts) {
  const win = popup.ownerDocument.defaultView;
  const animations = [];
  const reduced = () => win.matchMedia("(prefers-reduced-motion: reduce)").matches
    || popup.ownerDocument.body.classList.contains("no-animations");
  if (popup.animate && !reduced() && hidden > 0) {
    const duration = Math.min(200, Math.round(130 + hidden * 0.22));
    const timing = { duration, easing: "cubic-bezier(.2,.75,.25,1)", fill: "both" };
    animations.push(popup.animate([
      { clipPath: "inset(0px " + hidden + "px 0px 0px round 5px)" },
      { clipPath: "inset(0px 0px 0px 0px round 5px)" },
    ], timing));
    if (parts) {
      // Keep the tag readable throughout the reveal without reflowing the row.
      animations.push(parts.name.animate([
        { clipPath: "inset(0px " + hidden + "px 0px 0px)" },
        { clipPath: "inset(0px)" },
      ], timing), parts.tag.animate([
        { transform: "translateX(-" + hidden + "px)" },
        { transform: "translateX(0px)" },
      ], timing));
    }
  }
  return {
    close(done) {
      if (!animations[0]?.currentTime || reduced()) return done();
      animations[0].onfinish = done;
      for (const animation of animations) {
        animation.playbackRate = -2;
        animation.play();
      }
    },
    remove() {
      for (const animation of animations) {
        animation.onfinish = null;
        animation.cancel();
      }
      popup.remove();
    },
  };
}

// Copy only display properties. Never move a host node or give the copy
// Obsidian's tag class, which other plugins may target.
function appendName(popup, text, source, box) {
  const doc = popup.ownerDocument;
  if (source) {
    const rect = source.getBoundingClientRect();
    const style = doc.defaultView.getComputedStyle(source);
    if (rect.width && rect.height && style.visibility === "visible" && style.opacity !== "0") {
      const name = doc.createElement("span");
      name.textContent = text;
      const tag = doc.createElement("span");
      tag.className = "sidebar-name-peek-tag";
      tag.textContent = source.textContent;
      tag.style.marginLeft = Math.max(0, rect.left - box.right) + "px";
      for (const key of ["font", "color", "letterSpacing", "textTransform", "padding",
        "border", "borderRadius", "backgroundColor", "opacity"]) tag.style[key] = style[key];
      popup.append(name, tag);
      return { name, tag };
    }
  }
  popup.textContent = text;
}

// Keep the original icon, guides and indentation in place. Use the same
// document as the view, including when it lives in a pop-out window.
function showName({ row, label, beside, tag }) {
  const doc = row.ownerDocument;
  const win = doc.defaultView;
  if (!row.isConnected || !label.clientHeight || label.scrollWidth <= label.clientWidth) return;
  const text = label.textContent;
  if (!text?.trim()) return;
  const bounds = row.getBoundingClientRect();
  const box = label.getBoundingClientRect();
  if (!bounds.height || box.bottom <= 0 || box.top >= win.innerHeight) return;
  const style = win.getComputedStyle(label);
  if (style.overflowX === "visible" || style.visibility !== "visible") return;
  const popup = doc.createElement("div");
  popup.className = "sidebar-name-peek";
  popup.setAttribute("aria-hidden", "true");
  const parts = appendName(popup, text, tag, box);
  const gap = 6;
  const pad = beside ? 9 : 2;
  let left = beside ? bounds.right : box.left - pad;
  let top = bounds.top;
  const width = win.innerWidth - gap * 2;
  if (width <= 0) return;
  Object.assign(popup.style, {
    font: style.font, color: style.color, letterSpacing: style.letterSpacing,
    textTransform: style.textTransform, direction: style.direction,
    paddingLeft: pad + "px", minHeight: bounds.height + "px",
    borderRadius: win.getComputedStyle(row).borderRadius || "var(--radius-s)",
    maxWidth: width + "px",
  });
  doc.body.appendChild(popup);
  try {
    const size = popup.getBoundingClientRect();
    const rightLimit = win.innerWidth - gap - size.width;
    if (left > rightLimit) {
      // A right dock or very long name may need the space below the row.
      // Never shift the preview across the original buttons.
      left = Math.max(gap, rightLimit);
      top = bounds.bottom + size.height < win.innerHeight - gap
        ? bounds.bottom : bounds.top - size.height;
    }
    const inline = !beside && left <= rightLimit && top === bounds.top;
    const visible = inline ? Math.max(0, box.right - left) : 0;
    const hidden = inline && parts
      ? parts.name.getBoundingClientRect().width - box.width
      : size.width - visible;
    popup.style.left = Math.max(gap, left) + "px";
    popup.style.top = Math.max(gap, Math.min(top, win.innerHeight - gap - size.height)) + "px";
    return animateName(popup, hidden, inline && parts);
  } catch (error) {
    popup.remove();
    throw error;
  }
}

/** @param {{root: HTMLElement, adapter: Adapter}} context
 *  @returns {() => void} Idempotent disposal for one view and adapter. */
function mount({ root, adapter }) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const lifetime = new win.AbortController();
  let hover, timer, popup, changes, resize, session, closing;

  function clear() {
    win.clearTimeout(timer);
    win.clearTimeout(closing);
    changes?.disconnect();
    resize?.disconnect();
    session?.abort();
    popup?.remove();
    hover = timer = popup = changes = resize = session = closing = null;
  }
  function dispose() {
    lifetime.abort();
    clear();
  }
  function guard(fn) {
    return event => {
      if (lifetime.signal.aborted) return;
      try {
        fn(event);
      } catch (error) {
        dispose();
        console.warn("[sidebar-name-peek] Disabled view adapter", adapter.id, error);
      }
    };
  }

  const reveal = guard(() => {
    if (!hover) return;
    const current = resolve(adapter, root, hover.target);
    if (current?.label !== hover.label || current.row !== hover.row) return clear();
    popup = showName(current);
    if (!popup) return clear();
    changes = new win.MutationObserver(clear);
    changes.observe(current.row, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ["data-path", "contenteditable", "hidden"],
    });
    // Also covers removed or hidden rows in a virtualized tree.
    const initial = current.label.getBoundingClientRect();
    const active = session;
    resize = new win.ResizeObserver(guard(() => {
      if (active !== session) return;
      const box = current.label.getBoundingClientRect();
      if (!current.row.isConnected || ["x", "y", "width", "height"].some(k => box[k] !== initial[k])) clear();
    }));
    resize.observe(current.label);
    resize.observe(root);
  });

  function enter(event) {
    if (event.pointerType === "touch" || event.buttons) return clear();
    const match = resolve(adapter, root, event.target);
    if (!match) return clear();
    if (hover?.label === match.label) {
      hover.target = event.target;
      return;
    }
    clear();
    hover = { ...match, target: event.target };
    session = new win.AbortController();
    const options = { signal: session.signal, capture: true, passive: true };
    for (const type of ["scroll", "pointerdown", "pointercancel", "dragstart", "contextmenu", "keydown", "focusin", "visibilitychange"]) {
      doc.addEventListener(type, clear, options);
    }
    win.addEventListener("blur", clear, options);
    win.addEventListener("resize", clear, options);
    timer = win.setTimeout(reveal, DELAY);
  }
  function leave(event) {
    if (!hover) return;
    const next = event.relatedTarget?.nodeType ? event.relatedTarget : null;
    if (hover.row.contains(next)) return;
    if (!next || !popup || root.contains(next)) return clear();
    hover = null;
    // Bound cleanup even if the window stops presenting animation frames.
    closing = win.setTimeout(clear, 130);
    popup.close(clear);
  }
  const options = { signal: lifetime.signal, passive: true, capture: true };
  try {
    root.addEventListener("pointerover", guard(enter), options);
    root.addEventListener("pointerout", guard(leave), options);
    return dispose;
  } catch (error) {
    dispose();
    throw error;
  }
}

class PeekSettings extends PluginSettingTab {
  display() {
    this.containerEl.empty();
    for (const adapter of adapters) {
      new Setting(this.containerEl).setName(adapter.title).addToggle(toggle => {
        toggle.setValue(this.plugin.enabled(adapter)).onChange(async enabled => {
          this.plugin.settings[adapter.id] = enabled;
          this.plugin.syncViews();
          await this.plugin.saveData(this.plugin.settings);
        });
      });
    }
  }
}

module.exports = class SidebarNamePeek extends Plugin {
  async onload() {
    this.closed = false;
    this.views = new Map();
    this.failed = new WeakSet();
    this.register(() => {
      for (const stop of this.views.values()) stop();
      this.views.clear();
      this.closed = true;
    });
    this.settings = { ...await this.loadData() };
    if (this.closed) return;
    this.addSettingTab(new PeekSettings(this.app, this));
    const sync = () => this.syncViews();
    this.registerEvent(this.app.workspace.on("layout-change", sync));
    this.registerEvent(this.app.workspace.on("active-leaf-change", sync));
    this.app.workspace.onLayoutReady(sync);
  }

  enabled(adapter) {
    return this.settings[adapter.id] !== false;
  }

  syncViews() {
    if (this.closed) return;
    const live = new Set();
    for (const adapter of adapters) {
      if (!this.enabled(adapter)) continue;
      const leaves = this.app.workspace.getLeavesOfType(adapter.view);
      for (const leaf of leaves) {
        if (leaf.isDeferred) continue;
        const root = leaf.view?.containerEl;
        if (!root || root.dataset.type !== adapter.view || this.failed.has(root)) continue;
        live.add(root);
        if (this.views.has(root)) continue;
        try {
          this.views.set(root, mount({ root, adapter }));
        } catch (error) {
          this.failed.add(root);
          console.warn("[sidebar-name-peek] Cannot attach", adapter.id, error);
        }
      }
    }
    for (const [root, stop] of this.views) {
      if (!live.has(root)) {
        stop();
        this.views.delete(root);
      }
    }
  }
};
