// Offline UI test. The bridge is simulated here. Native integration tests live beside this file.
const {chromium}=require('playwright'), fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=n=>fs.readFileSync(path.join(__dirname,'..','web',n),'utf8');
const html=read('index.html').replace('/*STYLE*/',()=>read('style.css')+'\n'+read('pilot.css')+'\n'+read('workspace.css')+'\n'+read('files.css')+'\n'+read('models.css')).replace('/*SCRIPT*/',()=>read('app.js').replace('/*SCENE*/',()=>read('landscape.svg'))).replace('/*VOICE*/',()=>read('voice.js')+'\n'+read('routes.js')+'\n'+read('desktop.js')+'\n'+read('file-routes.js')+'\n'+read('files.js')+'\n'+read('models.js')+'\n'+read('pilot.js'));
async function test(){
 const browser=await chromium.launch({headless:true,args:['--disable-gpu']});
 try{
 for(const width of [1130,800,439]){
  const ctx=await browser.newContext({viewport:{width,height:710},offline:true});
  const p=await ctx.newPage();p.setDefaultTimeout(3200);let errors=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error(e)});
  await p.evaluate(()=>{
    let handler,spoken=true,lib={saved:[],stars:[],history:[]},routine={app:'Sample',steps:[{kind:'text',label:'Task',value:'Review & sign off'},{kind:'click',label:'Preview'}]};
    window.chrome=window.chrome||{};
    window.chrome.webview={addEventListener:(t,f)=>handler=f,postMessage(q){
      let result;
      if(q.op==='voiceState'||q.op==='voiceSet'){
        if(q.op==='voiceSet')spoken=q.enabled;
        result={ready:true,enabled:spoken}
      }
      if(q.op==='voiceDemo'){
        const ok=/[\u0600-\u06ff]/.test(q.text);
        setTimeout(()=>handler({data:{seq:q.seq,result:{duration:1696},ok,error:'Use Urdu script.'}}),420);return
      }
      if(q.op==='state')result=lib;if(q.op==='pilotInfo')result={local:true,voice:true,device:true,shortcut:true};
      if(q.op==='windows')result=[{app:'Sample',id:'77',title:'Sample'}];
      if(q.op==='star')lib.stars.push(q.id);
      if(q.op==='save')lib.saved.push({id:'xyz',name:q.name,count:2,app:'Sample'});
      if(q.op==='finish')result={routine:{desktop:true,steps:[
    {app:'Excel',label:'Cell B4',kind:'click',value:'',delay:100,index:0},
    {app:'Word',label:'Document',kind:'click',value:'',delay:1250,index:1},
    {app:'Word',label:'Page',kind:'scroll',value:'-2',delay:350,index:2}
  ]},skipped:0};
  if(q.op==='pcPause')result={active:true,count:3,app:'Word',paused:q.on,skipped:0};
  if(q.op==='pcSave'){window.savedPC=q;lib.saved.push({id:'pc-1',name:q.name,count:q.edits.length,app:'Excel + Word',desktop:true})}
      if(q.op==='details')result=routine;
      if(q.op==='play')lib.history.push({ok:true,name:'Morning entry',at:new Date().toISOString(),app:'Sample'});
      if(q.op==='plan')result={ticket:'demo',kind:'calculate',text:'48 * 7 = 336',save:false,note:false};
      queueMicrotask(()=>handler({data:{seq:q.seq,result,ok:true}}))
    }}
  });
  await p.setContent(html);
  const button=name=>p.getByRole('button',{name,exact:true});
  const check=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow '+width);
  const capture=async label=>{await check();await p.waitForTimeout(290);await p.screenshot({path:'target/studio/'+label+'-'+width+'.png',fullPage:true})};
  await button('Record routine').click();await button('Start recording').waitFor();await capture('across');
  await button('Start recording').click();
  await p.setViewportSize({width:450,height:104});
  await button('Pause').click();await button('Resume').waitFor();
  await capture('recorder');assert(await p.evaluate(()=>document.documentElement.scrollHeight<=innerHeight),'strip vertical overflow');
  await button('Resume').click();await button('Stop recording · F8').click();
  await p.setViewportSize({width,height:740});
  await p.getByLabel('Routine name').fill('Update weekly report');
  await button('Add text or key after step 1').click();
  await p.fill('#insertText','Quarterly update');await button('Add step').click();
  await p.locator('.timeBtn').first().click();await p.fill('#waitMs','750');await button('Apply').click();
  await button('Add text or key after step 3').click();await p.selectOption('#inputType','key');await p.selectOption('#insertKey','Tab');await button('Add step').click();
  assert.equal(await p.locator('.pcRow').count(),5);await capture('desktop-review');
  await button('Remove step 5').click();
  await button('Save routine').click();await button('Run').waitFor();
  let saved=await p.evaluate(()=>window.savedPC);
  assert.equal(saved.edits.length,4);assert.equal(saved.edits[0].delay,750);
  assert.equal(saved.edits[1].value,'Quarterly update');assert.equal(saved.edits[3].value,'Tab');
  assert(!JSON.stringify(saved.edits).includes('identity'));
  await button('Star routine').click();await button('Starred').click();await capture('desktop-library');
  await button('Run').click();await button('Activity').click();await p.getByText('Completed').waitFor();
  await button('Pilot').click();await capture('workspace');assert(!/Work Log|worklog|practice form/i.test(await p.innerText('body')));
  assert.deepEqual(errors,[]);await ctx.close();console.log('PASS desktop two-app simulation, compact pause, input, Tab, timing, delete step, save, star, replay request and history @ '+width)

 }
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
