const {Plugin} = require("obsidian");

// Read only visible properties. Prefer content over fields already represented
// by the note title and artwork. Keep dates as a separate, compact line.
const labels = new Map(Object.entries({
  created: "创建", updated: "更新", tags: "标签", title: "标题", icon: "图标", banner: "封面",
}));

function summaryFields(editor) {
  const values = new Map(editor.properties.map(({key, value}) => [key, value]));
  const fields = [], dates = [], decoration = [];
  for (const row of editor.propertyListEl.children) {
    const key = row.dataset.propertyKey;
    if (!key || !row.offsetHeight) continue;
    const raw = values.get(key);
    const text = (Array.isArray(raw) ? raw : [raw])
      .filter(item => item != null && typeof item !== "object")
      .map(item => typeof item === "boolean" ? (item ? "是" : "否") : String(item))
      .join(" · ").replace(/\[\[([^\]]+)\]\]/g, (_, link) => link.split("|").pop()).trim();
    if (!text) continue;
    const date = /^(created|updated|创建时间|更新时间)$/i.test(key);
    const name = labels.get(key.toLowerCase()) || key;
    const field = {name, text: date ? text.replace(/^(\d{4}-\d\d-\d\d)[T ].*$/, "$1") : text};
    if (date) dates.push(field);
    else if (/^(title|icon|banner(?:_.*)?|cover|cssclasses|siyuan_.*)$/i.test(key)) decoration.push(field);
    else fields.push(field);
  }
  return {fields: fields.length || dates.length ? fields : decoration, dates};
}

function watchProperties(view) {
  const editor = view.metadataEditor;
  const { containerEl, contentEl, headingEl, propertyListEl } = editor;
  const win = containerEl.ownerDocument.defaultView;
  const originalRole = headingEl.getAttribute("role");
  const originalExpanded = headingEl.getAttribute("aria-expanded");
  let file, opened = false, tight = false, frame = 0, lastSummary;
  const action = headingEl.createSpan({cls:"neo-property-action"});
  const summary = headingEl.createSpan({cls:"neo-property-summary"});
  headingEl.setAttribute("role", "button");

  function render(compact) {
    const collapsed = containerEl.classList.contains("is-collapsed");
    const data = compact ? summaryFields(editor) : null;
    if (data && !data.fields.length && !data.dates.length) {
      tight = compact = false;
    }
    containerEl.classList.toggle("neo-properties-tight", tight && !collapsed);
    containerEl.classList.toggle("neo-properties-compact", compact);
    headingEl.setAttribute("aria-expanded", String(!compact && !collapsed));
    if (!tight || collapsed) return;
    const label = compact ? "展开全部" : "精简显示";
    if (action.textContent !== label) action.textContent = label;
    if (!compact) return;
    const {fields, dates} = data;
    const columns = Math.max(1, Math.min(5, Math.floor(headingEl.clientWidth / 88)));
    const limit = columns * 2;
    const signature = JSON.stringify([columns, fields, dates]);
    if (signature === lastSummary) return;
    lastSummary = signature;
    summary.replaceChildren();
    if (fields.length) {
      const grid = summary.createSpan({cls:"neo-property-grid"});
      grid.style.setProperty("--neo-columns", Math.min(columns, fields.length));
      for (const {name, text} of fields.slice(0, limit)) {
        const item = grid.createSpan({cls:"neo-property-item"});
        item.createSpan({text:name});
        item.createSpan({text});
        item.title = name + "  " + text;
      }
    }
    if (dates.length || fields.length > limit) {
      const line = summary.createSpan({cls:"neo-property-dates"});
      for (const {name, text} of dates.slice(0, 2)) line.createSpan({text:name + " " + text});
      if (fields.length > limit) line.createSpan({text:"+" + (fields.length - limit)});
    }
  }

  function update() {
    if (file !== view.file) {
      file = view.file;
      opened = false;
    }
    if (!file || !headingEl.offsetHeight || !view.contentEl.clientHeight) return;
    if (view.canShowProperties?.() === false || containerEl.classList.contains("is-collapsed")) {
      tight = false;
      render(false);
      return;
    }
    const scroller = containerEl.closest(".cm-scroller, .markdown-preview-view");
    if (!scroller || !scroller.clientHeight) return;
    // Subtract the summary itself to measure the full layout even when compact.
    const height = scroller.clientHeight;
    const top = contentEl.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      + scroller.scrollTop - summary.offsetHeight;
    const margin = parseFloat(getComputedStyle(containerEl).marginBottom) || 0;
    const reserve = Math.min(260, Math.max(160, height * 0.25));
    const available = height - top - margin - reserve;
    tight = contentEl.scrollHeight > 95 && contentEl.scrollHeight > available + (tight ? 0 : 8);
    if (!tight) opened = false;
    if (contentEl.matches(":focus-within")) opened = true;
    render(tight && !opened);
  }

  function schedule() {
    if (frame) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  }

  function toggle(event) {
    const key = event.type === "click" ? "click" : event.key;
    if (event.type !== "click" && (event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey)) return;
    if (!["click", "Enter", " ", "ArrowRight", "ArrowLeft"].includes(key)) return;
    if (tight && !containerEl.classList.contains("is-collapsed")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      opened = key === "ArrowRight" || (key !== "ArrowLeft" && !opened);
      if (!opened && contentEl.matches(":focus-within")) headingEl.focus({preventScroll:true});
      render(!opened);
    } else if (key === "Enter" || key === " ") {
      event.preventDefault();
      headingEl.click();
    } else {
      opened = key === "ArrowRight" || (key === "click" && containerEl.classList.contains("is-collapsed"));
    }
  }

  const observer = new ResizeObserver(schedule);
  for (const el of [view.contentEl, view.inlineTitleEl, containerEl, propertyListEl]) {
    if (el) observer.observe(el);
  }
  const changes = new MutationObserver(schedule);
  changes.observe(propertyListEl, {subtree:true, childList:true, characterData:true});
  headingEl.addEventListener("click", toggle, true);
  headingEl.addEventListener("keydown", toggle, true);
  return {
    schedule,
    dispose() {
      changes.disconnect();
      observer.disconnect();
      win.cancelAnimationFrame(frame);
      headingEl.removeEventListener("click", toggle, true);
      headingEl.removeEventListener("keydown", toggle, true);
      containerEl.classList.remove("neo-properties-compact", "neo-properties-tight");
      summary.remove();
      action.remove();
      for (const [name, value] of [["role", originalRole], ["aria-expanded", originalExpanded]]) {
        if (value === null) headingEl.removeAttribute(name);
        else headingEl.setAttribute(name, value);
      }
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
      if (!this.properties.has(view)) this.properties.set(view, watchProperties(view));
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
