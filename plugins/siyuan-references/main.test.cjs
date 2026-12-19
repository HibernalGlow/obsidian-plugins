const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const source = fs.readFileSync(require.resolve("./main.js"), "utf8");
const load = (apiVersion = "1.15.1") => new Function("module","require",source+
  "\nreturn {compile,defaults,attach,findCache,mountAdapter,pathLength,shortenedText,shortenReading,editorMarks};")({}, () => ({
  Plugin: class {}, PluginSettingTab: class {}, apiVersion, syntaxTree: state => state.tree,
  Decoration: { mark: () => ({ range: (a,b) => ["local",a,b] }), replace: () => ({ range: (a,b) => ["hide",a,b] }), none: [], set: r => r }
}));
const { compile, defaults, attach, pathLength, shortenedText, shortenReading, editorMarks } = load();
const file = path => ({ path });
const match = (value,...paths) => ({ value, files: new Set(paths.map(file)) });
const here = file("Project/试验/甲.md");
const near = "Project/试验/乙.md";
const far = "Project/试验/子/丙.md";

test("exact parent, not a prefix, including unlisted and vault root folders", () => {
  const filter = compile(defaults);
  const node = match("乙文",near,far,here.path,"Project/试验二/乙.md","Project/试验/乙.pdf");
  const original = node.files;
  assert.deepEqual([...filter([node],here)[0].files], [file(near)]);
  assert.equal(original.size,5);
  assert.equal(filter([node],null).length,0);
  assert.equal(filter([match("测试","bar.md")], file("foo.md")).length,1);
  assert.equal(filter([match("测试","sub/bar.md")], file("foo.md")).length,0);
  assert.equal(filter([match("测试","x · 明细/bar.md")],file("x · 明细/foo.md")).length,0);
  assert.equal(compile({...defaults,scope:"off"})([node],here).length,0);
});

test("project includes children, unassigned directories stay local", () => {
  const filter = compile({...defaults,scope:"project"});
  const node = match("测试",far,"Project/试验二/丁.md","Project/试验/x · 明细/foo.md","Area/丙.md");
  assert.deepEqual([...filter([node],here,["Project/试验"])[0].files],[file(far)]);
  assert.equal(filter([node],here,["Project/未划分"]).length,0);
  assert.equal(filter([node],here,"Project/试验").length,0);
});

test("SiYuan expressions, multiple rules, Unicode, exclusion priority, invalid input", () => {
  const run = (options, words) => compile({...defaults,...options})(words.map(w=>match(w,near)),here).map(n=>n.value);
  assert.deepEqual(run({},["28","术语2","心彩","🌟"]),["心彩"]);
  assert.deepEqual(run({ include:"^测试\n/foo/i", exclude:"测试词$\n/99/" },["测试词","测试文本","FOO","foo99","普通"]),["测试文本","FOO"]);
  assert.deepEqual(run({ min:3 },["🌟词","三个字"]),["三个字"]);
  for (const exclude of ["[","/x/g","/x/y"]) assert.throws(()=>compile({...defaults,exclude}));
  assert.throws(()=>compile({...defaults,min:0}));
});

test("adapter forwards context and arguments, preserves lookup and removes only its wrapper", () => {
  class Cache {
    getCurrentMatchNodes(i,own,specific,source) {
      assert.equal(this,cache);
      assert.equal(arguments[4],123);
      return [match("测试",far)];
    }
  }
  const cache = new Cache(), owner = {filter:compile(defaults)};
  const invoke = specific => cache.getCurrentMatchNodes(0,null,specific,here,123);
  const dispose = attach(cache,owner);
  assert.deepEqual(invoke(null),[]);
  assert.equal(invoke(file(near)).length,1);
  dispose(); dispose();
  assert.equal(Object.hasOwn(cache,"getCurrentMatchNodes"),false);
  const release = attach(cache,owner);
  const later = cache.getCurrentMatchNodes.bind(cache);
  cache.getCurrentMatchNodes = later;
  release();
  assert.equal(cache.getCurrentMatchNodes,later);
  assert.equal(invoke(null).length,1);
  assert.equal(attach({getCurrentMatchNodes(){}},owner),undefined);
});

test("optional dependency, delayed load, duplicate callbacks, reading view and unload", async () => {
  let current, view = {}, clean, scheduled, refreshes = 0;
  const owner = {
    filter: compile(defaults), register(fn){clean=fn;}, registerEvent(){},
    app: {
      plugins:{getPlugin:()=>current},
      workspace:{getLeavesOfType:()=>[{view}],on(){},onLayoutReady(fn){scheduled=fn;}}
    }
  };
  const wait = ()=>new Promise(r=>setTimeout(r,12));
  const {discover,connected}=load().mountAdapter(owner);
  scheduled(); await wait(); assert.equal(connected(),false);
  const cache = {settings:{},getCurrentMatchNodes(i,own,specific,source){return [match("测试",far)];}};
  const original = cache.getCurrentMatchNodes;
  current={settings:cache.settings,manifest:{version:"1.24.39"},updateManager:{update:()=>refreshes++}};
  view = {previewMode:{_children:[{plugin:current,linkerCache:{cache}}]}};
  discover(); discover(); await wait(); discover(); await wait();
  assert.equal(connected(),true);
  assert.equal(refreshes,1);
  assert.notEqual(cache.getCurrentMatchNodes,original);
  current = undefined; discover(); await wait();
  assert.equal(cache.getCurrentMatchNodes,original);
  current = {manifest:{version:"1.24.40"}}; discover(); await wait();
  assert.equal(connected(),false);
  clean(); scheduled(); await wait();
  assert.equal(refreshes,1);
});

test("reading only shortens natural labels, keeps headings, blocks, alias and original destination", () => {
  for (const [href,label,expected] of [
    ["Area/Personal/心彩","Area/Personal/心彩","心彩"],
    ["A/B#第一/章","A/B > 第一/章","B > 第一/章"],
    ["A/B#^id","A/B#^id","B#^id"],
    ["A/B","自定义/标题",undefined],["#甲/乙","甲/乙",undefined]
  ]) assert.equal(shortenedText(href,label),expected);
  const link={dataset:{href:"A/B"},closest:()=>false,childNodes:[{}],firstChild:{data:"A/B",nodeType:3}};
  const root={querySelectorAll:()=>[link]};
  shortenReading(root); shortenReading(root);
  assert.equal(link.dataset.href,"A/B");
  assert.equal(link.firstChild.data,"B");
  assert.equal(pathLength("A/B|C/D"),0);
  assert.equal(pathLength("https://example.org/a"),0);
});

test("CM6 hides only path prefix in Live Preview and reveals it on selection", () => {
  const compute = (text,name,from,to,at=0,live=true) => {
    const state = {doc:{length:text.length},sliceDoc:(a,b)=>text.slice(a,b),selection:{ranges:[{from:at,to:at}]},
      field:()=>live,tree:{iterate:({enter})=>enter({name,from,to})}};
    return editorMarks({state,visibleRanges:[{from:0,to:text.length}]},true);
  };
  const text="  [[A/B#^id]]", name="hmd-internal-link_list-1";
  assert.deepEqual(compute(text,name,4,11),[["hide",4,6]]);
  assert.deepEqual(compute(text,name,4,11,7),[]);
  assert.deepEqual(compute(text,name,4,11,0,false),[]);
  for (const type of ["inline-code","hmd-embed_hmd-internal-link","hmd-internal-link_link-alias"])
    assert.deepEqual(compute(text,type,4,11),[]);
  assert.deepEqual(compute("[名称](a.md)","link",1,3),[["local",1,3]]);
  assert.deepEqual(compute("[名称](https://example.org)","link",1,3),[]);
});

test("optional fuzzy matches cannot bypass local scope or numeric exclusion", () => {
  const cache = {findFuzzyMatches(word,threshold,own,source) {
    return [{canonical:"测试",files:new Set([file(near), file(far)])},
            {canonical:"版本2",files:new Set([file(near)])}];
  }};
  const dispose = attach(cache,{filter:compile(defaults)},"findFuzzyMatches");
  const hit = cache.findFuzzyMatches("测试",80,here,here);
  assert.equal(hit.length,1);
  assert.deepEqual([...hit[0].files],[file(near)]);
  dispose();
  assert.equal(cache.findFuzzyMatches("测试",80,here,here).length,2);
});

test("adapter failure detaches and leaves host results and path display available", () => {
  const cache = {getCurrentMatchNodes(i,own,specific,source) {return [match("测试",far)];}};
  const original = cache.getCurrentMatchNodes;
  let errors = 0;
  const dispose = attach(cache,{filter(){throw Error("bad interface");}},undefined,()=>errors++);
  assert.equal(cache.getCurrentMatchNodes(0,null,null,here).length,1);
  assert.equal(errors,1);
  assert.equal(original,cache.getCurrentMatchNodes);
  assert.equal(shortenedText("A/乙","A/乙"),"乙");
  dispose();
});
