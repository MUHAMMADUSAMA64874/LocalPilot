// A request for work in other apps: what starts at once, what waits and what is only talk.
// Synthetic native replies. No desktop, app or model.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'../web',f),'utf8');
const html=read('index.html')
 .replace('/*STYLE*/',()=>['style','pilot','workspace','files','models','display'].map(n=>read(n+'.css')).join('\n'))
 .replace('/*SCRIPT*/',()=>read('app.js'))
 .replace('/*VOICE*/',()=>'window.voiceCommands='+read('commands.json')+';\n'+['voice','routes','desktop','file-routes','files','models','dictionary','locale','phonetic','session','pilot'].map(n=>read(n+'.js')).join('\n'));
const mock=()=>{
 let receive;window.calls=[];window.out=[];window.hold=null;
 const reply=(seq,result,error)=>receive({data:{seq,ok:!error,result,error}});
 window.step=text=>receive({data:{event:'taskStep',info:{text}}});
 const data={state:()=>({saved:[],stars:[],history:[]}),voiceState:()=>({}),pilotInfo:()=>({appearance:{language:'en',theme:'light',chosen:true},local:true}),
  pilotFloat:q=>q.on,pilotPlan:q=>({task:/joke|paragraph/.test(q.value)?null:'Plan: '+q.value}),pilotTask:()=>out.shift(),
  pilotQuick:q=>{if(q.id==='wifi')throw Error('Wi-Fi is not available on this PC.');return {text:'Volume is 60%.'}},
  pilotApp:q=>{if(/whatsapp/i.test(q.value))return {name:'WhatsApp'};throw Error('No installed app has that name.')},pilotChat:()=>'A reply.'};
 window.chrome=window.chrome||{};window.chrome.webview={addEventListener:(_,fn)=>{receive=fn},postMessage(q){
  calls.push(q);if(q.op===hold){window.held=q;return}
  setTimeout(()=>{try{reply(q.seq,data[q.op]?data[q.op](q):null)}catch(e){reply(q.seq,null,e.message)}},1)}};
 window.finish=result=>reply(held.seq,result);
};
async function test(){
 const browser=await require('playwright').chromium.launch({headless:true});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:900,height:800}}),errors=[];
  page.setDefaultTimeout(4000);page.on('pageerror',e=>errors.push(String(e)));
  await page.evaluate(mock);await page.setContent(html);await page.waitForSelector('#ask');
  const ask=async text=>{await page.fill('#ask',text);await page.press('#ask','Enter');await page.waitForFunction(()=>!pilot.op&&!busy)};
  const ops=op=>page.evaluate(op=>calls.filter(q=>q.op===op),op),last=async op=>(await ops(op)).at(-1);
  const title=()=>page.innerText('#pReview h3'),press=a=>page.click('#pReview [data-p='+a+']'),idle=()=>page.waitForFunction(()=>!pilot.op&&!busy);

  await ask('Turn off transparency');
  assert.equal(await title(),'Plan: Turn off transparency');
  assert.equal((await ops('pilotTask')).length,0,'nothing runs before the user agrees');
  await page.evaluate(()=>{hold='pilotTask'});await press('confirm');
  await page.waitForFunction(()=>window.held);
  await page.evaluate(()=>{step('open Settings');step('click Personalization')});
  assert.deepEqual(await page.locator('.pSteps li').allInnerTexts(),['open Settings','click Personalization']);
  assert.equal((await last('pilotFloat')).on,true);
  await page.evaluate(()=>{hold=null;finish({state:'confirm',text:'click Send',window:'WhatsApp',history:['open WhatsApp'],approved:{line:'L',name:'Send',role:'button'}})});
  await page.waitForSelector('#pReview h3');
  assert.equal(await title(),'Allow this step?');
  await page.evaluate(()=>out.push({state:'ask',text:'Which Ali?',history:['click Send']}));
  await press('confirm');await idle();
  let sent=await last('pilotTask');
  assert.deepEqual([sent.approved,sent.step.name,sent.history],[true,'Send',['open WhatsApp']]);
  assert.match(await page.innerText('#conversation'),/Which Ali\?/);
  await page.evaluate(()=>out.push({state:'done',text:'Sent.',history:[]}));
  await ask('Ali Work');
  sent=await last('pilotTask');
  assert.deepEqual([sent.value,sent.step,sent.history],['Plan: Turn off transparency (Ali Work)',null,['click Send']]);
  assert.match(await page.innerText('#conversation'),/Sent\./);

  // A refused step never runs.
  const before=(await ops('pilotTask')).length;
  await ask('YouTube par Atif Aslam ka gaana chala do');await press('discardPlan');
  assert.equal((await ops('pilotTask')).length,before);
  // One installed app opens without the model.
  const plans=(await ops('pilotPlan')).length;
  await ask('WhatsApp kholo');await page.waitForFunction(()=>/WhatsApp on this PC/.test(document.querySelector('#conversation').innerText));
  assert.deepEqual((await ops('pilotApp')).slice(-2).map(q=>!!q.approved),[false,true]);
  assert.equal((await ops('pilotPlan')).length,plans);
  // Device commands run at once in every language, and only on their exact words.
  const quick=[['Turn on dark mode','dark','on'],['dark mode band kar do','dark','off'],['ڈارک موڈ آن کر دو','dark','on'],['डार्क मोड बंद करो','dark','off'],
   ['awaaz kam karo','volume','down'],['Volume up','volume','up'],['turn the volume down','volume','down'],['آواز بڑھا دو','volume','up'],['आवाज़ बढ़ाओ','volume','up'],['volume 50 kar do','volume','50'],['Set volume to 30%','volume','30'],
   ['awaaz band kar do','mute','on'],['unmute','mute','off'],['screen ki roshni kam karo','brightness','down'],['ब्राइटनेस बढ़ाओ','brightness','up'],['brightness 70','brightness','70'],
   ['Wi-Fi band kar do','wifi','off'],['وائی فائی آن کرو','wifi','on'],['بلوٹوتھ بند کر دو','bluetooth','off'],['turn bluetooth on','bluetooth','on'],
   ['agla gaana lagao','media','next'],['پچھلا گانا چلاؤ','media','previous'],['gaana rok do','media','play'],['pause','media','play'],['show desktop','desktop','on'],['screenshot lo','screenshot','on']];
  assert.deepEqual(await page.evaluate(list=>list.map(([t])=>{const r=quickRoute(t);return r&&[t,r.id,r.value]}),quick),quick);
  for(const text of ['dark mode kya hai','volume','awaaz','Wi-Fi ka password kya hai','turn on the light in my room','bluetooth speaker kharidna hai','play','next week ka plan','volume of a cube 3','gaana','roshni ki raftaar'])
   assert.equal(await page.evaluate(t=>quickRoute(t),text),null,text);
  await ask('Volume up');assert.deepEqual([(await last('pilotQuick')).id,(await last('pilotQuick')).value],['volume','up']);
  assert.match(await page.innerText('#conversation'),/Volume is 60%\./);
  const asked=(await ops('pilotPlan')).length;
  await ask('Wi-Fi band kar do');assert.equal((await ops('pilotPlan')).length,asked+1,'without a switch it becomes a task');await press('discardPlan');

  // Talk and questions stay talk.
  await ask('Play me a joke');assert.match(await page.innerText('#conversation'),/A reply\./);
  for(const text of ['How do I turn on dark mode?','dark mode kya hai','Chrome mat kholo','Delete all my files']){
   const n=[(await ops('pilotPlan')).length,(await ops('pilotTask')).length];
   await ask(text);
   assert.deepEqual([(await ops('pilotPlan')).length,(await ops('pilotTask')).length],n,text);
  }
  // Esc ends the run and its late reply is ignored.
  await page.evaluate(()=>{window.held=null;hold='pilotTask'});
  await page.fill('#ask','Turn off notifications');await page.press('#ask','Enter');await page.waitForSelector('#pReview h3');await press('confirm');
  await page.waitForFunction(()=>window.held);await page.keyboard.press('Escape');await page.waitForFunction(()=>!pilot.op);
  assert((await ops('cancel')).length>0);
  const words=await page.innerText('#conversation');
  await page.evaluate(()=>finish({state:'done',text:'LATE',history:[]}));await page.waitForTimeout(40);
  assert.equal(await page.innerText('#conversation'),words);
  assert.deepEqual(errors,[]);
  console.log('PASS task approval, steps, question, refusal, installed app, talk, stop')
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1});
