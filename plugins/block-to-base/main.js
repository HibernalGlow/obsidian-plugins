"use strict";

const {
  Plugin,
  FuzzySuggestModal,
  Notice,
  PluginSettingTab,
  Setting,
  Modal,
  TFile,
  normalizePath,
} = require("obsidian");

const DEFAULT_SETTINGS = {
  stubFolderSuffix: " · 明细",
  openStubAfterAdd: false,
  openBaseAfterAdd: false,
  confirmTitleBeforeCreate: false,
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

  // Extract top-level simple equality filters (before `views:`)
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

function ensureBlockIdOnEditor(editor) {
  const totalLines = editor.lineCount();
  let lineNum = editor.getCursor("from").line;
  let lineText = editor.getLine(lineNum);

  if (!lineText.trim() && lineNum > 0 && editor.getLine(lineNum - 1).trim()) {
    lineNum -= 1;
    lineText = editor.getLine(lineNum);
  }
  if (!lineText.trim()) {
    return null;
  }

  // Case 1: Fenced code block -> standalone ^id after closing fence
  const fence = isInFencedCodeBlock(editor, lineNum);
  if (fence.inFence) {
    const existing = findStandaloneBlockIdAfter(editor, fence.end);
    const blockId = existing || generateSiYuanStyleId();
    if (!existing) {
      insertStandaloneBlockIdAfter(editor, fence.end, blockId);
    }
    const snippet = editor.getLine(fence.start + 1) || editor.getLine(fence.start);
    return { blockId, sampleText: snippet };
  }

  // Case 2: Table row -> standalone ^id after table
  if (/^\s*\|/.test(lineText)) {
    let end = lineNum;
    while (end + 1 < totalLines && /^\s*\|/.test(editor.getLine(end + 1))) {
      end += 1;
    }
    const existing = findStandaloneBlockIdAfter(editor, end);
    const blockId = existing || generateSiYuanStyleId();
    if (!existing) {
      insertStandaloneBlockIdAfter(editor, end, blockId);
    }
    return { blockId, sampleText: lineText };
  }

  // Case 3: Blockquote / Callout -> standalone ^id after quote block
  if (/^\s*>/.test(lineText)) {
    let end = lineNum;
    while (end + 1 < totalLines && /^\s*>/.test(editor.getLine(end + 1))) {
      end += 1;
    }
    const existing = findStandaloneBlockIdAfter(editor, end);
    const blockId = existing || generateSiYuanStyleId();
    if (!existing) {
      insertStandaloneBlockIdAfter(editor, end, blockId);
    }
    return { blockId, sampleText: lineText };
  }

  // Case 4: Standard paragraph, heading, or list item -> inline ^id at line end
  const inlineMatch = lineText.match(BLOCK_ID_SUFFIX_RE);
  if (inlineMatch) {
    return { blockId: inlineMatch[1], sampleText: lineText };
  }

  const standaloneExisting = findStandaloneBlockIdAfter(editor, lineNum);
  if (standaloneExisting) {
    return { blockId: standaloneExisting, sampleText: lineText };
  }

  const blockId = generateSiYuanStyleId();
  editor.setLine(lineNum, `${lineText.replace(/\s+$/, "")} ^${blockId}`);
  return { blockId, sampleText: lineText };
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

    this.addSettingTab(new BlockToBaseSettingTab(this.app, this));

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

    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, view) => {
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

  async promptAndAddBlock(editor, sourceFile) {
    const bases = await this.collectBases();
    if (bases.length === 0) {
      new Notice("当前库中未找到任何 .base 数据库文件。");
      return;
    }

    const selectionText = editor.getSelection();
    let lineNum = editor.getCursor("from").line;
    let lineText = editor.getLine(lineNum);
    if (!lineText.trim() && lineNum > 0 && editor.getLine(lineNum - 1).trim()) {
      lineText = editor.getLine(lineNum - 1);
    }
    if (!lineText.trim()) {
      new Notice("光标所在行为空，请先将光标移到有效段落或选中文本。");
      return;
    }

    const defaultTitle = cleanTitleFromMarkdown(
      selectionText && selectionText.trim() ? selectionText : lineText,
      "未命名块"
    );

    const commit = async (baseMeta, title) => {
      const blockInfo = ensureBlockIdOnEditor(editor);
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
