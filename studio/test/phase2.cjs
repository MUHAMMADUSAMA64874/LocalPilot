// Real shell and event handlers, synthetic native replies. No network, desktop,
// account data or model processes. Screenshots illustrate states, not scores.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const project=path.resolve(__dirname,'../..');
const read=f=>fs.readFileSync(path.join(project,'studio/web',f),'utf8');
const out=path.join(project,'tmp');fs.mkdirSync(out,{recursive:true});
const html=read('index.html')
 .replace('/*STYLE*/',()=>['style','pilot','workspace','files','models','display'].map(n=>read(n+'.css')).join('\n'))
 .replace('/*SCRIPT*/',()=>read('app.js').replace('/*SCENE*/',()=>read('landscape.svg')))
 .replace('/*VOICE*/',()=> 'window.voiceCommands='+read('commands.json')+';\n'+['voice','routes','desktop','file-routes','files','models','dictionary','locale','phonetic','session','pilot'].map(n=>read(n+'.js')).join('\n'));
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
        if(q.op==='sampleList')result=window.takes||[];
        if(q.op==='samplePlay')return;
        if(q.op==='sampleEnd')result=window.takes=[q.number];
        if(q.op==='sampleDelete')result=window.takes=[];
        if(q.op==='pilotFinish')result='open calculater';
        if(q.op==='pilotChat')return;
        if(q.op==='pilotModelTest'){test=q.seq;return}
        if(q.op==='cancel'&&test){const pending=test;test=0;setTimeout(()=>reply(pending,null,'Cancelled'),10)}
        if(q.op==='pilotModelUnload')running=false;
        setTimeout(()=>reply(q.seq,result),8);
      }
    };
  });
  await page.route('https://localpilot.invalid/Noto.ttf',r=>r.fulfill({path:path.join(project,'studio/web/fonts/NotoNastaliqUrdu.ttf'),contentType:'font/ttf',headers:{'access-control-allow-origin':'*'}}));
  await page.setContent(html);
  const run=fn=>page.evaluate(fn), click=s=>page.locator(s).click();
  const shot=async name=>{
   await page.waitForTimeout(380);
   assert.equal(await run(()=>document.documentElement.scrollWidth<=innerWidth),true,name+' overflow');
   if(!process.env.LOCALPILOT_TEST_NO_SHOTS)await page.screenshot({path:path.join(out,'simulated-'+name+'.png')})
  };
  const count=op=>page.evaluate(op=>requests.filter(q=>q.op===op).length,op);
  const pass=(ok,name)=>{assert.ok(ok,name);console.log('PASS',name)};
  await page.waitForSelector('#ask');
  pass(await count('pilotMic')===0,'no auto microphone');
  await click('nav [data-go=settings]');
  await click('[data-p=voiceSession]');
  await page.waitForSelector('#takePrompt');
  pass(await run(()=>voiceDesk.prompts.length===40&&new Set(voiceDesk.prompts).size===40),'40 unique commands');
  await shot('session');
  const hold=page.locator('[data-sample=hold]');
  await hold.hover();await page.mouse.down();
  await page.waitForSelector('[data-sample=hold].capturing');
  await page.waitForFunction(()=>requests.some(q=>q.op==='samplePulse'&&q.number===1));
  await page.mouse.up();await page.waitForSelector('[data-sample="0"].taken');
  const heartbeats=await count('samplePulse');await page.waitForTimeout(500);
  pass(heartbeats>0&&await count('samplePulse')===heartbeats,'sample hold renewals stop on release');
  pass(await count('sampleStart')===1&&await count('sampleEnd')===1,'hold only, saved after release');
  pass(await count('samplePlay')===0,'saving never starts playback');
  const replay=page.locator('[data-sample=play]');
  await replay.waitFor();
  pass(await run(()=>document.querySelector('[data-sample="1"]').ariaCurrent==='true')&&/1/.test(await replay.textContent()),'auto-advance includes Play for the saved take');
  await replay.click();
  await page.waitForSelector('[data-sample=play].playing');
  pass(await run(()=>requests.findLast(q=>q.op==='samplePlay').number===1)&&/Stop/.test(await replay.textContent()),'plays only the numbered encrypted take');
  await replay.click();
  pass(await count('sampleStop')===1,'Stop cancels playback');
  await click('[data-sample="0"]');await replay.click();
  await run(()=>fakeReply(requests.find(q=>q.op==='samplePlay').seq,true));
  pass(await replay.evaluate(b=>b.classList.contains('playing')),'late completion cannot reset a new playback');
  await run(()=>fakeReply(requests.findLast(q=>q.op==='samplePlay').seq,true));
  await page.waitForSelector('[data-sample=play]:not(.playing)');
  pass(/Play/.test(await replay.textContent()),'completed playback restores Play');
  await replay.click();await click('[data-sample=next]');
  pass(await count('sampleStop')===2,'navigation stops playback');
  await replay.click();await run(()=>window.dispatchEvent(new Event('blur')));
  pass(await count('sampleStop')===3,'blur stops playback');
  await replay.click();await click('#modal [data-do=close]');
  await page.waitForFunction(()=>requests.filter(q=>q.op==='sampleStop').length===4);
  await click('nav [data-go=settings]');await click('[data-p=voiceSession]');
  await replay.click();
  await hold.hover();await page.mouse.down();await page.waitForSelector('[data-sample=hold].capturing');
  await run(()=>window.dispatchEvent(new Event('blur')));await page.mouse.up();
  pass(await count('sampleStop')===5&&await count('sampleStart')===2,'recording stops replay first');
  await click('[data-sample="0"]');await replay.click();await click('[data-sample=remove]');
  pass(await count('sampleStop')===6,'deleting first stops playback');
  pass(await count('sampleDelete')===0,'deletion requires explicit confirmation');
  await click('[data-sample=yes-remove]');await page.waitForSelector('[data-sample=hold]');
  await hold.hover();await page.mouse.down();await page.waitForSelector('[data-sample=hold].capturing');
  await run(()=>window.dispatchEvent(new Event('blur')));await page.mouse.up();
  pass(await count('sampleCancel')===2&&await count('sampleEnd')===1,'lost focus discards recording');
  await click('#modal [data-do=close]');
  await page.setViewportSize({width:380,height:720});
  for(const [language,play,stop] of [['ur','سنیں','روکیں'],['roman','Sunein','Rokein'],['en','Play','Stop']]){
    await page.evaluate(async language=>{window.takes=[1];displayUI.set({language,theme:'dark'});await voiceDesk.session()},language);
    pass(await run(()=>dialog.scrollWidth<=dialog.clientWidth&&document.querySelector('[data-sample=play]').dataset.number==='1'),'existing take offered on narrow '+language+' session');
    await click('[data-sample="0"]');
    pass((await replay.textContent()).trim()===play&&await run(()=>dialog.scrollWidth<=dialog.clientWidth),'saved take Play in '+language);
    await replay.click();
    pass((await replay.textContent()).trim()===stop,'saved take Stop in '+language);
    await run(()=>fakeReply(requests.findLast(q=>q.op==='samplePlay').seq,null,'Playback unavailable'));
    await page.waitForSelector('#modalError:visible');
    pass((await replay.textContent()).trim()===play,'playback failure permits retry in '+language);
    await click('[data-sample=remove]');
    const notice=await page.innerText('#takeStatus');
    pass(/v0\.9/.test(notice),'shared clip deletion warning in '+language);
    await click('#modal [data-do=close]');
  }
  await page.setViewportSize({width:1140,height:864});
  await run(()=>{window.takes=[];displayUI.set({language:'en',theme:'light'})});
  await click('#pMic');await page.waitForFunction(()=>pilot.op==='listening');
  await run(()=>fakeEvent('micPartial','فائلیں دکھاؤ'));
  pass((await page.innerText('#pRunning')).includes('فائلیں'),'provisional transcript rendered');
  await run(()=>fakeEvent('micFinish'));await page.waitForFunction(()=>!!pilot.plan);
  let plan=await run(()=>pilot.plan);
  pass(plan.id==='calculator'&&await count('pilotOpen')===0,'phonetic match requires review');
  await run(()=>{const old=requests.findLast(q=>q.op==='barPlan'&&q.token);reviewPlan({...pilot.plan,id:'paint'});fakeEvent('barApprove',old.token)});
  pass(await count('pilotOpen')===0,'stale overlay approval rejected');
  pass(!await run(()=>pilot.plan)&&await run(()=>!requests.findLast(q=>q.op==='barPlan').token),'Calculator caption cannot authorize Paint');
  await run(()=>routePilot({kind:'batch',ids:['paint','calculator']},true));
  pass(await run(()=>requests.findLast(q=>q.op==='barPlan').caption==='Open in order\n1. Paint\n2. Calculator'),'ordered batch caption');
  await run(()=>{const stale=requests.findLast(q=>q.op==='barPlan').token;fakeEvent('micInterrupt');fakeEvent('barApprove',stale)});
  pass(!await run(()=>pilot.plan)&&await count('pilotBatch')===0,'new speech invalidates current approval before final recognition');
  await run(()=>routePilot({kind:'open',id:'paint',review:true},true));
  pass(await run(()=>requests.findLast(q=>q.op==='barPlan').caption==='Paint\nOpen on this PC.'),'exact target shown');
  await run(()=>fakeEvent('barApprove',requests.findLast(q=>q.op==='barPlan'&&q.token).token));
  await page.waitForFunction(()=>requests.some(q=>q.op==='pilotOpen')&&!pilot.op);
  pass(await count('pilotOpen')===1&&await run(()=>requests.find(q=>q.op==='pilotOpen').id==='paint'),'exact overlay plan routed once');
  await run(()=>acceptSpeech('Desktop ki files delete mat karna'));
  pass(await count('pilotOpen')===1&&await count('pilotFileApply')===0&&!await run(()=>pilot.plan),'mat karo does not execute');
  await click('nav [data-go=settings]');await click('[data-p=conversation]');
  await page.waitForSelector('#talkLive:visible');
  pass(await run(()=>pilot.continuous),'conversation is visible after opt-in');
  await run(()=>{setDraft('General question for the model');sendPilot()});
  await page.waitForFunction(()=>pilot.op==='streaming'&&requests.some(q=>q.op==='pilotChat'));
  await run(()=>fakeEvent('coreToken',{generation:pilot.generation,text:'partial model reply'}));
  await click('#pAsk');
  pass(await count('chatStop')===1&&await run(()=>pilot.continuous),'Stop reply leaves conversation listening');
  await run(()=>fakeReply(requests.findLast(q=>q.op==='pilotChat').seq,null,'Stopped.'));
  await page.waitForFunction(()=>!pilot.op);
  pass(await run(()=>pilot.messages.some(x=>x.partial&&x.text==='partial model reply')),'interrupted turn retains the partial text');
  await run(()=>{busy=true;fakeEvent('micText','Open Calculator');fakeEvent('micSpeech');busy=false;fakeEvent('micText','Calculator mat kholo')});
  await page.waitForTimeout(350);
  pass(await count('pilotOpen')===1&&!await run(()=>pilot.plan),'new speech supersedes busy queued commands');
  await run(()=>{busy=true;fakeEvent('micText','Open Calculator');fakeEvent('micError','Echo disabled');busy=false});await page.waitForTimeout(300);
  pass(await count('pilotOpen')===1,'microphone failure drops queued commands');await page.waitForSelector('#talkLive',{state:'hidden'});
  pass(!await run(()=>pilot.continuous),'echo error switches back to push-to-talk');
  await click('#freshChat');
  await click('nav [data-go=settings]');
  await page.selectOption('#displayLang','ur');await page.selectOption('#displayTheme','dark');await click('[data-p=settingsSave]');
  await page.waitForSelector('html[dir=rtl][data-theme=dark]');
  await page.evaluate(()=>document.fonts.ready);
  pass(await run(()=>document.fonts.check('16px LocalUrdu','اردو')&&document.querySelector('h1').textContent.includes('آپ')),'Urdu RTL, bundled font and dark theme');
  pass((await page.locator('#ask').getAttribute('placeholder')).includes('فائل'),'Urdu composer hint');
  await shot('urdu');
  await page.setViewportSize({width:775,height:652});await shot('urdu-narrow');
  await page.setViewportSize({width:1136,height:835});
  await click('nav [data-go=settings]');await page.selectOption('#displayLang','roman');await click('[data-p=settingsSave]');
  await page.waitForSelector('html[lang=ur-Latn]');
  pass(await run(()=>document.querySelector('h1').textContent.includes('Aap')),'Roman Urdu interface');
  await shot('roman');
  await run(()=>{displayUI.set({language:'en',theme:'light'});setDraft('Settings');pushMsg({text:'Settings',me:true});displayUI.set({language:'ur',theme:'dark'})});
  pass(await run(()=>document.querySelector('#ask').value==='Settings'&&document.querySelector('.pText').textContent==='Settings'),'never translate user text');
  pass(await run(()=>sayable('2026 Report_1.pdf '.repeat(20)).length>300),'no 160-character speech cap');
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e.stack);process.exitCode=1});
