const {Plugin, MarkdownView, setIcon, Notice, arrayBufferToBase64} = require('obsidian');
const ROOT = 'Project/Thesis/', HOME = ROOT+'论文首页.md', TASKS = ROOT+'任务/当前任务.md', BRIEF = ROOT+'毕业论文任务书.md';
const day = d => Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000;
const icons = {date:'calendar-days',todo:'list-checks',papers:'files',talk:'mic',research:'scale',library:'book-open',school:'graduation-cap'};
const anchor = (parent, label, path, cls='') => parent.createEl('a',{text:label, cls:'internal-link '+cls,attr:{href:path,'data-href':path}});
function icon(parent,name,cls='th-symbol') {
  const el=parent.createSpan({cls}); setIcon(el,name);return el;
}
function parseTasks(src) {
  const batch=src.match(/^本人确认的预计批次（开题）\s*(\d{4}-\d\d-\d\d)/m)?.[1];
  const rows=src.split(/^## 任务表\s*$/m)[1]?.split(/^## /m)[0]||'';
  const tasks=rows.split('\n').filter(r=>/^\|\s*T-\d+/.test(r)).map(r=>{
    const [,id,priority,action,owner,phase,date,status,evidence]=r.split('|').map(s=>s.trim());
    const target=/^待本人处理$/.test(status)&&!action.startsWith('校对')?null:evidence?.match(/\]\(\.\.\/([^()]+\.md)\)/)?.[1];
    return {id,priority,action,phase,date,status,target};
  }).filter(r=>r.priority==='P0'&&r.status&&!['已完成','已取消'].includes(r.status))
    .sort((a,b)=>a.date.localeCompare(b.date));
  return {batch,tasks};
}
module.exports=class ThesisHome extends Plugin {
  async onload(){
    this.themeArt='url("data:image/webp;base64,'+arrayBufferToBase64(await this.app.vault.adapter.readBinary(this.manifest.dir+'/lake.webp'))+'")';
    this.addCommand({id:'open', name:'打开论文首页',callback:()=>this.open()});
    this.addCommand({id:'layout',name:'切换原生 Bento 布局与自适应布局',checkCallback:checking=>{
      const view=this.app.workspace.getActiveViewOfType(MarkdownView);
      if(view?.file?.path!==HOME)return false;
      if(!checking){const native=view.containerEl.classList.toggle('th-native');
        view.previewMode.rerender(true);
        new Notice(native?'原生布局 · 可编辑 Bento 卡片':'论文首页 · 自适应布局');}
      return true;
    }});
    const ws=this.app.workspace;
    this.registerEvent(ws.on('file-open',f=>{
      if(f?.path!==HOME){
        const view=ws.getActiveViewOfType(MarkdownView);
        if(view?.file?.path!==HOME)view?.containerEl.classList.remove('th-native');
        return;
      }
      const leaf=ws.getActiveViewOfType(MarkdownView)?.leaf;
      if(leaf)this.reading(leaf);
    }));
    this.registerMarkdownPostProcessor((el,ctx)=>{
      if(ctx.sourcePath!==HOME)return;
      const root=el.querySelector('.bento-outer-div');
      if(root) {
        // Bento finishes Markdown rendering asynchronously. Check the mounted view as well.
        const paint=()=>{if(root.isConnected&&!root.classList.contains('th-ready'))this.decorate(root)};
        if(root.isConnected)paint();
        else window.requestAnimationFrame(paint);
      }
    },150);
    this.registerEvent(this.app.vault.on('modify',f=>{
      if([TASKS,BRIEF].includes(f.path))this.refresh();
    }));
    this.registerInterval(window.setInterval(()=>{if(this.today!==day(new Date()))this.refresh()},60000));
    ws.onLayoutReady(()=>{this.refresh();});
    this.register(()=>{for(const v of this.views()){v.containerEl.classList.remove('th-native');v.previewMode?.rerender(true);}});
  }
  views(){
    return this.app.workspace.getLeavesOfType('markdown').map(l=>l.view).filter(v=>v.file?.path===HOME);
  }
  async open(){
    const f=this.app.vault.getFileByPath(HOME);
    if(!f)return new Notice('找不到论文首页');
    const view=this.views()[0];
    if(view){await this.app.workspace.revealLeaf(view.leaf);this.app.workspace.setActiveLeaf(view.leaf,{focus:true});return this.reading(view.leaf);}
    return this.app.workspace.getLeaf('tab').openFile(f,{state:{mode:'preview'}});
  }
  reading(leaf){
    const s=leaf.getViewState();
    if(s.state?.file===HOME&&s.state.mode!=='preview')return leaf.setViewState({...s,state:{...s.state,mode:'preview'}});
  }
  async read(path){
    const f=this.app.vault.getFileByPath(path);
    return f?this.app.vault.cachedRead(f):'';
  }
  async refresh(){
    this.today=day(new Date());
    const [tasks,brief]=await Promise.all([this.read(TASKS),this.read(BRIEF)]);
    this.data=parseTasks(tasks);
    this.title=brief.match(/\|\s*课题名称\s*\|\s*([^|]+)/)?.[1].trim();
    this.tutor=brief.match(/\|\s*指导教师\s*\|\s*([^|]+)/)?.[1].trim();
    for(const v of this.views())for(const root of v.containerEl.querySelectorAll('.bento-outer-div'))this.decorate(root);
  }
  decorate(root){
    if(root.closest(".th-native")||!this.data||!root.querySelector('[data-id="nbu-cover"]'))return;
    root.style.setProperty('--th-land',this.themeArt);
    for(const card of root.querySelectorAll('.bento-item[data-id^="nbu-"]')){
      const key=card.dataset.id.slice(4), box=card.querySelector('.bento-safe-markdown');
      if(!box)continue;
      const head=card.querySelector('.bento-item-header');
      const links=[...box.querySelectorAll('a.internal-link:not(.th-action)')];
      if(!links.length)continue;
      const title=box.querySelector('strong')?.innerText?.replace(/\n/g,'');
      for (const link of links) link.querySelectorAll('.th-symbol,.th-end').forEach(e=>e.remove());
      box.empty();box.classList.add('th-body');
      if(!head.querySelector('.th-symbol')&&icons[key])head.prepend(icon(head,icons[key]));
      if(key==='cover'){
        const imprint=box.createDiv('th-imprint');
        icon(imprint,'landmark');imprint.createSpan({text:'宁波大学法学院　/　2027 届本科毕业论文'});
        const name=box.createEl('strong',{text:this.title||title||'毕业论文'});
        if(name.textContent==='交通自助处罚中陈述申辩权放弃的认定')name.innerHTML='交通自助处罚中<br>陈述申辩权放弃的认定';
        const meta=box.createDiv('th-meta');
        if(this.tutor)meta.createSpan({text:'指导教师　'+this.tutor});
        links[0].setText('任务书');
        meta.append(...links);icon(links.at(-1),'arrow-up-right');
      } else if(key==='date'){
        const {batch}=this.data;
        const diff=batch?Date.parse(batch)/86400000-day(new Date()):NaN;
        const num=box.createDiv('th-days');
        if(Number.isFinite(diff)&&diff>0){
          num.createSpan({text:String(diff).padStart(2,'0')});num.createSpan({text:'天后'});
        }else num.createSpan({text:diff===0?'今天':diff<0?'批次已过':'待确认',cls:'th-past'});
        const link=links[0]; link.setText(batch?batch.replaceAll('-',' / '):'查看批次安排');icon(link,'arrow-up-right');box.append(link);
        box.createDiv({cls:'th-hint',text:'预计批次，以学院通知为准'});
      } else if(key==='todo'){
        const all=links[0], tasks=this.data.tasks;
        const bar=box.createDiv('th-sub');bar.createSpan({text:'按建议完成日排序'});all.setText('全部任务');bar.append(all);icon(all,'arrow-up-right');
        if(!tasks.length)box.createDiv({text:'未读取到待办的 P0 任务，请核对任务表。'});
        const list=box.createDiv('th-list');
        for(const t of tasks.slice(0,4)){
          let target=t.target&&this.app.vault.getFileByPath(ROOT+t.target)?ROOT+t.target:TASKS+'#任务表';
          const row=anchor(list,'',target,'th-action');
          row.title=t.id+' · '+t.action+' · '+t.status+' · 建议 '+t.date;
          const diff=Date.parse(t.date)/86400000-day(new Date());
          row.createSpan({text:diff===0?'今天':t.date.slice(5).replace('-','/'),cls:'th-when '+(diff===0?'th-now':diff<0?'th-early':'')});
          row.createSpan({text:t.action,cls:'th-name'});
          row.createSpan({text:t.status,cls:'th-state'+(t.status==='进行中'?' th-doing':'')});
        }
      } else {
        links.forEach((link,i)=>{
          box.append(link);
          if(key==='papers'||key==='talk'){
            link.prepend(icon(link,(key==='papers'?['file-pen-line','book-open-text','languages','languages']:['timer','audio-lines','messages-square'])[i]||'file'));
            icon(link,'chevron-right','th-end');
          }
        });
      }
    }
    if(!root.classList.contains('th-ready')){
      root.classList.add('th-ready');
      for(const type of ['pointerdown','dblclick','keydown'])root.addEventListener(type,e=>{
        if(!root.closest('.th-native')&&e.target.closest('.bento-item')&&(type!=='keydown'||(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='d'))e.stopPropagation();
      },true);
    }
  }
}
