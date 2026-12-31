'use strict';
const $=s=>document.querySelector(s);
const root=$('#main'), dialog=$('dialog'), body=$('#modal');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shapes={
 tune:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
pilot:'M20 11V7q0-3-3-3H6Q3 4 3 7v7q0 3 3 3h1v4l5-4h5q3 0 3-3Zm-13 0h1m3 0h1m3 0h1',
float:'M20 9V4H3v13h5M11 12h10v8H11z',
layers:'M12 2 2 7l10 5 10-5-10-5ZM2 12l10 5 10-5M2 17l10 5 10-5',
terminal:'M5 3h14q3 0 3 3v12q0 3-3 3H5q-3 0-3-3V6q0-3 3-3ZM6 8l4 4-4 4m7 0h5',
history:'M3 4v5h5M3.5 9A9 9 0 1 1 3 15M12 7v5l3 2',
laptop:'M4 16V5q0-1 1-1h14q1 0 1 1v11M2 17h20v1q0 2-2 2H4q-2 0-2-2Zm7-7 2 2 4-4',
help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 4.5 2.6Q12 12.4 12 14M12 17h.01',
rec:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
star:'M12 2 15 8.4l7 1-5.1 5 1.2 7L12 18l-6.1 3.4 1.2-7L2 9.4l7-1z',
search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6',
play:'M6 4.4Q6 3 7.5 3.9l12 7.1q1.4 1 0 2l-12 7.1Q6 21 6 19.6Z',
arrow:'M4 12h16M14 6l6 6-6 6',back:'M20 12H4m6-6-6 6 6 6',
lock:'M7 10V7a5 5 0 0 1 10 0v3M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2Zm6 5v2',
close:'M6 6l12 12M18 6 6 18',refresh:'M21 3v6h-6M3 21v-6h6m12-6A9.5 9.5 0 0 0 3 10m0 5a9.5 9.5 0 0 0 18-1',
open:'M13 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13q2 0 2-2v-7M11 13 21 3m-6 0h6v6',
check:'m4 12 5 5L20 6',text:'M4 7V4h16v3m-8-3v16m-4 0h8',
click:'M5 3 9 21l3-7 8-3zM14 15l5 5',edit:'m15 5 4 4M3 21l5-1L21 7q1-1-1-3t-3-1L4 16z',
checkBox:'M4 4h16v16H4zM8 12l3 3 5-6',pause:'M8 4v16m8-16v16',stop:'M5 5h14v14H5z',
info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v6m0-10h.01',
folder:'M3 7V5q0-1 1-1h5l2 3h9q1 0 1 1v10q0 2-2 2H5q-2 0-2-2zM4 10h16',
sort:'M3 6h12M3 12h9M3 18h6M18 9v12m-3-3 3 3 3-3'};
function icon(name,size=18,fill=false){return '<svg aria-hidden="true"'+(name==='arrow'||name==='back'?' class="way"':'')+' width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="'+(fill?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+shapes[name]+'"/>'+(name==='rec'?'<circle cx="12" cy="12" r="4.4" fill="currentColor"/>':'')+'</svg>'}
document.querySelectorAll('[data-i]').forEach(e=>e.insertAdjacentHTML('afterbegin',icon(e.dataset.i,e.dataset.i==='help'?20:18)));
function picture(){return '<span class="routineMark">'+icon('layers',19)+'</span>'}
// Text of the app itself, in the chosen display language. Names and messages stay as they are.
const T=text=>window.displayUI?.translate(text)??String(text??'');
const facts=(...list)=>'<small class="facts">'+list.filter(Boolean).map(x=>'<span>'+esc(x)+'</span>').join('')+'</small>';
const appLabel=name=>name==='LocalPilot.WorkLog'?'Legacy routine':name;
const starters=[
{id:'math',name:'Calculate and save',app:'Calculator',desc:'Calculate a total and save the result in a new note.',label:'Preview',command:'Calculator mein 125 + 75 karo aur result Notepad mein likho aur D drive par save karo'},
{id:'note',name:'Write a quick note',app:'Notepad',desc:'Turn a short message into a new text file.',label:'Preview',command:'Notepad mein "Daily update" likho aur save karo'}
];
let state={saved:[],stars:[],history:[]},filter='all',page='pilot',serial=0,waiting=new Map(),busy=false,phase='',timer=0,draftId='',current='',started=0,searchText='',toastTimer,clock;
const bridge=window.chrome?.webview;
function rpc(op,fields={}){
 return new Promise((resolve,reject)=>{
   if(!bridge){reject(Error('Open the installed desktop app to use this action.'));return}
   let seq=++serial;waiting.set(seq,{resolve,reject});bridge.postMessage({seq,op,...fields})
 })
}
function receive(m){
 if(m.event&&pilotEvent(m))return;
 if(m.event==='notice'){if(phase==='run')runNotice=m.info;else notify(m.info,true);return}
 if(m.event==='status'){recordStatus(m.info);return}
 if(m.event==='finish'){if(phase==='record')act('finish');return}
 if(m.event==='discard'){if(phase==='record')act('discard');return}
 if(m.event==='step'){let e=$('#progress');if(e)e.textContent='Running step '+(m.info+1)+'…';return}
 let w=waiting.get(m.seq);if(!w)return;waiting.delete(m.seq);
 if(m.ok)w.resolve(m.result);else w.reject(Error(m.error||'The task stopped. Review the window before trying again.'))
}
bridge?.addEventListener('message',e=>receive(e.data));
function notify(t,err=false){let e=$('.toast');clearTimeout(toastTimer);e.textContent=t;e.classList.toggle('error',err);e.hidden=false;toastTimer=setTimeout(()=>e.hidden=true,err?6500:3200)}
function issue(e){
 const el=dialog.open?$('#modalError'):$('#warning'),text=window.displayUI?.problem(e.message)??e.message;
 if(el){el.textContent=text;el.hidden=false}else notify(text,true)
}
const warning='<div hidden role="alert" id="warning" class="bad"></div>';
const button=(op,label,i='',cls='btn',id='')=>'<button data-do="'+op+'" class="'+cls+'" data-id="'+esc(id)+'" aria-label="'+esc(label)+'">'+(i&&i!=='arrow'?icon(i):'')+esc(label)+(i==='arrow'?icon(i,16):'')+'</button>';
const smallBtn=(op,title,i,id='',on=false)=>'<button data-do="'+op+'" title="'+esc(title)+'" aria-label="'+esc(title)+'" class="icon'+(on?' active':'')+'" data-id="'+esc(id)+'">'+icon(i,18,on)+'</button>';
function modal(title,html){body.innerHTML='<div class="titleBar"><h2 id="modal-title">'+esc(title)+'</h2>'+smallBtn('close','Close','close')+'</div>'+html+'<div id="modalError" hidden role="alert" class="bad"></div>';if(!dialog.open)dialog.showModal()}
function close(){dialog.close();body.innerHTML=''}
const footer='<div class="foot"><span>'+icon('lock',15)+'Saved on this PC</span><button class="link" data-do="help">How recording works '+icon('arrow',15)+'</button></div>';
function nav(p){
 if(page==='pilot'&&p!=='pilot')leavePilot();
 $('.toast').hidden=true;page=p;clearInterval(timer);clearInterval(clock);
 document.querySelectorAll('nav button').forEach(e=>{let active=e.dataset.go===p||p==='routine'&&e.dataset.go==='library';if(active)e.setAttribute('aria-current','page');else e.removeAttribute('aria-current')});
 $('header').inert=!!phase;window.scrollTo(0,0)
}
function home(){
 nav('library');
 root.innerHTML='<section class="hero"><div><h1>Routines</h1><p>Record steps across apps and replay them from here.</p></div>'+button('pick','Record routine','rec')+'</section>'+
 '<div class="filters"><div class="tabs" role="group" aria-label="Filter routines">'+[['all','All routines'],['star','Starred']].map(([k,v])=>button('filter',v,'','tab',k)).join('')+'</div><label class="search">'+icon('search')+'<input type="search" id="search" maxlength="100" placeholder="Search routines" aria-label="Search routines" value="'+esc(searchText)+'"><kbd>/</kbd></label></div>'+
 warning+'<section id="list" aria-label="Routine library"></section>'+footer;
 $('#search').oninput=e=>{searchText=e.target.value;library()};library()
}
function row(r,saved){
 const fav=state.stars.includes(r.id);
 const desc=saved?facts(appLabel(r.app),r.count+(r.count===1?' step':' steps'),r.last?'Last run '+time(r.last):''):'<small>'+esc(r.desc)+'</small>';
 const op=saved?'details':'starter';
 return '<div class="row">'+picture(saved?'saved':r.id)+'<button class="summary" data-do="'+op+'" data-id="'+esc(r.id)+'"><strong dir="auto" translate="no">'+esc(r.name)+'</strong>'+desc+'</button>'+
 (saved?'':'<span class="tag">'+esc(appLabel(r.app))+'</span>')+smallBtn('star',fav?'Remove star':'Star routine','star',r.id,fav)+
 button(saved?'play':op,saved?'Run':r.label,saved?'play':'arrow','outline',r.id)+'</div>'
}
function library(){
 document.querySelectorAll('.tab').forEach(el=>{el.classList.toggle('on',el.dataset.id===filter);el.setAttribute('aria-pressed',el.dataset.id===filter)});
 let matches=r=>(filter!=='star'||state.stars.includes(r.id))&&(r.name+' '+appLabel(r.app)).toLowerCase().includes(searchText.toLowerCase().trim());
 let mine=state.saved.filter(matches);
 const group=(label,rs,saved)=>rs.length?'<h2 class="groupTitle">'+label+'</h2><div class="sheet">'+rs.map(r=>row(r,saved)).join('')+'</div>':'';
 $('#list').innerHTML=group('Saved routines',mine,true)||
 empty(searchText?'No matches':filter==='star'?'No starred routines':'No recordings yet',searchText?'Try a different name or app.':filter==='star'?'Use the star next to a routine to keep it here.':'Click Record routine, then work in Excel, Word or another supported app.',searchText||filter==='star'?button('reset','Show all routines','','outline'):'')
}
function empty(title,text,b=''){return '<div class="sheet empty">'+icon('layers',28)+'<h3>'+title+'</h3><p>'+text+'</p>'+b+'</div>'}
function time(t){const format={day:'numeric',month:'short',hour:'numeric',minute:'2-digit'};return window.displayUI?.when(t,format)??new Date(t).toLocaleString(undefined,format)}
function history(){
 nav('history');root.innerHTML='<section class="inner"><div class="titleBar"><h1>Activity</h1>'+(state.history.length?button('clear','Clear history','','outline'):'')+'</div><p>Desktop runs and their outcomes. Your text entries stay out of this list.</p>'+warning+
 (state.history.length?'<div class="sheet">'+state.history.map(h=>'<div class="step">'+icon(h.ok?'check':'info')+'<div><strong dir="auto" translate="no">'+esc(h.name)+'</strong>'+facts(appLabel(h.app),time(h.at))+'</div><span class="outcome'+(h.ok?'':' dangerText')+'">'+(h.ok?'Completed':'Stopped')+'</span></div>').join('')+'</div>':empty('No runs yet','Run a saved routine or review a command to get started.',button('reset','Browse routines','layers','outline')))+'</section>'
}
function command(str=''){
 nav('command');root.innerHTML='<section class="inner"><h1>Desktop tools</h1><p>Preview a calculation or a new note. For voice, files and other apps, choose Pilot.</p><div class="sheet padded composer"><label class="field" for="cmd">Your instruction</label><textarea class="command" id="cmd" dir="auto" maxlength="360" placeholder="Calculator mein 48 * 7 karo" spellcheck="false">'+esc(str)+'</textarea><div class="titleBar"><span class="meta">'+icon('laptop')+'Qwen 3.5</span><div class="buttons" id="analyze">'+button('analyze','Analyze with Qwen','arrow')+'</div></div></div>'+warning+'<div id="preview"></div><h2 class="groupTitle">Examples</h2><div class="buttons">'+button('example','Quick calculation','','outline','0')+button('example','Calculator to note','','outline','1')+button('example','Urdu note','','outline','2')+'</div></section>';
 let input=$('#cmd');input.oninput=invalidate;input.focus()
}
function invalidate(){stopPreview();if(current){rpc('cancel').catch(issue);current=''}clearInterval(timer);if($('#preview'))$('#preview').innerHTML='';if($('#warning'))$('#warning').hidden=true}
function plan(p){
 const prev=$('#preview');current=p.ticket;let start=Date.now();
 prev.innerHTML='<div class="sheet padded"><div class="titleBar"><h3>Review plan</h3><span id="expires" class="sub"></span></div><p class="planText" dir="auto" translate="no">'+esc(p.text)+'</p><p class="gap">'+(p.kind==='calculate'?'Check the result in Calculator. ':'')+(p.note?'Type '+(p.heading?'a title':'this line')+' in a fresh Notepad window. ':'')+(p.save?'Save a new '+(p.heading?'Markdown':'text')+' file in the LocalPilot folder.':'')+'</p><div class="buttons actions">'+button('invalidate','Cancel','','plain')+button('run','Run on desktop','play')+'</div></div>';
 readingButton(p);
 let update=()=>{let left=120-Math.ceil((Date.now()-start)/1000);if(left<=0){invalidate();notify('Preview expired. Analyze again.');return}$('#expires').textContent='Expires in '+left+'s'};update();timer=setInterval(update,500)
}
function go(p){
 if(phase||busy)return;
 if(current)invalidate();if(dialog.open)close();
 if(p==='pilot')pilotHome();if(p==='library')home();if(p==='command')command();if(p==='history')history();if(p==='models')modelsHome();if(p==='settings'){if(page!=='pilot')pilotHome();settingsDialog()}
}
const detail=(i,t,s)=>'<div class="detail">'+icon(i,19)+'<div><b>'+t+'</b><p>'+s+'</p></div></div>';
function help(){
 modal('Using LocalPilot',
 detail('pilot','Talk or type','Use Speak or the shortcut displayed below the input. Pause to finish. Esc cancels. For example, say “Open Downloads” or “Show my routines”.')+
 detail('folder','Organize files','Try “Organize Desktop by type” and check each proposed move. Review undo restores your last batch. Use the sample folder to practice by voice.')+
 detail('click','Use a window','Choose a window to find available controls. Try “Click Preview” or “Fill Task with Weekly report”. Review any change before running it.')+
 detail('rec','Across apps','Choose Record routine. Open your files first. Use Alt + Tab to switch apps, then click or scroll. Pause tracking from the LocalPilot window. F8 opens the review. Esc discards.')+
 detail('text','Text and navigation','Keystrokes are private. Add repeated text or a navigation key after a recorded click using Input. For supported form fields, One window can capture final entries when enabled.')+
 detail('play','Replay','Use the same documents, windows, layouts and zoom. Click Run and leave the mouse and keyboard idle. Esc stops future actions. Changes already made remain.')+
 detail('lock','Privacy','Review every step before saving. Keep sensitive data, payments and final submissions out of recordings. Saved routines are encrypted for this Windows account.')+
 detail('speaker','Urdu voice','Choose Urdu voice to hear a short sentence or mute status updates. Use Hear answer in Urdu to listen to a calculation before running it.')+
 detail('terminal','Tools','Use Calculator or Notepad with the local Qwen model. Analyze first, then approve the preview within two minutes.')+
 '<div class="buttons actions">'+button('close','Got it')+'</div>')
}
function progress(t,desc,canStop=true){
 root.innerHTML='<section class="inner"><h1>'+esc(t)+'</h1><p>'+esc(desc)+'</p><div class="sheet padded"><div class="titleBar"><div class="meta"><i class="spin"></i><strong id="progress">Starting…</strong></div>'+(canStop?button('cancel','Stop','stop','outline'):'')+'</div></div>'+warning+'</section>'
}
let skips=0,runNotice='';
function details(r,id=''){
 if(r.desktop)return pcDetails(r,id);
 phase=id?'':'draft';draftId=id;nav('routine');
 let saved=state.saved.find(x=>x.id===id);
 let steps=r.steps.map((s,i)=>'<div class="step"><span class="num">'+(i+1)+'</span>'+icon(({click:'click',text:'text',check:'checkBox',select:'check'})[s.kind]||'layers')+'<div><strong>'+esc(({click:'Click',text:'Fill',check:s.value==='true'?'Check':'Uncheck',select:'Select'})[s.kind]||s.kind)+'</strong> <span dir="auto" translate="no">'+esc(s.label)+'</span>'+(s.kind==='text'?'<p dir="auto" translate="no">'+esc(s.value)+'</p>':'')+'</div></div>').join('');
 root.innerHTML='<section class="inner">'+(id?button('reset','All routines','back','link back'):'')+
 '<div class="titleBar"><h1 dir="auto"'+(saved?' translate="no"':'')+'>'+esc(saved?saved.name:T('Review routine'))+'</h1>'+(id?button('play','Run','play','btn',id):'')+'</div><p>'+esc(appLabel(r.app))+' · '+r.steps.length+' steps. '+(id?'Open the matching window before running.':'Review captured values before saving.')+'</p>'+
 (id?'':'<label for="name" class="field">Routine name</label><input id="name" autocomplete="off" maxlength="80" placeholder="e.g. Daily project update">'+(skips?'<div class="bad">'+skips+' unsupported interactions skipped. Check the steps carefully.</div>':''))+
 '<div class="sheet">'+steps+'</div>'+warning+'<div class="buttons actions">'+(id?button('remove','Delete routine','','plain destructive',id)+button('rename','Rename','edit','outline',id):button('discard','Discard','','plain')+button('save','Save routine','check'))+'</div></section>';
 if(!id)$('#name').focus()
}
async function sync(){state=await rpc('state')}
function begin(p){phase=p;$('header').inert=true}
function end(){phase='';$('header').inert=false}
async function act(op,id=''){
 if(op==='cancel'){rpc('cancel').catch(issue);if($('#progress'))$('#progress').textContent='Stopping…';return}
 if(busy&&op!=='close')return;
 if(op==='close'){close();return}
 busy=true;let n=$('#warning');if(n)n.hidden=true;
 try{
 switch(op){
 case 'help':help();break;
 case 'filter':filter=id;library();break;
 case 'reset':filter='all';searchText='';home();break;
 case 'star':await rpc('star',{id});await sync();if(page==='pilot')pilotHome();else library();break;
 case 'example':invalidate();command(['Calculator mein 48 * 7 karo',starters.find(x=>x.id==='math').command,'نوٹ پیڈ کھولو، "سلام دنیا" لکھو اور ڈی ڈرائیو پر محفوظ کرو۔'][+id]);break;
 case 'invalidate':invalidate();break;
 case 'analyze':{
   const e=$('#cmd'),value=e.value.trim();
   if(!value||/[\r\n]/.test(value))throw Error('Enter one instruction on a single line.');
   invalidate();begin('plan');e.readOnly=true;$('#analyze').innerHTML=button('cancel','Cancel','','outline');
   $('#preview').innerHTML='<div class="status"><i class="spin"></i><span id="progress">Analyzing locally with Qwen…</span></div>';
   try{const p=await rpc('plan',{value});plan(p)}
   catch(err){$('#preview').innerHTML='';throw err}
   finally{e.readOnly=false;end();$('#analyze').innerHTML=button('analyze','Analyze with Qwen','arrow')}
   break}
 case 'run':case 'play':{
   stopPreview();let ticket=current,old=$('#cmd')?.value||'';
   runNotice='';begin('run');nav(page);current='';
   progress(op==='run'?'Running on desktop':'Running routine',op==='run'?'Leave the mouse and keyboard idle. LocalPilot will open the required windows. Press Esc to stop.':'Keep the same windows open and in position. Leave the mouse and keyboard idle. Press Esc to stop.');
   let result,err;
   try{result=await rpc(op,{ticket,id})}catch(e){err=e}
   end();if(op==='run')command(old);else home();
   try{await sync();if(op==='play')library()}catch(e){runNotice='Could not refresh your history. Check the target window before trying again.'}
   if(err)throw Error((window.displayUI?.problem(err.message)??err.message)+(runNotice?' '+T(runNotice):''));
   if(op==='run')$('#preview').innerHTML='<div class="status">'+icon('check')+'<span>Desktop task completed. Run folder<br><bdi translate="no">'+esc(result.folder)+'</bdi></span></div>';
   else notify('Routine finished. Check the target window.');
   if(runNotice)issue(Error(runNotice));break}
 case 'pick':await pick();break;
 case 'refresh':await refresh();break;
 case 'pause':recordStatus(await rpc('pcPause',{on:!desktop.paused}));break;
 case 'start':{
   const id=desktop.pc?'':$('#target').value,text=!desktop.pc&&$('#textCapture').checked;
   if(!desktop.pc&&!id)throw Error('Select a supported window.');
   skips=0;await rpc('start',{id,text,desktop:desktop.pc});close();recording();break}
 case 'pcSave':await savePc(id);break;
 case 'pcLeave':if(!draftId)await rpc('discard');desktop.steps=[];end();home();break;
 case 'finish':{
   try{let d=await rpc('finish');skips=d.skipped;if(d.routine.desktop&&!d.routine.steps.length){end();home();throw Error(d.warning||'No supported clicks recorded. Open an app and try again.')}details(d.routine);if(d.warning)issue(Error(d.warning))}
   catch(e){end();home();throw e}break}
 case 'discard':await rpc('discard');end();home();break;
 case 'save':{
   let name=$('#name').value.trim();if(!name)throw Error('Give this routine a name.');
   await rpc('save',{name});end();filter='all';searchText='';home();
   try{await sync();library()}catch(e){throw Error('Routine saved. Reopen LocalPilot to refresh your library.')}
   notify('Routine saved. Choose Run to replay it.');break}
 case 'details':details(await rpc('details',{id}),id);break;
 case 'rename':modal('Rename routine','<label class="field gap" for="newname">Name</label><input type="text" id="newname" maxlength="80" value="'+esc(state.saved.find(x=>x.id===id).name)+'"><div class="buttons actions">'+button('close','Cancel','','plain')+button('renamed','Save changes','','btn',id)+'</div>');$('#newname').select();break;
 case 'remove':case 'clear':{
   const del=op==='remove';
   modal(del?'Delete routine?':'Clear history?','<p>'+(del?'The saved steps and values will be removed from this PC.':'This removes the run list. Your routines and files will stay in place.')+'</p><div class="buttons actions">'+button('close','Cancel','','plain')+button(del?'delete':'cleared',del?'Delete':'Clear history','','btn danger',id)+'</div>');break}
 case 'renamed':case 'delete':case 'cleared':
   await rpc(op,{id,name:$('#newname')?.value.trim()});close();desktop.steps=[];end();await sync();if(op==='cleared')history();else home();break
 }
 }catch(e){issue(e)}finally{busy=false}
}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.disabled)return;if(b.dataset.go)go(b.dataset.go);else if(b.dataset.do)act(b.dataset.do,b.dataset.id)});
document.addEventListener('keydown',e=>{
 if(e.repeat||e.isComposing)return;
 if(dialog.open){if(e.key==='Enter'&&e.target.id==='newname')$('[data-do="renamed"]').click();return}
 if(page==='pilot'&&pilotKeydown(e))return;
 if(e.key==='Escape'&&phase){e.preventDefault();if(phase==='record')act('discard');else if(phase!=='draft')act('cancel');return}
 if(e.ctrlKey&&e.key==='Enter'&&page==='command'&&!busy){e.preventDefault();act('analyze');return}
 if(phase||busy||e.target.matches('input,textarea,select'))return;
 if(e.key==='F1'){e.preventDefault();help()}
 if(e.key==='/'&&page==='library'){e.preventDefault();$('#search')?.focus()}
 if(e.ctrlKey&&e.key.toLowerCase()==='r'&&page==='library'){e.preventDefault();act('pick')}
});
dialog.addEventListener('close',()=>{if(!dialog.open)body.innerHTML=''});
// Pilot starts after all offline components are loaded.
