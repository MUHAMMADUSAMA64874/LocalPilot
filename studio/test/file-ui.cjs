// Offline UI test. The bridge is simulated here. Native integration tests live beside this file.
const {chromium}=require('playwright'), fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=n=>fs.readFileSync(path.join(__dirname,'..','web',n),'utf8');
const html=read('index.html').replace('/*STYLE*/',()=>read('style.css')+'\n'+read('pilot.css')+'\n'+read('workspace.css')+'\n'+read('files.css')+'\n'+read('models.css')).replace('/*SCRIPT*/',()=>read('app.js').replace('/*SCENE*/',()=>read('landscape.svg'))).replace('/*VOICE*/',()=>read('voice.js')+'\n'+read('routes.js')+'\n'+read('desktop.js')+'\n'+read('file-routes.js')+'\n'+read('files.js')+'\n'+read('models.js')+'\n'+read('pilot.js'));
async function test(){
 const browser=await chromium.launch({headless:true,args:['--disable-gpu','--mute-audio']});
 try{
 for(const width of [1080,439]){
 const page=await browser.newPage({offline:true,viewport:{width,height:760}});page.setDefaultTimeout(3200);
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.evaluate(()=>{
   window.calls=[];window.mockReply='Open Calculator';window.chrome=window.chrome||{};
   let handler;let secrets=false;
   window.chrome.webview={addEventListener:(_,fn)=>{handler=fn},postMessage(q){
     window.calls.push(q);let result,wait=1;
     if(q.op==='pilotFileSample')result='یار میرے دسک ٹاب کی فائلیں ترتیب دے دو';
     if(q.op==='pilotFilePlan'){
         const rows=[{name:'<b>unsafe</b>.csv',to:'Spreadsheets'},{name:'Budget.pdf',to:'PDFs'}];
         result={id:'token',folder:q.id,folderId:q.id,mode:q.mode,total:2,skipped:1,moves:rows,groups:[],canUndo:false};
     }
     if(q.op==='pilotFileApply')result={folder:'desktop',completed:2,canUndo:true};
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
 await page.waitForSelector('#ask');
 await click('fileMenu');await page.waitForSelector('#orgFolder');
 assert.equal(await page.inputValue('#orgFolder'),'demo');
 await click('fileDemo');await page.waitForSelector('.fmRows');
 assert.equal(await count('pilotFileApply'),0);
 assert.equal(await page.evaluate(()=>pilot.plan.source),'demo');
 assert.equal(await page.locator('.fmRow span b').count(),0);
 await check('file-demo');
 await click('discardPlan');await query('Yaar desktop pe jitni bhi files hain unko alag alag folders mein rakh do');
 await page.waitForSelector('.fmRows');assert.equal(await page.evaluate(()=>pilot.plan.source),'desktop');
 await page.evaluate(()=>acceptSpeech('سیمپل چلو'));await idle();
 assert.equal(await count('pilotFileApply'),0);
 await query('Organize files');await n('fileFolder').waitFor();await click('fileFolder');
 await page.waitForSelector('.fmRows');
 await page.evaluate(()=>acceptSpeech('sirf pdf'));await idle();
 assert.equal(await page.evaluate(()=>pilot.plan.data.mode),'pdf');
 assert.equal(await page.evaluate(()=>pilot.plan.source),'desktop');
 await page.evaluate(()=>acceptSpeech('run it'));await idle();
 assert.equal(await count('pilotFileApply'),0);
 await click('confirm');await idle();assert.equal(await count('pilotFileApply'),1);
 const sent=await page.evaluate(()=>calls.find(c=>c.op==='pilotFileApply'));
 assert.deepEqual(Object.keys(sent).sort(),['approved','id','op','seq']);assert.equal(sent.id,'token');
 await click('undoFiles');await idle();assert.equal(await page.evaluate(()=>pilot.plan.data.mode),'undo');
 await click('discardPlan');await query('Create folder on desktop');await n('fileName').waitFor();
 await click('fileName');await page.fill('#orgName','March Notes');await click('filePreview');await idle();
 assert.equal(await page.innerText('.fmNew'),'March Notes');await check('name-preview');
 await click('fileMenu');await page.fill('#orgName','April Notes');await click('filePreview');await idle();
 assert.equal(await page.innerText('.fmNew'),'April Notes');
 await page.keyboard.press('Escape');assert.equal(await count('pilotFileApply'),1);
 assert.equal(await count('pilotChat')<=1,true);assert.deepEqual(errors,[]);
 console.log('PASS file dialog, sample routing, corrections, escaped names, two-turn folder creation, spoken approval isolation, undo and edit @ '+width);
 await page.close();
 }
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
