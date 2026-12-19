const {Plugin, MarkdownRenderChild, MarkdownRenderer, Notice, setIcon} = require('obsidian');

const modes = new Set(['daily','project','timeline','food','flash','refs']);
const start = b => b.position.start.line;
const end = b => b.position.end.line;
const compare = (a,b) => a.path.localeCompare(b.path);
const split = text => text.split(/\r?\n/);
const slice = (lines,a,b) => lines.slice(a,b+1).join('\n');
const randomMode = mode => mode === 'daily' || mode === 'project';

// Never run a nested query from an excerpt. Keep ordinary inline markup and images.
function executable(text) {
  return /(?:`{3,}|~{3,})|\^syq-|\x60(?:\$?=)|<script\b/i.test(text);
}
function preview(text) {
  const indent = text.match(/^[ \t]*/)[0];
  return split(text).map(line => line.startsWith(indent) ? line.slice(indent.length) : line)
    .join('\n').replace(/(?:^| )\^[\w-]+[ \t]*$/gm,'')
    .replace(/!\[\[([^\]\n]+)\]\]/g, (all,ref) =>
      /\.(?:png|jpe?g|gif|webp|avif|bmp|svg|mp3|mp4|wav|m4a)$/i.test(ref.split(/[|#]/)[0]) ? all : all.slice(1));
}

function row(file, meta, lines, first, last) {
  while (last>first && !lines[last]?.trim()) last--;
  const text = slice(lines,first,last);
  const id = Object.values(meta.blocks || {}).find(b=>start(b)===first && end(b)<=last)?.id;
  return {file, first, last, text, id};
}

function listEnd(items,index,section) {
  const item = items[index];
  let last=end(item);
  for (let j=index+1; j<items.length && items[j].position.start.col>item.position.start.col; j++) {
    if(section && start(items[j])>end(section)) break;
    last = Math.max(last,end(items[j]));
  }
  return last;
}

async function query(app, mode, here, previous) {
  const {vault, metadataCache:cache}=app;
  const meta=f=>cache.getFileCache(f) || {};
  const eligible=f=>f && f.path!==here && f.extension==='md' && !f.path.startsWith('Archive/思源迁移/') &&
    !f.path.startsWith('_思源原档/') && !meta(f).frontmatter?.siyuan_row_id;
  const descendants=path=>{
    const files=[], pending=[vault.getFolderByPath(path)];
    while(pending.length) {
      const node=pending.pop();
      if(node?.children) pending.push(...node.children);
      else if(eligible(node)) files.push(node);
    }
    return files;
  };
  const read=async f=>split(await vault.cachedRead(f));
  const rows=[];
  const children=here.slice(0,-3);
  if(randomMode(mode)) {
    const daily=mode==='daily', count=daily?2:1;
    const pool=[];
    const files=daily ? vault.getMarkdownFiles().filter(f=>/daily note/i.test(f.path) && eligible(f)) : descendants('Project');
    for(const f of files) {
      const m=meta(f), items=m.listItems || [];
      items.forEach((item,i)=>{
        const section=m.sections?.find(s=>start(s)<=start(item) && end(s)>=start(item));
        pool.push([f,start(item),listEnd(items,i,section)]);
      });
      if(!daily) for(const s of m.sections || [])
        if(!['yaml','list','thematicBreak','comment','code'].includes(s.type)) pool.push([f,start(s),end(s)]);
    }
    // Sample without replacement. Avoid repeats and parent/child duplicates in the same draw.
    const overlaps=([f,a,b],set)=>set.some(r=>r.file===f && a<=r.last && b>=r.first);
    const repeats=[];
    while((pool.length || repeats.length) && rows.length<count) {
      let pick;
      if(pool.length) {
        const i=Math.floor(Math.random()*pool.length);
        pick=pool[i]; pool[i]=pool[pool.length-1]; pool.pop();
        if(overlaps(pick,previous)) { repeats.push(pick); continue; }
      } else pick=repeats.pop();
      if(overlaps(pick,rows)) continue;
      const [f,a,b]=pick, r=row(f,meta(f),await read(f),a,b);
      if(r.text.trim() && !executable(r.text) && !/!\[\[[^\]\n]+\.base(?:[#|\]])/i.test(r.text)) rows.push(r);
    }
    return rows;
  }
  if(mode==='timeline') {
    for(const f of descendants(children).sort(compare)) {
      const lines=await read(f);
      let fence=false;
      for(let n=0;n<lines.length;n++) {
        if(/^\s*(?:`{3,}|~{3,})/.test(lines[n])) fence=!fence;
        if(fence || !/^\s*(?:(?:[-*+]|\d+[.)])\s+)?>/.test(lines[n])) continue;
        const a=n;
        while(n+1<lines.length && /^\s*>/.test(lines[n+1])) n++;
        const s=slice(lines,a,n).replace(/\[\[([^\]]+)\]\]/g,(_,l)=>l.split(/[|/]/).pop().split('#')[0])
          .replace(/^[ \t]*(?:>[ \t]*)*(?:(?:[-*+]|\d+[.)])[ \t]+)?/gm,'').replace(/`/g,'');
        if(/\d{4}-\d\d-\d\d\s+\d\d:\d\d:\d\d/.test(s)) rows.push(row(f,meta(f),lines,a,n));
      }
    }
    return rows;
  }
  const links=cache.getBacklinksForFile(vault.getFileByPath(here)).data;
  const files=new Set([...links.keys()].map(path=>vault.getFileByPath(path)).filter(eligible));
  if(mode==='food') for(const f of descendants(children)) files.add(f);
  for(const f of files) {
    const child=mode==='food' && f.path.startsWith(children+'/');
    const m=meta(f), byBlock=new Map(), lines=await read(f), fm=m.frontmatterPosition?.end.line ?? -1;
    if(child) { rows.push(row(f,m,lines,fm+1,lines.length-1)); continue; }
    for(const link of links.get(f.path) || []) {
      if(!link.position || start(link)<=fm || mode!=='food' && link.link.includes('#')) continue;
      const n=start(link), sec=m.sections?.find(b=>start(b)<=n && end(b)>=n);
      if(sec?.type==='code') continue;
      const i=m.listItems?.findLastIndex(b=>start(b)<=n && end(b)>=n) ?? -1;
      const block=i>=0?m.listItems[i]:sec;
      let a=block?start(block):n;
      let b=i>=0?listEnd(m.listItems,i,sec):sec?end(sec):n;
      if(mode==='flash' && i>=0) a=b=n;
      if(mode==='food' && sec?.type==='heading') {
        const h=m.headings?.find(h=>start(h)===n);
        if(h) b=(m.headings.find(x=>start(x)>n && x.level<=h.level)?.position.start.line ?? lines.length)-1;
      }
      const entry=byBlock.get(a) || {a,b,count:0};
      entry.count++; byBlock.set(a,entry);
    }
    for(const {a,b,count} of byBlock.values())
      if(mode!=='flash' || count===1) rows.push(row(f,m,lines,a,b));
  }
  const date=f=>String(meta(f).frontmatter?.updated || meta(f).frontmatter?.created || f.stat.mtime);
  return rows.sort((a,b)=>date(b.file).localeCompare(date(a.file)) || compare(a.file,b.file));
}

// Resolve again before editing a cached result. A moved unanchored block must be unique.
function locate(r, lines, meta) {
  const block=meta.blocks?.[r.id];
  const first=block?start(block):r.first, size=r.last-r.first;
  if(slice(lines,first,first+size)===r.text) return first;
  const matches=[];
  for(let i=0;i+size<lines.length;i++)
    if(lines[i]===r.text.split('\n',1)[0] && slice(lines,i,i+size)===r.text) matches.push(i);
  return matches.length===1 ? matches[0] : null;
}
// Block Link Plus 2.0.21. Its public API cannot mount a range without a block ID.
/** @returns {object|null} Installed range editor, or null for preview-only rendering. */
function rangeEditor(app) {
  const blp=app.plugins.plugins['block-link-plus'], engine=blp?.inlineEditEngine;
  if(blp?.manifest?.version!=='2.0.21' || !engine?.isLoaded?.() || !engine.isEmbedKindEnabled?.('block')) return null;
  if(!['mountInlineEmbedCore','installReadOnlyEditorGuard','getSearchVisibleRange','isLivePreviewHostView']
    .every(name=>typeof engine[name]==='function') || !['detach','getEmbedFromElement']
    .every(name=>typeof engine.leaves?.[name]==='function')) return null;
  return engine;
}
function action(parent,label,fn) {
  const button=parent.createEl('button',{cls:'sy-action',text:label,attr:{type:'button'}});
  button.onclick=async event=>{
    event.preventDefault(); event.stopPropagation();
    button.disabled=true;
    try { await fn(); } catch(e) { console.error(e); new Notice('嵌入块加载失败，请打开原文查看。'); }
    finally { button.disabled=false; }
  };
  return button;
}

class Entry extends MarkdownRenderChild {
  constructor(plugin, el, r, here, mode) {
    super(el);
    this.plugin=plugin; this.app=plugin.app; this.r=r; this.here=here;
    // Live Preview can replace a nested callout with a widget extending past the range.
    this.sourceEdit=/^[ \t]*(?:[-*+] +)?>(?: *>)* *\[!/m.test(r.text);
    this.manual=!randomMode(mode) || this.sourceEdit;
  }
  onload() {
    const {containerEl:el,r}=this;
    const bar=el.createDiv({cls:'sy-origin'});
    const target=r.file.path+(r.id?'#^'+r.id:'');
    const a=bar.createEl('a',{cls:'internal-link',text:r.file.basename,
      attr:{href:target,'data-href':target,title:'跳到原文 · '+r.file.path+' · 第 '+(r.first+1)+' 行'}});
    setIcon(a.createSpan(),'arrow-up-right');
    a.onclick=event=>{
      event.preventDefault(); event.stopPropagation();
      this.jump(event.metaKey || event.ctrlKey);
    };
    this.body=el.createDiv({cls:'sy-body markdown-embed'});
    const content=this.body.createDiv({cls:'markdown-embed-content'});
    this.staticEl=content.createDiv({cls:'sy-static markdown-rendered'});
    this.edit=action(bar,'编辑',()=>this.embed?this.detach():this.mount(true));
    if(executable(r.text)) {
      this.staticEl.createEl('pre',{text:r.text});
      this.edit.remove(); return;
    }
    this.renderStatic();
    this.register(()=>this.detach());
    if(this.manual) return;
    // Visibility can change when Obsidian detaches a tab, folds a callout or virtualizes a list.
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries) if(entry.isIntersecting) this.mount(false);
    },{rootMargin:'180px'});
    observer.observe(el);
    this.register(()=>observer.disconnect());
  }
  async renderStatic() {
    if(this.renderer) this.removeChild(this.renderer);
    this.staticEl.empty();
    this.renderer=this.addChild(new MarkdownRenderChild(this.staticEl));
    await MarkdownRenderer.render(this.app,preview(this.r.text),this.staticEl,this.r.file.path,this.renderer);
  }
  async jump(newTab) {
    const {app,r}=this;
    const live=this.engine?.getSearchVisibleRange(this.embed?.view.editor.cm);
    const meta=app.metadataCache.getFileCache(r.file) || {};
    const block=meta.blocks?.[r.id];
    const line=live ? live[0]-1 : block ? start(block) : locate(r,split(await app.vault.cachedRead(r.file)),meta);
    if(line===null) new Notice('原文已变动，无法唯一定位，请核对来源。');
    const host=app.workspace.getLeavesOfType('markdown').find(l=>l.view.containerEl?.contains(this.containerEl));
    const leaf=newTab ? app.workspace.getLeaf('tab') : host || app.workspace.getLeaf(false);
    await leaf.openFile(r.file,{active:true,eState:{line:line??0,...(block && start(block)===line?{subpath:'#^'+r.id}:{})}});
  }
  detach() {
    if(this.embed) this.engine.leaves.detach(this.embed);
  }
  async mount(focus) {
    if(this.busy || !this._loaded || !this.containerEl.isShown()) return;
    if(this.embed) { if(focus) this.embed.view.editor.focus(); return; }
    const {app,r,body}=this;
    const engine=rangeEditor(app);
    if(!engine) {
      if(focus) new Notice('原地编辑需要启用兼容的 Block Link Plus 和嵌入块编辑功能。');
      return;
    }
    if(body.closest('.blp-inline-edit-root')) return;
    this.busy=true;
    let pending;
    try {
      const lines=split(await app.vault.cachedRead(r.file));
      const first=locate(r,lines,app.metadataCache.getFileCache(r.file)||{});
      if(first===null) { if(focus) new Notice('原文已变动，请刷新后编辑。'); return; }
      if(!this._loaded || !body.isShown()) return;
      const range=[first+1,first+1+r.last-r.first];
      const subpath=r.id?'#^'+r.id:'';
      const hostView=app.workspace.getLeavesOfType('markdown').find(l=>l.view.containerEl?.contains(body))?.view;
      const live=hostView && engine.isLivePreviewHostView(hostView);
      // The adapter inherits the installed engine, with a resolver scoped to this element only.
      // No global hooks, fake metadata, or insertion of ^ids in source notes.
      const adapter=Object.create(engine);
      adapter.parseInlineEmbed=()=>({kind:'block',file:r.file,subpath,visibleRange:range,editableRange:range});
      adapter.isInLivePreview=()=>body.isConnected;
      adapter.resolveEmbedLineRanges=(_,cm)=>{
        const doc=cm.state.doc;
        if(range[1]>doc.lines || doc.sliceString(doc.line(range[0]).from,doc.line(range[1]).to)!==r.text)
          throw Error('源块位置已变化');
        return {visibleRange:range,editableRange:range};
      };
      body.classList.add('sy-mounting');
      await adapter.mountInlineEmbedCore(body,{sourcePath:this.here},{
        requireLivePreview:true,origin:'live-preview',hostView:live?hostView:undefined
      });
      const root=body.querySelector('.blp-inline-edit-root');
      const embed=pending=root && engine.leaves.getEmbedFromElement(root);
      if(!embed) { if(focus) new Notice('暂时无法编辑，请跳到原文。'); return; }
      if(this.sourceEdit && !embed.view.editMode.sourceMode) embed.view.editMode.toggleSource();
      const cm=embed.view.editor.cm;
      const resolved=engine.getSearchVisibleRange(cm);
      const guard=resolved?.[0]===range[0] && resolved[1]===range[1] && cm.__blpInlineEditHasHideLine &&
        engine.installReadOnlyEditorGuard(cm,false,range);
      if(!guard || !this._loaded) { if(guard) guard(); return; }
      this.engine=engine; this.embed=embed;
      this.edit.hidden=!this.manual;
      this.edit.setText('完成');
      const restore=embed.restore;
      embed.restore=()=>{
        guard();
        const latest=engine.getSearchVisibleRange(cm);
        if(latest && latest[1]<=cm.state.doc.lines) {
          r.first=latest[0]-1; r.last=latest[1]-1;
          r.text=cm.state.doc.sliceString(cm.state.doc.line(latest[0]).from,cm.state.doc.line(latest[1]).to);
        }
        this.embed=null;
        restore();
        this.edit.hidden=false;
        this.edit.setText('编辑');
        if(this._loaded && !executable(r.text)) this.renderStatic();
      };
      pending=null;
      if(focus) {
        embed.view.editor.setCursor({line:first,ch:lines[first].length});
        embed.view.editor.focus();
      }
    } catch(e) {
      console.warn('[siyuan-embeds] Block Link Plus',e.name);
      if(focus) new Notice('暂时无法编辑，请跳到原文。');
    } finally {
      if(pending) engine.leaves.detach(pending);
      body.classList.remove('sy-mounting');
      this.busy=false;
    }
  }
}

class Blocks extends MarkdownRenderChild {
  constructor(plugin,el,mode,here) {
    super(el);
    this.plugin=plugin; this.mode=mode; this.here=here; this.rows=[]; this.entries=[];
  }
  onload() {
    this.plugin.views.add(this);
    this.register(()=>this.plugin.views.delete(this));
    const root=this.containerEl.createDiv({cls:'sy-blocks'});
    const bar=root.createDiv({cls:'sy-bar'});
    this.title=bar.createSpan();
    const random=randomMode(this.mode);
    this.refresh=action(bar,random?(this.mode==='daily'?'换两条':'换一条'):'刷新',()=>this.draw());
    this.out=root.createDiv();
    this.more=action(root,'继续查看',()=>this.page());
    this.more.hidden=true;
    this.draw().catch(e=>{console.error(e);this.title.setText('暂时无法读取来源，请刷新。')});
  }
  async draw() {
    this.refresh.disabled=true;
    try {
      const rows=await query(this.plugin.app,this.mode,this.here,this.rows);
      if(!this._loaded) return;
      for(const entry of this.entries) this.removeChild(entry);
      this.entries=[]; this.out.empty(); this.rows=rows;
      this.title.setText(this.mode==='daily'?'日记拾光':this.mode==='project'?'Project 随读':rows.length+' 条');
      if(!rows.length) this.out.createEl('small',{text:'暂无匹配内容'});
      this.page();
    } finally {this.refresh.disabled=false;}
  }
  page() {
    const from=this.entries.length;
    for(const r of this.rows.slice(from,from+20)) {
      const el=this.out.createDiv({cls:'sy-entry'});
      this.entries.push(this.addChild(new Entry(this.plugin,el,r,this.here,this.mode)));
    }
    this.more.hidden=this.entries.length>=this.rows.length;
  }
}

module.exports=class SiyuanEmbeds extends Plugin {
  onload() {
    this.views=new Set();
    this.registerMarkdownCodeBlockProcessor('sy-embed',(source,el,ctx)=>{
      const mode=source.trim();
      if(!modes.has(mode)) {el.setText('未知的嵌入类型');return;}
      if(el.closest('.blp-inline-edit-root, .sy-blocks')) return;
      ctx.addChild(new Blocks(this,el,mode,ctx.sourcePath));
    });
    this.register(()=>{for(const view of this.views) view.unload()});
  }
};
