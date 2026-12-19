const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const context={module:{},require:()=>({Plugin:class{},MarkdownRenderChild:class{}})};
vm.runInNewContext(fs.readFileSync(require.resolve('./main.js'),'utf8')+
  '\nmodule.exports={locate,query,executable,preview,rangeEditor,listEnd,Entry}',context);
const {locate,query,executable,preview,rangeEditor,listEnd,Entry}=context.module.exports;
const pos=(line,col=0,last=line)=>({position:{start:{line,col},end:{line:last}}});
function fixture(text,meta={}) {
  const file={path:'Project/Daily Note/Day.md',extension:'md',stat:{mtime:1}};
  return {file,app:{
    vault:{getMarkdownFiles:()=>[file],getFolderByPath:()=>({children:[file]}),cachedRead:async()=>text,
      getFileByPath:()=>file},
    metadataCache:{getFileCache:()=>meta,getBacklinksForFile:()=>({data:new Map([[file.path,meta.links]])})}
  }};
}
test('preserve markup, strip common indent and anchors, avoid nested queries',()=>{
  assert.equal(preview('    > [!sy-bg-7]\n    > **bold** ![[a.png|80]] ![[doc]] ^abc'),
    '> [!sy-bg-7]\n> **bold** ![[a.png|80]] [[doc]]');
  assert.ok(executable('> ~~~dataviewjs'));
  assert.ok(executable('`$=dv.pages()`'));
  assert.ok(!executable('- `09:30` [[note]]'));
});
test('timeline matches split list timestamps and ignores fenced examples',async()=>{
  const text='    > - [[2024-11-01]]\n    >   - `02:30:54` **text**';
  const {app}=fixture(text+'\n~~~\n> 2024-01-01 00:00:00\n~~~');
  const rows=await query(app,'timeline','Project/Daily Note.md');
  assert.equal(rows.length,1);
  assert.equal(rows[0].text,text);
  assert.equal(rows[0].last,1);
});
test('list includes descendants only within the matched section',()=>{
  const items=[pos(0),pos(1,2),pos(2,4),pos(5,2)];
  assert.equal(listEnd(items,0,pos(0,0,2)),2);
});
test('daily redraw avoids repeats and nested queries',async()=>{
  const {app}=fixture('- one\n- two\n- three\n- four\n- ~~~dataviewjs',
    {listItems:Array.from({length:5},(_,i)=>pos(i))});
  const old=await query(app,'daily','Home.md',[]);
  const fresh=await query(app,'daily','Home.md',old);
  assert.equal(new Set([...old,...fresh].map(r=>r.first)).size,4);
  assert.ok([...old,...fresh].every(r=>r.first<4));
});
test('find moved text only when unique or anchored',()=>{
  const r={text:'a\nb',first:0,last:1,id:'id'};
  assert.equal(locate(r,['z','a','b'],{}),1);
  const lines=['z','a','b','a','b'];
  assert.equal(locate(r,lines,{}),null);
  assert.equal(locate(r,lines,{blocks:{id:pos(3)}}),3);
  assert.equal(locate(r,['a','changed'],{}),null);
});
test('flash counts links per line, refs include entire list item',async()=>{
  const {app}=fixture('- a\n  b\n- c',{listItems:[pos(0,0,1),pos(2)],
    links:[0,1,2,2].map(i=>({...pos(i),link:'Note'}))});
  const flash=await query(app,'flash','Note.md');
  assert.equal(flash.length,2);
  assert.equal(flash[1].text,'  b');
  assert.equal((await query(app,'refs','Note.md'))[0].text,'- a\n  b');
});
test('missing or incompatible editor retains preview',()=>{
  for(const plugin of [undefined,{manifest:{version:'2.0.21'}},{manifest:{version:'3'}}])
    assert.equal(rangeEditor({plugins:{plugins:{'block-link-plus':plugin}}}),null);
});
test('jump requests the moved block in the host or in a new tab',async()=>{
  const {app,file}=fixture('start\ntext');
  let opened;
  const leaf=name=>({view:{containerEl:{contains:()=>true}},openFile:(f,o)=>opened=[name,f,o.eState.line]});
  app.workspace={getLeavesOfType:()=>[leaf('host')],getLeaf:kind=>leaf(kind)};
  const entry={app,r:{file,first:0,last:0,text:'text'}};
  for(const newTab of [true,false]) {
    await Entry.prototype.jump.call(entry,newTab);
    assert.deepEqual(opened,[newTab?'tab':'host',file,1]);
  }
});
