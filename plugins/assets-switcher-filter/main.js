const { Plugin, apiVersion } = require("obsidian");

// Obsidian 1.15.1's inherited picker reads getFiles() for typed queries.
// Project only this call's candidate source. Keep the actual file objects,
// the modal, the link picker and the shared Vault untouched.
function candidateScope(modal) {
  const app = modal.app, vault = app?.vault;
  if (typeof vault?.getFiles !== "function") return modal;
  const local = Object.create(vault, {
    getFiles: { value: () => vault.getFiles().filter(file => !file.path.startsWith("assets/")) }
  });
  const scope = Object.create(app, { vault: { value: local } });
  return Object.create(modal, { app: { value: scope } });
}

function filterAssets(items) {
  if (!Array.isArray(items)) return items;
  return items.filter(item => {
    const path = item.file?.path ?? item.linktext;
    return typeof path !== "string" || !path.startsWith("assets/");
  });
}

module.exports = class AssetsSwitcherFilter extends Plugin {
  onload() {
    this.app.workspace.onLayoutReady(() => {
      const core = this.app.internalPlugins.getPluginById("switcher");
      const proto = core?.instance?.QuickSwitcherModal?.prototype;
      const original = proto?.getSuggestions;
      if (typeof original !== "function") {
        console.warn("assets-switcher-filter: 找不到快速切换的候选接口");
        return;
      }

      // Shadow the inherited method on Quick Switcher only. Link completion
      // and other pickers use the same base class and must keep all files.
      const previous = Object.getOwnPropertyDescriptor(proto, "getSuggestions");
      let prefilter = apiVersion === "1.15.1" && !previous && original.length === 1;
      let enabled = true;
      function suggestions(...args) {
        if (!enabled) return original.apply(this, args);
        let result;
        if (prefilter && typeof args[0] === "string" && args[0].trim()) {
          try { result = original.apply(candidateScope(this), args); }
          catch {
            prefilter = false;
            console.warn("[assets-switcher-filter] 已恢复原始候选来源");
            result = original.apply(this, args);
          }
        } else result = original.apply(this, args);
        return result?.then ? result.then(filterAssets) : filterAssets(result);
      }
      Object.defineProperty(proto, "getSuggestions", {
        value: suggestions, configurable: true, writable: true
      });
      this.register(() => {
        enabled = false;
        if (proto.getSuggestions !== suggestions) return;
        if (previous) Object.defineProperty(proto, "getSuggestions", previous);
        else delete proto.getSuggestions;
      });
    });
  }
};
