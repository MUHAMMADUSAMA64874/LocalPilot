// Embedded Pilot workspace. Conversation, local file matches and controls are session-only.
Object.assign(shapes,{
 mic:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6',
 up:'M12 20V4m-7 7 7-7 7 7', plus:'M5 12h14M12 5v14',
 apps:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
 screen:'M4 3h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM12 17v4M7 21h10',
 cloud:'M7 18a5 5 0 0 1-.75-9.94A6.5 6.5 0 0 1 19 9a4.5 4.5 0 0 1-1 9z',
 doc:'M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h6',
 down:'m6 9 6 6 6-6', expand:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
 signal:'M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4'
});
const pilot={info:{},provider:'local',lang:'ur',messages:[],selection:null,plan:null,op:'',generation:0,
   heard:'',instant:true,draft:'',readId:0,expires:0,answer:null,pendingDocument:null};
const PButton=(a,label,glyph='',className='outline',id='')=>'<button type="button" class="'+className+'" data-p="'+a+'" data-key="'+esc(id)+'" aria-label="'+esc(label)+'">'+(glyph&&glyph!=='arrow'?icon(glyph,17):'')+'<span>'+esc(label)+'</span>'+(glyph==='arrow'?icon(glyph,16):'')+'</button>';
// A button that shows a name from the person's own PC, such as a window title.
const POwn=(a,label,glyph,className,id)=>PButton(a,label,glyph,className,id).replace('<button ','<button translate="no" dir="auto" ');
const PLink=(a,label,i,id='')=>PButton(a,label,i,'pLink',id);
const pSelect=(key,label,values,selected)=>'<label class="pSelect">'+esc(label)+'<select id="'+key+'">'+values.map(([v,l])=>'<option value="'+esc(v)+'"'+(v===selected?' selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
function runtimeChoice(){return typeof modelSelection==='function'?modelSelection():{runtime:'builtin'}}
function runtimeLabel(){return ({atomic:'Atomic Chat',ollama:'Ollama',custom:'Local API'})[runtimeChoice().runtime]||'Local'}
function chatScope(){
 const c=runtimeChoice();
 return JSON.stringify([c.runtime,c.url||'',c.model||''])
}
const documentInput=text=>text.length>1200||new TextEncoder().encode(text).length>2190;
const documentLabel=(en,roman,ur)=>window.displayUI?.choose(en,roman,ur)||en;
// Only keep the pending source in this chat. Never serialize it into general
// follow-up context, which is clipped and may be sent to a different model.
function discardDocument(){
 const doc=pilot.pendingDocument;
 if(!doc)return;
 pilot.pendingDocument=null;
 pilot.messages=pilot.messages.filter(m=>m.documentId!==doc.id);
 pilot.draft='';pilot.heard='';
 if($('#ask'))$('#ask').value=''
}
function checkDocumentScope(){
 const doc=pilot.pendingDocument;
 if(doc&&(pilot.provider!=='local'||doc.scope!==chatScope()))discardDocument()
}
function incompleteReply(info,text){
 if(info.documentTask)pilot.pendingDocument=null;
 pushMsg({...info,text,partial:true,label:'Incomplete reply'})
}
function preserveReply(){
 const text=$('#streamedReply .pText')?.textContent||'';
 const info=pilot.stream;pilot.stream=null;
 if(info&&(text.trim()||info.restart)){
    incompleteReply(info,text.trim()?text:documentLabel('Document interrupted.','Document ka kaam ruk gaya.','دستاویز پر کام رک گیا۔'))
 }
}
function pilotEvent(m){
 if(typeof voiceDesk!=='undefined'&&voiceDesk.event(m))return true;
 if(m.event==='micResume'||m.event==='micDecoding'){
   if(pilot.op==='listening'&&$('#pRunning'))$('#pRunning').textContent=T(m.event==='micResume'?'Listening…':'Checking speech…');
   if(m.event==='micResume')return true;
 }
 if(m.event==='documentProgress'){
  if(pilot.op==='streaming'&&$('#pRunning')){
    if(pilot.stream)pilot.stream.restart=true;
    const {part,total,eta,mode}=m.info;
    $('#pRunning').textContent=T((mode==='transform'?'Writing section ':'Reading section ')+part+(total?' / '+total:'')+(eta>0?' · about '+eta+'s left':''));
    $('#pRunning').dataset.sections='true';
  }
  return true
 }
 if(m.event==='modelProgress'){modelProgress(m.info);return true}
 if(m.event==='coreToken'){
   const view=$('#conversation');
   if(pilot.op!=='streaming'||!view||m.info?.generation!==pilot.generation||typeof m.info.text!=='string')return true;
   let draft=$('#streamedReply');
   if(!draft){
     draft=document.createElement('div');draft.className='pTurn pAnswer';draft.id='streamedReply';
     draft.innerHTML='<div class="pWords"><div class="pText" dir="auto" translate="no"></div></div>';
     view.appendChild(draft);view.hidden=false;
     if($('#pRunning')&&!$('#pRunning').dataset.sections)$('#pRunning').textContent=T('Replying…');
   }
   draft.querySelector('.pText').append(document.createTextNode(m.info.text));
   view.scrollTop=view.scrollHeight;return true
 }
 if(m.event==='taskStep'){
   const log=pilot.messages.findLast(x=>x.steps);
   if(pilot.op==='tasking'&&log){log.steps.push(m.info.text);paintThread()}
   return true
 }
 if(m.event==='unfloat'){miniState(false);return true}
 if(m.event==='talkKey'){
   if(dialog.open||busy||phase)return true;
   if(page!=='pilot')go('pilot');
   if(pilot.alongside)voiceDesk.event({event:'micFinish'});
   else if(pilot.op==='streaming'&&typeof voiceDesk!=='undefined')voiceDesk.start();
   else if(pilot.op==='listening')finishMic();else if(!pilot.op)startMic();
   return true
 }
 if(m.event==='micFinish'){if(pilot.op==='listening')finishMic();return true}
 if(m.event==='micAborted'){if(pilot.op)abortPilot();return true}
 if(m.event==='batchStep'){if($('#pRunning'))$('#pRunning').textContent=T('Opened '+m.info+' of '+(pilot.plan?.ids.length||m.info));return true}
 return false
}
function leavePilot(){
 if(typeof voiceDesk!=='undefined')voiceDesk.clear();
 clearFileContext();
 if($('#ask'))pilot.draft=$('#ask').value;
 clearTimeout(pilot.expires);
 pilot.plan=null;pilot.selection=null;stopTalk();
 if(pilot.messages.some(m=>m.files))pilot.messages=pilot.messages.filter(m=>!m.files);
 rpc('pilotClear').catch(()=>{})
}
function miniState(on){
 pilot.info.mini=on;document.body.classList.toggle('mini',!!on);
 let b=$('#mini');b.setAttribute('aria-pressed',String(!!on));
 b.title=on?'Restore full window':'Keep LocalPilot on top';
 b.setAttribute('aria-label',on?'Restore full window':'Floating window');b.innerHTML=icon(on?'expand':'float',19)+'<span>'+(on?'Full window':'Floating window')+'</span>';
}
$('#mini').onclick=async()=>{if(!busy&&!phase&&!pilot.op)try{miniState(await rpc('pilotFloat',{on:!pilot.info.mini}))}catch(e){issue(e)}};
function pilotHome(){
 checkDocumentScope();
 nav('pilot');
 const routine=state.saved[0]?.name;
 const routineLink=routine?['layers','Run a routine','“Run '+routine+'”','routines']:
   ['layers','Browse routines','“Show my routines”','routines'];
 root.innerHTML='<section class="pMain">'+
 '<div id="pWelcome">'+(pilot.info.appearance?.chosen===false?'<div class="langPick" role="group" aria-label="Display language">'+
  [['en','English'],['roman','Roman Urdu'],['ur','اردو']].map(([id,name])=>'<button type="button" class="voiceChip" translate="no" data-p="language" data-key="'+id+'" aria-pressed="'+(id===document.documentElement.dataset.lang)+'">'+name+'</button>').join('')+'</div>':'')+
 '<div class="pIntro"><h1>What would you like to do?</h1>'+
 '<svg class="pFlight" viewBox="0 0 216 64" aria-hidden="true" focusable="false">'+
 '<circle cx="159" cy="34" r="22" fill="var(--voice)" opacity=".82"/>'+
 '<path d="M31 59 76 32 99 46 128 24 163 44 181 34 215 59Z" fill="var(--accent)" opacity=".14"/>'+
 '<path d="M11 59 54 47 73 53 113 37 145 50 172 41 215 59Z" fill="var(--accent)" opacity=".23"/>'+
 '<path d="M62 59 113 47 144 54 185 44 214 59Z" fill="var(--accent)" opacity=".42"/>'+
 '<path d="M3 40C27 5 59 43 46 43S49 6 86 17" fill="none" stroke="var(--accent)" stroke-width="1.6" stroke-dasharray="3 5" stroke-linecap="round"/>'+
 '<path d="m89 16 36-13-14 26-6-9-7 5 1-7Z" fill="var(--accent)"/><path d="m99 18 26-15-20 17-7 5Z" fill="var(--surface)" opacity=".65"/>'+
 '</svg></div></div>'+
 '<div id="conversation" aria-label="Conversation" role="log" aria-live="polite"></div>'+
 '<div id="pTarget"></div><div id="pReview"></div>'+warning+
 '<div class="pCompose"><div id="documentNotice" class="pMeta" role="status" hidden></div><textarea id="ask" dir="auto" rows="2" maxlength="50000" autocomplete="off" spellcheck="false" aria-label="Ask LocalPilot" aria-describedby="pPrivacy" placeholder="Open Downloads, find a file or ask a question…"></textarea>'+
 '<div id="talkLive" hidden role="status" dir="auto" translate="no"></div><div id="pLive" hidden role="status"></div><div class="pBar"><div class="pTools">'+
 '<button data-p="settings" id="pMode" title="Model and microphone settings"></button>'+
 '<button class="pSquare" data-p="connect" title="Choose a window" aria-label="Choose a window">'+icon('screen',19)+'</button>'+
 '<button class="pSquare" data-p="settings" title="Pilot settings" aria-label="Pilot settings">'+icon('tune',18)+'</button></div>'+
 '<div class="pSend"><button id="pAsk" data-p="send"></button><button id="pMic" data-p="mic"></button></div></div></div>'+
 '<div class="pUnder"><span id="pPrivacy"></span><button data-p="new" id="freshChat">'+icon('plus',15)+'New chat</button></div>'+
 '<section id="pStart"><div class="pSection"><h2>Things you can say</h2>'+PLink('apps','All actions','arrow')+'</div>'+
 '<div class="pQuick">'+
 [['apps','Open apps','“Open Chrome and Calculator”','pickapps'],['folder','Organize files','“Organize my Desktop by type”','fileMenu'],['screen','Use a window','Choose one, then say “Click Preview”','connect'],routineLink].map(([glyph,title,copy,key])=>'<button data-p="'+key+'" class="pQuickItem">'+icon(glyph,20)+'<span><b>'+title+'</b><small>'+esc(copy)+'</small></span></button>').join('')+'</div>'+
 (state.saved.length?'<div class="pSection"><h2>Saved routines</h2>'+PLink('routines','View all','arrow')+'</div><div class="sheet">'+state.saved.slice(0,3).map(r=>row(r,true)).join('')+'</div>':'')+
 '<div class="pFoot">'+PLink('demo','Try a voice sample','signal')+PLink('recent','Recent downloads','folder')+'</div></section></section>';
 const input=$('#ask');input.value=pilot.draft;input.oninput=()=>{if(pilot.plan)reviewPlan(null);pilot.heard='';pilot.draft=input.value;updateControls();if($('#warning'))$('#warning').hidden=true};
 paintThread();paintPlan();paintSelection();updateControls();
}
function updateControls(){
 if(!$('#ask'))return;
 const notice=$('#documentNotice');
 notice.hidden=!pilot.pendingDocument||!!pilot.op;
 if(!notice.hidden){
    notice.innerHTML='<span>'+esc(documentLabel('Your next message applies to the whole document.','Agli hidayat poori document ke liye hai.','اگلی ہدایت پوری دستاویز کے لیے ہے۔'))+'</span>'+
      PLink('discardDocument',documentLabel('Discard document','Document hata dein','دستاویز ہٹائیں'),'close')
 }else notice.replaceChildren();
 const info=pilot.info,cloud=pilot.provider==='gemini',listening=pilot.op==='listening'||pilot.continuous||pilot.alongside;
 $('#pMode').innerHTML=icon(cloud?'cloud':'laptop',17)+'<span>'+(cloud?'Gemini':T(runtimeLabel()))+'</span>'+icon('down',13);
 $('#pMode').setAttribute('aria-label',cloud?'Gemini mode':runtimeLabel()+' mode');
 $('#pMode').disabled=!!pilot.op;
 const spokenIn={auto:'Speech in any language',ur:'Speech in Urdu',en:'Speech in English',hi:'Speech in Hindi'}[pilot.lang];
 $('#pPrivacy').innerHTML=(cloud?['Only the prompt you send goes to Google.']:[info.shortcut?(info.talkLabel||'Ctrl + Alt + Space')+' to talk':'Press Enter to send',spokenIn]).map(x=>'<span>'+esc(x)+'</span>').join('');
 $('#pPrivacy').title=cloud?'Gemini receives only confirmed questions.':runtimeChoice().runtime==='builtin'?'Local speech and Qwen on this PC':'The selected local runtime receives recent messages from this chat.';
 const mic=$('#pMic'),send=$('#pAsk'),btn=(b,text,svg)=>{b.title=text;b.setAttribute('aria-label',text);b.innerHTML=icon(svg,19)};
 btn(mic,listening?'Finish speaking':'Speak',listening?'check':'mic');mic.innerHTML+='<span>'+(listening?'Done':'Speak')+'</span>';
 if(pilot.continuous){btn(mic,'Stop listening','stop');mic.innerHTML+='<span>Mic off</span>'}
 mic.classList.toggle('active',!!listening);mic.disabled=!!pilot.op&&!listening&&pilot.op!=='streaming';
 $('#pLive').hidden=!pilot.op;
 $('#ask').hidden=listening;$('#ask').readOnly=!!pilot.op;
 btn(send,pilot.op?'Stop task':cloud?'Send to Gemini':'Send',pilot.op?'stop':'up');
 send.classList.toggle('cancel',!!pilot.op);send.disabled=!pilot.op&&!$('#ask').value.trim();
 send.dataset.p=pilot.op?'stop':'send';
 $('#pStart').hidden=!!(pilot.messages.length||pilot.op||pilot.plan||pilot.selection);
 $('#pWelcome').hidden=!!(pilot.messages.length||pilot.plan);
 $('#freshChat').hidden=!pilot.messages.length&&!pilot.plan&&!pilot.selection&&!$('#ask').value;
 $('#pTarget').inert=$('#pReview').inert=$('#conversation').inert=!!pilot.op;
 document.querySelectorAll('#pTarget button,.pTools button,#freshChat').forEach(b=>b.disabled=!!pilot.op);
}
function pError(e){
 const text=e.message||String(e);
 if($('#warning')){$('#warning').textContent=window.displayUI?.problem(text)??text;$('#warning').hidden=false}else issue(e)
}
function paintThread(){
 const view=$('#conversation');if(!view)return;
 view.hidden=!pilot.messages.length;
 view.innerHTML=pilot.messages.map((m,i)=>{
   const actions=[];fileLinks(m,i,actions);
   if(m.me&&(!pilot.pendingDocument||m.documentId!==pilot.pendingDocument.id))actions.push(PLink('edit','Edit','edit',i));
   if(m.speak&&voiceInfo.ready)actions.push(PLink('hear',pilot.reading===i?'Stop audio':'Listen',pilot.reading===i?'stop':'speaker',i));
   if(m.partial)actions.push(PLink('continue',m.restart?documentLabel('Restart document','Document dobara shuru karein','دستاویز دوبارہ شروع کریں'):'Continue','play',i));
   if(m.reply)actions.push(PLink('draft','Save draft','doc',i));
   if(m.calc)actions.push(PLink('desktopCalc','Preview in Calculator','open',i));
   if(m.files)actions.push(PLink('refreshFiles','Refresh','refresh',i));
   if(m.appMenu)actions.push(PLink('apps','All actions','apps'));
   // Replies from a model and the person's words are never translated. The app's own answers are.
   const own=!m.me&&!m.reply&&!m.partial,label=m.label||(m.cloud?'Gemini':'');
   return '<div class="pTurn '+(m.me?'pMe':'pAnswer')+'"><div class="pWords">'+(label?'<div class="pBy">'+icon(m.cloud?'cloud':'pilot',16)+esc(label)+'</div>':'')+
   '<div class="pText" dir="auto" translate="no">'+esc(own?T(m.text):m.text)+'</div>'+
   (m.steps?.length?'<ol class="pSteps" translate="no">'+m.steps.map(x=>'<li dir="auto">'+esc(T(x))+'</li>').join('')+'</ol>':'')+
   (m.files?.items.length?'<div class="pFiles">'+m.files.items.map(f=>'<button class="pFile" data-p="reveal" data-key="'+esc(f.id)+'">'+icon('doc')+'<span translate="no"><b dir="auto">'+esc(f.name)+'</b><small class="facts" dir="ltr"><span>'+esc(f.modified)+'</span><span>'+(f.bytes<1024?f.bytes+' B':Math.ceil(f.bytes/1024).toLocaleString('en')+' KB')+'</span></small></span>'+icon('folder')+'</button>').join('')+'</div>':'')+
   (actions.length?'<div class="pMeta">'+actions.join('')+'</div>':'')+'</div></div>'
 }).join('');
 view.scrollTop=view.scrollHeight;
 updateControls()
}
function pushMsg(message){pilot.messages.push(message);if(pilot.messages.length>18)pilot.messages.shift();paintThread()}
function stopTalk(){
 pilot.readId++;pilot.reading=null;
 if(bridge)rpc('voiceStop').catch(()=>{});
}
async function readTurn(i,automatic=false){
 const word=pilot.messages[i]?.speak;
 if(!word||!voiceInfo.ready||automatic&&!voiceInfo.enabled)return;
 const again=pilot.reading===i;stopTalk();paintThread();if(again)return;
 const token=pilot.readId;pilot.reading=i;paintThread();
 try{await rpc('voiceDemo',{text:word})}catch(e){if(token===pilot.readId&&!automatic)pError(e)}
 finally{if(token===pilot.readId){pilot.reading=null;paintThread()}}
}
function sayable(text){return String(text||'').trim()}
function answer(text,fields={},spoken=false){
 pushMsg({text,...fields});
 if(spoken&&fields.speak)readTurn(pilot.messages.length-1,true)
}
function paintSelection(){
 const box=$('#pTarget');if(!box)return;
 const s=pilot.selection;box.hidden=!s;
 box.innerHTML=s?'<div class="pLine">'+POwn('controls',s.name,'screen','pLink','')+PLink('disconnect','Disconnect','close')+'</div>':'';
}
function paintPlan(){
 const item=pilot.plan,box=$('#pReview');if(!box)return;
 box.hidden=!item;
 if(!item){box.innerHTML='';updateControls();return}
 if(item.kind==='filePlan')return paintFilePlan(box,item);
 box.innerHTML='<div class="pReviewTitle">'+icon('check')+'Review action</div><h3 dir="auto" translate="no">'+esc(T(item.title))+'</h3><p dir="auto" translate="no">'+esc(T(item.caption))+'</p>'+
 '<div class="pPlanBar">'+(item.kind==='control'?PLink('mark','Show me','click'):'')+PButton('discardPlan','Cancel','','plain')+PButton('confirm',item.action||'Run','check','btn')+'</div>';
 updateControls()
}
function reviewPlan(item){
 clearTimeout(pilot.expires);pilot.plan=item;
 if(item){item.until=Date.now()+120000;pilot.expires=setTimeout(()=>{if(pilot.plan===item&&!pilot.op){reviewPlan(null);notify('Action expired. Ask again.')}},120100)}
 if(typeof voiceDesk!=='undefined')voiceDesk.bind(item);
 paintPlan()
}
function settingsDialog(){
 const info=pilot.info;
 modal('Pilot settings','<div class="pPrefs">'+
 (window.displayUI?.settings()||'')+
 pSelect('provider','Answer questions using',[['local',runtimeChoice().runtime==='builtin'?'Local · Qwen 3.5 on this PC':runtimeLabel()+' · '+runtimeChoice().model],['gemini','Google AI Studio · Gemini']],pilot.provider)+
 '<div id="geminiSetup"><p>Google receives only the current text when you press Send to Gemini. Audio, window details and past messages stay on this PC. API usage may cost money.</p>'+
 '<label class="pSelect">Google AI Studio API key<input type="password" autocomplete="off" spellcheck="false" id="apiKey" maxlength="256" placeholder="'+(info.online?'Key saved · leave blank to keep':'Enter a key from AI Studio')+'"></label>'+
 '<p>Encrypted for this Windows account. '+(info.online?PLink('forgetKey','Remove saved key','close'):'')+'</p></div>'+
 '<p id="localSetup">Choose a local runtime in Models. Your local selection is remembered on this PC.</p>'+
 pSelect('micLanguage','Spoken language',[['auto','Detect automatically'],['ur','Urdu'],['hi','Hindi'],['en','English']],pilot.lang)+
 '<p>'+(!info.voice?'Whisper is unavailable.':!info.device?'No microphone found.':'Common requests are understood at once. Whisper checks the rest.')+'</p>'+
 pSelect('previewLanguage','Live captions',[['both','Urdu + Hindi'],['ur','Urdu'],['hi','Hindi'],['off','Off']],pilot.partial||'both')+
 '<div class="voiceExtras">'+PButton('voiceSession','Voice recordings','signal')+PButton('conversation',pilot.continuous?'Stop conversation':'Start conversation','mic')+'</div>'+
 '<p>Push-to-talk is the default. Conversation keeps the microphone on until you stop it. Requires Windows echo cancellation.</p>'+
 '<label class="detail"><input id="instant" type="checkbox" '+(pilot.instant?'checked':'')+'><div><b>Open local apps and folders immediately</b><p>Turn this off to review each voice transcript before sending. Web searches, file changes and window controls always need approval.</p></div></label>'+
 (info.older===false?'':'<p>Bring routines, activity and preferences from v0.7. Existing data is kept. Restart to use copied items.</p>'+PButton('copyProfile','Copy from v0.7','layers'))+
 '<div class="buttons actions">'+PButton('settingsSave','Apply settings','','btn')+'</div></div>');
 const show=()=>{$('#geminiSetup').hidden=$('#provider').value!=='gemini';$('#localSetup').hidden=!$('#geminiSetup').hidden};
 $('#provider').onchange=show;show()
}
function actionMenu(){
 modal('Available actions','<p>Try “Open Paint” or “Open Downloads and Calculator”. You can also select an item here.</p><div class="pChoices">'+Object.entries(launchNames).map(([id,l])=>PButton('launch',l,routeFolders.includes(id)?'folder':'apps','pickTool',id)).join('')+'</div>'+
 '<h3>Find a local file</h3><div class="pFind">'+pSelect('pDirectory','Folder',routeFolders.map(k=>[k,launchNames[k]]),'downloads')+'<label class="pSelect">Name or extension<input id="pPattern" maxlength="100" placeholder="Optional, e.g. .pdf"></label>'+PButton('find','Find','search','btn')+'</div><p>Shows up to 12 recent matches.</p>'+
 '<div class="pShortcuts">'+PLink('connect','Choose a window','screen')+PLink('record','Record routine','rec')+PLink('tools','Calculator and notes','terminal')+PLink('routines','Saved routines','layers')+'</div>')
}
function showControls(){
 const s=pilot.selection;if(!s)return;
 modal('Use a window','<h3 dir="auto" translate="no">'+esc(s.name)+'</h3><p>Choose a control or ask by name. Controls expire after two minutes.</p>'+
 '<div class="pActions">'+s.controls.map((c,i)=>'<div class="pLine">'+POwn('choose',T({click:'Click',fill:'Fill',select:'Select',scrollUp:'Scroll up',scrollDown:'Scroll down'}[c.kind]||'Use')+': '+c.label,'click','pLink',i)+PLink('mark','Show me','open',c.id)+'</div>').join('')+'</div>'+
 (s.controls.length?'':'<p>No supported controls are visible. Check the window and refresh.</p>')+
 '<div class="pShortcuts">'+PLink('connect','Change window','screen')+PLink('refreshWindow','Refresh','refresh')+PButton('talkHere','Use voice','mic','btn')+'</div>')
}
// All actions are derived from direct user input or an explicit button selection.
function setDraft(text,focus=true){
 pilot.heard='';pilot.draft=text;const el=$('#ask');if(!el)return;
 el.value=text;updateControls();if(focus)el.focus()
}
const wave='<i class="pWave" aria-hidden="true">'+'<b></b>'.repeat(9)+'</i>';
function beginPilot(op,label){
 stopTalk();pilot.op=op;const id=++pilot.generation;
 $('header').inert=true;$('#warning').hidden=true;
 $('#pLive').innerHTML=(op==='listening'?wave:'<i class="spin"></i>')+'<span id="pRunning" dir="auto" translate="no">'+esc(T(label))+'</span>';
 updateControls();return id
}
function endPilot(id){
 if(id!==pilot.generation)return;
 if(pilot.op==='streaming'){if(pilot.stream)preserveReply();$('#streamedReply')?.remove();pilot.stream=null;}
 pilot.op='';$('header').inert=false;updateControls();
 if(pilot.plan&&pilot.plan.until<Date.now())reviewPlan(null)
}
function abortPilot(){
 if(typeof voiceDesk!=='undefined')voiceDesk.clear();
 clearFileContext();stopTalk();
 if(pilot.op==='filing'){rpc('cancel').catch(issue);notify('Stopping…');return}const active=pilot.op;
 if(active){endPilot(pilot.generation);++pilot.generation;rpc('cancel').catch(()=>{})}
 reviewPlan(null);paintThread();notify(active==='listening'?'Recording discarded.':'Stopped.')
}
async function workWith(label,work,op='working'){
 if(pilot.op)return;
 const id=beginPilot(op,label);
 // The model may still be loading. Say so while no words have arrived.
 const late=op==='streaming'&&setTimeout(()=>{if(id===pilot.generation&&!$('#streamedReply')&&$('#pRunning'))$('#pRunning').textContent=T('Still working. The first answer after a start takes longest…')},12000);
 try{const v=await work();if(id!==pilot.generation)return;if(op==='streaming')pilot.stream=null;return {result:v}}
 catch(e){if(id===pilot.generation)pError(e)}
 finally{clearTimeout(late);endPilot(id)}
}
async function startMic(){
 if(pilot.alongside)return voiceDesk.event({event:'micFinish'});
 if(pilot.continuous)return voiceDesk.stop();
 if(pilot.op==='streaming')return voiceDesk.start();
 if(pilot.op||dialog.open||page!=='pilot')return;
 if(!pilot.info.device||!pilot.info.voice){pError(Error(!pilot.info.device?'No microphone detected. Connect one or type a task.':'Speech input is unavailable. Check the Whisper files.'));return}
 const id=beginPilot('starting','Starting microphone…');
 try{
   await rpc('pilotMic',{language:pilot.lang,partial:pilot.partial||'both'});if(id!==pilot.generation)return;
   pilot.op='listening';$('#pLive').innerHTML=wave+'<span id="pRunning" dir="auto" translate="no">'+esc(T('Listening… Pause to finish.'))+'</span>';
   updateControls()
 }catch(e){if(id===pilot.generation){endPilot(id);pError(e)}}
}
async function finishMic(){
 if(pilot.op!=='listening')return;
 endPilot(pilot.generation);
 const outcome=await workWith('Transcribing on this PC…',()=>rpc('pilotFinish',{language:pilot.lang}),'transcribing');
 if(!outcome)return;
 await acceptSpeech(outcome.result)
}
async function acceptSpeech(text,demo=false){
 if(!text?.trim())return pError(Error('No speech recognized. Try a shorter command or choose a spoken language.'));
 if(pilot.lang!=='hi')text=urduScript(text);
 setDraft(text);
 if(!demo&&(pilot.provider==='gemini'||!pilot.instant)){
  reviewPlan(null);pilot.heard=text;notify(pilot.provider==='gemini'?'Review the transcript before sending it to Google.':'Review the transcript, then press Send.');return
 }
 await sendPilot(true,demo)
}
async function demoPilot(){
 if(pilot.op)return;
 reviewPlan(null);setDraft('',false);
 const o=await workWith('Whisper is transcribing a recorded Urdu example…',()=>rpc('pilotDemo'),'transcribing');
 if(o)await acceptSpeech(o.result,true)
}
async function chooseWindow(){
 if(dialog.open)close();reviewPlan(null);
 pilot.selection=null;paintSelection();
 const data=await workWith('Finding supported windows…',()=>rpc('pilotWindows'));
 if(!data)return;
 const rows=data.result;
 modal('Choose a window','<p>Only the selected app’s supported controls are read. No screen video or field values are sent to a model.</p><div class="pActions">'+
 (rows.length?rows.map(x=>POwn('inspect',x.name,'screen','pickTool',x.id)).join(''):'<p>No supported controls found. For a routine across apps, choose Record routine.</p>')+
 '</div><div class="pShortcuts">'+PLink('connect','Refresh','refresh')+'</div>')
}
async function inspectWindow(id){
 if(dialog.open)close();reviewPlan(null);pilot.selection=null;paintSelection();
 const data=await workWith('Checking available controls…',()=>rpc('pilotInspect',{id}));
 if(!data)return;
 pilot.selection={...data.result,id};paintSelection();updateControls();showControls()
}
function planControl(control,value){
 if(!control||!pilot.selection)throw Error('Choose a window again.');
 if(dialog.open)close();
 if(control.kind==='fill'&&!value){
   modal('Fill '+control.label,'<p>Use a blank field. Do not enter private information.</p><label class="pSelect">Text to enter<input id="fillText" maxlength="160" dir="auto" autocomplete="off"></label><div class="buttons actions">'+PButton('fill','Review text','check','btn',control.id)+'</div>');
   $('#fillText').focus();return
 }
 const act={fill:'Fill',click:'Click',scrollUp:'Scroll up',scrollDown:'Scroll down',select:'Select'}[control.kind];
 reviewPlan({kind:'control',id:control.id,value:value||'',title:T(act)+': '+control.label,caption:pilot.selection.name+(value?'\n'+value+'\nOnly an empty field can be filled.':'')})
}
async function findLocal(folder,pattern){
 pilot.messages=pilot.messages.filter(m=>!m.files);paintThread();
 const q=await workWith('Looking for local files…',()=>rpc('pilotFiles',{id:folder,value:pattern}));
 if(q){
  const f=q.result;
  if(f.spoken){const hits=window.LocalPilotPhonetic.named(pattern,f.items);f.items=hits.slice(0,12);f.total=hits.length}
  const n=f.items.length;
  const text=f.total?(n<f.total?'Showing '+n+' of '+f.total+' files in '+f.folder+'.':'Found '+n+(n===1?' file':' files')+' in '+f.folder+'.')+' Select one to show it in its folder.':'No matching files in '+f.folder+'.';
  answer(text+(f.limited?' Checked the first 5,000 files.':''),{files:f,folder,pattern,speak:f.total?'فائلوں کی فہرست تیار ہے۔':'کوئی فائل نہیں ملی۔'},pilot.spoken)
 }
}
const speechDone='آپ کا کام مکمل ہو گیا ہے۔';
async function confirmPilot(fromVoice=false,token=""){
 const plan=pilot.plan;
 if(!plan||Date.now()>plan.until){reviewPlan(null);throw Error('No current action. Ask again.')}
 if(fromVoice&&plan.kind!=='open'&&plan.kind!=='batch'){
   notify('Use the confirmation button to approve this action.');return
 }
 if(plan.kind==='filePlan')return applyFiles(plan);
 if(plan.kind==='routine'){
   reviewPlan(null);await act('play',plan.entry.id);return
 }
 if(plan.kind==='task'||plan.kind==='taskStep')return runTask(plan);
 if(plan.kind==='app'){
   reviewPlan(null);
   const o=await workWith('Working on this PC…',()=>rpc('pilotApp',{approved:true,value:plan.value}));
   if(o)answer('Opening '+o.result.name+' on this PC.',{speak:speechDone},pilot.spoken);return
 }
 const op=({batch:'pilotBatch',control:'pilotDo',draft:'pilotDraft'})[plan.kind]||'pilotOpen';
 const data={approved:true,token,id:plan.ids?plan.ids.join(','):plan.id,value:plan.value||''};
 const o=await workWith(plan.kind==='batch'?'Opening apps in order…':'Working on this PC…',()=>rpc(op,data));
 reviewPlan(null);
 if(plan.kind==='control'){pilot.selection=null;paintSelection()}
 if(!o)return;
 let text='Opening '+plan.title+' on this PC.';
 if(plan.kind==='batch')text='Opened '+o.result.completed+' of '+plan.ids.length;
 if(plan.kind==='control')text='Requested: '+plan.title+'. Check the window before you continue.';
 if(plan.kind==='draft')text='Draft saved as a new text file.\n'+o.result;
 if(plan.kind==='web')text='Opened the search in your browser.';
 if(plan.kind==='reveal')text='Asked Explorer to show the file.';
 answer(text,{speak:speechDone},pilot.spoken);
 try{await sync()}catch{notify('Open History again to refresh the result.')}
}
// The small window stays beside the app in use. It shows each step and asks when one needs approval.
async function runTask(plan){
 const step=plan.kind==='taskStep'?plan:null;
 reviewPlan(null);
 try{
   if(!pilot.info.mini)miniState(await rpc('pilotFloat',{on:true}));
   if(!step)pushMsg({text:plan.task,label:'Task',steps:[]});
   const o=await workWith('Working in your apps. Press Esc to stop.',()=>rpc('pilotTask',{approved:true,value:plan.task,history:plan.history||[],step:step?.step||null}),'tasking');
   if(!o)return;
   const r=o.result;
   if(r.state==='confirm')return reviewPlan({kind:'taskStep',task:plan.task,step:r.approved,history:r.history,title:'Allow this step?',caption:r.text+'\n'+r.window,action:'Allow'});
   if(r.state==='ask'){pilot.asked={task:plan.task,history:r.history};return answer(r.text,{label:'Question'})}
   answer(r.state==='done'?r.text:'I could not finish this task. Last step: '+r.text,r.state==='done'?{speak:speechDone}:{},pilot.spoken)
 }finally{sync().catch(()=>{})}
}
async function routePilot(r,spoken=false,demo=false){
 pilot.spoken=spoken&&!demo;
 if(r.kind==='confirm')return confirmPilot(spoken);
 if(r.kind==='sampleApply'&&pilot.plan?.source==='demo')return applyFiles(pilot.plan);
 if(r.kind==='organize')return fileTask(r,spoken);
 clearFileContext();
 reviewPlan(null);
 switch(r.kind){
 case 'noAction':{
   const msg=window.displayUI?.choose('No action taken.','Koi kaam nahi kiya.','کوئی کام نہیں کیا۔')||'No action taken.';
   answer(msg,{speak:msg},spoken);break}
 case 'question':{
   const msg=r.message||(window.displayUI?.choose('Which one?','Kaunsa?','کون سا؟')||'Which one?')+' '+(r.choices||[]).map(c=>c.name).join(' / ');
   answer(msg,{speak:msg},spoken);break}
 case 'fileReview':reviewPlan({kind:'reveal',id:'reveal',value:r.item.id,title:'Show in File Explorer',caption:r.item.name,action:'Show file'});break;
 case 'stop':abortPilot();break;
 case 'record':home();await act('pick');break;
 case 'library':filter='all';searchText='';home();break;
 case 'history':history();break;
 case 'command':command(r.value);await act('analyze');break;
 case 'routine':reviewPlan({...r,title:'Run '+r.entry.name,caption:appLabel(r.entry.app)+' · '+r.entry.count+(r.entry.count===1?' step':' steps')+'\nPress Esc to stop.'});break;
 case 'window':await chooseWindow();break;
 case 'control':planControl(r.control,r.value);break;
 case 'files':await findLocal(r.id,r.value);break;
 case 'time':case 'date':{
   const date=new Date(),isTime=r.kind==='time';
   const text=window.displayUI?.when(date,isTime?{hour:'numeric',minute:'2-digit'}:{weekday:'long',day:'numeric',month:'long',year:'numeric'})??date.toLocaleString();
   let h=date.getHours()%12||12,min=date.getMinutes();
   answer(text,{speak:isTime?'اس وقت '+unitsUrdu[h]+' بج کر '+unitsUrdu[min]+' منٹ ہوئے ہیں۔':'آج '+date.getDate()+'/'+(date.getMonth()+1)+'/'+date.getFullYear()+' ہے۔'},spoken);break}
 case 'math':answer(r.sentence||(r.unit?r.result+' '+r.unit:r.result),{speak:answerUrdu(r.result,r.unitUrdu),calc:r.shownOnly?'':r.expr},spoken);break;
 case 'reminder':{
   const text=r.draft||'Main reminder set nahi kar sakta. Main aap ke liye us ka matn likh sakta hoon.';
   answer(text,{speak:text,reply:!!r.draft},spoken);break}
 case 'web':reviewPlan({...r,title:'Search '+(r.id==='youtube'?'YouTube':'Google'),caption:'Your browser will send this search to the website.\n'+r.value,action:'Search online'});break;
 case 'open':{
   const external=['edge','chrome'].includes(r.id);
   reviewPlan({...r,title:launchNames[r.id],caption:demo?'Voice example recognized locally. Review it before opening the app.':external?'Start the browser with a blank tab.':'Open on this PC.',action:'Open'});
   if(!demo&&!r.review&&!external&&pilot.instant&&(!spoken||document.hasFocus()))await confirmPilot();
   break}
 case 'batch':reviewPlan({...r,title:'Open in order',caption:r.ids.map((i,n)=>(n+1)+'. '+launchNames[i]).join('\n'),action:'Open all'});break;
 case 'error':answer(r.message,{appMenu:true,speak:'یہ کام واضح نہیں ہے۔ براہ کرم دوبارہ کوشش کریں۔'},spoken);break;
 case 'quick':{
   const o=await workWith('Working on this PC…',()=>rpc('pilotQuick',{id:r.id,value:r.value}).catch(e=>({problem:e.message})));
   if(!o)break;
   // Without a direct switch on this PC, the same thing is done in Settings.
   if(o.result.problem&&['wifi','bluetooth','brightness'].includes(r.id))return routePilot({kind:'task',value:r.text},spoken);
   if(o.result.problem)throw Error(o.result.problem);
   answer(o.result.text,{speak:speechDone},spoken);break}
 case 'task':{
   // A reply to the question that stopped the last task.
   if(r.asked)return runTask({kind:'task',...r.asked,task:r.asked.task+' ('+r.value+')'});
   const name=appName(r.value);
   if(name){
     const found=await rpc('pilotApp',{value:name}).catch(()=>null);
     if(found){
       reviewPlan({kind:'app',value:name,title:found.name,caption:'Open on this PC.',action:'Open'});
       if(pilot.instant&&!spoken)await confirmPilot();
       break
     }
   }
   const o=await workWith('Reading your request…',()=>rpc('pilotPlan',{value:r.value}));
   if(!o)break;
   if(!o.result.task){await routePilot({kind:'chat',value:r.value},spoken);break}
   reviewPlan({kind:'task',task:o.result.task,title:o.result.task,caption:'LocalPilot will use your apps for this. It asks before it sends, buys or deletes. Press Esc to stop.',action:'Start'});
   break}
 case 'chat':{
   const remote=pilot.provider==='gemini';
   if(remote&&!pilot.info.online){setDraft(r.value,false);settingsDialog();break}
   const scope=chatScope();
   const restart=!!r.documentTask||documentInput(r.value);
   const context=remote||restart?'':Array.from(pilot.messages.slice(0,r.continuing?undefined:-1).filter(m=>(m.me||m.reply)&&!m.cloud&&!m.documentId&&m.scope===scope).slice(-8).map(m=>(m.me?'User: ':'Answer: ')+m.text).join('\n')).slice(-2300).join('');
   const info={scope,request:r.request||r.value,restart,documentTask:!!r.documentTask};
   if(!remote)pilot.stream=info;
   const connection=remote?{}:runtimeChoice();
   const data=await workWith(remote?'Waiting for Gemini…':'Thinking with '+(connection.runtime==='builtin'?'Qwen':runtimeLabel())+'…',async()=>{
     try{return await rpc('pilotChat',{...connection,generation:pilot.generation,value:r.value,...(r.documentTask?{documentTask:true}:{}),context,provider:pilot.provider,send:remote,spoken:spoken&&!remote})}
     catch(e){if(!remote&&connection.runtime!=='builtin'&&/offline|unavailable|connection closed/i.test(e.message))modelReset(connection.runtime);throw e}
   },remote?'working':'streaming');
   if(data){
     if(!remote&&data.result?.needsTask){
       if(scope!==chatScope()||pilot.provider!=='local')break;
       // A repeated clarification must not become a second heading in the source.
       const source=r.documentTask?r.value.slice(r.value.indexOf('\n\n')+2):r.value;
       const id=r.documentId||Symbol();
       pilot.pendingDocument={source,scope,id};
       pushMsg({text:data.result.text,documentId:id});break
     }
     if(r.documentTask)pilot.pendingDocument=null;
     if(data.result?.incomplete){incompleteReply(info,data.result.text);break}
     const text=data.result;answer(text,{reply:true,scope,cloud:remote,speak:sayable(text)},false)}
   break}
 }
}
async function sendPilot(spoken=false,demo=false){
 if(pilot.op||!$('#ask'))return;
 if(pilot.pendingDocument&&(pilot.provider!=='local'||pilot.pendingDocument.scope!==chatScope())){
   discardDocument();paintThread();return
 }
 const text=$('#ask').value.trim();if(!text)return;
 stopTalk();$('#warning').hidden=true;
 const remote=!demo&&pilot.provider==='gemini';
 spoken=spoken||(!remote&&!!pilot.heard&&text===pilot.heard.trim());
 const doc=pilot.pendingDocument;
 let r;
 if(doc){
   if(demo)return;
   if(/[\r\n]/.test(text)||new TextEncoder().encode(text).length>540){
     pError(Error(documentLabel('Enter a short instruction on one line, or discard the document.','Ek line mein chhoti hidayat dein ya document hata dein.','ایک سطر میں مختصر ہدایت دیں یا دستاویز ہٹائیں۔')));return
   }
   r={kind:'chat',value:text+'\n\n'+doc.source,documentTask:true,documentId:doc.id}
 }else{
   const long=documentInput(text);
   r=pilot.asked&&!remote&&!demo?{kind:'task',value:text,asked:pilot.asked}:remote||long?{kind:'chat',value:text}:!demo&&quickRoute(text)||localFilesIntent(text)||pilotRoute(text,state,pilot.selection);
   if(spoken&&!remote&&!demo&&!long&&!r.asked&&r.kind!=='quick'&&typeof voiceDesk!=='undefined')r=voiceDesk.resolve(text,r);
   if(!remote&&!demo&&!long)r=taskRoute(text,r);
   if(!remote&&r.kind==='chat'&&long)r.documentId=Symbol();
   pilot.asked=null
 }
 setDraft('',false);pushMsg({me:true,text,cloud:remote,scope:r.kind==='chat'&&!remote?chatScope():null,documentId:r.documentId});
 try{await routePilot(r,spoken,demo)}catch(e){pError(e)}
}
async function pilotAct(a,k){
 if(a==='stop'&&pilot.op==='streaming'&&(pilot.continuous||pilot.alongside)){await rpc('chatStop');return}
 if(a==='stop'){abortPilot();return}
 if(a==='mic'&&pilot.op==='listening'){await finishMic();return}
 if(a==='mic'&&(pilot.op==='streaming'||pilot.continuous||pilot.alongside))return startMic();
 if(pilot.op||busy||phase||page!=='pilot')return;
 if($('#warning'))$('#warning').hidden=true;
 if(a.startsWith('file')||a==='undoFiles')return fileAct(a,k);
 const row=pilot.messages[Number(k)];
 switch(a){
 case 'mic':await startMic();break;
 case 'send':await sendPilot();break;
 case 'discardDocument':discardDocument();paintThread();break;
 case 'continue':{
   if(pilot.pendingDocument)throw Error(documentLabel('Finish or discard this document first.','Pehle document mukammal karein ya hata dein.','پہلے دستاویز مکمل کریں یا ہٹائیں۔'));
   if(!row?.partial||pilot.provider!=='local'||row.scope!==chatScope())throw Error('Choose the original local provider to continue this reply.');
   if(row.restart){
     await routePilot({kind:'chat',value:row.request,documentTask:row.documentTask});
     break
   }
   const intro=Array.from(row.request).slice(0,240).join('');
   const tail=Array.from(row.text).slice(-450).join('');
   await routePilot({kind:'chat',continuing:true,request:row.request,value:'Continue this interrupted answer without repeating the previous text. Use the same language.\nOriginal request: '+intro+'\nPrevious ending: '+tail});
   break}
 case 'settings':settingsDialog();break;
 case 'language':{
   // Shown until a language is chosen once. The same choice stays available in Settings.
   const choice={language:k,theme:document.documentElement.dataset.theme};
   await rpc('voiceAppearance',choice);
   pilot.info.appearance={...choice,chosen:true};window.displayUI.set(choice);pilotHome();break}
 case 'voiceSession':await voiceDesk.session();break;
 case 'conversation':{
   pilot.lang=$('#micLanguage').value;pilot.partial=$('#previewLanguage').value;
   if(pilot.provider==='gemini'||$('#provider').value==='gemini')throw Error('Choose Local for conversation mode.');
   close();await voiceDesk.start(true);break}
 case 'copyProfile':{
   const result=await rpc('pilotImport');close();notify(result.count?'Copied '+result.count+' items. Restart LocalPilot to load them.':'No new v0.7 data to copy.');break}
 case 'settingsSave':{
   const next=$('#provider').value;let key=$('#apiKey').value.trim();$('#apiKey').value='';
   if(next==='gemini'&&pilot.continuous)await voiceDesk.stop();
   if(next==='gemini'&&key)pilot.info.online=await rpc('pilotKey',{value:key});
   if(next==='gemini'&&!pilot.info.online)throw Error('Add your own Google AI Studio key or choose Local.');
   const redraw=await window.displayUI?.apply();if(redraw&&pilot.info.appearance)pilot.info.appearance.chosen=true;
   pilot.partial=$('#previewLanguage').value;
   clearFileContext();pilot.provider=next;pilot.lang=$('#micLanguage').value;pilot.instant=$('#instant').checked;
   close();checkDocumentScope();reviewPlan(null);if(redraw)pilotHome();else paintThread();setDraft(pilot.draft);break}
 case 'forgetKey':pilot.info.online=await rpc('pilotKey',{value:''});pilot.provider='local';close();updateControls();notify('Key removed. Local mode is on.');break;
 case 'connect':await chooseWindow();break;
 case 'inspect':await inspectWindow(k);break;
 case 'controls':showControls();break;
 case 'refreshWindow':if(pilot.selection)await inspectWindow(pilot.selection.id);break;
 case 'choose':planControl(pilot.selection.controls[+k]);break;
 case 'fill':{const t=$('#fillText').value;if(!t.trim())throw Error('Enter a value first.');planControl(pilot.selection.controls.find(c=>c.id===k),t);break}
 case 'mark':await rpc('pilotMark',{id:k||pilot.plan?.id});break;
 case 'disconnect':reviewPlan(null);pilot.selection=null;paintSelection();await rpc('pilotClear');updateControls();break;
 case 'talkHere':close();await startMic();break;
 case 'new':pilot.asked=null;discardDocument();clearFileContext();stopTalk();reviewPlan(null);pilot.messages=[];pilot.selection=null;pilot.spoken=false;setDraft('',false);pilotHome();await rpc('pilotClear');break;
 case 'demo':await demoPilot();break;
 case 'confirm':await confirmPilot();break;
 case 'discardPlan':stopTalk();clearFileContext();reviewPlan(null);break;
 case 'apps':actionMenu();break;
 case 'pickapps':setDraft('Open LibreOffice Calc and Writer');break;
 case 'launch':close();await routePilot({kind:'open',id:k});break;
 case 'recent':await routePilot({kind:'files',id:'downloads',value:''});break;
 case 'find':{const value=$('#pPattern').value.trim(),id=$('#pDirectory').value;close();await routePilot({kind:'files',id,value});break}
 case 'refreshFiles':await findLocal(row.folder,row.pattern);break;
 case 'reveal':reviewPlan({kind:'reveal',id:'reveal',value:k,title:'Show in File Explorer',caption:'Select this file in its folder without opening it.',action:'Show file'});break;
 case 'routines':if(dialog.open)close();home();break;
 case 'record':if(dialog.open)close();await routePilot({kind:'record'});break;
 case 'tools':close();command();break;
 case 'desktopCalc':command('Calculate '+row.calc);await act('analyze');break;
 case 'edit':reviewPlan(null);stopTalk();setDraft(row.text);break;
 case 'hear':await readTurn(+k);break;
 case 'draft':reviewPlan({kind:'draft',value:row.text,title:'Save this reply as a text file?',caption:'A new plain-text file will be saved in the LocalPilot drafts folder.\n'+row.text.slice(0,220)+(row.text.length>220?'…':''),action:'Save file'});break
 }
}
function pilotKeydown(e){
 if(e.key==='Escape'&&(pilot.op||pilot.plan||pilot.reading!=null)){e.preventDefault();abortPilot();return true}
 if(e.key==='Enter'&&!e.shiftKey&&e.target.id==='ask'){e.preventDefault();sendPilot().catch(issue);return true}
 return false
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-p]');if(!b||b.disabled)return;
 pilotAct(b.dataset.p,b.dataset.key||'').catch(issue)
});
async function startPilot(){
 try{await sync();pilot.info=await rpc('pilotInfo')||{};const look=pilot.info.appearance;
  // Until a choice is saved, follow the Windows colour mode.
  if(look?.chosen===false&&matchMedia('(prefers-color-scheme:dark)').matches)look.theme='dark';
  window.displayUI?.set(look);if(pilot.info.preference)modelsPanel.restore(pilot.info.preference);miniState(!!pilot.info.mini);pilotHome()}
 catch(e){pilotHome();issue(e)}
}
startPilot();
