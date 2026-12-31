// Offline UI test. The bridge is simulated here. Native integration tests live beside this file.
const {chromium}=require('playwright'), fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=n=>fs.readFileSync(path.join(__dirname,'..','web',n),'utf8');
const html=read('index.html').replace('/*STYLE*/',()=>read('style.css')+'\n'+read('pilot.css')+'\n'+read('workspace.css')+'\n'+read('files.css')+'\n'+read('models.css')+'\n'+read('display.css')).replace('/*SCRIPT*/',()=>read('app.js').replace('/*SCENE*/',()=>read('landscape.svg'))).replace('/*VOICE*/',()=> 'window.voiceCommands='+read('commands.json')+';\n'+read('voice.js')+'\n'+read('routes.js')+'\n'+read('desktop.js')+'\n'+read('file-routes.js')+'\n'+read('files.js')+'\n'+read('models.js')+'\n'+read('dictionary.js')+'\n'+read('locale.js')+'\n'+read('phonetic.js')+'\n'+read('session.js')+'\n'+read('pilot.js'));
async function test(){
 const browser=await chromium.launch({headless:true,args:['--disable-gpu','--mute-audio']});
 try{
 for(const width of [1130,800,560,439]){
 const page=await browser.newPage({offline:true,viewport:{width,height:760}});page.setDefaultTimeout(3200);
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.evaluate(()=>{
   window.calls=[];window.mockReply='Open Calculator';window.chrome=window.chrome||{};
   let handler;let secrets=false;
   window.chrome.webview={addEventListener:(_,fn)=>{handler=fn},postMessage(q){
     window.calls.push(q);let result,wait=1;
     if(q.op==='state')result={saved:[{id:'a',app:'Booking',count:3,name:'Morning entry'}],stars:[],history:[]};
     if(q.op==='voiceState')result={ready:true,enabled:true};
     if(q.op==='pilotInfo')result={local:true,online:secrets,voice:true,device:true,shortcut:true};
     if(q.op==='pilotKey'){secrets=!!q.value;result=secrets}
     if(q.op==='pilotFloat')result=q.on;
     if(q.op==='pilotDemo'||q.op==='pilotFinish'){result=q.op==='pilotDemo'?'کیل کو لیٹر کھولو':window.mockReply;wait=45}
     if(q.op==='pilotChat'){result=q.value==='hi'?'Hi. <b>Hello</b>':'Open Calculator';wait=q.value==='slow'?700:25}
     if(q.op==='pilotFiles')result={folder:'Sample',items:[{id:'s',name:'Sample <b>.pdf',bytes:10000,modified:'Today'}],total:1};
     if(q.op==='pilotBatch')result={completed:q.id.split(',').length};
     if(q.op==='pilotWindows')result=[{id:'w',name:'Sample'}];
     if(q.op==='pilotInspect')result={name:'Sample',controls:[{id:'f',label:'Task',kind:'fill'},{id:'c',label:'Preview',kind:'click'},{id:'s',label:'Form',kind:'scrollDown'}]};
     if(q.op==='voiceDemo')result={duration:1234};
     if(q.op==='pilotDraft')result='Sample draft';
     setTimeout(()=>handler({data:{seq:q.seq,result,ok:true}}),wait);
   }}
 });
 await page.setContent(html);
 const n=a=>page.locator('[data-p="'+a+'"]').first(),click=async a=>n(a).click(),query=async s=>{await page.fill('#ask',s);await page.press('#ask','Enter');await idle()};
 const idle=async()=>page.waitForFunction(()=>!pilot.op&&!busy);
 const count=async op=>page.evaluate(op=>calls.filter(c=>c.op===op).length,op);
 const check=async name=>{
   await idle();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+name+' '+width);
   await page.waitForTimeout(280);if(width===1130||width===439)await page.screenshot({path:'target/studio/pilot-'+name+'-'+width+'.png',fullPage:true})
 };
 await page.waitForSelector('#ask');await check('home');
 assert.deepEqual(await page.evaluate(()=>pilotRoute('Open LibreOffice Calc and Writer',state,null).ids),['spreadsheet','writer']);
 assert.equal(await page.evaluate(()=>pilotRoute('رائٹر کھولو',state,null).id),'writer');
 assert.equal(await page.evaluate(()=>pilotRoute('Open Work Log',state,null).kind),'error');
 await click('demo');await page.waitForSelector('#pReview h3');
 assert.equal(await count('pilotOpen'),0);assert.equal(await page.innerText('#pReview h3'),'Calculator');await check('demo');await click('discardPlan');
 await query('Open Downloads');assert.equal(await count('pilotOpen'),1);
 await query('Open Paint and Calculator');await page.waitForSelector('#pReview h3');assert.equal(await count('pilotBatch'),0);
 await click('confirm');await idle();assert.equal(await count('pilotBatch'),1);
 await query('Run Morning entry');await page.waitForSelector('#pReview h3');assert.equal(await count('play'),0);await click('discardPlan');
 await query('Find pdf in downloads');await n('reveal').waitFor();assert.equal(await page.locator('.pFile b b').count(),0);await check('files');
 await click('reveal');await click('discardPlan');
 await click('connect');await click('inspect');await page.getByText('Fill: Task',{exact:true}).waitFor();await check('window');
 await page.keyboard.press('Escape');await query('Fill Task with Review notes');await page.waitForSelector('#pReview h3');
 assert.equal(await count('pilotDo'),0);await click('confirm');await idle();assert.equal(await count('pilotDo'),1);
 await query('48 ضرب 7');await page.getByText('48 * 7 = 336',{exact:true}).waitFor();
 await query('hi');assert.equal(await page.locator('.pAnswer .pText b').count(),0);await click('draft');await click('discardPlan');
 await query('slow');await page.getByText('Open Calculator',{exact:true}).last().waitFor();assert.equal(await count('pilotOpen'),1);
 await click('new');await n('mic').waitFor();await click('mic');await page.waitForSelector('#pLive .pWave');
 await checkMic();await page.keyboard.press('Escape');await idle();assert.equal(await count('pilotFinish'),0);
 await click('mic');await page.waitForSelector('#pLive .pWave');await page.evaluate(()=>receive({event:'micFinish'}));
 await page.waitForFunction(()=>calls.filter(c=>c.op==='pilotOpen').length===2);await idle();
 await click('settings');await page.selectOption('#provider','gemini');await page.fill('#apiKey','fixture-only-placeholder');await check('settings');await click('settingsSave');
 await page.waitForFunction(()=>pilot.provider==='gemini');
 const prev=await count('pilotChat');
 await click('mic');await page.waitForSelector('#pLive .pWave');await click('mic');await page.waitForFunction(()=>document.querySelector('#ask').value==='Open Calculator');await idle();
 assert.equal(await count('pilotChat'),prev);await click('send');await idle();
 const req=await page.evaluate(()=>calls.filter(c=>c.op==='pilotChat').at(-1));
 assert.equal(req.provider,'gemini');assert.equal(req.value,'Open Calculator');assert.equal(req.context,'');assert.equal(await count('pilotOpen'),2);
 await click('settings');await click('forgetKey');await page.waitForFunction(()=>pilot.provider==='local');
 await page.fill('#ask','slow');await page.press('#ask','Enter');await page.waitForSelector('#pRunning');await page.keyboard.press('Escape');await idle();
 await click('new');await page.waitForTimeout(730);assert.equal(await page.locator('.pTurn').count(),0);
 await click('apps');await check('apps');await page.keyboard.press('Escape');
 const langs=await page.evaluate(()=>['Open Calculator','کیل کو لیٹر کھولو','Calculator kholo','कैलकुलेटर खोलो','Open Paint then open Calculator','میری روٹین دکھاو','मेरी रोटीन दिखाओ','Things to do in Islamabad','آٹھ ضرب دو','Calculate 20 / 0','do not open paint','Open Downloads then delete files','Delete all my files','Run morning entry','Open Google Chrome','Open Settings','Search YouTube for cakes'].map(t=>pilotRoute(t,state,null).kind));
 assert.deepEqual(langs,['open','open','open','open','batch','library','library','chat','math','error','chat','error','chat','routine','open','open','web']);
 assert.deepEqual(errors,[]);await page.close();
 console.log('PASS local routing, voice consent, cancellation, replay preview, files, window controls, Gemini privacy, escaping and layout at '+width);
 async function checkMic(){assert.equal(await page.locator('#ask').isVisible(),false)}
 }
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
