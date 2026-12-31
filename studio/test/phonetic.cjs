'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const context={window:{}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/phonetic.js'),'utf8'),context);
const {match}=context.window.LocalPilotPhonetic;
const items=[
 {id:'1',kind:'app',name:'Calculator'}, {id:'2',kind:'app',name:'Google Chrome'},
 {id:'3',kind:'app',name:'Notepad'}, {id:'4',kind:'app',name:'Microsoft Excel'},
 {id:'5',kind:'folder',name:'Downloads'}, {id:'6',kind:'file',name:'Sales Report.pdf'},
 {id:'7',kind:'routine',name:'Weekly Report'}, {id:'8',kind:'folder',name:'Desktop'},
 {id:'9',kind:'routine',name:'Invoice 2025'}, {id:'10',kind:'routine',name:'Invoice 2026'},
 {id:'11',kind:'file',name:'Client Budget.xlsx'}, {id:'12',kind:'file',name:'Client Budget.pdf'},
 {id:'13',kind:'app',name:'Acme Photon'}, {id:'14',kind:'folder',name:'Alpha Alpha'}
];
const saved=JSON.stringify(items);
for(const [request,id] of [
 ['open calculater','1'],['کیلکولیٹر کھولو','1'],['कैलकुलेटर खोलो','1'],
 ['کروم کھولو','2'],['open chrome','2'],['نوٹ پیڈ کھول دو','3'],['note pad ko kholo','3'],
 ['ایکسل کھولو','4'],['downloads folder kholo','5'],['ڈاؤنلوڈز کھولو','5'],
 ['open sales report','6'],['سیلز رپورٹ کھولو','6'],['weekly report wali routine chalao','7'],
 ['ویکلی رپورٹ چلاؤ','7'],['ڈیسک ٹاپ کھولو','8'],['invoice ۲۰۲۶ run karo','10'],
 ['open client budget.pdf','12'],['open acme foton','13'],['Alpha Alpha','14']
]) {
 const r=match(request,items);
 assert.equal(r.status,'match',request+' '+JSON.stringify(r));
 assert.equal(r.item,items.find(i=>i.id===id),request);
}
for(const request of ['mat karo','notepad mat kholo','don’t open Calculator','do not run weekly report',
                       'کروم مت کھولو','कैलकुलेटर मत खोलो','Excel nahi kholo','open Excel, no']) {
 assert.equal(match(request,items).status,'negated',request);
}
for(const request of ['','please','delete Notepad','send sales report','chrome kholo aur delete karo',
                      'open invoice 2024','open client budget.docx','open xxxxxxxxxxxxx','../Notepad',
                      'tell me about Notepad','open Calculator; run something else','x'.repeat(300)]) {
 assert.equal(match(request,items).status,'none',request);
}
const e=match('open Client Budget',items);
assert.equal(e.status,'clarify');
assert.equal(e.choices.length,2);
assert.equal(match('client budget',e.choices,{clarified:true}).status,'none');
assert.equal(match('Client Budget.pdf',e.choices,{clarified:true}).item.id,'12');
assert.equal(match('open Calculator',[items[0],{...items[0],id:'other'}]).status,'clarify');
assert.equal(match('open Calculator',[items[0],items[0]]).status,'match');
assert.equal(match('open Unknown',[]).status,'none');
assert.equal(match('open Notepad',[{name:'Notepad',kind:'app'}]).status,'none');
assert.equal(match('Notepad',items).explicit,false);
assert.equal(match('Notepad kholo',items).explicit,true);
assert.equal(JSON.stringify(items),saved);
console.log('PASS metadata-only phonetic name resolution, ambiguity, numeric IDs and negation');
