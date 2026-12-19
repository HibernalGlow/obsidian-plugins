const {Plugin} = require("obsidian");

module.exports = class NeoFusion extends Plugin {
  onload() {
    this.app.workspace.onLayoutReady(() => {
      if (!this._loaded) return;
      this.sync();
      this.registerEvent(this.app.workspace.on("layout-change", () => this.sync()));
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
  }
};
