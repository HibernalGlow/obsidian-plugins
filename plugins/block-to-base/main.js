"use strict";

const {
  Plugin,
  FuzzySuggestModal,
  Notice,
  PluginSettingTab,
  Setting,
  Modal,
  Menu,
  MarkdownView,
  Platform,
  TFile,
  normalizePath,
} = require("obsidian");

const DEFAULT_SETTINGS = {
  stubFolderSuffix: " · 明细",
  openStubAfterAdd: false,
  openBaseAfterAdd: false,
  confirmTitleBeforeCreate: false,
  integrateDraggerMenu: true,
  includeEditorMenuSubmenu: true,
  recentBases: [],
};

const BLOCK_ID_SUFFIX_RE = /\s+\^([a-zA-Z0-9-]+)\s*$/;
const STANDALONE_BLOCK_ID_RE = /^\s*\^([a-zA-Z0-9-]+)\s*$/;
const INVALID_FILENAME_RE = /[\\/:*?"<>|\r\n\t]+/g;

function pad2(n) {
  return String(n).padStart(2, "0");
}

function generateSiYuanStyleId() {
  const now = new Date();
  const stamp =
    now.getFullYear() +
    pad2(now.getMonth() + 1) +
    pad2(now.getDate()) +
    pad2(now.getHours()) +
    pad2(now.getMinutes()) +
    pad2(now.getSeconds());
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let rand = "";
  for (let i = 0; i < 7; i++) {
    rand += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `${stamp}-${rand}`;
}

function formatLocalIsoNow() {
  const now = new Date();
  return (
    now.getFullYear() +
    "-" +
    pad2(now.getMonth() + 1) +
    "-" +
    pad2(now.getDate()) +
    "T" +
    pad2(now.getHours()) +
    ":" +
    pad2(now.getMinutes()) +
    ":" +
    pad2(now.getSeconds())
  );
}

function cleanTitleFromMarkdown(rawText, fallbackId) {
  const firstLine = (rawText || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith("```"));

  if (!firstLine) return fallbackId;

  let text = firstLine
    .replace(BLOCK_ID_SUFFIX_RE, "")
    .replace(/^>\s*(\[![^\]]+\][+-]?\s*)?/, "")
    .replace(/^(\s*[-*+]|\s*\d+\.)\s+(\[[ xX]\]\s+)?/, "")
    .replace(/^#{1,6}\s+/, "")
    .replace(/<[^>]+>/g, "")
    .replace(/!\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, alias) => alias || target)
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, alias) => alias || target)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/==|\*\*|__|~~|`/g, "")
    .replace(/\u200b/g, "")
    .trim();

  text = text.replace(INVALID_FILENAME_RE, " ").replace(/\s+/g, " ").trim();
  text = text.replace(/^\.+/, "").trim();

  if (!text) return fallbackId;
  if (text.length > 64) {
    text = text.slice(0, 64).trim();
  }
  return text;
}

function yamlScalar(val) {
  if (typeof val === "boolean" || typeof val === "number") {
    return String(val);
  }
  const str = String(val ?? "");
  return JSON.stringify(str);
}

function parseBaseMetadata(file, content, stubSuffix) {
  const avMatch = content.match(/siyuan_av\.contains\(["']([^"']+)["']\)/);
  const avId = avMatch ? avMatch[1] : null;

  const tags = [];
  const tagRe = /file\.hasTag\(["']([^"']+)["']\)/g;
  let tm;
  while ((tm = tagRe.exec(content)) !== null) {
    const t = tm[1].replace(/^#/, "").trim();
    if (t && !tags.includes(t)) tags.push(t);
  }

  let filterFolder = null;
  const folderMatch = content.match(/file\.inFolder\(["']([^"']+)["']\)/);
  if (folderMatch) {
    filterFolder = folderMatch[1].replace(/^\/+|\/+$/g, "");
  }

  const extraProps = {};
  const viewsIdx = content.search(/^views\s*:/m);
  const headerPart = viewsIdx >= 0 ? content.slice(0, viewsIdx) : content;
  const eqRe = /(?:note\.)?([A-Za-z0-9_\u4e00-\u9fff-]+)\s*==\s*(?:"([^"]+)"|'([^']+)'|(true|false))/g;
  let em;
  while ((em = eqRe.exec(headerPart)) !== null) {
    const key = em[1];
    if (["file", "formula", "this"].includes(key)) continue;
    const rawVal = em[2] ?? em[3] ?? em[4];
    if (rawVal === "true") extraProps[key] = true;
    else if (rawVal === "false") extraProps[key] = false;
    else extraProps[key] = rawVal;
  }

  const parentDir = file.parent && file.parent.path !== "/" ? file.parent.path : "";
  const defaultStubDir = parentDir
    ? normalizePath(`${parentDir}/${file.basename}${stubSuffix}`)
    : normalizePath(`${file.basename}${stubSuffix}`);

  const stubDir = filterFolder || defaultStubDir;

  return {
    file,
    name: file.basename,
    path: file.path,
    avId,
    tags,
    extraProps,
    stubDir,
  };
}

function isInFencedCodeBlock(editor, lineNum) {
  let inFence = false;
  let fenceChar = "";
  let fenceStart = -1;
  for (let i = 0; i <= lineNum; i++) {
    const m = editor.getLine(i).match(/^\s*(`{3,}|~{3,})/);
    if (m) {
      if (!inFence) {
        inFence = true;
        fenceChar = m[1][0];
        fenceStart = i;
      } else if (m[1][0] === fenceChar) {
        if (i === lineNum) {
          return { inFence: true, start: fenceStart, end: i };
        }
        inFence = false;
        fenceChar = "";
        fenceStart = -1;
      }
    }
  }
  if (!inFence) return { inFence: false };
  const total = editor.lineCount();
  let end = total - 1;
  for (let i = lineNum + 1; i < total; i++) {
    const m = editor.getLine(i).match(/^\s*(`{3,}|~{3,})/);
    if (m && m[1][0] === fenceChar) {
      end = i;
      break;
    }
  }
  return { inFence: true, start: fenceStart, end };
}

function resolveTargetLine(editor, explicitLine) {
  const totalLines = editor.lineCount();
  let lineNum =
    typeof explicitLine === "number" && explicitLine >= 0 && explicitLine < totalLines
      ? explicitLine
      : editor.getCursor("from").line;
  let lineText = editor.getLine(lineNum);
  if (!lineText.trim() && lineNum > 0 && editor.getLine(lineNum - 1).trim()) {
    lineNum -= 1;
    lineText = editor.getLine(lineNum);
  }
  if (!lineText.trim()) return null;
  return { lineNum, lineText };
}

function getBlockRange(editor, explicitLine) {
  const resolved = resolveTargetLine(editor, explicitLine);
  if (!resolved) return null;
  const { lineNum, lineText } = resolved;
  const totalLines = editor.lineCount();

  const fence = isInFencedCodeBlock(editor, lineNum);
  if (fence.inFence) {
    return { start: fence.start, end: fence.end, kind: "fence", sampleText: editor.getLine(fence.start + 1) || lineText };
  }

  if (/^\s*\|/.test(lineText)) {
    let start = lineNum;
    let end = lineNum;
    while (start > 0 && /^\s*\|/.test(editor.getLine(start - 1))) start -= 1;
    while (end + 1 < totalLines && /^\s*\|/.test(editor.getLine(end + 1))) end += 1;
    return { start, end, kind: "table", sampleText: editor.getLine(start) };
  }

  if (/^\s*>/.test(lineText)) {
    let start = lineNum;
    let end = lineNum;
    while (start > 0 && /^\s*>/.test(editor.getLine(start - 1))) start -= 1;
    while (end + 1 < totalLines && /^\s*>/.test(editor.getLine(end + 1))) end += 1;
    return { start, end, kind: "quote", sampleText: editor.getLine(start) };
  }

  return { start: lineNum, end: lineNum, kind: "inline", sampleText: lineText };
}

function findStandaloneBlockIdAfter(editor, endLine) {
  const total = editor.lineCount();
  let i = endLine + 1;
  while (i < total && editor.getLine(i).trim() === "") {
    i += 1;
  }
  if (i < total) {
    const m = editor.getLine(i).match(STANDALONE_BLOCK_ID_RE);
    if (m) return m[1];
  }
  return null;
}

function insertStandaloneBlockIdAfter(editor, endLine, blockId) {
  const lineText = editor.getLine(endLine);
  const total = editor.lineCount();
  const nextLine = endLine + 1 < total ? editor.getLine(endLine + 1) : null;
  const suffix = nextLine !== null && nextLine.trim() === "" ? `\n\n^${blockId}` : `\n\n^${blockId}\n`;
  editor.replaceRange(suffix, { line: endLine, ch: lineText.length });
}

function ensureBlockIdOnEditor(editor, explicitLine) {
  const range = getBlockRange(editor, explicitLine);
  if (!range) return null;

  if (range.kind === "fence" || range.kind === "table" || range.kind === "quote") {
    const existing = findStandaloneBlockIdAfter(editor, range.end);
    const blockId = existing || generateSiYuanStyleId();
    if (!existing) {
      insertStandaloneBlockIdAfter(editor, range.end, blockId);
    }
    return { blockId, sampleText: range.sampleText };
  }

  const lineText = editor.getLine(range.start);
  const inlineMatch = lineText.match(BLOCK_ID_SUFFIX_RE);
  if (inlineMatch) {
    return { blockId: inlineMatch[1], sampleText: lineText };
  }

  const standaloneExisting = findStandaloneBlockIdAfter(editor, range.start);
  if (standaloneExisting) {
    return { blockId: standaloneExisting, sampleText: lineText };
  }

  const blockId = generateSiYuanStyleId();
  editor.setLine(range.start, `${lineText.replace(/\s+$/, "")} ^${blockId}`);
  return { blockId, sampleText: lineText };
}

// Dragger 2.2.0 takes a document-wide touch lock even for the two synchronous
// mouse-down states (holding and ready_to_drag). Leave subsequent events alone.
function deferMouseLock(cm, event) {
  const shell = cm.plugins?.find?.(({ value }) =>
    value?.view === cm && value.lockedDocument === null &&
    typeof value.setLock === "function" && typeof value.consume === "function" &&
    typeof value.onTouchMove === "function" && "lastPress" in value
  )?.value;
  if (!shell || Object.hasOwn(shell, "setLock") || !Object.isExtensible(shell)) return;
  const original = shell.setLock;
  function duringPress(locked) {
    if (locked && event.currentTarget === cm.dom && event.eventPhase === 1) return;
    return original.call(this, locked);
  }
  shell.setLock = duringPress;
  // A microtask can run between capture listeners on a native pointer event.
  setTimeout(() => {
    if (shell.setLock === duringPress) delete shell.setLock;
  }, 0);
}

function isDraggerRoot(menu) {
  // Obsidian attaches the item DOM to the menu only during sort(), after
  // showAtPosition starts. The title fragments already exist on the items.
  return menu.items?.some((item) =>
    item.titleEl?.querySelector(".d-block-type-submenu-title-label")
  );
}

class BasePickerModal extends FuzzySuggestModal {
  constructor(app, bases, recentPaths, onChoose) {
    super(app);
    this.bases = bases;
    this.recentPaths = recentPaths || [];
    this.onChoose = onChoose;
    this.setPlaceholder("搜索并选择目标数据库 (.base)...");
  }

  getItems() {
    const recentOrder = new Map();
    this.recentPaths.forEach((p, idx) => recentOrder.set(p, idx));
    return [...this.bases].sort((a, b) => {
      const ra = recentOrder.has(a.path) ? recentOrder.get(a.path) : Number.MAX_SAFE_INTEGER;
      const rb = recentOrder.has(b.path) ? recentOrder.get(b.path) : Number.MAX_SAFE_INTEGER;
      if (ra !== rb) return ra - rb;
      return a.name.localeCompare(b.name, "zh-Hans-CN");
    });
  }

  getItemText(item) {
    return `${item.name} ${item.path}`;
  }

  renderSuggestion(match, el) {
    const item = match.item;
    const container = el.createDiv({ cls: "block-to-base-suggestion" });
    const titleRow = container.createDiv({ cls: "block-to-base-suggestion-title" });
    titleRow.createSpan({ text: item.name });
    if (this.recentPaths.includes(item.path)) {
      titleRow.createSpan({ text: "最近", cls: "block-to-base-badge" });
    }
    if (item.avId) {
      titleRow.createSpan({ text: "思源库", cls: "block-to-base-badge" });
    }
    const dirPath = item.file.parent && item.file.parent.path !== "/" ? item.file.parent.path : "/";
    container.createDiv({ text: dirPath, cls: "block-to-base-suggestion-path" });
  }

  onChooseItem(item) {
    this.onChoose(item);
  }
}

class TitleConfirmModal extends Modal {
  constructor(app, baseName, defaultTitle, onSubmit) {
    super(app);
    this.baseName = baseName;
    this.defaultTitle = defaultTitle;
    this.onSubmit = onSubmit;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: `添加到「${this.baseName}」` });

    const input = contentEl.createEl("input", {
      type: "text",
      value: this.defaultTitle,
      cls: "block-to-base-title-input",
    });

    const actions = contentEl.createDiv({ cls: "block-to-base-modal-actions" });
    const cancelBtn = actions.createEl("button", { text: "取消" });
    const okBtn = actions.createEl("button", { text: "添加", cls: "mod-cta" });

    const submit = () => {
      const cleaned = cleanTitleFromMarkdown(input.value, this.defaultTitle);
      this.close();
      this.onSubmit(cleaned);
    };

    cancelBtn.addEventListener("click", () => this.close());
    okBtn.addEventListener("click", submit);
    input.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter") {
        evt.preventDefault();
        submit();
      }
    });

    setTimeout(() => {
      input.focus();
      input.select();
    }, 10);
  }

  onClose() {
    this.contentEl.empty();
  }
}

class BlockToBaseSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("整合到 Dragger 块菜单")
      .setDesc("点击 Dragger 左侧块手柄弹出块菜单时，自动追加「添加到数据库…」「复制块嵌入」「折叠/展开」「提取为新笔记」等常用块操作。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.integrateDraggerMenu)
          .onChange(async (value) => {
            this.plugin.settings.integrateDraggerMenu = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("在块菜单中聚合其他插件右键菜单")
      .setDesc("在 Dragger 块菜单底部增加「更多右键菜单 ▸」子菜单，自动收纳 Copy Link、Editing Toolbar、Easy Typing 等插件注册的编辑器右键项。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.includeEditorMenuSubmenu)
          .onChange(async (value) => {
            this.plugin.settings.includeEditorMenuSubmenu = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("明细存根目录后缀")
      .setDesc("当目标 .base 未指定文件夹过滤时，默认在其同级创建「<库名><后缀>」目录存放块存根笔记。")
      .addText((text) =>
        text
          .setPlaceholder(" · 明细")
          .setValue(this.plugin.settings.stubFolderSuffix)
          .onChange(async (value) => {
            this.plugin.settings.stubFolderSuffix = value || " · 明细";
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("添加前确认记录标题")
      .setDesc("开启后，选完目标数据库会弹窗让你修改明细笔记标题；关闭则直接一键创建。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.confirmTitleBeforeCreate)
          .onChange(async (value) => {
            this.plugin.settings.confirmTitleBeforeCreate = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("添加后打开明细笔记")
      .setDesc("创建块存根笔记后在新标签页中打开，方便立即填写数据库字段。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.openStubAfterAdd)
          .onChange(async (value) => {
            this.plugin.settings.openStubAfterAdd = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("添加后打开目标数据库")
      .setDesc("创建完成后在侧边新标签页打开目标 .base 数据库视图。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.openBaseAfterAdd)
          .onChange(async (value) => {
            this.plugin.settings.openBaseAfterAdd = value;
            await this.plugin.saveSettings();
          })
      );
  }
}

class BlockToBasePlugin extends Plugin {
  async onload() {
    await this.loadSettings();
    this._suppressSelfEditorMenu = false;
    this._origShowAtPosition = null;

    this.addSettingTab(new BlockToBaseSettingTab(this.app, this));
    this.installDraggerMenuHook();

    this.addCommand({
      id: "add-current-block-to-base",
      name: "将当前块添加到数据库 (Add block to Base)",
      editorCallback: (editor, view) => {
        if (!view || !view.file) {
          new Notice("请先打开一篇 Markdown 笔记。");
          return;
        }
        this.promptAndAddBlock(editor, view.file);
      },
    });

    this.addCommand({
      id: "copy-current-block-embed",
      name: "复制当前块嵌入 (![[文档#^块ID]])",
      editorCallback: (editor, view) => {
        if (!view || !view.file) return;
        this.copyBlockEmbed(editor, view.file);
      },
    });

    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, view) => {
        if (this._suppressSelfEditorMenu) return;
        if (!view || !view.file) return;
        menu.addItem((item) => {
          item
            .setTitle("添加到数据库…")
            .setIcon("database")
            .onClick(() => {
              this.promptAndAddBlock(editor, view.file);
            });
        });
      })
    );

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        menu.addItem((item) => {
          item
            .setTitle("添加到数据库…")
            .setIcon("database")
            .onClick(() => {
              this.promptAndAddDocument(file);
            });
        });
      })
    );
  }

  onunload() {
    if (this._origShowAtPosition && Menu.prototype.showAtPosition === this._patchedShowAtPosition) {
      Menu.prototype.showAtPosition = this._origShowAtPosition;
    }
    this._origShowAtPosition = null;
    this._patchedShowAtPosition = null;
  }

  installDraggerMenuHook() {
    const plugin = this;
    const orig = Menu.prototype.showAtPosition;
    if (typeof orig !== "function") return;

    const workspace = this.app.workspace;
    const targets = new WeakMap();
    const documents = new Set();
    const onPress = (event) => {
      if (!this.settings.integrateDraggerMenu || event.button !== 0) return;
      const doc = event.currentTarget;
      const handle = event.target.closest?.(".md-dragger-handle[data-block-start]");
      if (!handle) {
        // Dragger's Back item reopens the root at the cursor, keeping the original block.
        if (targets.has(doc) && !event.target.closest?.(".menu")) targets.delete(doc);
        return;
      }
      const dom = handle.closest(".cm-editor");
      const view = workspace.getLeavesOfType("markdown")
        .find((leaf) => leaf.view.editor?.cm?.dom === dom)?.view;
      const line = Number(handle.dataset.blockStart) - 1;
      // A handle in an embedded editor must never redirect edits to the active note.
      targets.set(doc, null);
      if (!view?.file || !Number.isInteger(line) || line < 0 || line >= view.editor.lineCount()) return;
      targets.set(doc, { view, line, file: view.file });
      if (Platform.isDesktop && event.pointerType === "mouse" &&
          this.app.plugins.getPlugin("dragger")?.manifest.version === "2.2.0") {
        deferMouseLock(view.editor.cm, event);
      }
    };
    const attach = (doc) => {
      if (!doc || documents.has(doc)) return;
      documents.add(doc);
      doc.addEventListener("pointerdown", onPress, true);
    };
    const detach = (doc) => {
      if (!documents.delete(doc)) return;
      doc.removeEventListener("pointerdown", onPress, true);
      targets.delete(doc);
    };
    this.register(() => documents.forEach(detach));
    attach(document);
    workspace.iterateAllLeaves((leaf) => attach(leaf.view.containerEl.ownerDocument));
    this.registerEvent(workspace.on("window-open", (_, win) => attach(win.document)));
    this.registerEvent(workspace.on("window-close", (_, win) => detach(win.document)));

    this._origShowAtPosition = orig;
    this._patchedShowAtPosition = function (...args) {
      try {
        if (plugin._patchedShowAtPosition && plugin.settings.integrateDraggerMenu &&
            !this._blockToBaseEnhanced && isDraggerRoot(this)) {
          const target = targets.get(args[1] || document);
          const view = target === undefined ? workspace.getActiveViewOfType(MarkdownView) : target?.view;
          if (view?.file && view.editor && (!target || view.file === target.file)) {
            plugin.enhanceDraggerBlockMenu(this, view, target?.line ?? view.editor.getCursor().line);
            this._blockToBaseEnhanced = true;
          }
        }
      } catch (err) {
        console.warn("[block-to-base] failed enhancing Dragger menu:", err);
      }
      return orig.apply(this, args);
    };

    Menu.prototype.showAtPosition = this._patchedShowAtPosition;
  }

  enhanceDraggerBlockMenu(menu, view, targetLine) {
    const editor = view.editor;

    menu.addSeparator();

    menu.addItem((item) => {
      item
        .setTitle("添加到数据库…")
        .setIcon("database")
        .onClick(() => {
          this.promptAndAddBlock(editor, view.file, targetLine);
        });
    });

    menu.addItem((item) => {
      item
        .setTitle("复制块嵌入")
        .setIcon("file-symlink")
        .onClick(() => {
          this.copyBlockEmbed(editor, view.file, targetLine);
        });
    });

    menu.addItem((item) => {
      item
        .setTitle("折叠 / 展开")
        .setIcon("fold-vertical")
        .onClick(() => {
          if (this.app.workspace.activeLeaf !== view.leaf) this.app.workspace.setActiveLeaf(view.leaf);
          editor.setCursor({ line: targetLine, ch: 0 });
          this.app.commands.executeCommandById("editor:toggle-fold");
        });
    });

    menu.addItem((item) => {
      item
        .setTitle("提取为新笔记")
        .setIcon("file-plus")
        .onClick(() => {
          this.extractBlockToNewNote(editor, view.file, targetLine);
        });
    });

    if (this.settings.includeEditorMenuSubmenu) {
      menu.addItem((item) => {
        item.setTitle("更多右键菜单").setIcon("ellipsis");
        if (typeof item.setSubmenu === "function") {
          const subMenu = item.setSubmenu();
          // Sheets call sort directly. Desktop checks for empty menus before sort.
          const method = menu.presenter?.isSheet ? "sort" : "showAtPosition";
          const show = subMenu[method];
          subMenu[method] = (...args) => {
            subMenu[method] = show;
            this.populateEditorMenu(subMenu, view, targetLine);
            return show.apply(subMenu, args);
          };
        }
      });
    }
  }

  populateEditorMenu(menu, view, line) {
    const editor = view.editor;
    const count = menu.items.length;
    this._suppressSelfEditorMenu = true;
    try {
      const cur = editor.getCursor("from");
      if (cur.line !== line) {
        editor.setCursor({ line, ch: Math.min(cur.ch, editor.getLine(line).length) });
      }
      this.app.workspace.trigger("editor-menu", menu, editor, view);
    } catch (err) {
      console.warn("[block-to-base] failed building editor submenu:", err);
    } finally {
      this._suppressSelfEditorMenu = false;
    }
    if (menu.items.length === count) {
      menu.addItem((item) => item.setTitle("无其他插件右键项").setDisabled(true));
    }
  }

  async copyBlockEmbed(editor, sourceFile, explicitLine) {
    const blockInfo = ensureBlockIdOnEditor(editor, explicitLine);
    if (!blockInfo) {
      new Notice("当前行为空，无法生成块嵌入。");
      return;
    }
    const sourceTarget = sourceFile.path.replace(/\.md$/i, "");
    const embed = `![[${sourceTarget}#^${blockInfo.blockId}]]`;
    try {
      await navigator.clipboard.writeText(embed);
      new Notice(`已复制块嵌入：${embed}`);
    } catch (err) {
      console.error("[block-to-base] clipboard write failed:", err);
      new Notice("复制到剪贴板失败。");
    }
  }

  async extractBlockToNewNote(editor, sourceFile, explicitLine) {
    const range = getBlockRange(editor, explicitLine);
    if (!range) {
      new Notice("当前行为空，无法提取。");
      return;
    }

    const lines = [];
    for (let i = range.start; i <= range.end; i++) {
      lines.push(editor.getLine(i));
    }
    const rawContent = lines.join("\n").trimEnd();
    const title = cleanTitleFromMarkdown(range.sampleText, generateSiYuanStyleId());

    const parentDir = sourceFile.parent && sourceFile.parent.path !== "/" ? sourceFile.parent.path : "";
    let targetPath = parentDir ? normalizePath(`${parentDir}/${title}.md`) : normalizePath(`${title}.md`);
    if (this.app.vault.getAbstractFileByPath(targetPath)) {
      const suffix = generateSiYuanStyleId().slice(-7);
      targetPath = parentDir
        ? normalizePath(`${parentDir}/${title}-${suffix}.md`)
        : normalizePath(`${title}-${suffix}.md`);
    }

    try {
      const created = await this.app.vault.create(targetPath, `${rawContent}\n`);
      const linkTarget = created.path.replace(/\.md$/i, "");
      const endLineLen = editor.getLine(range.end).length;
      editor.replaceRange(
        `![[${linkTarget}]]`,
        { line: range.start, ch: 0 },
        { line: range.end, ch: endLineLen }
      );
      new Notice(`已提取为新笔记「${created.basename}」`);
    } catch (err) {
      console.error("[block-to-base] extract failed:", err);
      new Notice(`提取失败：${err.message || err}`);
    }
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  async recordRecentBase(basePath) {
    const next = [basePath, ...this.settings.recentBases.filter((p) => p !== basePath)].slice(0, 8);
    this.settings.recentBases = next;
    await this.saveSettings();
  }

  async collectBases() {
    const baseFiles = this.app.vault.getFiles().filter((f) => f.extension === "base");
    const parsed = [];
    for (const file of baseFiles) {
      try {
        const content = await this.app.vault.cachedRead(file);
        parsed.push(parseBaseMetadata(file, content, this.settings.stubFolderSuffix));
      } catch (err) {
        console.warn("[block-to-base] failed reading base:", file.path, err);
      }
    }
    return parsed;
  }

  async promptAndAddBlock(editor, sourceFile, explicitLine) {
    const bases = await this.collectBases();
    if (bases.length === 0) {
      new Notice("当前库中未找到任何 .base 数据库文件。");
      return;
    }

    const selectionText = explicitLine == null ? editor.getSelection() : "";
    const resolved = resolveTargetLine(editor, explicitLine);
    if (!resolved) {
      new Notice("光标所在行为空，请先将光标移到有效段落或选中文本。");
      return;
    }

    const defaultTitle = cleanTitleFromMarkdown(
      selectionText && selectionText.trim() ? selectionText : resolved.lineText,
      "未命名块"
    );

    const commit = async (baseMeta, title) => {
      const blockInfo = ensureBlockIdOnEditor(editor, resolved.lineNum);
      if (!blockInfo) {
        new Notice("无法为当前行生成块锚点。");
        return;
      }
      const finalTitle = title === "未命名块" ? blockInfo.blockId : title;
      await this.createBlockStub(sourceFile, blockInfo.blockId, finalTitle, baseMeta);
    };

    new BasePickerModal(this.app, bases, this.settings.recentBases, async (baseMeta) => {
      if (this.settings.confirmTitleBeforeCreate) {
        new TitleConfirmModal(this.app, baseMeta.name, defaultTitle, async (confirmedTitle) => {
          await commit(baseMeta, confirmedTitle);
        }).open();
      } else {
        await commit(baseMeta, defaultTitle);
      }
    }).open();
  }

  async promptAndAddDocument(docFile) {
    const bases = await this.collectBases();
    if (bases.length === 0) {
      new Notice("当前库中未找到任何 .base 数据库文件。");
      return;
    }

    new BasePickerModal(this.app, bases, this.settings.recentBases, async (baseMeta) => {
      try {
        await this.app.fileManager.processFrontMatter(docFile, (fm) => {
          if (baseMeta.avId) {
            const list = Array.isArray(fm.siyuan_av)
              ? fm.siyuan_av
              : fm.siyuan_av
              ? [fm.siyuan_av]
              : [];
            if (!list.includes(baseMeta.avId)) {
              list.push(baseMeta.avId);
            }
            fm.siyuan_av = list;
          }
          if (baseMeta.tags.length > 0) {
            const existingTags = Array.isArray(fm.tags)
              ? fm.tags
              : fm.tags
              ? [fm.tags]
              : [];
            for (const tag of baseMeta.tags) {
              if (!existingTags.includes(tag)) existingTags.push(tag);
            }
            fm.tags = existingTags;
          }
          for (const [k, v] of Object.entries(baseMeta.extraProps)) {
            if (fm[k] === undefined) {
              fm[k] = v;
            }
          }
        });
        await this.recordRecentBase(baseMeta.path);
        new Notice(`已将文档「${docFile.basename}」添加到「${baseMeta.name}」`);
        if (this.settings.openBaseAfterAdd) {
          await this.app.workspace.getLeaf("tab").openFile(baseMeta.file);
        }
      } catch (err) {
        console.error("[block-to-base] add doc failed:", err);
        new Notice(`添加到数据库失败：${err.message || err}`);
      }
    }).open();
  }

  async ensureFolderExists(folderPath) {
    const normalized = normalizePath(folderPath);
    if (!normalized || normalized === "/") return;
    const parts = normalized.split("/");
    let current = "";
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(current)) {
        try {
          await this.app.vault.createFolder(current);
        } catch (err) {
          if (!this.app.vault.getAbstractFileByPath(current)) {
            throw err;
          }
        }
      }
    }
  }

  findExistingStub(sourceLink, baseMeta) {
    const folder = this.app.vault.getAbstractFileByPath(baseMeta.stubDir);
    if (!folder || !folder.children) return null;
    for (const child of folder.children) {
      if (!(child instanceof TFile) || child.extension !== "md") continue;
      const cache = this.app.metadataCache.getFileCache(child);
      const fm = cache && cache.frontmatter;
      if (!fm || fm.source_block !== sourceLink) continue;
      if (!baseMeta.avId) return child;
      const avs = Array.isArray(fm.siyuan_av) ? fm.siyuan_av : [fm.siyuan_av];
      if (avs.includes(baseMeta.avId)) return child;
    }
    return null;
  }

  async createBlockStub(sourceFile, blockId, title, baseMeta) {
    try {
      const sourceTarget = sourceFile.path.replace(/\.md$/i, "");
      const sourceLink = `[[${sourceTarget}#^${blockId}]]`;

      const existing = this.findExistingStub(sourceLink, baseMeta);
      if (existing) {
        new Notice(`该块已在「${baseMeta.name}」中：${existing.basename}`);
        if (this.settings.openStubAfterAdd) {
          await this.app.workspace.getLeaf("tab").openFile(existing);
        }
        return;
      }

      await this.ensureFolderExists(baseMeta.stubDir);

      let targetPath = normalizePath(`${baseMeta.stubDir}/${title}.md`);
      if (this.app.vault.getAbstractFileByPath(targetPath)) {
        targetPath = normalizePath(`${baseMeta.stubDir}/${title}-${blockId.slice(-7)}.md`);
      }

      const rowId = generateSiYuanStyleId();
      const fmLines = ["---", `title: ${yamlScalar(title)}`];
      if (baseMeta.avId) {
        fmLines.push("siyuan_av:");
        fmLines.push(`  - ${baseMeta.avId}`);
      }
      fmLines.push(`siyuan_row_id: ${rowId}`);
      fmLines.push(`created: ${yamlScalar(formatLocalIsoNow())}`);
      if (baseMeta.tags.length > 0) {
        fmLines.push("tags:");
        for (const t of baseMeta.tags) {
          fmLines.push(`  - ${yamlScalar(t)}`);
        }
      }
      for (const [k, v] of Object.entries(baseMeta.extraProps)) {
        fmLines.push(`${k}: ${yamlScalar(v)}`);
      }
      fmLines.push(`source_block: ${yamlScalar(sourceLink)}`);
      fmLines.push("---", "", `!${sourceLink}`, "");

      const createdFile = await this.app.vault.create(targetPath, fmLines.join("\n"));
      await this.recordRecentBase(baseMeta.path);
      new Notice(`已将块添加到「${baseMeta.name}」`);

      if (this.settings.openStubAfterAdd) {
        await this.app.workspace.getLeaf("tab").openFile(createdFile);
      }
      if (this.settings.openBaseAfterAdd) {
        await this.app.workspace.getLeaf("tab").openFile(baseMeta.file);
      }
    } catch (err) {
      console.error("[block-to-base] createBlockStub failed:", err);
      new Notice(`添加到数据库失败：${err.message || err}`);
    }
  }
}

module.exports = BlockToBasePlugin;
