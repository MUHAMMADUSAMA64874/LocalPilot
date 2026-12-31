// Real shell and event handlers, synthetic native replies. No network, desktop,
// account data or model processes. Screenshots illustrate states, not scores.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const project=path.resolve(__dirname,'../..');
const read=f=>fs.readFileSync(path.join(project,'studio/web',f),'utf8');
const out=path.join(project,'tmp');fs.mkdirSync(out,{recursive:true});
const html=read('index.html')
 .replace('/*STYLE*/',()=>['style','pilot','workspace','files','models'].map(n=>read(n+'.css')).join('\n'))
 .replace('/*SCRIPT*/',()=>read('app.js').replace('/*SCENE*/',()=>read('landscape.svg')))
 .replace('/*VOICE*/',()=>['voice','routes','desktop','file-routes','files','models','pilot'].map(n=>read(n+'.js')).join('\n'));
const {chromium}=require('playwright');
process.env.TEMP=process.env.TMP=path.join(project,'tmp');

async function test(){
 const browser=await chromium.launch({headless:true,args:['--disable-gpu','--mute-audio','--disable-background-networking']});
 try{
  const errors=[];
  const page=await browser.newPage({offline:true,viewport:{width:1140,height:864}});
  page.setDefaultTimeout(4500);
  page.on('pageerror',e=>errors.push(String(e)));
  await page.evaluate(()=>{
    let receive, running=true, test;
    window.requests=[];window.ollama=true;window.fail=false;window.sensor=true;window.hot=false;window.emptyModelList=false;
    const reply=(seq,result,error)=>receive({data:{seq,ok:!error,result,error}});
    window.fakeReply=reply;
    window.fakeEvent=(event,info)=>receive({data:{event,info}});
    window.complete=()=>reply(test,{passed:19,total:21,p50Ms:1534,p95Ms:2482,cachedTokens:49,device:'cuda',failed:['3-en','6-en']});
    window.chrome=window.chrome||{};
    window.chrome.webview={
      addEventListener:(_,fn)=>{receive=fn},
      postMessage(q){
        requests.push(q);
        let result=null;
        if(q.op==='state')result={saved:[],stars:[],history:[]};
        if(q.op==='voiceState')result={ready:true,enabled:true};
        if(q.op==='pilotInfo')result={local:true,online:true,voice:true,device:true,shortcut:true};
        if(q.op==='pilotModels'){
          if(window.fail){setTimeout(()=>reply(q.seq,null,'Local engine unavailable. Try Refresh.'),5);return}
          const gpu=window.sensor;
          result={status:{running,ready:running,device:running?'cuda':null,ac:gpu,gpu,gpuTempC:gpu?(window.hot?81:46):null,freeMiB:gpu?(running?1880:5710):null,totalMiB:gpu?6144:null,requiredMiB:4400,fits:gpu,reason:gpu?'GPU available':'GPU monitoring unavailable'},
            installed:[
              {name:'Qwen3.5 4B Q4_K_M',sizeMiB:2890,requiredMiB:4400,active:true},
              {name:'Qwen3 4B Instruct 2507',sizeMiB:2386,requiredMiB:3600,active:false},
              {name:'LFM3 1.7B',sizeMiB:1048,requiredMiB:2150,active:false}
            ],
            providers:[
              {id:'ollama',online:window.ollama,models:window.ollama?['qwen3:4b','gemma3:1b']:[]},
              {id:'atomic',online:false,models:[]}
            ]};
          if(window.emptyModelList)result.installed=[];
          if(q.url)result.providers.push({id:'custom',online:true,url:q.url,models:['qwen3:local','<script>alert("model")</'+'script>']});
        }
        if(q.op==='pilotChat')return;
        if(q.op==='pilotModelTest'){test=q.seq;return}
        if(q.op==='cancel'&&test){const pending=test;test=0;setTimeout(()=>reply(pending,null,'Cancelled'),10)}
        if(q.op==='pilotModelUnload')running=false;
        setTimeout(()=>reply(q.seq,result),8);
      }
    };
  });
  await page.setContent(html);
  assert.equal(await page.locator('nav path[d="undefined"]').count(),0,'all main navigation icons loaded');
  const click=s=>page.locator(s).click();
  const eligible=()=>page.waitForSelector('#model-refresh:enabled');
  const selected=()=>page.evaluate(()=>modelSelection());
  const count=op=>page.evaluate(op=>requests.filter(q=>q.op===op).length,op);
  async function shot(name){
    await page.waitForTimeout(245);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflow');
    assert.deepEqual(errors,[]);
    if(process.env.LOCALPILOT_TEST_NO_SHOTS)return;
    fs.mkdirSync(out,{recursive:true});
    await page.screenshot({path:path.join(out,'models-simulated-'+name+'.png'),fullPage:true});
  }
  await page.waitForSelector('#ask');
  await click('nav [data-go=models]');await eligible();
  assert.equal(await page.locator('nav [data-go=models]').getAttribute('aria-current'),'page');
  assert.deepEqual(await selected(),{runtime:'builtin'});
  assert.equal(await count('pilotModelTest'),0);
  assert.match(await page.locator('#model-files summary').innerText(),/\(3\)/);
  await shot('ready');
  await click('#model-test');
  await page.waitForSelector('#model-stop');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'model-stop');
  await page.evaluate(()=>fakeEvent('modelProgress',{done:8,total:21,passed:7}));
  assert.match(await page.locator('#model-progress').innerText(),/8 of 21/);
  await shot('testing');
  await page.keyboard.press('Escape');await eligible();
  assert.equal(await count('cancel'),1);
  assert.equal(await page.locator('.mdResults').count(),0);
  await click('#model-test');await page.waitForSelector('#model-stop');
  await page.evaluate(()=>complete());await eligible();
  assert.match(await page.locator('.mdResults').innerText(),/19 \/ 21/);
  await click('.mdResults summary');
  await shot('result');
  await page.locator('#model-choice-ollama').selectOption('gemma3:1b');
  assert.deepEqual(await selected(),{runtime:'builtin'});
  await click('#model-use-ollama');await eligible();
  assert.equal(await count('pilotModelUnload'),1);
  assert.deepEqual(await selected(),{runtime:'ollama',url:'',model:'gemma3:1b'});
  await click('#model-address');
  const input=page.locator('#model-url');
  const prior=await count('pilotModels');
  for(const bad of ['https://example.org/v1','http://127.0.0.1:0/v1','http://[::1]:65536/v1',
    'http://localhost:3000/v1?secret=a','http://127.256.1.1:9000/v1',
    'http://localhost:8000/api/../../abc','http://localhost:1234@remote.test:5000/v1']){
    await input.fill(bad); await input.press('Enter');
    assert.equal(await input.getAttribute('aria-invalid'),'true');
  }
  assert.equal(await count('pilotModels'),prior);
  await input.fill('https://example.org/v1');await input.press('Enter');
  await shot('invalid');
  await input.fill('http://LOCALHOST:1234/Models/v1');await input.press('Enter');await eligible();
  assert.equal(await page.evaluate(()=>requests.filter(q=>q.op==='pilotModels').at(-1).url),'http://localhost:1234/Models/v1');
  await click('#model-address');
  await input.fill('http://[::1]:8080/v1');await input.press('Enter');await eligible();
  assert.equal(await page.locator('#modelsView script').count(),0);
  await click('#model-use-custom');await eligible();
  assert.deepEqual(await selected(),{runtime:'custom',url:'http://[::1]:8080/v1',model:'qwen3:local'});
  await click('#model-test');await page.waitForSelector('#model-stop');
  const last=await page.evaluate(()=>requests.filter(q=>q.op==='pilotModelTest').at(-1));
  assert.equal(last.url,'http://[::1]:8080/v1');assert.equal(last.model,'qwen3:local');
  await click('#model-stop');await eligible();
  assert.equal(await count('cancel'),2);
  await click('#model-use-ollama');await eligible();
  assert.equal(await count('pilotModelUnload'),1);
  await page.evaluate(()=>{window.ollama=false;window.sensor=false});
  await click('#model-refresh');await eligible();
  assert.deepEqual(await selected(),{runtime:'builtin'});
  await shot('offline');
  await page.evaluate(()=>{window.fail=true});
  await click('#model-refresh');await eligible();
  assert.match(await page.locator('.mdProblem').innerText(),/unavailable/);
  await shot('error');
  await page.evaluate(()=>{window.fail=false;window.ollama=true;window.sensor=true;window.hot=true;window.emptyModelList=true});
  await click('#model-refresh');await eligible();
  assert.equal(await page.locator('#model-test').isDisabled(),true);
  await click('#model-files summary');
  assert.match(await page.locator('#model-files').innerText(),/No local model files/);
  await click('#model-files summary');
  await page.evaluate(()=>{window.hot=false});
  await click('#model-refresh');await eligible();
  assert.equal(await page.locator('#model-test').isDisabled(),true);
  await page.evaluate(()=>{window.emptyModelList=false});
  await click('#model-refresh');await eligible();
  await click('#model-files summary');
  for (const width of [930,768,570,439,375,320]){
    await page.setViewportSize({width,height:680});
    if(width===439||width===768)await shot(String(width));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);
  }
  await click('nav [data-go=pilot]');await page.waitForSelector('#ask');
  await page.setViewportSize({width:1140,height:780});
  // Drive the integrated chat UI through the same bridge callbacks as a native
  // request. All text is synthetic and only the mock can complete a request.
  const ask=async value=>{
    await page.fill('#ask',value);await page.press('#ask','Enter');
    await page.waitForFunction(()=>!!pilot.op);
    return await page.evaluate(()=>requests.filter(q=>q.op==='pilotChat').at(-1));
  };
  const token=(q,text)=>page.evaluate(info=>fakeEvent('coreToken',info),{generation:q.generation,text});
  const finish=async(q,text,error='')=>{
    await page.evaluate(({seq,text,error})=>fakeReply(seq,text,error),{seq:q.seq,text,error});
    await page.waitForFunction(()=>!pilot.op);
  };
  const mode=async provider=>{
    await click('#pMode');await page.selectOption('#provider',provider);
    await click('[data-p=settingsSave]');await page.waitForFunction(p=>pilot.provider===p,provider);
  };
  const htmlText='<b>Fixture</b> <button data-p="launch">Open Calculator</button> <img src=x onerror="window.unsafe=true">';
  const first=await ask('Why are winter days shorter?');
  assert.equal(first.runtime,'builtin');assert.equal(first.context,'');
  assert.ok(Number.isInteger(first.generation));
  await token(first,htmlText.slice(0,14));await token(first,htmlText.slice(14));
  assert.equal(await page.locator('#streamedReply .pText').textContent(),htmlText);
  assert.equal(await page.locator('#streamedReply .pText *').count(),0);
  assert.equal(await page.evaluate(()=>pilot.messages.some(m=>m.reply)),false);
  await finish(first,htmlText);
  assert.equal(await page.locator('#streamedReply').count(),0);
  assert.equal(await page.locator('.pAnswer .pText').textContent(),htmlText);
  assert.equal(await page.locator('.pAnswer .pText *').count(),0);

  const partial=await ask('Explain the winter solstice.');
  assert.match(partial.context,/winter days/);
  assert.ok(partial.generation>first.generation);
  await token(partial,'Cut short before completion');
  assert.equal(await page.locator('#streamedReply').count(),1);
  const cancels=await count('cancel');
  await click('#pAsk');
  await page.waitForFunction(()=>!pilot.op);
  assert.equal(await count('cancel'),cancels+1);
  assert.equal(await page.locator('#streamedReply').count(),0);
  await token(partial,'Outdated fragment');await finish(partial,'Outdated final answer');
  assert.doesNotMatch(await page.locator('#conversation').innerText(),/Outdated/);
  assert.equal(await page.evaluate(()=>pilot.messages.filter(m=>m.reply).length),1);

  await click('nav [data-go=models]');await eligible();
  await click('#model-use-ollama');await eligible();
  await click('nav [data-go=pilot]');await page.waitForSelector('#ask');
  assert.equal(await page.locator('#pMode').getAttribute('aria-label'),'Ollama mode');
  const external=await ask('Explain the seasons.');
  assert.equal(external.runtime,'ollama');assert.equal(external.context,'');
  assert.doesNotMatch(JSON.stringify(external),/winter|Fixture|Cut short|Outdated/);
  assert.ok(external.generation>partial.generation);
  await token(partial,'Outdated fragment');
  assert.equal(await page.locator('#streamedReply').count(),0);
  await token(external,'Earth');
  await token(partial,'Outdated fragment');
  assert.equal(await page.locator('#streamedReply .pText').textContent(),'Earth');
  await finish(external,'Earth has a tilted axis.');
  assert.equal(await page.locator('#streamedReply').count(),0);

  // A Gemini speech transcript must wait for explicit review and Send. No
  // audio, past text, local model ID, endpoint or desktop action goes along.
  await mode('gemini');
  const chats=await count('pilotChat');
  await page.evaluate(()=>acceptSpeech('Explain the Moon.'));
  assert.equal(await page.inputValue('#ask'),'Explain the Moon.');
  assert.equal(await count('pilotChat'),chats);
  await click('#pAsk');await page.waitForFunction(()=>pilot.op==='working');
  const remote=await page.evaluate(()=>requests.filter(q=>q.op==='pilotChat').at(-1));
  assert.deepEqual(Object.keys(remote).filter(k=>k!=='generation').sort(),['context','op','provider','send','seq','spoken','value']);
  if('generation' in remote)assert.ok(Number.isInteger(remote.generation));
  assert.equal(remote.provider,'gemini');assert.equal(remote.value,'Explain the Moon.');
  assert.equal(remote.send,true);assert.equal(remote.context,'');assert.equal(remote.spoken,false);
  await token(external,'Stale local response');
  assert.equal(await page.locator('#streamedReply').count(),0);
  await finish(remote,'Remote fixture answer.');
  await mode('local');
  const lost=await ask('Why does the sky look blue?');
  assert.match(lost.context,/tilted axis/);assert.doesNotMatch(lost.context,/Remote fixture/);assert.equal(lost.runtime,'ollama');
  await token(lost,'Incomplete response');
  await finish(lost,null,'Selected model is unavailable.');
  assert.equal(await page.locator('#streamedReply').count(),0);
  assert.deepEqual(await selected(),{runtime:'builtin'});
  const retry=await ask('Explain refraction.');
  assert.equal(retry.runtime,'builtin');assert.doesNotMatch(retry.context,/Moon|Remote fixture|Incomplete response/);
  await token(retry,'Another partial answer');
  await page.keyboard.press('Escape');await finish(retry,'Cancelled reply');
  assert.doesNotMatch(await page.locator('#conversation').innerText(),/Cancelled reply/);
  assert.equal(await page.evaluate(()=>!!window.unsafe),false);
  await click('#freshChat');
  const sample=await ask('Weekly sales report mein kya likhun?');
  await token(sample,'Pehle is haftay ki total sales likhein aur pichlay haftay se farq dikhayein. ');
  await token(sample,'Phir sab se zyada bikne wali products');
  await page.waitForSelector('#streamedReply');
  await shot('pilot-streaming');
  await click('#pAsk');
  await finish(sample,'Late reply');
  assert.equal(await page.locator('.pAnswer [data-p=continue]').count(),1);
  await shot('pilot-stopped');
  for(const op of ['pilotOpen','pilotDo','pilotFileApply','pilotBatch','pilotMic','pilotKey'])assert.equal(await count(op),0);
  console.log('PASS Streaming: safe partial and complete text, Stop, Escape, late completion, provider privacy, Gemini review and offline fallback.');
  assert.deepEqual(errors,[]);
  console.log('PASS Models: native RPC simulation, selection, loopback validation, benchmark, Esc, stop, fallback, safe text and compact layout.');
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1});
