const { Plugin } = require("obsidian");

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
      let enabled = true;
      function suggestions(...args) {
        const result = original.apply(this, args);
        if (!enabled) return result;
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
