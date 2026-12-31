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

  const failures=[];
  const check=(ok,what)=>{console.log((ok?'PASS ':'FAIL ')+what);if(!ok)failures.push(what)};
  const ask=async(value)=>{
    await page.fill('#ask',value);await page.press('#ask','Enter');
    await page.waitForFunction(()=>!!pilot.op);
    return page.evaluate(()=>requests.filter(x=>x.op==='pilotChat').at(-1))
  };
  const token=(q,text)=>page.evaluate(info=>fakeEvent('coreToken',info),{generation:q.generation,text});
  const reply=async(q,text,error='')=>{
    await page.evaluate(({seq,text,error})=>fakeReply(seq,text,error),{seq:q.seq,text,error});
    await page.waitForFunction(()=>!pilot.op)
  };
  for(const why of ['stop','error','limit']){
    const q=await ask('Tell me a journey story in full detail.');
    const text='The river looks blue '+why;
    await token(q,text);
    if(why==='stop')await click('#pAsk');
    await reply(q,null,why==='limit'?'The answer reached its limit.':'Connection interrupted.');
    const last=page.locator('.pAnswer').last();
    const ok=(await last.count())&& (await last.innerText()).includes(text) && await last.locator('[data-p=continue]').count();
    check(ok,'A2 partial '+why+' is readable and resumable');
    if(ok){
      await last.locator('[data-p=continue]').click();
      const c=await page.evaluate(()=>requests.filter(x=>x.op==='pilotChat').at(-1));
      check(c.value.includes(text)||c.context.includes(text),'A2 Continue retains the exact previous tail');
      await reply(c,' and wide.');
    }
  }
  await click('#freshChat');
  const doc='Summarize this document.\n'+('A harmless line. '.repeat(450))+'Do not open Calculator.';
  const d=await ask(doc);
  check(d.value===doc,'A3 multi-page paste reaches local chat intact');
  await reply(d,'Summary.');
  await click('nav [data-go=models]');await eligible();
  check(/recent (messages|chat)|session context/i.test(await page.locator('#modelsView').innerText()),'A5 one-time provider context notice');
  await click('#model-use-ollama');await eligible();
  check((await count('pilotPreference'))>0,'A5 selected model stored');
  await click('nav [data-go=pilot]');
  const q=await ask('My sample color is sapphire.');
  check(!q.context.includes('harmless'),'A5 no cross-provider history');
  await reply(q,'I will remember sapphire.');
  const f=await ask('What color did I choose?');
  check(f.context.includes('sapphire'),'A5 session follow-up includes this provider only');
  await reply(f,'Sapphire.');
  await page.evaluate(()=>modelsPanel.restore({runtime:'custom',model:'fixture',url:'http://localhost:9000/v1'}));
  check((await selected()).model==='fixture','A5 persisted provider rehydrated on startup');
  await click('nav [data-go=settings]');
  check((await page.locator('[data-p=copyProfile]').count())===1,'A8 profile copy offered');
  assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e.message);process.exitCode=1});
