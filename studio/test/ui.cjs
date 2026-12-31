// Offline UI test. The bridge is simulated here. Native integration tests live beside this file.
const {chromium}=require('playwright'), fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=n=>fs.readFileSync(path.join(__dirname,'..','web',n),'utf8');
const html=read('index.html').replace('/*STYLE*/',()=>read('style.css')+'\n'+read('pilot.css')+'\n'+read('workspace.css')+'\n'+read('files.css')+'\n'+read('models.css')+'\n'+read('display.css')).replace('/*SCRIPT*/',()=>read('app.js').replace('/*SCENE*/',()=>read('landscape.svg'))).replace('/*VOICE*/',()=> 'window.voiceCommands='+read('commands.json')+';\n'+read('voice.js')+'\n'+read('routes.js')+'\n'+read('desktop.js')+'\n'+read('file-routes.js')+'\n'+read('files.js')+'\n'+read('models.js')+'\n'+read('dictionary.js')+'\n'+read('locale.js')+'\n'+read('phonetic.js')+'\n'+read('session.js')+'\n'+read('pilot.js'));
async function test(){
 const browser=await chromium.launch({headless:true,args:['--disable-gpu']});
 try{
 for(const width of [1130,800,560]){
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
        const ok=q.text.trim().length>0;
        setTimeout(()=>handler({data:{seq:q.seq,result:{duration:1696},ok,error:'Enter some text.'}}),420);return
      }
      if(q.op==='state')result=lib;if(q.op==='pilotInfo')result={local:true,voice:true,device:true,shortcut:true};
      if(q.op==='windows')result=[{app:'Sample',id:'77',title:'Sample'}];
      if(q.op==='star')lib.stars.push(q.id);
      if(q.op==='save')lib.saved.push({id:'xyz',name:q.name,count:2,app:'Sample'});
      if(q.op==='finish')result={routine,skipped:0};
      if(q.op==='details')result=routine;
      if(q.op==='play')lib.history.push({ok:true,name:'Morning entry',at:new Date().toISOString(),app:'Sample'});
      if(q.op==='plan')result={ticket:'demo',kind:'calculate',text:'48 * 7 = 336',save:false,note:false};
      queueMicrotask(()=>handler({data:{seq:q.seq,result,ok:true}}))
    }}
  });
  await p.setContent(html);
  const button=name=>p.getByRole('button',{name,exact:true});
  const check=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow '+width);
  const capture=async label=>{await check();await p.waitForTimeout(300);await p.screenshot({path:'target/studio/'+label+'-'+width+'.png',fullPage:true})};
  await button('Routines').click();await button('Record routine').waitFor();await capture('home');
  await button('Urdu voice').click();await button('Listen').waitFor();await capture('voice');
  await button('Completed').click();assert((await p.getByLabel('Try a reply').inputValue()).includes('مکمل'));
  await button('Listen').click();await button('Stop').click();await p.getByText('Stopped',{exact:true}).waitFor();
  await p.getByLabel('Try a reply').fill('English 2026 '.repeat(20));await button('Listen').click();await p.getByText('Played 1.7 s',{exact:true}).waitFor();
  await button('Saved').last().click();await button('Listen').click();await p.getByText('Played 1.7 s').waitFor();
  await p.getByRole('checkbox').uncheck();await button('Close').click();await button('Urdu voice').click();
  assert(!(await p.getByRole('checkbox').isChecked()));await p.getByRole('checkbox').check();await p.keyboard.press('Escape');
  await button('Record routine').click();await button('Start recording').waitFor();await capture('pick');
  await button('One window').click();await p.selectOption('#target','77');await p.getByRole('checkbox').check();await button('Start recording').click();
  await button('Stop recording · F8').click();await p.getByLabel('Routine name').fill('Morning entry');await capture('review');
  await button('Save routine').click();await button('Run').click();await button('Activity').click();
  await p.getByText('Completed').waitFor();
  await button('Routines').click();await p.getByRole('searchbox').fill('missing');await p.getByText('No matches').waitFor();
  await button('Show all routines').click();await button('Star routine').first().click();await button('Starred').click();await p.getByText('Morning entry').waitFor();
  await button('Settings').click();await button('Apply settings').click();await button('All actions').click();await button('Calculator and notes').click();await button('Quick calculation').click();await button('Analyze with Qwen').click();
  await button('Run on desktop').waitFor();await capture('command');
  // Array.map supplies its index as the second argument. Only the measured case has a unit.
  assert.deepEqual(await p.evaluate(()=>[unitsUrdu.length,...['= 0','= -100','= 72','= 336','= 99980001','= 123456789','Notepad text'].map(text=>answerUrdu(text))]),[100,'جواب صفر ہے۔','جواب منفی ایک سو ہے۔','جواب بَہَتّر ہے۔','جواب تین سو چھتیس ہے۔','جواب نَو کروڑ نِنّانوے لاکھ اَسّی ہزار ایک ہے۔','','']);
  assert.equal(await p.evaluate(()=>answerUrdu('3 days = 72','گھنٹے')),'جواب بَہَتّر گھنٹے ہے۔');
  await button('Hear answer in Urdu').click();await button('Stop reading').click();
  await button('Urdu voice').click();await button('Listen').click();await p.evaluate(()=>stopPreview());
  await button('Listen').waitFor();assert.equal(await p.getByLabel('Try a reply').getAttribute('readonly'),null);
  assert.equal(await button('Saved').last().isEnabled(),true);await button('Close').click();
  assert.equal(await button('Run on desktop').count(),1);
  await p.getByLabel('Your instruction').fill('Changed');assert.equal(await button('Run on desktop').count(),0);
  await button('Help and shortcuts').click();await button('Got it').click();
  assert.deepEqual(errors,[]);await ctx.close();console.log('PASS voice previews, mute, stop, input validation, layout, record, review, save, run, history, search, favorite, command and edit invalidation @ '+width)
 }
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
