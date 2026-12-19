const {Plugin} = require("obsidian");

// Keep the editor's actual inputs, icons, links and Pretty Properties pills.
function cardLayout(editor) {
  const values = new Map(editor.properties.map(({key, value}) => [key, value]));
  const cards = [];
  for (const row of editor.propertyListEl.children) {
    const key = row.dataset.propertyKey;
    if (!key || !row.offsetHeight) continue;
    if (/^(title|icon|banner(?:_.*)?|cover|cssclasses|siyuan_.*)$/i.test(key)) continue;
    const value = values.get(key);
    const item = Array.isArray(value) && value.length === 1 ? value[0] : value;
    const date = /^(created|updated|创建时间|更新时间)$/i.test(key);
    const short = key.length <= 3 && item != null && typeof item !== "object" && (typeof item === "boolean" || String(item).length <= 4);
    cards.push([row, date ? "date" : short ? "short" : "wide"]);
  }
  return cards;
}

/** Watch one Markdown pane. The native heading still controls manual collapse. */
function watchProperties(view) {
  const editor = view.metadataEditor;
  const {containerEl, contentEl, headingEl, propertyListEl} = editor;
  const win = containerEl.ownerDocument.defaultView;
  const action = containerEl.createEl("button", {cls:"clickable-icon neo-property-action"});
  action.type = "button";
  headingEl.after(action);
  let file, opened = false, frame = 0, marked = new Map();

  function render(tight, cards = []) {
    const compact = tight && !opened;
    const next = new Map(compact ? cards : []);
    for (const row of marked.keys()) {
      if (!next.has(row)) delete row.dataset.neoCard;
    }
    for (const [row, kind] of next) {
      if (row.dataset.neoCard !== kind) row.dataset.neoCard = kind;
    }
    marked = next;
    containerEl.classList.toggle("neo-properties-tight", tight);
    containerEl.classList.toggle("neo-properties-compact", compact);
    const label = compact ? "展开全部" : "精简显示";
    if (action.textContent !== label) action.textContent = label;
    action.setAttribute("aria-expanded", String(!compact));
  }

  function update() {
    if (file !== view.file) {
      file = view.file;
      opened = false;
    }
    if (!file || view.canShowProperties?.() === false || containerEl.classList.contains("is-collapsed")) {
      render(false);
      return;
    }
    const scroller = containerEl.closest(".cm-scroller, .markdown-preview-view");
    if (!scroller?.clientHeight || !headingEl.offsetHeight) return;
    // Don't move a focused input while typing, including when a soft keyboard opens.
    if (contentEl.matches(":focus-within")) return;
    const height = scroller.clientHeight;
    const top = contentEl.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    const margin = parseFloat(getComputedStyle(containerEl).marginBottom) || 0;
    const reserve = Math.min(260, Math.max(160, height * 0.25));
    const available = height - top - margin - reserve;
    // Read the natural height synchronously, restoring the layout before paint.
    const wasTight = containerEl.classList.contains("neo-properties-tight");
    containerEl.classList.remove("neo-properties-compact");
    const fullHeight = contentEl.scrollHeight;
    const cards = fullHeight > Math.max(95, available + (wasTight ? 0 : 8)) ? cardLayout(editor) : [];
    if (!cards.length) opened = false;
    render(cards.length > 0, cards);
  }

  function schedule() {
    if (frame) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  }

  function toggle() {
    opened = !opened;
    update();
  }

  const observer = new ResizeObserver(schedule);
  for (const el of [view.contentEl, view.inlineTitleEl, containerEl, propertyListEl]) {
    if (el) observer.observe(el);
  }
  const changes = new MutationObserver(schedule);
  changes.observe(propertyListEl, {subtree:true, childList:true, characterData:true});
  action.addEventListener("click", toggle);
  contentEl.addEventListener("focusout", schedule);
  return {
    editor, schedule,
    dispose() {
      changes.disconnect();
      observer.disconnect();
      win.cancelAnimationFrame(frame);
      contentEl.removeEventListener("focusout", schedule);
      action.removeEventListener("click", toggle);
      render(false);
      action.remove();
    },
  };
}

module.exports = class NeoFusion extends Plugin {
  onload() {
    this.app.workspace.onLayoutReady(() => {
      if (!this._loaded) return;
      this.properties = new Map();
      this.register(() => {
        for (const watcher of this.properties.values()) watcher.dispose();
        this.properties.clear();
      });
      this.sync();
      this.registerEvent(this.app.workspace.on("layout-change", () => this.sync()));
      this.registerEvent(this.app.workspace.on("file-open", () => this.syncProperties()));
      this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.syncProperties()));
      this.registerEvent(this.app.metadataCache.on("changed", file => {
        for (const [view, watcher] of this.properties) {
          if (view.file === file) watcher.schedule();
        }
      }));
      this.registerDomEvent(document, "keydown", e => this.navigate(e), true);
    });
  }

  sync() {
    const menus = this.app.internalPlugins?.plugins?.["slash-command"]?.instance?.suggest;
    if (this.menu !== menus) {
      this.menu?.suggestEl?.classList.remove("neo-slash");
      this.menu = menus;
      menus?.suggestEl?.classList.add("neo-slash");
    }
    this.syncVaultProfile();
    this.syncProperties();
  }

  syncProperties() {
    const views = new Set();
    for (const { view } of this.app.workspace.getLeavesOfType("markdown")) {
      const editor = view.metadataEditor;
      if (!editor?.headingEl || !editor.contentEl || !editor.containerEl || !editor.propertyListEl || !Array.isArray(editor.properties)) continue;
      views.add(view);
      if (this.properties.get(view)?.editor !== editor) {
        this.properties.get(view)?.dispose();
        this.properties.set(view, watchProperties(view));
      }
      this.properties.get(view).schedule();
    }
    for (const [view, watcher] of this.properties) {
      if (views.has(view)) continue;
      watcher.dispose();
      this.properties.delete(view);
    }
  }

  syncVaultProfile() {
    if (document.body.classList.contains("is-mobile")) {
      this.restoreVaultProfile();
      return;
    }
    const ribbon =
      this.app.workspace.leftRibbon?.containerEl ||
      document.querySelector(".workspace-ribbon:is(.mod-primary, .mod-left)");
    const leftSplit =
      this.app.workspace.leftSplit?.containerEl ||
      document.querySelector(".workspace-split.mod-left-split");
    const profile =
      leftSplit?.querySelector(".workspace-sidedock-vault-profile") ||
      ribbon?.querySelector(".workspace-sidedock-vault-profile") ||
      document.querySelector(".workspace-sidedock-vault-profile");

    if (!ribbon || !profile) {
      document.body.classList.remove("neo-ribbon-vault-profile");
      return;
    }

    const switcher = profile.querySelector(".workspace-drawer-vault-switcher");
    if (switcher && !switcher.hasAttribute("data-neo-initial")) {
      const name = this.app.vault.getName().trim();
      const first = new Intl.Segmenter().segment(name).containing(0)?.segment;
      switcher.dataset.neoInitial = first?.toUpperCase() || "•";
    }
    this.vaultProfile = profile;
    if (!this.vaultProfileOrigin && profile.parentElement && profile.parentElement !== ribbon) {
      this.vaultProfileOrigin = profile.parentElement;
    }
    if (profile.parentElement !== ribbon) {
      ribbon.appendChild(profile);
    }
    document.body.classList.add("neo-ribbon-vault-profile");
  }

  restoreVaultProfile() {
    document.body.classList.remove("neo-ribbon-vault-profile");
    this.vaultProfile?.querySelector("[data-neo-initial]")?.removeAttribute("data-neo-initial");
    if (
      this.vaultProfile?.isConnected &&
      this.vaultProfileOrigin?.isConnected &&
      this.vaultProfile.parentElement !== this.vaultProfileOrigin
    ) {
      this.vaultProfileOrigin.appendChild(this.vaultProfile);
    }
    this.vaultProfile = null;
    this.vaultProfileOrigin = null;
  }

  navigate(e) {
    if (!this.menu?.isOpen) return;
    if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
    if (!["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(e.key)) return;
    const m = this.menu;
    if (!m?.isOpen || !m.suggestEl?.isConnected || !m.suggestInnerEl?.offsetWidth) return;
    const css = getComputedStyle(m.suggestInnerEl);
    if (css.display !== "grid") return;
    const cols = css.gridTemplateColumns.split(" ").length;
    const list = m.suggestions, n = list?.suggestions?.length, i = list?.selectedItem;
    if (cols < 2 || !n || !(i >= 0 && i < n) || typeof list.setSelectedItem !== "function") return;
    const step = {ArrowUp:-cols,ArrowDown:cols,ArrowLeft:-1,ArrowRight:1}[e.key];
    let next = i+step;
    if (e.key==="ArrowUp" && next<0) next=i+Math.floor((n-1-i)/cols)*cols;
    if (e.key==="ArrowDown" && next>=n) next=i%cols;
    list.setSelectedItem((next+n)%n,e);
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  onunload() {
    this.menu?.suggestEl?.classList.remove("neo-slash");
    this.restoreVaultProfile();
  }
};
