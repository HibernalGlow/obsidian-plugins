const { Plugin, TFile, TFolder, Modal, Notice, setIcon, getIcon } = require('obsidian');

const protectedPath = path => /^(?:_思源原档|assets)(?:\/|$)/.test(path);
const presets = '📄 📑 📝 📖 📚 📁 🗂️ 🗃️ 🗓️ 📌 🏷️ 🔖 💡 ⭐ 🎯 ✅ 💗 🌱 🌈 🌌 🦕 🧑‍🍳 ⚖️ 🎓 🧪 🔍 🧠 💻 🏠 ✨'.split(' ');
const graphemes = new Intl.Segmenter(undefined, {granularity: 'grapheme'});
function isEmoji(value) {
  return /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u20e3]/u.test(value)
    && [...graphemes.segment(value)].length === 1;
}

// Pretty Properties 2.3.8, top-level Markdown notes only. Ignore embedded
// views, custom images, dates and labels. File identity is checked again on save.
function titleEmojiTarget(app, event) {
  if (event.defaultPrevented || event.button !== 0 || event.detail > 1 ||
      event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const icon = event.target?.closest?.(
    '.mod-root .workspace-leaf-content[data-type="markdown"] > .view-content.has-icon ' +
    ':is(.cm-scroller,.markdown-preview-view) > .icon-wrapper .pp-icon');
  if (!icon) return;
  const pp = app.plugins?.getPlugin?.('pretty-properties');
  if (!pp?.settings?.enableIcon || pp.settings.iconProperty !== 'icon') return;
  const view = app.workspace.activeLeaf?.view;
  const file = view?.file;
  if (!(file instanceof TFile) || file.extension !== 'md' || protectedPath(file.path) ||
      view.getViewType() !== 'markdown' || app.workspace.getActiveFile() !== file ||
      icon.closest('.view-content,.markdown-embed,.canvas-node') !== view.contentEl) return;
  const raw = app.metadataCache.getFileCache(file)?.frontmatter?.icon;
  if (typeof raw !== 'string' || !isEmoji(raw) ||
      icon.querySelector('.pp-text-icon')?.textContent?.trim() !== raw) return;
  return {file, raw};
}

function openClassicEditor(plugin, file, raw, stillLinked) {
  if (plugin.iconEditorDialog?.modalEl?.isConnected) return true;
  const editor = new IconEditor(plugin, file, raw, stillLinked);
  plugin.iconEditorDialog = editor;
  editor.onClose = () => { if (plugin.iconEditorDialog === editor) plugin.iconEditorDialog = null; };
  editor.open();
  return true;
}

function mountTitleEmoji(plugin, root) {
  function tap(event) {
    try {
      const target = titleEmojiTarget(plugin.app, event);
      if (!target) return false;
      openClassicEditor(plugin, target.file, target.raw);
      event.preventDefault();
      event.stopPropagation();
      return true;
    } catch (error) {
      const dialog = plugin.iconEditorDialog;
      dialog?.close();
      console.warn('[siyuan-tree] title Emoji panel unavailable', error);
    }
  }
  root.addEventListener('click', tap, true);
  // Public v1 adapter for earlier capture handlers. A false result leaves
  // non-Emoji icons to the caller. Never dispatch a synthetic second click.
  plugin.titleEmojiApi = { version: 1, open: tap };
  return () => {
    if (plugin.titleEmojiApi?.open === tap) delete plugin.titleEmojiApi;
    root.removeEventListener('click', tap, true);
    if (plugin.iconEditorDialog?.modalEl?.isConnected) plugin.iconEditorDialog.close();
    plugin.iconEditorDialog = null;
  };
}

class IconEditor extends Modal {
  constructor(plugin, file, raw, stillLinked) {
    super(plugin.app);
    this.plugin = plugin;
    this.file = file;
    this.raw = raw;
    this.stillLinked = stillLinked;
  }

  onOpen() {
    const {file, contentEl} = this;
    const folder = file instanceof TFolder;
    this.setTitle('更换' + (folder ? '文件夹' : '文档') + '图标');
    contentEl.addClass('sy-icon-editor');
    const path = contentEl.createDiv('sy-icon-path');
    path.setText(file.path);
    path.title = file.path;
    const phone = document.body.classList.contains('is-phone');
    const row = contentEl.createDiv('sy-icon-query');
    const original = isEmoji(this.raw) ? this.raw : folder ? '📁' : '📄';
    const preview = row.createSpan({cls:'sy-icon-preview', text:original});
    preview.setAttribute('aria-label', '图标预览');
    const field = row.createEl('input', {type:'search', placeholder:'中英文搜索或粘贴 Emoji'});
    field.setAttribute('aria-label', '搜索 Emoji');
    // Let users browse the grid before summoning the software keyboard.
    if (phone) field.setAttribute('tabindex', '-1');
    field.autocomplete = 'off';
    const random = row.createEl('button', {cls:'sy-icon-random', type:'button'});
    setIcon(random.createSpan(), 'shuffle');
    random.createSpan({text:'随机'});
    random.setAttribute('aria-label', '随机 Emoji');
    preview.setAttribute('aria-live', 'polite');
    const choose = value => {
      if (!isEmoji(value)) return;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      if (phone) field.blur();
      else { field.focus(); field.select(); }
    };
    let candidates;
    const setCandidates = (pool, scope) => {
      candidates = pool;
      random.disabled = !pool.length;
      random.title = pool.length ? '从' + scope + '中随机预览一个 Emoji' : '没有可选的 Emoji';
    };
    const picker = this.embedPicker(field, choose, setCandidates);
    random.onclick = () => {
      if (!candidates.length) return;
      const choices = candidates.length > 1 ? candidates.filter(c => c !== preview.textContent) : candidates;
      const value = choices[Math.floor(Math.random() * choices.length)];
      if (picker) picker.insertItem({char:value});
      else choose(value);
    };
    if (!picker) {
      setCandidates(presets, '常用图标');
      field.placeholder = '输入或粘贴一个 Emoji';
      if (isEmoji(this.raw)) field.value = this.raw;
      const grid = contentEl.createDiv('sy-icon-grid');
      for (const emoji of presets) grid.createEl('button', {text:emoji}).onclick = () => choose(emoji);
    }
    const actions = contentEl.createDiv('sy-icon-actions');
    if (folder && Object.hasOwn(this.plugin.folders, file.path)) {
      actions.createEl('button', {text: '恢复默认'}).onclick = () => this.apply('');
    }
    actions.createEl('button', {text: '取消'}).onclick = () => this.close();
    const save = actions.createEl('button', {text: '保存', cls: 'mod-cta'});
    const update = () => {
      const value = field.value.trim();
      save.disabled = !isEmoji(value);
      preview.setText(save.disabled ? original : value);
      if (picker && save.disabled) picker.search(value);
    };
    save.disabled = !isEmoji(field.value);
    field.oninput = update;
    save.onclick = () => {
      const value = field.value.trim();
      if (isEmoji(value)) void this.apply(value);
    };
    field.onkeydown = event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter' && !save.disabled) {
        event.preventDefault();
        event.stopPropagation();
        save.click();
      } else if (picker && ['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Enter'].includes(event.key)) {
        if (!save.disabled) {
          field.value = '';
          save.disabled = true;
          preview.setText(original);
        }
        picker.onKeyDown(event);
      }
    };
    if (!phone) { field.focus(); field.select(); }
  }

  // Reuse cn-emoji 1.0's category, filtering and rendering code. Its default
  // window-level click/key handlers belong to the Markdown editor, not a modal.
  embedPicker(field, choose, setCandidates) {
    const cn = this.app.plugins.plugins['cn-emoji'];
    if (!cn?.openPicker || cn.manifest.version !== '1.0.0') return null;
    const host = {popup:null};
    try {
      cn.openPicker.call(host, {focus:()=>field.focus(), replaceSelection:choose}, '', null);
      const picker = host.popup;
      const panel = picker.el;
      picker.close();
      picker.el = panel;
      panel.addClass('sy-embedded-picker');
      this.contentEl.appendChild(panel);
      const topics = {
        '论文':'🎓 📝 📄 📚 📑 🔬 ✍️', '法考':'⚖️ 📚 🧑‍⚖️ 📖 📝', '学习':'📚 📖 🎓 📝 🧠',
        '项目':'📁 🗂️ 🛠️ 🎯 💻', '笔记':'📝 📒 📓 📑 📖', '任务':'✅ 📋 🎯 📌 ⏳'
      };
      topics.thesis = topics['论文'];
      const icons = ['layout-grid','smile','leaf','apple','volleyball','plane','lightbulb','shapes','flag'];
      const all = picker.tabEls[0].dataset.cat;
      const render = picker.filter.bind(picker);
      // Index the plugin's own names once without rendering the eight grids.
      if (this.plugin.dictionary?.owner !== cn) {
        const byChar = new Map(), byName = new Map();
        const probe = {query:'', renderGrid(){}, statusEl:{setText(){}}};
        for (const tab of picker.tabEls.slice(1)) {
          probe.currentCat = tab.dataset.cat;
          picker.filter.call(probe);
          for (const item of probe.filteredItems) {
            byChar.set(item.char, item);
            byName.set(item.name, item);
          }
        }
        this.plugin.dictionary = {owner:cn, byChar, byName};
      }
      const {byChar, byName} = this.plugin.dictionary;
      const allEmoji = [...byChar.keys()].filter(isEmoji);
      const lookup = char => byChar.get(char) || {char,name:char,u:''};
      const recent = (cn.recent || []).map(name=>byName.get(name)?.char).filter(Boolean);
      const favorites = [...new Set([...(this.plugin.recentIcons || []), ...recent.slice(0,10), ...presets])];
      picker.filter = () => {
        const query = picker.query.toLowerCase().trim();
        const topic = Object.hasOwn(topics,query) && topics[query];
        if (picker.currentCat===all && (!query || topic)) {
          picker.filteredItems = (topic ? topic.split(' ') : favorites).map(lookup);
          picker.activeIndex = picker.tabMode ? -1 : 0;
          picker.renderGrid();
        } else render();
        const title = !query && picker.currentCat===all ? '常用' :
          query ? '搜索结果' : picker.currentCat;
        const unrestricted = !query && picker.currentCat === all;
        setCandidates(unrestricted ? allEmoji :
          [...new Set(picker.filteredItems.map(item => item.char))].filter(isEmoji),
          unrestricted ? '全部表情' : title);
        picker.statusEl.setText(picker.cells.length ? title+' · '+picker.cells.length : '没有找到，试试其他关键词');
        picker.gridEl.scrollTop=0;
        picker.cells.forEach((cell,i)=>{
          cell.tabIndex = -1;
          cell.setAttribute('aria-label',picker.filteredItems[i].name);
        });
      };
      picker.insertItem = item => {
        picker.tabMode = false;
        panel.removeClass('tab-mode');
        picker.activeIndex = picker.filteredItems.findIndex(entry => entry.char === item.char);
        picker.updateActive();
        choose(item.char);
      };
      picker.search = query => {
        picker.query = query;
        picker.tabMode = false;
        panel.removeClass('tab-mode');
        picker.setCategory(all);
      };
      picker.tabEls.forEach((tab,i)=>{
        tab.empty();
        setIcon(tab,icons[i] || 'circle');
        if (!i) tab.title='常用';
        tab.setAttribute('aria-label',tab.title);
        tab.addEventListener('click',()=>{
          picker.query = '';
          picker.tabMode = false;
          panel.removeClass('tab-mode');
          field.value='';
          field.dispatchEvent(new Event('input'));
        },true);
      });
      panel.insertBefore(picker.statusEl,picker.gridEl);
      picker.search('');
      return picker;
    } catch (error) {
      host.popup?.close();
      this.contentEl.querySelector('.sy-embedded-picker')?.remove();
      console.warn('Emoji picker unavailable',error);
      return null;
    }
  }

  async apply(value) {
    if (this.saving) return;
    const {file, plugin, app} = this;
    this.saving = true;
    const checkTarget = () => {
      if (app.vault.getAbstractFileByPath(file.path) !== file || protectedPath(file.path))
        throw new Error('文件已移动或不可编辑，请重新打开');
      if (this.stillLinked && !this.stillLinked())
        throw new Error('文件夹笔记关联已变更，请重新打开');
    };
    try {
      checkTarget();
      if (file instanceof TFolder) {
        await plugin.updateFolders(icons => {
          checkTarget();
          if (value) icons[file.path] = value;
          else delete icons[file.path];
        });
      } else if (value !== this.raw) {
        await app.fileManager.processFrontMatter(file, fm => {
          checkTarget();
          if (String(fm.icon ?? '') !== this.raw) throw new Error('图标已变更，请重新打开');
          fm.icon = value;
        });
      }
      if (value) plugin.recentIcons = [...new Set([value, ...(plugin.recentIcons || [])])].slice(0,10);
      this.close();
    } catch (error) {
      new Notice('无法保存图标，' + error.message);
    } finally {
      this.saving = false;
    }
  }
}

// Folder notes 1.8.29 signals attach/detach through its explorer classes.
// Only its API decides which file, if any, supplies the icon.
function needsTreeRefresh(change) {
  if (change.type !== 'attributes')
    return [...change.addedNodes].some(n => n.nodeType === 1 && !n.classList.contains('sy-tree-icon'));
  if (change.attributeName !== 'class') return true;
  const el = change.target;
  const marker = el.tagName === 'BODY' ? 'folder-notes-plugin' : 'has-folder-note';
  if (marker === 'has-folder-note' && !el.classList.contains('nav-folder-title')) return false;
  return el.classList.contains(marker) !== (change.oldValue || '').split(/\s+/).includes(marker);
}

// Folder notes handles clicks on document capture. Only consume our own
// icon buttons at window capture, independent of the plugin load order.
function mountTreeEditor(plugin, win) {
  let dialog;
  const open = e => {
    if (e.defaultPrevented || e.isComposing || e.repeat) return;
    if (e.type === 'keydown' ? !['Enter', ' '].includes(e.key) : e.button !== 0) return;
    const icon = e.target?.closest?.('.sy-tree-icon[role=button]');
    if (!icon || !plugin.roots.has(icon.closest('.nav-files-container'))) return;
    const row = icon.closest('.tree-item-self[data-path]');
    if (!row || row.querySelector(':scope > .sy-tree-icon') !== icon) return;
    e.preventDefault();
    e.stopPropagation();
    if (dialog?.modalEl?.isConnected) return;
    const path = row.dataset.path;
    const file = plugin.iconFileFor(path);
    if (!file || protectedPath(path) || protectedPath(file.path)) return;
    const raw = plugin.iconValue(file);
    const stillLinked = () => plugin.iconFileFor(path) === file;
    const editor = new IconEditor(plugin, file, raw, stillLinked);
    dialog = editor;
    editor.onClose = () => { if (dialog === editor) dialog = null; };
    editor.open();
  };
  win.addEventListener('click', open, true);
  win.addEventListener('keydown', open, true);
  return () => {
    win.removeEventListener('click', open, true);
    win.removeEventListener('keydown', open, true);
    if (dialog?.modalEl?.isConnected) dialog.close();
    dialog = null;
  };
}

module.exports = class SiYuanTree extends Plugin {
  async onload() {
    this.config = (await this.loadData()) || {};
    const root = this.app.workspace.containerEl;
    if (this.config.titleEmoji !== false && root?.addEventListener && root.removeEventListener) {
      this.register(mountTitleEmoji(this, root));
    }
    // Public v1 adapter for Iconic-frontmatter entry points such as tab icons.
    const editorApi = {
      version: 1,
      open: file => {
        if (!(file instanceof TFile) || file.extension !== 'md' || protectedPath(file.path) ||
            this.app.vault.getAbstractFileByPath(file.path) !== file) return false;
        try { return openClassicEditor(this, file, this.iconValue(file)); }
        catch (error) {
          this.iconEditorDialog?.close();
          console.warn('[siyuan-tree] classic icon panel unavailable', error);
          return false;
        }
      }
    };
    this.iconEditorApi = editorApi;
    this.register(() => {
      if (this.iconEditorApi === editorApi) delete this.iconEditorApi;
    });
    this.books = this.config.notebooks || {};
    this.folders = this.config.folders || {};
    this.pending = Promise.resolve();
    this.roots = new Set();
    this.editors = new Map();
    this.frame = 0;
    this.folderNotesWarned = false;
    this.stopped = false;
    const refresh = () => {
      if (!this.stopped && !this.frame) this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.render();
      });
    };
    this.observer = new MutationObserver(changes => {
      if (changes.some(needsTreeRefresh)) refresh();
    });
    this.app.workspace.onLayoutReady(refresh);
    const manager = this.app.plugins;
    if (typeof manager?.on === 'function' && typeof manager.offref === 'function')
      this.registerEvent(manager.on('changed', refresh));
    this.register(() => {
      this.stopped = true;
      this.syncRoots(new Set());
      cancelAnimationFrame(this.frame);
    });
    this.registerEvent(this.app.workspace.on('file-open', refresh));
    this.registerEvent(this.app.workspace.on('layout-change', refresh));
    this.registerEvent(this.app.metadataCache.on('changed', file => {
      if (file.extension === 'md') refresh();
    }));
    this.registerEvent(this.app.metadataCache.on('resolved', refresh));
    for (const event of ['rename', 'create', 'delete'])
      this.registerEvent(this.app.vault.on(event, refresh));
    const track = (file, from) => {
      if (!(file instanceof TFolder) || this.usesIconic()) return;
      const previous = from ?? file.path;
      if (!Object.keys(this.folders).some(key => key === previous || key.startsWith(previous + '/'))) return;
      const destination = from ? file.path : null;
      void this.updateFolders(icons => {
        for (const key of Object.keys(icons)) {
          if (key !== previous && !key.startsWith(previous + '/')) continue;
          if (destination) icons[destination + key.slice(previous.length)] = icons[key];
          delete icons[key];
        }
      }).catch(error => new Notice('文件夹图标未能同步，' + error.message));
    };
    this.registerEvent(this.app.vault.on('rename', track));
    this.registerEvent(this.app.vault.on('delete', file => track(file)));
  }

  updateFolders(change) {
    const operation = this.pending.then(async () => {
      const icons = Object.assign(Object.create(null), this.folders);
      change(icons);
      await this.saveData({...this.config, folders: icons});
      this.folders = icons;
      if (!this.stopped) this.render();
    });
    this.pending = operation.catch(() => {});
    return operation;
  }

  /** Folder notes API 1.x, tested with 1.8.29. @returns {TFile | null} */
  folderNoteFor(path) {
    try {
      const manager = this.app.plugins;
      const dependency = manager?.getPlugin ? manager.getPlugin('folder-notes') : manager?.plugins?.['folder-notes'];
      const api = dependency?.api;
      if (!/^1\./.test(api?.version) || typeof api.getEnabledFolderNote !== 'function') return null;
      const note = api.getEnabledFolderNote(path);
      return note instanceof TFile && note.extension === 'md' &&
        this.app.vault.getAbstractFileByPath(note.path) === note ? note : null;
    } catch (error) {
      if (!this.folderNotesWarned) {
        this.folderNotesWarned = true;
        console.warn('[siyuan-tree] folder-notes API unavailable', error);
      }
      return null;
    }
  }

  iconFileFor(path) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFolder) return this.folderNoteFor(path) ?? file;
    return file instanceof TFile && file.extension === 'md' ? file : null;
  }

  iconValue(file) {
    if (file instanceof TFile) return String(this.app.metadataCache.getFileCache(file)?.frontmatter?.icon ?? '');
    const {path} = file;
    return String((Object.hasOwn(this.folders, path) ? this.folders[path] :
      Object.hasOwn(this.books, path) ? this.books[path] : '') ?? '');
  }

  syncRoots(roots) {
    const windows = new Set([...roots].map(root => root.ownerDocument.defaultView).filter(Boolean));
    if (roots.size === this.roots.size && [...roots].every(root => this.roots.has(root)) &&
        windows.size === this.editors.size && [...windows].every(win => this.editors.has(win))) return;
    this.observer.disconnect();
    for (const root of this.roots) {
      if (!roots.has(root)) root.querySelectorAll('.sy-tree-icon').forEach(el => el.remove());
    }
    this.roots = roots;
    for (const [win, dispose] of this.editors) {
      if (windows.has(win)) continue;
      dispose();
      this.editors.delete(win);
    }
    for (const win of windows) {
      if (!this.editors.has(win)) this.editors.set(win, mountTreeEditor(this, win));
      this.observer.observe(win.document.body, {
        attributes: true, attributeFilter: ['class'], attributeOldValue: true
      });
    }
    for (const root of roots) this.observer.observe(root, {
      childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['data-path', 'class']
    });
  }

  // Iconic owns the explorer while loaded, even if activated after us.
  usesIconic() {
    return !!this.app.plugins?.getPlugin?.('iconic');
  }

  render() {
    if (this.usesIconic()) {
      if (this.roots.size) this.syncRoots(new Set());
      return;
    }
    const {vault, workspace} = this.app;
    const leaves = workspace.getLeavesOfType('file-explorer');
    this.syncRoots(new Set(leaves.map(l => l.view.navFileContainerEl).filter(Boolean)));
    for (const root of this.roots) {
      const doc = root.ownerDocument;
      for (const row of root.querySelectorAll('.tree-item-self[data-path]')) {
        const path = row.dataset.path;
        const folder = row.classList.contains('nav-folder-title');
        const old = row.querySelector(':scope > .sy-tree-icon');
        const file = path !== '/' && this.iconFileFor(path);
        if (!file) {
          old?.remove();
          continue;
        }
        const folderIcon = file instanceof TFolder;
        const raw = this.iconValue(file);
        const fallback = folderIcon ? '📁' : folder ? '📑' : '📄';
        const key = JSON.stringify([path, raw, file.path]);
        if (old?.dataset.key === key) continue;
        old?.remove();
        const icon = doc.createElement('span');
        icon.className = 'sy-tree-icon';
        icon.dataset.key = key;
        if (!protectedPath(path) && !protectedPath(file.path)) {
          icon.setAttribute('role', 'button');
          icon.tabIndex = 0;
          icon.title = folderIcon ? '更换文件夹图标' : '更换文档图标';
          icon.setAttribute('aria-label', icon.title + ' ' + path.split('/').pop());
        } else icon.setAttribute('aria-hidden', 'true');
        const link = raw.match(/^\[\[(assets\/siyuan-icons\/[^\]]+)\]\]$/);
        const asset = link && vault.getAbstractFileByPath(link[1]);
        if (asset instanceof TFile) {
          const image = doc.createElement('img');
          image.alt = '';
          image.draggable = false;
          image.src = vault.getResourcePath(asset);
          image.onerror = () => { image.remove(); icon.textContent = fallback; };
          icon.append(image);
        } else if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
          icon.classList.add('sy-calendar');
          icon.textContent = raw.slice(-2);
          icon.title = raw;
        } else if (/^3[0-9]-fe0f-20e3$/i.test(raw)) {
          icon.textContent = raw[1] + '️⃣';
        } else if (/^[a-z][a-z0-9-]*$/.test(raw) && getIcon(raw)) {
          setIcon(icon, raw);
        } else if (raw && !link && (isEmoji(raw) || /^[\u3400-\u9fff]+$/u.test(raw))) {
          icon.textContent = raw;
          if (/^[\u3400-\u9fff]+$/u.test(raw)) {
            icon.classList.add('sy-chars');
            icon.textContent = raw.slice(0, 2);
            icon.title = raw;
          }
        } else icon.textContent = fallback;
        row.insertBefore(icon, row.querySelector(':scope > .tree-item-inner'));
      }
    }
  }
};
