// Render only the home template. No WebView, browser, RPC or saved profile.
'use strict';
const {readFileSync}=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
const read=name=>readFileSync(path.join(__dirname,'../web',name),'utf8');
const src=read('pilot.js'),start=src.indexOf('function pilotHome()'),end=src.indexOf('function updateControls()',start);
assert.ok(start>=0&&end>start);
const noop=()=>{};
const ctx=vm.createContext({
 root:{},state:{saved:[]},pilot:{info:{},draft:'unsent'},window:{},
 checkDocumentScope:noop,nav:noop,warning:'',PLink:()=>'',icon:()=>'',row:()=>'',
 $:()=>({}),paintThread:noop,paintPlan:noop,paintSelection:noop,updateControls:noop,
 esc:s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
});
vm.runInContext(read('dictionary.js')+'\n'+src.slice(start,end),ctx,{timeout:500});
ctx.pilotHome();
const empty=ctx.root.innerHTML;
assert.ok(!empty.includes('Weekly report'),'An empty profile advertises a routine it cannot run');
assert.match(empty,/data-p="routines"[^>]*>.*?Browse routines/);
assert.match(empty,/id="ask"[^>]+aria-describedby="pPrivacy"/);
for(const key of ['Browse routines','“Show my routines”']){
 assert.equal(ctx.window.pilotDictionary[key]?.length,2,key);
 assert.ok(ctx.window.pilotDictionary[key].every(s=>s.trim().length>0));
}
ctx.state.saved=[{name:'<Q&A>'}];ctx.pilotHome();
const populated=ctx.root.innerHTML;
assert.ok(populated.includes('“Run &lt;Q&amp;A&gt;”')&&!populated.includes('<Q&A>'));
assert.equal(ctx.pilot.draft,'unsent');
assert.equal((populated.match(/class="pQuickItem"/g)||[]).length,4);
console.log('PASS empty and saved home, translated labels, escaped name, input hint, draft and four shortcuts');
