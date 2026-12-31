'use strict';
// LocalPilot owns this view for setup, recording, editing and playback.
const desktop={steps:[],paused:false,pc:true};
function pick(){
 desktop.pc=true;
 modal('Record a routine','<div class="recModes">'+
 '<button id="across" aria-pressed="true">'+icon('screen',18)+'Across apps</button><button id="oneForm" aria-pressed="false">'+icon('layers',18)+'One window</button></div>'+
 '<div id="many">'+detail('click','Work in your usual apps','Switch between open apps such as Excel and Word. LocalPilot records supported clicks and scrolling. Use Alt + Tab to change windows.')+
 detail('text','Add repeated text in review','After recording, select a click to add text or a navigation key. Your keystrokes and clipboard stay private.')+
 detail('lock','Review before saving','Window titles and step details are encrypted on this PC when saved. Skip private information, payments and submissions.')+'</div>'+
 '<div id="one" hidden><p>For a supported Windows form, you can also capture final text in selected empty fields.</p><label class="field" for="target">App window</label><div class="picker"><select id="target"></select>'+smallBtn('refresh','Refresh list','refresh')+'</div>'+
 '<label class="detail"><input type="checkbox" id="textCapture"><div><b>Include text entries</b><p>Click each empty field before typing. Never enter sensitive information.</p></div></label></div>'+
 '<div class="shortcutLine"><kbd>F8</kbd> Finish <kbd>Esc</kbd> Discard</div>'+
 '<div class="buttons actions">'+button('close','Cancel','','plain')+button('start','Start recording','rec')+'</div>');
 const choose=async pc=>{
   desktop.pc=pc;$('#many').hidden=!pc;$('#one').hidden=pc;
   $('#across').setAttribute('aria-pressed',pc);$('#oneForm').setAttribute('aria-pressed',!pc);
   $('#modalError').hidden=true;$('[data-do=start]').disabled=!pc;
   if(!pc)await refresh()
 };
 $('#across').onclick=()=>choose(true);$('#oneForm').onclick=()=>choose(false).catch(issue)
}
async function refresh(){
 const select=$('#target'),start=$('[data-do=start]');start.disabled=true;select.disabled=true;$('#modalError').hidden=true;
 const wins=await rpc('windows');if(select!==$('#target')||desktop.pc)return;
 const list=wins.filter(w=>w.app!=='LocalPilot.WorkLog');
 select.replaceChildren(new Option(list.length?'Select a window':'No supported window open',''));
 for(let w of list){const row=new Option(w.title+' ('+w.app+')',w.id);row.translate=false;select.add(row)};
 select.disabled=!list.length;select.onchange=()=>{start.disabled=!select.value};select.onchange()
}
function recording(){
 desktop.paused=false;phase='record';nav('routine');started=Date.now();
 root.innerHTML='<section class="tracking"><div class="trackRow"><i class="pulseLight"></i><strong id="count">Recording</strong><span id="elapsed">0:00</span></div>'+
 '<div class="trackRow"><span id="recap">Esc to discard</span>'+(desktop.pc?button('pause','Pause','','outline'):'')+
 button('finish','Stop recording · F8','stop','btn danger')+'</div></section>';
 clock=setInterval(()=>{let s=Math.floor((Date.now()-started)/1000);if($('#elapsed'))$('#elapsed').textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0')},350)
}
function recordStatus(s){
 if(phase!=='record'||!$('#count'))return;
 skips=s.skipped;desktop.paused=s.paused;
 $('#count').textContent=(s.paused?'Paused':'Recording')+'   ·   '+s.count+(s.count===1?' step':' steps')+(s.app?'   ·   '+s.app:'');
 $('#recap').textContent=(s.error&&(window.displayUI?.problem(s.error)??s.error))||(s.skipped?s.skipped+' skipped':'Esc to discard');
 const b=$('[data-do=pause]');if(b){b.textContent=s.paused?'Resume':'Pause';b.setAttribute('aria-label',b.textContent)}
 $('.tracking').classList.toggle('paused',s.paused)
}
const keyNames=['Tab','Enter','Down','Up','Left','Right'];
function stepLabel(s){
 return ({click:'Click',double:'Double-click',right:'Right-click',scroll:parseInt(s.value)>0?'Scroll up':'Scroll down',text:'Type text',key:'Press key',drag:'Drag'})[s.kind]||s.kind
}
function stepRows(){
 const stack=$('#pcList');if(!stack)return;
 stack.innerHTML=desktop.steps.map((s,i)=>{
  const inserted=s.kind==='text'||s.kind==='key',entry=['click','double','text','key'].includes(s.kind);
  return '<div class="pcRow '+(inserted?'inserted':'')+'"><span class="ord">'+(i+1)+'</span>'+
  icon(inserted?'text':'click',17)+'<div class="pcDesc"><b>'+esc(stepLabel(s))+'</b> <span>'+esc(s.app)+'</span>'+
  '<p dir="auto" translate="no">'+esc(inserted?s.value:s.label||T('Position '+s.x+', '+s.y))+'</p></div>'+
  '<button class="timeBtn" data-mod="timing" data-i="'+i+'" title="Edit delay">'+(s.delay/1000).toFixed(2)+' s</button>'+
  (entry?'<button class="pcAdd" data-i="'+i+'" data-mod="add" aria-label="Add text or key after step '+(i+1)+'">'+icon('plus',16)+' Input</button>':'')+
  (inserted?'<button class="icon" data-mod="edit" data-i="'+i+'" aria-label="Edit input">'+icon('edit',16)+'</button>':'')+
  '<button class="icon" data-mod="drop" data-i="'+i+'" aria-label="Remove step '+(i+1)+'">'+icon('close',16)+'</button></div>'
 }).join('')||'<div class="empty">No steps to save. Discard and try a new recording.</div>';
 $('#pcTotal').textContent=desktop.steps.length+(desktop.steps.length===1?' step':' steps')+' · '+(n=>n+(n===1?' app':' apps'))(new Set(desktop.steps.map(s=>s.app)).size);
 $('[data-do=pcSave]').disabled=!desktop.steps.length;
}
function editStep(k,i){
 const s=desktop.steps[i];if(!s)return;
 if(k==='drop'){
    let n=1;if(!['key','text'].includes(s.kind))while(['text','key'].includes(desktop.steps[i+n]?.kind))n++;
    desktop.steps.splice(i,n);stepRows();return
 }
 if(k==='timing'){
   modal('Delay before action','<label class="field" for="waitMs">Milliseconds</label><input type="number" id="waitMs" min="0" max="30000" value="'+s.delay+'">'+
   '<div class="buttons actions"><button class="btn" id="timingSave">Apply</button></div>');
   $('#timingSave').onclick=()=>{const n=$('#waitMs').valueAsNumber;if(!Number.isInteger(n)||n<0||n>30000)return issue(Error('Enter 0 to 30,000 milliseconds.'));s.delay=n;close();stepRows()};return
 }
 const edit=k==='edit';
 if(!edit&&desktop.steps.length>=200)return issue(Error('Keep up to 200 steps.'));
 modal(edit?'Edit input':'Add input after step '+(i+1),'<p>Only use an empty field for new text. Leave out passwords, payments and private information.</p>'+
 '<label class="field" for="inputType">Action</label><select id="inputType"><option value="text">Type text</option><option value="key">Press key</option></select>'+
 '<input id="insertText" class="gap" dir="auto" autocomplete="off" spellcheck="false" maxlength="240" placeholder="Text to repeat">'+
 '<select id="insertKey" class="gap">'+keyNames.map(v=>'<option>'+v+'</option>').join('')+'</select>'+
 '<div class="buttons actions">'+button('close','Cancel','','plain')+'<button class="btn" id="inputSave">'+(edit?'Apply':'Add step')+'</button></div>');
 const type=$('#inputType');type.onchange=()=>{$('#insertText').hidden=type.value!=='text';$('#insertKey').hidden=type.value==='text'};
 if(edit){type.value=s.kind;if(s.kind==='key')$('#insertKey').value=s.value;else $('#insertText').value=s.value}
 type.onchange();if(type.value==='text')$('#insertText').focus();
 $('#inputSave').onclick=()=>{
   let kind=type.value,value=$(kind==='key'?'#insertKey':'#insertText').value;
   if(!value.trim())return issue(Error('Enter the text to repeat.'));
   desktop.steps.splice(edit?i:i+1,edit?1:0,{...s,kind,value,delay:edit?s.delay:280});close();stepRows()
 }
}
function pcDetails(r,id=''){
 phase='draft';draftId=id;nav('routine');desktop.steps=r.steps;
 const saved=state.saved.find(x=>x.id===id);
 root.innerHTML='<section class="inner pcReview"><div class="titleBar"><h1>'+(saved?'Edit routine':'Review routine')+'</h1><span id="pcTotal" class="meta"></span></div>'+
 '<p>Check each target. Replay needs the same windows, documents, positions and zoom. Use Input to add text after a click.</p>'+
 '<label class="field" for="name">Routine name</label><input id="name" maxlength="80" autocomplete="off" placeholder="Monthly report" value="'+esc(saved?.name||'')+'">'+
 (!id&&skips?'<div class="bad">'+skips+' interactions skipped. Review before saving.</div>':'')+
 '<div id="pcList" class="sheet"></div>'+warning+'<div class="buttons actions">'+
 (saved?button('remove','Delete routine','','plain destructive',id):'')+
 button('pcLeave',saved?'Cancel':'Discard','','plain')+button('pcSave',saved?'Save changes':'Save routine','check','btn',id)+'</div></section>';
 $('#pcList').onclick=e=>{const b=e.target.closest('[data-mod]');if(b)editStep(b.dataset.mod,+b.dataset.i)};stepRows();
 if(!id)$('#name').focus()
}
async function savePc(id){
 const name=$('#name').value.trim();if(!name)throw Error('Give this routine a name.');
 const edits=desktop.steps.map(({index,kind,value,delay})=>({index,kind,delay,value:kind==='text'||kind==='key'?value:''}));
 await rpc('pcSave',{id,name,edits});desktop.steps=[];end();filter='all';searchText='';home();await sync();library();notify('Routine saved. Choose Run to replay it.')
}
