// Every screen of the real page in three languages, two themes and four widths.
// Synthetic native replies only: no network, desktop, account data or model.
// node studio/test/interface.cjs [--json file] [--shots folder] [--only 'home;answer'] [--view en-light-1140,ur-dark-439]
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const web=path.resolve(__dirname,'../web'),read=f=>fs.readFileSync(path.join(web,f),'utf8');
const option=name=>{const i=process.argv.indexOf('--'+name);return i<0?'':process.argv[i+1]};
const html=read('index.html')
 .replace('/*STYLE*/',()=>['style','pilot','workspace','files','models','display'].map(n=>read(n+'.css')).join('\n'))
 .replace('/*SCRIPT*/',()=>read('app.js'))
 .replace('/*VOICE*/',()=>'window.voiceCommands='+read('commands.json')+';\n'+['voice','routes','desktop','file-routes','files','models','dictionary','locale','phonetic','session','pilot'].map(n=>read(n+'.js')).join('\n'));

const mock=()=>{
 let receive;const reply=(seq,result,error)=>receive({data:{seq,ok:!error,result,error}});
 window.fakeEvent=(event,info)=>receive({data:{event,info}});window.fake={held:{}};
 const step=(kind,label,app,value='')=>({index:0,kind,label,app,value,x:40,y:80,delay:640});
 const data={
  state:()=>window.fake.empty?{saved:[],stars:[],history:[]}:{stars:['1'],saved:[{id:'1',name:'Weekly report',app:'Excel',count:6},{id:'2',name:'Send daily note',app:'Notepad',count:1},{id:'3',name:'روزانہ حساب',app:'Calculator',count:4,last:'2026-12-30T09:10:00'}],
   history:[{name:'Weekly report',app:'Excel',at:'2026-12-31T09:10:00',ok:true},{name:'روزانہ حساب',app:'Calculator',at:'2026-12-31T09:02:00',ok:false}]},
  voiceState:()=>({ready:true,enabled:true}),pilotInfo:()=>({appearance:{language:'en',theme:'light',chosen:!window.fake.fresh},local:true,online:false,voice:true,device:true,shortcut:true,canUndo:true}),
  pilotModels:()=>({status:{running:true,ready:true,device:'cuda',ac:true,gpu:true,gpuTempC:51,freeMiB:1880,totalMiB:6144,requiredMiB:4400,fits:true,reason:'GPU available'},installed:[{name:'Qwen3.5 4B Q4_K_M',sizeMiB:2890,requiredMiB:4400,active:true},{name:'LFM3 1.7B',sizeMiB:1048,requiredMiB:2150,active:false}],
   providers:[{id:'ollama',online:true,models:['qwen3:4b','gemma3:1b']},{id:'atomic',online:false,models:[]}]}),
  pilotModelTest:()=>({total:21,passed:19,p50Ms:412,p95Ms:903,failed:['2-ur','6-roman'],device:'cuda',cachedTokens:512}),
  sampleList:()=>[1,2,3],
  pilotFiles:q=>q.value==='zzz'?{folder:'D:\\Downloads',total:0,items:[]}:{folder:'D:\\Downloads',total:3,items:[{id:'a',name:'Usama CV.pdf',modified:'2026-12-30 18:20',bytes:184000},{id:'b',name:'اسامہ کی تصویر.jpg',modified:'2026-12-22 10:05',bytes:840000},{id:'c',name:'usama-invoice-with-a-very-long-name-from-the-bank-december-2026-final.xlsx',modified:'2026-12-02 11:41',bytes:820}]},
  pilotFilePlan:q=>q.mode==='summary'?{id:'p',folder:'Desktop',mode:'summary',total:42,groups:[{name:'PDFs',count:12},{name:'Pictures',count:18},{name:'Documents',count:7},{name:'Other',count:5}],moves:[]}:
   q.mode==='mkdir'?{id:'p',folder:'Desktop',mode:'mkdir',total:1,groups:[],moves:[{name:q.value,to:'Desktop'}]}:
   {id:'p',folder:'Desktop',mode:q.mode,total:5,skipped:2,canUndo:true,groups:[],moves:[{name:'budget-2026.xlsx',to:'Spreadsheets'},{name:'فہرست.docx',to:'Documents'},{name:'IMG_2041.jpg',to:'Pictures'},{name:'contract.pdf',to:'PDFs'},{name:'song.mp3',to:'Audio'}]},
  pilotWindows:()=>[{id:'w1',name:'Tasks - Work form'},{id:'w2',name:'Book1 - Excel'}],
  pilotInspect:()=>({name:'Tasks - Work form',controls:[{id:'c1',kind:'click',label:'Preview'},{id:'c2',kind:'fill',label:'Task'},{id:'c3',kind:'scrollDown',label:'List'}]}),
  windows:()=>[{id:'9',title:'Work form',app:'Forms'}],
  details:()=>({desktop:true,app:'Excel',steps:[step('click','File','Excel'),step('text','','Excel','ہفتہ وار رپورٹ'),step('key','','Excel','Enter'),step('scroll','Sheet','Excel','-3')]}),
  plan:()=>({ticket:'t',kind:'calculate',text:'48 × 7 = 336',note:true,save:true}),
  pilotFloat:()=>true,pilotPlan:()=>({task:'Message Ali on WhatsApp: I will be 10 minutes late'}),
  pilotApp:()=>({name:'Visual Studio Code'}),pilotTask:()=>window.fake.task,
  voiceDemo:()=>({duration:1300}),pilotChat:()=>window.fake.answer||'اسلام آباد پاکستان کا دارالحکومت ہے۔ یہ 1967 میں کراچی کی جگہ دارالحکومت بنا۔'
 };
 window.chrome=window.chrome||{};window.chrome.webview={addEventListener:(_,fn)=>{receive=fn},postMessage(q){
  if(window.fake.hold===q.op)return;
  if(window.fake.fail===q.op){setTimeout(()=>reply(q.seq,null,'The file is in use by another app.'),2);return}
  setTimeout(()=>reply(q.seq,data[q.op]?data[q.op](q):null),2)}};
};
const go=name=>p=>p.click('nav [data-go='+name+']');
const speak=text=>p=>p.evaluate(t=>acceptSpeech(t),text);
const doTask=async(p,result)=>{
 await p.evaluate(async result=>{
  fake.task=result;if(!result)fake.hold='pilotTask';
  await acceptSpeech('WhatsApp par Ali ko message bhej do');confirmPilot();await new Promise(r=>setTimeout(r,0));
  fakeEvent('taskStep',{n:1,text:'open WhatsApp'});
 },result);
 await p.waitForTimeout(40);
 if(!result)await p.evaluate(()=>{fakeEvent('taskStep',{n:1,text:'open WhatsApp'});fakeEvent('taskStep',{n:2,text:'click Ali Work, 2 unread messages'})})
};
const screens={
 home:async()=>{},
 'home, first run':async p=>p.evaluate(async()=>{fake.empty=true;await sync();pilotHome()}),
 'first start, choose a language':async p=>p.evaluate(()=>{pilot.info.appearance={chosen:false};pilotHome()}),
 'home, typed text':async p=>p.fill('#ask','ڈاؤن لوڈز میں رسید تلاش کرو'),
 answer:speak('پاکستان کا دارالحکومت کیا ہے؟'),
 'answer in English':async p=>{await p.evaluate(()=>{fake.answer='Islamabad is the capital of Pakistan.\n\n1. It replaced Karachi in 1967.\n2. It lies near Rawalpindi.'});await speak('What is the capital of Pakistan?')(p)},
 'approve one app':speak('Open Chrome'),
 'approve several apps':speak('Open Calculator then Paint then Notepad'),
 'approve a routine':speak('Run Weekly report'),
 'approve file moves':speak('Desktop ki files tarteeb de do'),
 'approve a new folder':speak('Create a folder named Bills on Desktop'),
 'approve a task':speak('WhatsApp par Ali ko message bhej do'),
 'approve an installed app':speak('Open VS Code'),
 'task running':async p=>{await doTask(p,null);await p.waitForSelector('.pSteps li')},
 'task asks before sending':async p=>doTask(p,{state:'confirm',text:'enter I will be 10 minutes late in Type a message',window:'WhatsApp',history:[],approved:{line:'x'}}),
 'task asks a question':async p=>doTask(p,{state:'ask',text:'Which Ali do you mean?',history:[]}),
 'task finished':async p=>doTask(p,{state:'done',text:'The message was sent.',history:[]}),
 'task unfinished':async p=>doTask(p,{state:'stuck',text:'click Send (nothing changed)',history:[]}),
 'file count':speak('How many files are in Desktop?'),
 'files found':speak('Downloads mein Usama dhoondo'),
 'no files found':speak('Find zzz in Downloads'),
 'which folder':speak('Find the report for Ali'),
 'folder for files':speak('Organize my files'),
 'unknown action':speak('Open the red folder'),
 refusal:speak('کیلکولیٹر مت کھولو'),
 time:speak('وقت بتاؤ'),
 calculation:speak('اڑتالیس ضرب سات کتنے ہیں'),
 listening:async p=>p.evaluate(()=>startMic()),
 'live captions':async p=>p.evaluate(async()=>{await startMic();fakeEvent('micPartial','ڈاؤن لوڈز میں رسید')}),
 thinking:async p=>p.evaluate(()=>{fake.hold='pilotChat';acceptSpeech('Tell me a story')}),
 'reply being written':async p=>p.evaluate(async()=>{fake.hold='pilotChat';acceptSpeech('Tell me a story');await new Promise(r=>setTimeout(r,60));fakeEvent('coreToken',{generation:pilot.generation,text:'ایک دفعہ کا ذکر ہے کہ'})}),
 'conversation mode':async p=>p.evaluate(()=>voiceDesk.start(true)),
 'window controls':async p=>{await p.evaluate(()=>inspectWindow('w1'));await p.waitForSelector('dialog[open]')},
 'window selected':async p=>{await p.evaluate(()=>inspectWindow('w1'));await p.waitForSelector('dialog[open]');await p.evaluate(()=>close())},
 'choose a window':async p=>p.evaluate(()=>chooseWindow()),
 routines:go('library'),
 'no routines':async p=>{await p.evaluate(async()=>{fake.empty=true;await sync()});await go('library')(p)},
 'no search result':async p=>{await go('library')(p);await p.fill('#search','qqq')},
 'edit routine':async p=>{await go('library')(p);await p.click('.row .summary')},
 'delete routine':async p=>{await go('library')(p);await p.click('.row .summary');await p.waitForSelector('[data-do=remove]');await p.click('[data-do=remove]')},
 'record dialog':async p=>p.click('[data-do=pick]:visible'),
 'record one window':async p=>{await p.click('[data-do=pick]:visible');await p.click('#oneForm')},
 recording:async p=>p.evaluate(()=>{recording();recordStatus({count:12,skipped:2,paused:false,app:'Excel'})}),
 'routine running':async p=>p.evaluate(()=>{fake.hold='play';act('play','1')}),
 activity:go('history'),
 'no activity':async p=>{await p.evaluate(async()=>{fake.empty=true;await sync()});await go('history')(p)},
 models:go('models'),
 'add a server':async p=>{await go('models')(p);await p.click('#model-address');await p.fill('#model-url','http://example.com');await p.click('#model-check')},
 'model test result':async p=>{await go('models')(p);await p.click('#model-test');await p.waitForSelector('.mdResults')},
 settings:go('settings'),
 'settings, Gemini':async p=>{await go('settings')(p);await p.selectOption('#provider','gemini')},
 'voice session':async p=>p.evaluate(()=>voiceDesk.session()),
 'delete recordings':async p=>{await p.evaluate(()=>voiceDesk.session());await p.click('[data-sample=all]')},
 'Urdu voice':async p=>p.click('#voiceButton'),
 help:async p=>p.click('[data-do=help]'),
 'all actions':async p=>p.evaluate(()=>actionMenu()),
 'organize files':async p=>p.evaluate(()=>openFileMenu({id:'desktop',mode:'mkdir'})),
 'desktop tools':async p=>p.evaluate(async()=>{command('Calculator mein 48 * 7 karo');await act('analyze')}),
 'error message':async p=>p.evaluate(()=>pError(Error('No microphone detected. Connect one or type a task.'))),
 'short notice':async p=>p.evaluate(()=>notify('Recording discarded.'))
};
// Runs in the page. Returns readable problems, or an empty list.
const inspect=language=>{
 const problems=[],shown=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&!e.closest('[hidden]')};
 const scope=document.querySelector('dialog[open]')||document.body,name=e=>(e.id?'#'+e.id:e.className&&typeof e.className==='string'?'.'+e.className.trim().split(/\s+/)[0]:e.tagName.toLowerCase());
 const quote=t=>'"'+t.trim().replace(/\s+/g,' ').slice(0,48)+'"';
 const root=document.documentElement;
 if(root.scrollWidth>root.clientWidth+1)problems.push('page scrolls sideways by '+(root.scrollWidth-root.clientWidth)+' px');
 const paint=c=>{const m=c.match(/[\d.]+/g)?.map(Number)||[0,0,0,0];return c.startsWith('color(')?[m[0]*255,m[1]*255,m[2]*255,m[3]??1]:[m[0],m[1],m[2],m[3]??1]};
 const over=(a,b)=>[0,1,2].map(i=>a[i]*a[3]+b[i]*(1-a[3])).concat(1);
 const back=e=>{const layers=[];for(let x=e;x;x=x.parentElement){const s=getComputedStyle(x);if(s.backgroundImage!=='none'&&!s.backgroundImage.startsWith('url'))return null;const c=paint(s.backgroundColor);if(c[3]>0){layers.push(c);if(c[3]===1)break}if(x.tagName==='DIALOG')break}
  let c=[255,255,255,1];const page=paint(getComputedStyle(document.body).backgroundColor);if(page[3])c=page;while(layers.length)c=over(layers.pop(),c);return c};
 const light=c=>{const v=c.slice(0,3).map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4});return .2126*v[0]+.7152*v[1]+.0722*v[2]};
 const ratio=(a,b)=>{const x=light(a),y=light(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
 const walker=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT);
 const allowed=/^(?:LocalPilot|Qwen|Ollama|Atomic Chat|Gemini|Google AI Studio|Hinglish|English|Whisper|Excel|Word|Notepad|Calculator|GPU|CPU|RAM|GiB|MiB|KB|MB|B|Q4_K_M|LFM3|F1|F8|Esc|Tab|Enter|Ctrl|Alt|Space|PDF|ms|s|C|AI|API|OpenAI|D|AC|AM|PM|HTTP|v|USB|x|Forms|Tiny Voca Indic|Noto)$/i;
 for(let n;n=walker.nextNode();){
  const text=n.data;if(!text.trim())continue;
  const e=n.parentElement;if(!e||e.closest('script,style,option,[aria-hidden=true]')||!shown(e))continue;
  const s=getComputedStyle(e),size=parseFloat(s.fontSize);
  if(!e.closest(':disabled')&&!e.closest('[inert]')){
   const b=back(e),f=b&&over(paint(s.color),b),large=size>=24||(size>=18.6&&+s.fontWeight>=600);
   let fade=1;for(let x=e;x&&x!==document.body;x=x.parentElement)fade*=+getComputedStyle(x).opacity;
   if(b){const r=ratio(fade<1?over([...f.slice(0,3),fade],b):f,b);if(r<(large?3:4.5))problems.push('contrast '+r.toFixed(2)+' '+name(e)+' '+quote(text))}
  }
  if(size<12)problems.push('text of '+size+' px '+quote(text));
  if(language==='ur'&&!e.closest('[translate=no],[data-own],code,kbd,pre,textarea,input,select')){
   // User content, file names, paths and product names may stay in Latin letters.
   const left=text.replace(/\u2068(?:(?!\. )[^\u2069])*\u2069/g,'').replace(/(?:[A-Z]:|\\)[^\s]*/g,'').match(/[A-Za-z][A-Za-z_+.]*/g)?.filter(w=>!allowed.test(w.replace(/[._+]+$/,''))&&!/^\d/.test(w))||[];
   if(left.length>=2||(left.length===1&&left[0].length>3))problems.push('not in Urdu '+name(e)+' '+quote(text))
  }
  if(e.scrollWidth>e.clientWidth+2&&s.overflowX!=='visible'&&s.textOverflow!=='ellipsis'&&s.overflowX!=='auto'&&s.overflowX!=='scroll')problems.push('cut text '+name(e)+' '+quote(text));
  // Without a space, Urdu letters join across two elements and the last one changes shape.
  const next=!/\s$/.test(text)&&!n.nextSibling&&e.nextSibling;
  if(next?.nodeType===1&&s.display==='inline'&&getComputedStyle(next).display==='inline'&&/[\u0620-\u06d3]$/.test(text)&&/^[\u0620-\u06d3]/.test(next.textContent))problems.push('joined words '+quote(text+'|'+next.textContent));
  const range=document.createRange();range.selectNodeContents(n);
  for(const box of range.getClientRects()){
   if(box.left<-1||box.right>innerWidth+1){let hidden=false;for(let x=e;x;x=x.parentElement)if(getComputedStyle(x).overflowX!=='visible')hidden=true;if(!hidden){problems.push('outside the window '+name(e)+' '+quote(text));break}}
  }
 }
 for(const b of scope.querySelectorAll('button,a,input,select,textarea,summary')){
  if(!shown(b))continue;
  const label=b.getAttribute('aria-label')||b.labels?.[0]?.textContent||b.textContent||b.title||b.placeholder;
  if(!label?.trim())problems.push('no name '+name(b)+(b.dataset.p||b.dataset.do||''));
  const r=b.getBoundingClientRect();
  if(b.type!=='checkbox'&&(r.width<24||r.height<24))problems.push('small target '+Math.round(r.width)+'×'+Math.round(r.height)+' '+name(b)+' '+quote(label||''));
  if(language==='ur')for(const a of ['aria-label','title','placeholder']){const v=b.getAttribute(a)||'';if(!b.closest('[translate=no],[data-own]')){const left=v.match(/[A-Za-z][A-Za-z_+.]*/g)?.filter(w=>!allowed.test(w.replace(/[._+]+$/,'')))||[];if(left.length>=2)problems.push('not in Urdu '+a+' '+quote(v))}}
 }
 // Labels in the side pane stay on one line.
 for(const b of scope.querySelectorAll('header button')){
  if(!shown(b)||b.closest('[inert]'))continue;
  if(b.getBoundingClientRect().height>48||b.scrollWidth>b.clientWidth+2)problems.push('label does not fit '+name(b)+' '+quote(b.textContent));
 }
 // Buttons in one row must not cover each other.
 const buttons=[...scope.querySelectorAll('button')].filter(b=>shown(b)&&!b.closest('.actions')&&getComputedStyle(b).position==='static').map(b=>[b,b.getBoundingClientRect()]);
 for(let i=0;i<buttons.length;i++)for(let j=i+1;j<buttons.length;j++){
  const [a,x]=buttons[i],[b,y]=buttons[j];if(a.contains(b)||b.contains(a))continue;
  const w=Math.min(x.right,y.right)-Math.max(x.left,y.left),h=Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top);
  if(w>2&&h>2&&a.closest('.pActions,.fmRows,#conversation')===b.closest('.pActions,.fmRows,#conversation'))problems.push('covered '+name(a)+' by '+name(b))
 }
 return [...new Set(problems)]
};
async function screensCheck(){
 const shots=option('shots'),only=option('only').split(';').filter(Boolean);
 const views=option('view')?option('view').split(','):['en','roman','ur'].flatMap(l=>['light','dark'].flatMap(t=>[1140,820,439,360].map(w=>l+'-'+t+'-'+w)));
 if(shots)fs.mkdirSync(shots,{recursive:true});
 const names=Object.keys(screens).filter(n=>!only.length||only.includes(n));
 const jobs=views.flatMap(view=>names.map(name=>({view,name}))),failures=[];let done=0;
 const browser=await require('playwright').chromium.launch({headless:true,args:['--disable-gpu','--mute-audio','--disable-background-networking']});
 const worker=async()=>{
  for(let job;job=jobs.shift();){
   const [language,theme,width]=job.view.split('-'),w=+width;
   const page=await browser.newPage({offline:true,viewport:{width:w,height:w<600?760:800},reducedMotion:'reduce'}),problems=[];
   page.on('pageerror',e=>problems.push('page error '+e.message));
   try{
    await page.addInitScript(mock);await page.evaluate(mock);
    await page.route('https://localpilot.invalid/Noto.ttf',r=>r.fulfill({path:path.join(web,'fonts/NotoNastaliqUrdu.ttf'),contentType:'font/ttf',headers:{'access-control-allow-origin':'*'}}).catch(()=>{}));
    await page.setContent(html);await page.waitForFunction(()=>document.querySelector('#ask')&&pilot.info.local);
    await page.evaluate(([language,theme])=>displayUI.set({language,theme}),[language,theme]);
    page.setDefaultTimeout(6000);
    await screens[job.name](page);await page.waitForTimeout(shots?420:300);
    problems.push(...await page.evaluate(inspect,language));
    if(shots)await page.screenshot({path:path.join(shots,job.view+' '+job.name.replace(/[^a-z ]/gi,'')+'.png')});
   }catch(e){problems.push('screen did not open: '+e.message.split('\n')[0])}
   await page.close();done++;
   if(problems.length)failures.push({...job,problems})
  }
 };
 try{await worker()}finally{await browser.close()}
 if(option('json'))fs.writeFileSync(option('json'),JSON.stringify({cases:done,failed:failures.length,failures},null,1)+'\n');
 for(const f of failures.slice(0,process.argv.includes('--all')?1e9:40))console.log('FAIL '+f.view+' '+f.name+' :: '+f.problems.slice(0,6).join(' | '));
 console.log((failures.length?'':'PASS ')+done+' screen cases ('+names.length+' screens, '+views.length+' views), '+failures.length+' failed');
 process.exitCode=failures.length?1:0
}
async function main(){
 // The lock and the memory check guard the owner's Windows PC only.
 if(process.platform!=='win32')return screensCheck();
 // Same exclusive path as Enter-LocalPilotHeavyCheck. Never take over a stale lock.
 const target=path.resolve(__dirname,'../../target');
 if(fs.lstatSync(target).isSymbolicLink())throw Error('Linked test output directory blocked');
 const lock=path.join(target,'localpilot-heavy-check.lock');
 const fd=fs.openSync(lock,'wx');
 try{
  execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-File',path.join(__dirname,'Readiness.ps1'),'-CheckOnly'],
    {windowsHide:true,stdio:'inherit'});
  await screensCheck();
 }finally{
  const own=fs.fstatSync(fd,{bigint:true});
  fs.closeSync(fd);
  const current=fs.lstatSync(lock,{bigint:true});
  if(current.dev===own.dev&&current.ino===own.ino&&current.size===0n)fs.unlinkSync(lock);
 }
}
main().catch(e=>{console.error(e);process.exitCode=1});
