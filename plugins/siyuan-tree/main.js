const { Plugin, TFile, TFolder, Modal, Notice, setIcon, getIcon } = require('obsidian');

const protectedPath = path => path === '_思源原档' || path.startsWith('_思源原档/');
const presets = '📄 📑 📝 📖 📚 📁 🗂️ 🗃️ 🗓️ 📌 🏷️ 🔖 💡 ⭐ 🎯 ✅ 💗 🌱 🌈 🌌 🦕 🧑‍🍳 ⚖️ 🎓 🧪 🔍 🧠 💻 🏠 ✨'.split(' ');
const graphemes = new Intl.Segmenter(undefined, {granularity: 'grapheme'});
function isEmoji(value) {
  return /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u20e3]/u.test(value)
    && [...graphemes.segment(value)].length === 1;
}

class IconEditor extends Modal {
  constructor(plugin, file, raw) {
    super(plugin.app);
    this.plugin = plugin;
    this.file = file;
    this.raw = raw;
  }

  onOpen() {
    const {file, contentEl} = this;
    const folder = file instanceof TFolder;
    this.setTitle('更换' + (folder ? '文件夹' : '文档') + '图标');
    contentEl.addClass('sy-icon-editor');
    const path = contentEl.createDiv('sy-icon-path');
    path.setText(file.path);
    path.title = file.path;
    const row = contentEl.createDiv('sy-icon-query');
    const original = isEmoji(this.raw) ? this.raw : folder ? '📁' : '📄';
    const preview = row.createSpan({cls:'sy-icon-preview', text:original});
    preview.setAttribute('aria-label', '图标预览');
    const field = row.createEl('input', {type:'search', placeholder:'中英文搜索或粘贴 Emoji'});
    field.setAttribute('aria-label', '搜索 Emoji');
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
      field.focus();
      field.select();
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
    field.focus();
    field.select();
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
    try {
      if (app.vault.getAbstractFileByPath(file.path) !== file || protectedPath(file.path))
        throw new Error('文件已移动或不可编辑，请重新打开');
      if (file instanceof TFolder) {
        await plugin.updateFolders(icons => {
          if (value) icons[file.path] = value;
          else delete icons[file.path];
        });
      } else if (value !== this.raw) {
        await app.fileManager.processFrontMatter(file, fm => {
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

module.exports = class SiYuanTree extends Plugin {
  async onload() {
    this.config = (await this.loadData()) || {};
    this.books = this.config.notebooks || {};
    this.folders = this.config.folders || {};
    this.pending = Promise.resolve();
    this.trees = new WeakSet();
    this.frame = 0;
    const refresh = () => {
      if (!this.frame) this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.render();
      });
    };
    const observer = new MutationObserver(changes => {
      if (changes.some(c => c.target.closest?.('.nav-files-container') ||
        [...c.addedNodes].some(n => n.querySelector?.('.nav-files-container')))) refresh();
    });
    this.app.workspace.onLayoutReady(() => {
      observer.observe(document.body, {childList: true, subtree: true, attributes: true,
        attributeFilter: ['data-path']});
      refresh();
    });
    this.register(() => {
      observer.disconnect();
      cancelAnimationFrame(this.frame);
      document.querySelectorAll('.sy-tree-icon').forEach(el => el.remove());
      document.querySelectorAll('.sy-paired,.sy-current,.sy-duplicate').forEach(el =>
        el.classList.remove('sy-paired', 'sy-current', 'sy-duplicate'));
    });
    this.registerEvent(this.app.workspace.on('file-open', refresh));
    this.registerEvent(this.app.workspace.on('layout-change', refresh));
    const refilter = () => {
      for (const {view} of this.app.workspace.getLeavesOfType('file-explorer'))
        if (this.trees.has(view.tree)) view.tree.applySearchFilter();
      refresh();
    };
    this.registerEvent(this.app.metadataCache.on('resolved', refilter));
    this.registerEvent(this.app.metadataCache.on('changed', refresh));
    for (const event of ['rename', 'create', 'delete'])
      this.registerEvent(this.app.vault.on(event, refresh));
    const track = (file, from) => {
      if (!(file instanceof TFolder)) return;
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
    const openEditor = e => {
      const icon = e.target.closest?.('.nav-files-container .sy-tree-icon[role=button]');
      if (!icon || e.defaultPrevented) return false;
      e.preventDefault();
      e.stopPropagation();
      const [path, raw, paired] = JSON.parse(icon.dataset.key);
      const file = this.app.vault.getAbstractFileByPath(paired ? path + '.md' : path);
      if (file && !protectedPath(file.path)) new IconEditor(this, file, raw).open();
      return true;
    };
    this.registerDomEvent(document, 'keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') openEditor(e);
    }, true);
    this.registerDomEvent(document, 'click', e => {
      if (openEditor(e)) return;
      const row = e.target.closest?.('.nav-folder-title.sy-paired');
      if (!row || e.defaultPrevented || e.button !== 0 || e.shiftKey || e.altKey ||
          e.target.closest('.collapse-icon, .qt-handle, input, [contenteditable=true]')) return;
      const note = this.app.vault.getAbstractFileByPath(row.dataset.path + '.md');
      if (!(note instanceof TFile)) return;
      e.preventDefault();
      e.stopPropagation();
      void this.app.workspace.getLeaf(e.metaKey || e.ctrlKey ? 'tab' : false).openFile(note);
    }, true);
  }

  updateFolders(change) {
    const operation = this.pending.then(async () => {
      const icons = Object.assign(Object.create(null), this.folders);
      change(icons);
      await this.saveData({...this.config, folders: icons});
      this.folders = icons;
      this.render();
    });
    this.pending = operation.catch(() => {});
    return operation;
  }

  // Let Obsidian exclude duplicates before virtual layout so that scrolling,
  // selection and drag targets agree on the visible rows.
  attach(view) {
    const tree = view.tree;
    if (!tree || this.trees.has(tree) || typeof tree.applySearchFilter !== 'function') return;
    const original = tree.applySearchFilter;
    const own = Object.hasOwn(tree, 'applySearchFilter');
    const {metadataCache} = this.app;
    const books = this.books;
    const wrapper = function(...args) {
      if (view.searchQuery) return original.apply(this, args);
      const previous = this.filter;
      this.filter = item => {
        if (previous && !previous(item)) return false;
        const file = item.file;
        if (file?.extension !== 'md' || !Object.hasOwn(books, file.path.split('/')[0])) return true;
        const sibling = view.fileItems[file.path.slice(0, -3)]?.file;
        return !(sibling instanceof TFolder && metadataCache.getFileCache(file)?.frontmatter?.siyuan_id);
      };
      try { return original.apply(this, args); }
      finally { this.filter = previous; }
    };
    this.trees.add(tree);
    tree.applySearchFilter = wrapper;
    this.register(() => {
      if (tree.applySearchFilter !== wrapper) return;
      if (own) tree.applySearchFilter = original;
      else delete tree.applySearchFilter;
      tree.applySearchFilter();
      tree.infinityScroll?.invalidateAll?.();
    });
    tree.applySearchFilter();
  }

  render() {
    const {vault, metadataCache, workspace} = this.app;
    const current = workspace.getActiveFile()?.path;
    for (const leaf of workspace.getLeavesOfType('file-explorer')) {
      const view = leaf.view;
      const root = view.navFileContainerEl;
      if (!root) continue;
      this.attach(view);
      for (const row of root.querySelectorAll('.tree-item-self[data-path]')) {
        const path = row.dataset.path;
        const inBook = Object.hasOwn(this.books, path.split('/')[0]);
        const folder = row.classList.contains('nav-folder-title');
        const note = vault.getAbstractFileByPath(folder ? path + '.md' : path);
        const fm = note instanceof TFile && note.extension === 'md' ?
          metadataCache.getFileCache(note)?.frontmatter : null;
        const paired = !!(inBook && fm?.siyuan_id && folder);
        const sibling = inBook && !folder && fm?.siyuan_id && vault.getAbstractFileByPath(path.slice(0,-3));
        const duplicate = !view.searchQuery && sibling instanceof TFolder &&
          !!view.fileItems?.[sibling.path];
        row.parentElement.classList.toggle('sy-duplicate', duplicate && !this.trees.has(view.tree));
        row.classList.toggle('sy-paired', paired);
        row.classList.toggle('sy-current', paired && current === note.path);
        const old = row.querySelector(':scope > .sy-tree-icon');
        if (path === '/' || duplicate || (!folder && note?.extension !== 'md')) {
          old?.remove();
          continue;
        }
        const raw = String((folder && !paired ?
          (Object.hasOwn(this.folders, path) ? this.folders[path] :
            Object.hasOwn(this.books, path) ? this.books[path] : '') : fm?.icon) ?? '');
        const fallback = folder ? (paired ? '📑' : '📁') : '📄';
        const key = JSON.stringify([path, raw, paired]);
        if (old?.dataset.key === key) continue;
        old?.remove();
        const icon = document.createElement('span');
        icon.className = 'sy-tree-icon';
        icon.dataset.key = key;
        if (!protectedPath(path)) {
          icon.setAttribute('role', 'button');
          icon.tabIndex = 0;
          icon.title = folder && !paired ? '更换文件夹图标' : '更换文档图标';
          icon.setAttribute('aria-label', icon.title + ' ' + path.split('/').pop());
        } else icon.setAttribute('aria-hidden', 'true');
        const link = raw.match(/^\[\[(assets\/siyuan-icons\/[^\]]+)\]\]$/);
        const asset = link && vault.getAbstractFileByPath(link[1]);
        if (asset instanceof TFile) {
          const image = document.createElement('img');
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
