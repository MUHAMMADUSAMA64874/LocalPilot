// Offline WebView tests. All text, model responses and providers are fixtures.
// The bridge only records messages in this test page and never performs an action.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const read=f=>fs.readFileSync(path.join(__dirname,'../web',f),'utf8');
const html=read('index.html')
 .replace('/*SCRIPT*/',()=>read('app.js'))
 .replace('/*VOICE*/',()=> 'window.voiceCommands='+read('commands.json')+';\n'+
 ['voice','routes','desktop','file-routes','files','models','dictionary','locale','phonetic','session','pilot'].map(n=>read(n+'.js')).join('\n'));
async function test(){
 const browser=await chromium.launch({headless:true,args:['--mute-audio','--disable-background-networking','--disable-gpu']});
 try{
  const page=await browser.newPage({offline:true}),errors=[];
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.evaluate(()=>{
   let receive;
   window.calls=[];window.outcome='Complete';
   window.chrome=window.chrome||{};
   window.chrome.webview={
    addEventListener:(_,fn)=>{receive=fn},
    postMessage(q){
     calls.push(q);
     let result=null;
     if(q.op==='state')result={saved:[],stars:[],history:[]};
     if(q.op==='voiceState')result={ready:false,enabled:false};
     if(q.op==='pilotInfo')result={local:true,voice:true,online:true,device:true};
     if(q.op==='pilotChat'){
       result=outcome;
       if(result==='stop'||result==='error'){
         receive({data:{event:'coreToken',info:{generation:q.generation,text:'Streamed fragment'}}});
         if(result==='stop')queueMicrotask(()=>pilotAct('stop'));
         return queueMicrotask(()=>receive({data:{seq:q.seq,ok:false,error:'Interrupted'}}))
       }
     }
     queueMicrotask(()=>receive({data:{seq:q.seq,ok:true,result}}))
    }
   };
  });
  await page.setContent(html);
  await page.waitForFunction(()=>!!document.querySelector('#ask')&&pilot.info.local);
  const source='HEAD-17'.padEnd(24996,'a')+'MID-52'+'b'.repeat(24991)+'TAIL-81';
  assert.equal(source.length,50000);
  const task='Translate into Urdu',expected=task+'\n\n'+source;
  const clarification={needsTask:true,text:'What should I do with this document?'};
  const partial={incomplete:true,text:'Partial result'};
  const run=(fn,arg)=>page.evaluate(fn,arg);
  const send=async(text,result,spoken=false)=>run(async ({text,result,spoken})=>{
    window.outcome=result;
    if(spoken)await acceptSpeech(text);
    else {setDraft(text,false);await sendPilot()}
  },{text,result,spoken});
  const last=()=>run(()=>calls.findLast(q=>q.op==='pilotChat'));
  const fresh=()=>run(()=>pilotAct('new'));
  const change=runtime=>run(pref=>{modelsPanel.restore(pref);pilotHome()},runtime);
  const provider=async provider=>run(async choice=>{
    settingsDialog();$('#provider').value=choice;await pilotAct('settingsSave')
  },provider);
  const hasSource=()=>run(()=>JSON.stringify(pilot).includes('TAIL-81')||document.body.innerText.includes('TAIL-81'));
  const retry=async()=>run(async()=>{
    window.outcome='Complete';
    const b=document.querySelector('.pAnswer:last-child [data-p=continue]');
    if(!b)return '';
    await pilotAct('continue',b.dataset.key);
    return b.textContent.trim();
  });
  const checkFull=async (value,flag)=>{
    const q=await last();
    for(const marker of ['HEAD-17','MID-52','TAIL-81'])assert.ok(q.value.includes(marker),'Missing '+marker);
    assert.ok(q.value===value,'Source was shortened, reordered or duplicated');
    assert.equal(!!q.documentTask,flag);
    assert.equal(q.context,'','Never prepend a second partial copy as context');
    assert.equal(q.provider,'local')
  };
  await send(source,clarification);await send(task,partial);
  await checkFull(expected,true);
  assert.equal(await retry(),'Restart document');await checkFull(expected,true);
  console.log('PASS full 50,000-character source and first-line task on follow-up and retry');

  for(const reason of ['stop','error','limit']){
    await fresh();
    const doc='Summarize\n'+source.slice(0,12000)+source.slice(12010);
    await send(doc,reason==='limit'?partial:reason);
    assert.equal(await retry(),'Restart document',reason);
    await checkFull(doc,false);
  }
  await fresh();await send('Tell me a short story.',partial);
  assert.equal(await retry(),'Continue');
  assert.ok((await last()).value.includes('Partial result'));
  console.log('PASS Stop, error, length cap, direct document restart and ordinary Continue');

  await fresh();await send(source,clarification);
  await send('Open Calculator',clarification,true);
  await checkFull('Open Calculator\n\n'+source,true);
  assert.ok(!await run(()=>calls.some(q=>q.op==='pilotOpen'||q.op==='pilotBatch')||!!pilot.plan));
  const count=()=>run(()=>calls.filter(q=>q.op==='pilotChat').length);
  const n=await count();
  await send('x'.repeat(541),'Ignored');await send('one\ntwo','Ignored');
  assert.equal(await count(),n);
  await send(task,'Complete',true);
  await checkFull(expected,true);
  await send('Now a brief question.','Complete');
  assert.ok(!(await last()).context.includes('TAIL-81'));
  console.log('PASS speech stays text-only, invalid instructions do not consume the source');

  await fresh();await send('الف'.repeat(390),clarification);
  await page.locator('[data-p=discardDocument]').click();
  assert.ok(!await run(()=>JSON.stringify(pilot).includes('الف'.repeat(390))),'Urdu source still present after discard');
  for(const way of ['discard','new','cloud','runtime','model','url']){
    await fresh();await send(source,clarification);
    assert.ok(await hasSource());
    if(way==='discard')await page.locator('[data-p=discardDocument]').click();
    if(way==='new')await fresh();
    if(way==='cloud'){await provider('gemini');await provider('local')}
    if(way==='runtime')await change({runtime:'custom',model:'local-A',url:'http://localhost:9000/v1'});
    if(way==='model')await change({runtime:'custom',model:'local-B',url:'http://localhost:9000/v1'});
    if(way==='url')await change({runtime:'custom',model:'local-B',url:'http://localhost:9001/v1'});
    assert.ok(!await hasSource(),'Source remained after '+way);
    await send(task,'Separate reply');
    const q=await last();
    assert.ok(q.value===task&&!q.context.includes('TAIL-81'),way+' sent prior source');
  }
  await fresh();await send(source,clarification);await send(task,partial);
  await change({runtime:'ollama',model:'fixture'});
  const before=await count();
  await assert.rejects(retry(),/original local provider/);
  assert.equal(await count(),before);
  await fresh();assert.ok(!await hasSource());
  assert.deepEqual(errors,[]);
  console.log('PASS discard, New chat, Gemini switch, runtime, model, URL and cross-provider retry rejection');
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e.stack);process.exitCode=1});
