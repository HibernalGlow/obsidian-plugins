const {Plugin} = require('obsidian')
const dates = '.metadata-input-longtext:is([data-property-key="日期"],[data-property-key="完成_日期"],[data-property-key^="完成日期"])'
const links = ':is(.multi-select-pill-content,.bases-group-value .internal-link).internal-link[data-href*="/"]'
const heading = '.bases-group-heading'
function reset(e) {
  e.removeAttribute('data-pp-group')
  e.style.removeProperty('--ppg-bg')
  e.style.removeProperty('--ppg-ink')
}
module.exports = class PrettyBasesGroups extends Plugin {
  onload(){
    const attached = new Map()
    const attach = doc => {
      if (!doc?.body || attached.has(doc)) return
      let frame = 0, disposed = false
      const draw = () => {
        frame = 0
        if (disposed) return
        const pp = this.app.plugins.plugins['pretty-properties']?.api
        const keys = new Map()
        const groups = new Map()
        for (const e of doc.querySelectorAll('.bases-view :is('+dates+','+links+')')) {
          const raw = e.textContent.trim()
          let label = ''
          if (e.matches(dates)) {
            const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2})(?::\d{2})?)?$/.exec(raw)
            if(m) label = m.slice(1,4).join('/') + (m[4] ? ' ' + m[4] : '')
          } else if (raw===e.dataset.href) label = raw.split('/').pop()
          if (label) e.dataset.ppDisplay = label
          else delete e.dataset.ppDisplay
        }
        for(const leaf of this.app.workspace.getLeavesOfType('bases')){
          const c = leaf.view.controller
          const prop = c?.view?.config?.groupBy?.property
          if (!prop || !c.viewContainerEl) continue
          keys.set(c.viewContainerEl,prop)
          if (/^(note\.)?(重要|优先级)$/.test(prop)) {
            const counts = new Map()
            for(const g of c.view.data?.groupedData||[]){
              const key = g.key?.toString()
              counts.set(!key || key==='null' ? '无' : key, g.entries.length)
            }
            groups.set(c.viewContainerEl,counts)
          }
        }
        for(const h of doc.querySelectorAll(heading)){
          const v = h.querySelector('.bases-group-value')
          if(!v) continue
          const key = (keys.get(h.closest('.bases-view'))||'').replace(/^note\./,'') ||
            h.querySelector('.bases-group-property')?.textContent.trim()
          const count = groups.get(h.closest('.bases-view'))?.get(v.textContent.trim())
          if(count != null) h.dataset.ppCount = String(count)
          else delete h.dataset.ppCount
          const parts = v.querySelectorAll('.value-list-element')
          if(parts.length && v.hasAttribute('data-pp-group')) reset(v)
          for(const e of parts.length ? parts : [v]){
            const val = e.textContent.trim()
            const bg = key && pp?.getPropertyBackgroundColorValue?.(key,val)
            if(!bg || e.querySelector('.internal-link')){
              if(e.hasAttribute('data-pp-group')) reset(e)
              continue
            }
            if(e.dataset.ppGroup !== key) e.dataset.ppGroup=key
            e.style.setProperty('--ppg-bg',bg)
            e.style.setProperty('--ppg-ink',pp.getPropertyTextColorValue(key,val)||'var(--text-normal)')
          }
        }
      }
      const refresh = () => { if(!frame){frame=1;queueMicrotask(draw)} }
      const obs = new MutationObserver(changes=>{
        for(const m of changes) {
          if(m.target.closest?.('.bases-tbody') || m.target.parentElement?.closest('.bases-tbody') ||
            m.target.parentElement?.closest(heading) || m.target.matches?.(heading) ||
            [...m.addedNodes].some(n=>n.matches?.(heading+',.bases-tbody')||n.querySelector?.(heading+',.bases-tbody'))){refresh();break}
        }
      })
      obs.observe(doc.body,{subtree:true,childList:true,characterData:true})
      const stop=()=>{disposed=true;obs.disconnect();doc.querySelectorAll('[data-pp-group]').forEach(reset)
        doc.querySelectorAll('[data-pp-count],[data-pp-display]').forEach(e=>{delete e.dataset.ppCount;delete e.dataset.ppDisplay})}
      doc.addEventListener('pointerup',refresh,true)
      doc.addEventListener('change',refresh,true)
      const release = () => {
        doc.removeEventListener('pointerup',refresh,true)
        doc.removeEventListener('change',refresh,true)
        doc.defaultView?.removeEventListener('unload',release)
        attached.delete(doc)
        stop()
      }
      attached.set(doc,release)
      doc.defaultView.addEventListener('unload',release)
      refresh()
    }
    this.register(()=>{for (const release of attached.values()) release()})
    this.app.workspace.onLayoutReady(()=>{
      if(!this._loaded)return
      attach(document)
      this.app.workspace.iterateAllLeaves(l=>attach(l.view.containerEl.ownerDocument))
      this.registerEvent(this.app.workspace.on('window-open',(_,win)=>attach(win.document)))
    })
  }
}
