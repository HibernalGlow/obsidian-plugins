const { Plugin, PluginSettingTab, Setting, Notice, apiVersion, editorLivePreviewField } = require("obsidian");
const { ViewPlugin, Decoration } = require("@codemirror/view");
const { syntaxTree } = require("@codemirror/language");

const defaults = {
  shorten: true, scope: "folder", min: 2, include: "", exclude: "/[0-9]+/"
};

function patterns(text) {
  return text.split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(line => {
    const literal = /^\/(.*)\/([a-z]*)$/.exec(line);
    if (literal && /[^imu]/.test(literal[2])) throw Error("只支持 i、m、u 标志");
    return literal ? new RegExp(literal[1], literal[2]) : new RegExp(line, "iu");
  });
}

function directory(path) {
  if (!path || !/\.md$/i.test(path) || /(?:^|\/)(?:assets|模板|_思源原档|[^/]*· 明细)\//.test(path)) return null;
  const end = path.lastIndexOf("/");
  return end < 0 ? "" : path.slice(0, end);
}

// A missing source never implies permission to use the focused pane's dictionary.
function compile(options) {
  const { scope, min } = options;
  if (!["folder", "project", "off"].includes(scope) || !Number.isInteger(min) || min < 1) throw Error("请检查范围和最短长度");
  const include = patterns(options.include), exclude = patterns(options.exclude);
  return (nodes, source, roots, query) => {
    if (scope === "off") return [];
    const folder = directory(source?.path);
    if (folder === null) return [];
    let project = "";
    if (scope === "project" && Array.isArray(roots)) {
      for (const root of roots) {
        if (typeof root === "string" && root.length > project.length &&
            (folder === root || folder.startsWith(root + "/"))) project = root;
      }
    }
    const kept = [];
    for (const node of nodes) {
      const word = (node.canonicalKeyword ?? node.canonical ?? node.value ?? query).trim();
      if (Array.from(word).length < min || exclude.some(re => re.test(word)) ||
          (include.length && !include.some(re => re.test(word)))) continue;
      // FakeLink creates fresh MatchNodes. Never mutate the shared trie or its sets.
      const local = new Set();
      for (const file of node.files) {
        if (file.path === source.path) continue;
        const target = directory(file.path);
        if (target !== null && (project ? target === project || target.startsWith(project + "/") : target === folder))
          local.add(file);
      }
      if (local.size) {
        if (local.size !== node.files.size) node.files = local;
        kept.push(node);
      }
    }
    return kept;
  };
}

// FakeLink 1.24.39 adapter. The specificFile branch resolves an already filtered match.
function attach(cache, owner, key = "getCurrentMatchNodes", onFailure) {
  const original = cache[key];
  if (typeof original !== "function" || original.length !== 4) return;
  const descriptor = Object.getOwnPropertyDescriptor(cache, key);
  let active = true;
  function wrapped(index, own, specific, source) {
    const nodes = original.apply(this, arguments);
    const fuzzy = key === "findFuzzyMatches";
    if (!active || !nodes?.length || (!fuzzy && specific)) return nodes;
    try {
      return owner.filter(nodes, source, this.settings?.scopeCustom, fuzzy ? index : undefined);
    } catch (error) {
      dispose();
      onFailure?.();
      console.warn("[siyuan-references] FakeLink 匹配接口不兼容，已恢复原行为", error.name);
      return nodes;
    }
  }
  function dispose() {
    if (!active) return;
    active = false;
    if (cache[key] !== wrapped) return;
    if (descriptor) Object.defineProperty(cache, key, descriptor);
    else delete cache[key];
  }
  Object.defineProperty(cache, key, { configurable: true, writable: true, value: wrapped });
  return dispose;
}

function findCache(app, plugin) {
  for (const leaf of app.workspace.getLeavesOfType("markdown")) {
    const view = leaf.view;
    for (const entry of view.editor?.cm?.plugins ?? []) {
      if (entry.value?.plugin === plugin && entry.value.linkerCache?.cache) return entry.value.linkerCache.cache;
    }
    for (const child of view.previewMode?._children ?? []) {
      if (child?.plugin === plugin && child.linkerCache?.cache) return child.linkerCache.cache;
    }
  }
}

function refresh(app, plugin) {
  plugin?.updateManager?.update?.(false);
  for (const { view } of app.workspace.getLeavesOfType("markdown")) {
    if (view.getMode?.() === "preview") view.previewMode?.rerender?.(true);
  }
}

function mountAdapter(owner) {
  const { app } = owner;
  let current, failed, release, timer, stopped = false;
  const reset = () => {
    release?.();
    current = release = undefined;
  };
  const sync = () => {
    timer = null;
    if (stopped) return;
    try {
      const plugin = app.plugins?.getPlugin?.("fakelink");
      if (current && current !== plugin) reset();
      if (failed && failed !== plugin) failed = undefined;
      if (!plugin || current || failed || plugin.manifest.version !== "1.24.39" || apiVersion !== "1.15.1") return;
      const cache = findCache(app, plugin);
      if (!cache || cache.settings !== plugin.settings) return;
      const failedMatch = () => { failed = plugin; reset(); };
      const exact = attach(cache, owner, "getCurrentMatchNodes", failedMatch);
      if (!exact) return;
      release = exact;
      const fuzzy = attach(cache, owner, "findFuzzyMatches", failedMatch);
      release = () => { fuzzy?.(); exact(); };
      current = plugin;
      refresh(app, current);
    } catch (error) {
      reset();
      console.warn("[siyuan-references] FakeLink 初始化失败", error.name);
    }
  };
  const schedule = () => {
    if (!stopped && timer == null) timer = setTimeout(sync, 0);
  };
  const discover = () => {
    if (!current && !failed || (current || failed) !== app.plugins?.getPlugin?.("fakelink")) schedule();
  };
  owner.register(() => {
    stopped = true;
    clearTimeout(timer);
    const plugin = current;
    reset();
    if (plugin) refresh(app, plugin);
  });
  for (const event of ["layout-change", "file-open", "post-processor-change"])
    owner.registerEvent(app.workspace.on(event, discover));
  if (app.plugins?.on) owner.registerEvent(app.plugins.on("changed", discover));
  app.workspace.onLayoutReady(schedule);
  return { discover, connected: () => !!current };
}

function pathLength(link) {
  const target = link.split("#", 1)[0];
  const cut = target.lastIndexOf("/") + 1;
  return cut < target.length && !link.includes("|") && !/^[a-z][\w+.-]*:/i.test(target) ? cut : 0;
}

function shortenedText(href, label) {
  const length = pathLength(href);
  if (!length || (label !== href && label !== href.replace(/#/g, " > "))) return;
  return label.slice(length);
}

function shortenReading(root) {
  for (const a of root.querySelectorAll("a.internal-link[data-href]:not([aria-label], .virtual-link-a)")) {
    if (a.closest("code,pre,.metadata-container") || a.childNodes.length !== 1 || a.firstChild.nodeType !== 3) continue;
    const label = shortenedText(a.dataset.href, a.firstChild.data);
    if (label) a.firstChild.data = label;
  }
}

const localLink = Decoration.mark({ class: "sy-ref-local" });
const hideFolder = Decoration.replace({});
function editorMarks(view, shorten) {
  const { state } = view;
  if (!state.field(editorLivePreviewField, false)) return Decoration.none;
  const ranges = [], tree = syntaxTree(state);
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({ from, to, enter({ name, from: start, to: end }) {
      if (name.includes("hmd-internal-link")) {
        if (!shorten || name.includes("link-alias") || name.includes("link-has-alias") || name.includes("hmd-embed")) return;
        if (state.sliceDoc(Math.max(0, start - 2), start) !== "[[" || state.sliceDoc(end, end + 2) !== "]]") return;
        if (state.selection.ranges.some(s => s.from <= end + 2 && s.to >= start - 2)) return;
        const length = pathLength(state.sliceDoc(start, end));
        if (length) ranges.push(hideFolder.range(start, start + length));
      } else if (/(^|_)link(_|$)/.test(name) && !name.includes("formatting") &&
          state.sliceDoc(end, end + 2) === "](" && state.sliceDoc(Math.max(0, start - 1), start) === "[") {
        const dest = state.sliceDoc(end + 2, Math.min(end + 68, state.doc.length));
        if (!/^\s*<?(?:[a-z][\w+.-]*:|\/\/)/i.test(dest)) ranges.push(localLink.range(start, end));
      }
    } });
  }
  return Decoration.set(ranges, true);
}

function editorExtension(owner) {
  return ViewPlugin.fromClass(class {
    constructor(view) {
      owner.adapter?.discover();
      this.decorations = editorMarks(view, owner.options.shorten);
    }
    update(u) {
      if (u.docChanged || u.selectionSet || u.viewportChanged || u.transactions.some(t => t.reconfigured) ||
          syntaxTree(u.startState) !== syntaxTree(u.state))
        this.decorations = editorMarks(u.view, owner.options.shorten);
    }
  }, { decorations: v => v.decorations });
}

class ReferenceSettings extends PluginSettingTab {
  display() {
    const el = this.containerEl, plugin = this.plugin;
    el.empty();
    const draft = { ...plugin.options };
    new Setting(el).setName("收起文档路径").setDesc("实时预览与阅读视图只显示文档名。编辑链接时展开，保留别名和锚点。")
      .addToggle(t => t.setValue(draft.shorten).onChange(v => draft.shorten = v));
    new Setting(el).setName("虚拟引用范围").setDesc(plugin.adapter?.connected()
      ? "同项目按 FakeLink 自定义范围匹配。未划分的目录只匹配同目录。"
      : "等待兼容的 FakeLink 和 Markdown 视图。连接前由 FakeLink 自身的规则控制。")
      .addDropdown(d => d.addOptions({ folder: "仅同目录", project: "同项目（含子目录）", off: "关闭虚拟引用" })
        .setValue(draft.scope).onChange(v => draft.scope = v));
    new Setting(el).setName("最短词长").setDesc("按字符数计算，包含中文。")
      .addText(t => t.setValue(String(draft.min)).onChange(v => draft.min = Number(v)));
    for (const [id, name, desc] of [
      ["include", "仅匹配正则", "留空允许所有候选词。每行一条，支持 /表达式/i 或直接写表达式。"],
      ["exclude", "排除正则", "优先排除命中任一规则的词。默认跳过所有含数字的词。"]
    ]) new Setting(el).setName(name).setDesc(desc)
      .addTextArea(t => t.setValue(draft[id]).onChange(v => draft[id] = v));
    const message = el.createDiv({ attr: { role: "status" } });
    new Setting(el).addButton(b => b.setButtonText("保存并应用").setCta().onClick(async () => {
      try {
        const filter = compile(draft), options = { ...draft };
        await plugin.saveData(options);
        plugin.options = options;
        plugin.filter = filter;
        plugin.extensions.splice(0, 1, editorExtension(plugin));
        plugin.app.workspace.updateOptions();
        refresh(plugin.app, plugin.app.plugins?.getPlugin?.("fakelink"));
        message.setText("已保存并应用");
      } catch (error) { message.setText("未能应用，请检查设置。" + error.message); }
    }));
  }
}

module.exports = class SiyuanReferences extends Plugin {
  async onload() {
    try {
      this.options = { ...defaults, ...await this.loadData() };
      this.filter = compile(this.options);
    } catch {
      this.options = { ...defaults };
      this.filter = compile(defaults);
      new Notice("思源引用设置无效，已使用默认规则。");
    }
    try { this.adapter = mountAdapter(this); }
    catch (error) { console.warn("[siyuan-references] FakeLink 接入失败", error.name); }
    this.extensions = [editorExtension(this)];
    this.registerEditorExtension(this.extensions);
    this.registerMarkdownPostProcessor(root => {
      this.adapter?.discover();
      if (this.options.shorten) shortenReading(root);
    }, 100);
    this.addSettingTab(new ReferenceSettings(this.app, this));
  }
};
