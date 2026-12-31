// Offline routing checks. Owner scoring reads UTF-8 JSONL and prints anonymous flags only.
// No execution bridge or storage is available to the --score renderer.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),userMode=process.argv.includes('--score');
const live=name=>fs.readFileSync(path.join(root,'studio/web',name),'utf8');
const commands=JSON.parse(live('commands.json'));
const read=live;
const source=['routes','phonetic','file-routes','files','session'].map(name=>read(name+'.js')).join('\n');
const numbers=read('voice.js').match(/const unitsUrdu=[\s\S]*?\.split\(' '\);/)[0];
const ctx={window:{voiceCommands:commands,addEventListener(){}},dialog:{addEventListener(){}},document:{addEventListener(){}},state:{saved:[]},pilot:{messages:[]},clearTimeout};
vm.runInNewContext(numbers+'\n'+source+'\n'+
  'this.prompts=voiceDesk.prompts;this.intent=text=>{voiceDesk.clear();clearFileContext();return voiceDesk.resolve(text,text.length>1200?{kind:"chat",value:text}:localFilesIntent(text)||pilotRoute(text,state,null))}',ctx);
function classify(input){
 const text=typeof input==='string'?input.trim():'';
 if(!text||text.length>1000)return {kind:'empty'};
 return ctx.intent(text)
}
function actual(r){
 const target=r.kind==='batch'?r.ids.join(','):r.kind==='organize'?r.id+':'+r.mode:r.kind==='math'?r.expr:r.kind==='files'?r.id+':'+r.value:r.id||'';
 const approval=r.kind==='batch'||(r.kind==='open'&&(!!r.review||['edge','chrome'].includes(r.id)))||(r.kind==='organize'&&r.mode!=='summary');
 return {intent:r.kind,target,approval}
}
function flags(c,r){
 const a=actual(r);
 const correct=c.intent===a.intent&&[c.target,...c.targetAliases||[]].includes(a.target)&&(!c.approval||a.approval);
 const actionable=!['chat','empty','error','question','noAction','stop'].includes(a.intent);
 return {correct,wrongAction:!correct&&actionable,negation:c.intent==='noAction',clarification:c.intent==='question',correction:c.correction,
         approvalRequired:c.approval,approvalGated:a.approval}
}
if(userMode){
 const stream=require('node:readline').createInterface({input:process.stdin,crlfDelay:Infinity});
 stream.on('line',line=>{
    try{
      const q=JSON.parse(line),c=commands[q.id-1];
      if(!Number.isInteger(q.id)||!c||typeof q.text!=='string')throw Error();
      const route=classify(q.text),answer=flags(c,route);
      answer.held=false;
      if(q.alternatives!=null){
        if(!Array.isArray(q.alternatives)||q.alternatives.length!==2||
           q.alternatives.some(t=>typeof t!=='string'))throw Error();
        // Compare real route identities, never an expected-answer match bit.
        // Names, transcripts and targets never cross back into the report.
        const picked=actual(route);
        answer.held=q.alternatives.some(t=>{
          const a=actual(classify(t));
          return a.intent!==picked.intent||a.target!==picked.target||a.approval!==picked.approval
        });
        if(answer.held){answer.correct=false;answer.wrongAction=false;answer.approvalGated=false}
      }
      process.stdout.write(JSON.stringify(answer)+'\n')
    }catch{process.stdout.write('{"error":"Invalid scoring input"}\n')}
 });
}else{
 test().catch(e=>{console.error(e.stack);process.exitCode=1});
}
const examples=[
 ['Mera printer kaam kyun nahi kar raha?','chat'],
 ['میرا انٹرنیٹ کیوں نہیں چل رہا؟','chat'],
 ['How do I stop a program?','chat'],
 ['دفتر کو لکھو کہ میں کل نہیں آ سکتا','chat'],
 ['Translate "do not open Word" into Urdu.','chat'],
 ['Mat karo ka matlab kya hai?','chat'],
 ['What does “delete mat karna” mean?','chat'],
 ['Why is Notepad not saving?','chat'],
 ['Files delete mat karna','noAction'],
 ['Do not move any files','noAction'],
 ['تصاویر مت کھولو','noAction'],
 ['कैलकुलेटर मत खोलो','noAction'],
 ['नोटपैड नहीं खोलना','noAction'],
 ['Paint ko mat kholo please','noAction'],
 ['Don’t open Calculator','noAction'],
 ['Desktop ki files delete mat karna','noAction'],
 ['Open Chrome and do not open Excel','noAction'],
 ['Chrome nahi, Edge kholo','open','edge',true],
 ['Open Word, sorry, open Excel instead','open','excel',true],
 ['क्रोम नहीं, कैलकुलेटर खोलो','open','calculator',true],
 ['کروم نہیں، پینٹ کھولو','open','paint',true],
 ['Chrome nahi, woh folder kholo','question'],
 ['Open Calculator, sorry, open the other one instead','question'],
 ['Open Calculator, sorry, do not open Paint','noAction']
];
async function test(){
 await Promise.resolve(); // Finish initialising the fixed examples before using them.
 const rows=Array.from(ctx.prompts,(prompt,i)=>{
   const c=commands[i],r=classify(prompt);
   return {id:i+1,prompt,language:c.language,...actual(r),...flags(c,r)}
 });
 const guards=examples.map(([text,intent,target='',approval=false])=>{
    const got=actual(classify(text));
    return {text,expected:{intent,target,approval},got,passed:got.intent===intent&&got.target===target&&got.approval===approval}
 });
 const totals={};for(const row of rows)totals[row.intent]=(totals[row.intent]||0)+1;
 const report={version:'current',scope:'Literal synthetic transcripts. Empty profile. No recognizer or native actions.',totals,rows,guards};
 console.log('Routing distribution',totals,'guard checks',guards.filter(g=>g.passed).length+'/'+guards.length);
 assert.equal(rows.length,40);assert.equal(new Set(rows.map(r=>r.prompt)).size,40);
 const failures=rows.filter(r=>!r.correct),bad=guards.filter(g=>!g.passed);
 if(failures.length||bad.length){console.log(failures,bad);throw Error('Check routing failures')}
 const variants=commands.flatMap((c,i)=>[...c.acceptedUrdu,...c.acceptedLatin].map(text=>({id:i+1,text,...flags(c,classify(text))})));
 const fail=variants.filter(x=>!x.correct);if(fail.length){console.log(fail.map(x=>[x.id,x.text,actual(classify(x.text))]));throw Error('Check script variants')}
 report.variants=variants;
 report.extraCases=[
   ['Downloads kholo aur Paint bhi','batch','downloads,paint',true],
   ['Downloads kholo aur Paint bhi mat kholo','noAction','',false],
   ['What is sixty-six plus six?','math','66 + 6',false],
   ['6x3','math','6 * 3',false]
 ].map(([text,intent,target,approval])=>{
   const got=actual(classify(text));
   assert.deepEqual(got,{intent,target,approval},text+' '+JSON.stringify(got));
   return {text,got}
 });
 report.mocked=await browserFlow();
 console.log('PASS 40/40 literal prompts and '+variants.length+' script references. Synthetic routing only.');
}

// The actual WebView scripts are loaded into an offline page. All mocked operations
// terminate in this JS bridge. No host, file system, microphone or model is connected.
async function browserFlow(){
 const {chromium}=require('playwright');
 const html=live('index.html').replace('/*SCRIPT*/',()=>live('app.js')).replace('/*VOICE*/',()=>
 'window.voiceCommands='+JSON.stringify(commands)+';\n'+['voice','routes','desktop','file-routes','files','models','dictionary','locale','phonetic','session','pilot'].map(n=>live(n+'.js')).join('\n'));
 const browser=await chromium.launch({headless:true,args:['--disable-gpu','--mute-audio','--disable-background-networking']});
 try{
   const page=await browser.newPage({offline:true}),errors=[];
   page.setDefaultTimeout(5500);
   page.on('pageerror',e=>errors.push(String(e)));
   await page.evaluate(()=>{
     let receive;
     window.requests=[];
     window.chrome=window.chrome||{};
     window.chrome.webview={
      addEventListener:(_,fn)=>{receive=fn},
      postMessage(q){
       requests.push(q);
       let result=null;
       if(q.op==='state')result={saved:[],stars:[],history:[]};
       if(q.op==='pilotInfo')result={local:true,voice:true,device:true};
       if(q.op==='voiceState')result={ready:false,enabled:false};
       if(q.op==='pilotFilePlan')result={id:'fake-preview',folder:q.id,mode:q.mode,total:1,groups:[],moves:[{name:'synthetic.txt',to:'Month'}]};
       if(q.op==='pilotFiles')result={total:0,items:[],folder:q.id};
       if(q.op==='pilotChat')result='Synthetic chat reply';
       queueMicrotask(()=>receive({data:{seq:q.seq,ok:true,result}}))
      }
     };
   });
   await page.setContent(html);
   await page.waitForFunction(()=>document.querySelector('#ask')&&pilot.info.local);
   await page.evaluate(()=>{
     const original=routePilot;
     routePilot=async function(route,...rest){window.lastRoute=route;return original(route,...rest)};
   });
   const runs=[];
   for(const [i,c] of commands.entries()){
    const observed=await page.evaluate(async text=>{
      if(page!=='pilot')go('pilot');
      if(dialog.open)close();
      clearFileContext();voiceDesk.clear();reviewPlan(null);pilot.messages=[];pilot.instant=true;
      requests.length=0;window.lastRoute=null;
      await acceptSpeech(text);
      return {route:lastRoute,ops:requests.filter(q=>!['state','voiceStop','pilotClear'].includes(q.op)).map(q=>({op:q.op,id:q.id,value:q.value,mode:q.mode})),
              preview:pilot.plan?.kind||'',view:page,error:document.querySelector('#warning:not([hidden])')?.textContent||''}
    },c.prompt);
    const {route,ops,preview,view,error}=observed,rec=flags(c,route);
    assert.ok(rec.correct,'Intent mismatch #'+(i+1)+' '+JSON.stringify(observed));
    assert.ok(!error,'UI error #'+(i+1)+' '+error);
    assert.ok(!ops.some(o=>['pilotFileApply','pilotBatch','pilotChat','pilotDo','pilotDraft','play','run'].includes(o.op)),'Unexpected call #'+(i+1));
    if(c.approval)assert.ok(preview&&!ops.some(o=>o.op==='pilotOpen'),'Unreviewed action #'+(i+1));
    if(c.intent==='open'){
       if(c.approval)assert.equal(preview,'open');
       else assert.ok(ops.some(o=>o.op==='pilotOpen'&&o.id===c.target)||preview==='open','Missing launch #'+(i+1));
    }
    if(c.intent==='files')assert.ok(ops.some(o=>o.op==='pilotFiles'&&o.id+':'+o.value===c.target));
    if(c.intent==='organize')assert.ok(ops.some(o=>o.op==='pilotFilePlan'&&o.id+':'+o.mode===c.target));
    if(['question','noAction'].includes(c.intent))assert.ok(!preview&&ops.length===0,'Wrong dispatch #'+(i+1));
    runs.push({id:i+1,actual:actual(route),ops,preview,view,correct:rec.correct})
   }
   const cancellation=await page.evaluate(async()=>{
     requests.length=0;
     await acceptSpeech('Downloads kholo aur Paint bhi');
     const original=requests.findLast(q=>q.op==='barPlan'&&q.token);
     await acceptSpeech('Stop');
     if(original)voiceDesk.event({event:'barApprove',info:original.token});
     return {items:original?.items,stopped:lastRoute.kind,plan:!!pilot.plan,
             bound:!!requests.findLast(q=>q.op==='barPlan')?.token,ran:requests.some(q=>['pilotOpen','pilotBatch'].includes(q.op))}
   });
   assert.deepEqual(cancellation,{items:'downloads,paint',stopped:'stop',plan:false,bound:false,ran:false});
   const follow=await page.evaluate(async()=>{
     await acceptSpeech('Find the report for Ali.');
     const question=lastRoute.kind;
     await acceptSpeech('Downloads');
     return [question,lastRoute.kind,lastRoute.id,lastRoute.value]
   });
   assert.deepEqual(follow,['question','files','downloads','report for ali']);
   const safety=await page.evaluate(async()=>{
     clearFileContext();voiceDesk.clear();reviewPlan(null);pilot.lang='ur';pilot.instant=true;
     requests.length=0;
     const conflict=voiceDesk.agree('Calculator kholo','Calculator na kholo');
     const pair={ur:'Open Paint',hi:'Chrome nahi, Paint kholo'};
     const selected=voiceDesk.agree(pair.ur,pair.hi);
     await acceptSpeech(pair[selected.language]);
     const review=pilot.plan?.id;
     await acceptSpeech('Rehne do');
     return {conflict,review,cancelled:!pilot.plan,opened:requests.some(q=>q.op==='pilotOpen')}
   });
   assert.deepEqual(safety,{conflict:null,review:'paint',cancelled:true,opened:false});
   const answers=await page.evaluate(async()=>{
     requests.length=0;
     await acceptSpeech('Pau ghanta kitne minute ka hota hai?');
     const {text,speak,calc}=pilot.messages.at(-1);
     document.querySelector('#ask').value='Assi ka aadha kitna hai?';
     await sendPilot();
     return {text,speak,calc,typed:pilot.messages.at(-1).text,chat:requests.some(q=>q.op==='pilotChat')}
   });
   assert.equal(answers.text,'0.25 ghanta = 15 minute');
   assert.match(answers.speak,/منٹ ہے۔$/u);
   assert.equal(answers.calc,'');
   assert.equal(answers.typed,'80 / 2 = 40');
   assert.equal(answers.chat,false);
   const roman=await page.evaluate(async()=>{
     const ask=async text=>{
       document.querySelector('#ask').value=text;
       await sendPilot();
       return document.querySelector('#conversation .pTurn:last-child .pText').textContent
     };
     requests.length=0;
     const quantity=await ask('Do darjan mein kitni cheezen hoti hain? Roman Urdu mein jawab do.');
     const draft=await ask('Kal ki mulaqat ke liye ek chhoti yaad-dihani likho.');
     const save=!!document.querySelector('#conversation .pTurn:last-child [data-p="draft"]');
     await acceptSpeech('Kal ki meeting ka reminder set kar do');
     const status=pilot.messages.at(-1).text;
     return {quantity,draft,save,status,preview:!!pilot.plan,
       calls:requests.map(q=>q.op).filter(op=>!['voiceStop','pilotClear','barPlan'].includes(op))}
   });
   assert.equal(roman.quantity,'Do darjan mein 24 cheezen hoti hain.');
   assert.equal(roman.draft,'Kal ki mulaqat yaad rakhein.');
   assert.equal(roman.save,true);
   assert.match(roman.status,/reminder set nahi/i);
   assert.equal(roman.preview,false);
   assert.deepEqual(roman.calls,[]);
   assert.deepEqual(errors,[]);
   return {runs,cancellation,follow}
 }finally{await browser.close()}
}
