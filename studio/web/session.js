// No waveform or transcript crosses into the WebView for owner test clips.
const voiceDesk=(()=>{
const prompts=window.voiceCommands.map(item=>item.prompt);
let index=0,done=[],take=null,planRef=null,prev=null,sessionId=0,turn=0,waitingTurn=null,retry=null;
const ui=(e,r,u)=>window.displayUI?.choose(e,r,u)||e;
let playback=null,lastSaved=0;
function paintReplay(button,playing){
 const n=Number(button.dataset.number);
 const label=playing?ui('Stop','Rokein','روکیں'):ui('Play','Sunein','سنیں');
 const text=button.classList.contains('btn')?label:ui(label+' recording '+n,label+' · Recording '+n,'ریکارڈنگ '+n+' '+label);
 button.classList.toggle('playing',playing);
 button.innerHTML=icon(playing?'stop':'play',16,true)+esc(text);
}
function stopReplay(){
 const row=playback;
 if(!row)return;
 playback=null;
 if(row.button.isConnected)paintReplay(row.button,false);
 rpc('sampleStop').catch(()=>{});
}
async function playTake(button){
 if(playback){stopReplay();return}
 const number=Number(button.dataset.number);
 if(!done.includes(number)||take||!dialog.open||document.hidden)return;
 const row=playback={button};
 $('#takeStatus').textContent='';
 $('#modalError').hidden=true;
 paintReplay(button,true);
 try{await rpc('samplePlay',{number})}
 catch(error){if(playback===row&&button.isConnected)issue(error)}
 finally{
   if(playback===row){
     playback=null;
     if(button.isConnected)paintReplay(button,false);
   }
 }
}
function sampleModal(){
 stopReplay();
 const n=index+1,taken=done.includes(n);
 const replayNumber=taken?n:done.includes(lastSaved)?lastSaved:done.at(-1);
 const replay=replayNumber?'<button type="button" class="'+(taken?'btn':'outline')+'" data-sample="play" data-number="'+replayNumber+'"></button>':'';
 const button=(action,txt,style='outline')=>'<button type="button" class="'+style+'" data-sample="'+action+'">'+esc(txt)+'</button>';
 const label=ui('Voice recordings','Awaaz ki recordings','آواز کی ریکارڈنگ');
 const html='<div class="takes"><div class="takeHeader"><b><bdi dir="ltr">'+done.length+' / 40</bdi> '+ui('saved','mehfooz','محفوظ')+'</b><span dir="ltr" translate="no">'+(n<=14?'اردو':n<=28?'Urdu + English':'English')+'</span></div>'+
 '<progress max="40" value="'+done.length+'"></progress><p>'+ui('Read one line. Only audio recorded while you hold the button is saved. Encrypted on this PC. These commands never run.','Ek line parhein. Button dabaye rakhne par hi awaaz is PC par mehfooz hogi. Koi command nahi chalegi.','ایک جملہ پڑھیں۔ بٹن دبائے رکھنے پر ہی آواز اس کمپیوٹر پر محفوظ ہوگی۔ حکم پر عمل نہیں ہوگا۔')+'</p>'+
 '<p id="takePrompt" dir="auto" translate="no">'+esc(prompts[index])+'</p>'+
 '<div class="takeActions">'+button('back',ui('Back','Peechay','پیچھے'))+
 (taken?replay:button('hold',ui('Hold to record','Daba kar bolein','دبا کر بولیں'),'btn'))+
 button('next',ui('Next','Agla','اگلا'))+'</div><div id="takeStatus" role="status"></div>'+
 '<div class="takeGrid">'+prompts.map((_,i)=>'<button class="'+(done.includes(i+1)?'taken':'')+'" aria-current="'+(i===index)+'" data-sample="'+i+'">'+(i+1)+'</button>').join('')+'</div>'+
 (done.length?'<div class="takeFooter">'+(taken?button('remove',ui('Delete take','Recording mitayein','ریکارڈنگ مٹائیں'),'outline'):replay)+
 button('all',ui('Delete all recordings','Saari recordings mitayein','تمام ریکارڈنگ مٹائیں'),'plain')+'</div>':'')+'</div>';
 modal(label,html);
 if(replayNumber)paintReplay($('[data-sample=play]'),false);
 const hold=$('[data-sample=hold]');
 if(!hold)return;
 function down(e){
   if(!e.isTrusted||take||e.repeat||(e.type==='pointerdown'&&(e.button!==0||!e.isPrimary)))return;
   stopReplay();
   e.preventDefault(); if(e.pointerId!=null)hold.setPointerCapture(e.pointerId);
   const row=take={n,id:e.pointerId,ready:false};
   hold.classList.add('armed');
   $('#takeStatus').textContent=ui('Starting…','Shuru…','شروع…');
   rpc('sampleStart',{number:n}).then(()=>{
     if(take!==row)return;
     row.ready=true;hold.classList.add('capturing');
     // The host drops the sample if the renderer stops renewing this specific hold.
     row.timer=setInterval(()=>{
       if(take!==row||!hold.isConnected||document.hidden||!dialog.open){if(take===row)cancelTake();return}
       rpc('samplePulse',{number:n}).catch(e=>{if(take===row){cancelTake();issue(e)}})
     },400);
     $('#takeStatus').textContent=ui('Recording · Release to save','Record ho raha hai · Chhor dein','ریکارڈنگ جاری ہے · محفوظ کرنے کے لیے چھوڑیں');
   }).catch(e=>{if(take===row){cancelTake();issue(e)}});
 }
 hold.onpointerdown=down;
 hold.onpointerup=e=>{if(e.isTrusted&&take?.id===e.pointerId)endTake()};
 hold.onlostpointercapture=hold.onpointercancel=cancelTake;
 hold.onkeydown=e=>{if([' ','Enter'].includes(e.key))down(e)};
 hold.onkeyup=e=>{if(e.isTrusted&&take?.id==null&&[' ','Enter'].includes(e.key))endTake()};
 hold.onblur=cancelTake;
}
async function endTake(){
 const row=take;if(!row)return;
 if(!row.ready){cancelTake();return}
 clearInterval(row.timer);take=null;
 const h=$('[data-sample=hold]');if(h)h.disabled=true;
 try{done=await rpc('sampleEnd',{number:row.n});lastSaved=row.n;if($('#takePrompt')){index=done.length===40?index:prompts.findIndex((_,i)=>!done.includes(i+1));sampleModal()}}
 catch(e){if($('#takePrompt')){sampleModal();issue(e)}}
}
function cancelTake(){
 if(!take)return;clearInterval(take.timer);take=null;
 rpc('sampleCancel').catch(()=>{});
 const h=$('[data-sample=hold]');if(h)h.classList.remove('armed','capturing');
 if($('#takeStatus'))$('#takeStatus').textContent=ui('Discarded','Mehfooz nahi hui','محفوظ نہیں ہوا');
}
function leaveSample(){stopReplay();cancelTake()}
window.addEventListener('blur',leaveSample);
// The browser reports a closed dialog on a later frame. If the panel is open again by
// then, the report belongs to the previous one and must not stop the new playback.
dialog.addEventListener('close',()=>{if(!dialog.open)leaveSample()});
document.addEventListener('visibilitychange',()=>{if(document.hidden)leaveSample()});
dialog.addEventListener('click',async e=>{
 const key=e.target.closest('.takes [data-sample]')?.dataset.sample;
 if(!key||key==='hold'||take)return;
 if(key==='play')return playTake(e.target.closest('[data-sample=play]'));
 stopReplay();
 try{
  if(key==='remove'||key==='all'){
    const action=key==='all'?ui('Delete all recordings?','Sab mita dein?','تمام مٹا دیں؟'):ui('Delete this take?','Yeh recording mita dein?','یہ ریکارڈنگ مٹا دیں؟');
    const shared=ui('Earlier v0.9 versions share this audio, so it is deleted there too.','v0.9 ki pichhli versions isi awaaz ko istemal karti hain, wahan se bhi mit jayegi.','v0.9 کے پچھلے ورژن یہی آواز استعمال کرتے ہیں، وہاں سے بھی مٹ جائے گی۔');
    $('#takeStatus').innerHTML='<strong>'+action+'</strong> '+shared+' <button data-sample="yes-'+key+'" class="outline">'+ui('Delete','Mita dein','مٹائیں')+'</button> <button data-sample="cancel">'+ui('Cancel','Rehne dein','رہنے دیں')+'</button>';return
  }
  if(key.startsWith('yes-'))done=await rpc('sampleDelete',{all:key==='yes-all',number:index+1,confirmed:true});
  else if(key==='back'||key==='next')index=(index+(key==='next'?1:39))%40;
  else if(/^\d+$/.test(key))index=+key;
  sampleModal()
 }catch(e){issue(e)}
});
async function session(){
 leaveSample();
 if(pilot.continuous)await stop();
 done=await rpc('sampleList');index=Math.max(0,prompts.findIndex((_,i)=>!done.includes(i+1)));sampleModal()
}
function show(text){
 const tag=$('#talkLive');if(!tag)return;
 tag.hidden=!pilot.continuous&&!pilot.alongside;
 tag.textContent=(pilot.continuous?ui('Conversation on','Guftagu jaari','گفتگو جاری'):ui('Listening','Sun raha hoon','سن رہا ہوں'))+(text?' · '+text:'');
}
async function stop(){
 ++sessionId;discardPending();pilot.continuous=pilot.alongside=false;show('');updateControls();
 await rpc('micStop')
}
async function start(conversation=false){
 stopReplay();
 if(pilot.continuous)return stop();
 discardPending();const id=++sessionId;pilot.continuous=conversation;pilot.alongside=!conversation;show('');updateControls();
 try{await rpc('pilotMic',{conversation,language:pilot.lang,partial:pilot.partial||'both'})}
 catch(e){if(id===sessionId){pilot.continuous=pilot.alongside=false;show('');updateControls();pError(e)}}
}
function discardPending(){
 ++turn;waitingTurn=null;clearTimeout(retry);retry=null
}
function cutIn(){
 discardPending();
 if(pilot.plan)reviewPlan(null);
}
function enqueue(text){
 waitingTurn={text,turn,sessionId};
 if(!retry)drain()
}
function drain(){
 retry=null;
 const next=waitingTurn;
 if(!next||next.turn!==turn||next.sessionId!==sessionId)return;
 if(pilot.op||busy){retry=setTimeout(drain,120);return}
 waitingTurn=null;
 if(!dialog.open&&page==='pilot')acceptSpeech(next.text).catch(pError)
}
function event(m){
 const text=m.info;
 switch(m.event){
 case 'sampleLost':cancelTake();return true;
 case 'micAborted':cancelTake();pilot.continuous=pilot.alongside=false;discardPending();show('');abortPilot();return true;
 case 'micError':++sessionId;cancelTake();cutIn();pilot.continuous=pilot.alongside=false;show('');if(['listening','transcribing','starting'].includes(pilot.op))endPilot(pilot.generation);updateControls();pError(Error(text));return true;
 case 'micDecoding':show(ui('Transcribing…','Likh raha hoon…','لکھ رہا ہوں…'));return true;
 case 'micQuick':quick(text);return true;
 case 'micSpeech':cutIn();show('');return true;
 case 'micPartial':
    if(pilot.op==='listening'&&$('#pRunning'))$('#pRunning').textContent=text+' …';
    else show(text);return true;
 case 'micInterrupt':cutIn();stopTalk();return true;
 case 'micText':if(pilot.continuous){show(text);enqueue(text)}return true;
 case 'micFinish':
    if(pilot.alongside){
      const id=sessionId,serial=turn;
      pilot.alongside=false;show('');updateControls();
      rpc('pilotFinish').then(t=>{if(sessionId===id&&serial===turn)enqueue(t)}).catch(e=>{if(sessionId===id&&serial===turn)pError(e)});return true
    }return false;
 case 'barApprove':
   if(planRef&&planRef.item===pilot.plan&&planRef.token===text&&planRef.json===JSON.stringify(pilot.plan)&&Date.now()<pilot.plan.until&&!pilot.op&&!dialog.open){
     confirmPilot(false,text).catch(pError)
   }return true;
 }
 return false
}
function bind(item){
 if(planRef){planRef=null;rpc('barPlan').catch(()=>{})}
 if(!item||!pilot.spoken||!['open','batch'].includes(item.kind))return;
 const single=item.kind==='open',ids=single?[item.id]:item.ids;
 const valid=Array.isArray(ids)&&ids.length>=(single?1:2)&&ids.length<=4&&ids.every(id=>typeof id==='string'&&Object.hasOwn(launchNames,id));
 const title=single?launchNames[item.id]:'Open in order';
 const caption=!valid?'':single?(['edge','chrome'].includes(item.id)?'Start the browser with a blank tab.':'Open on this PC.'):
  ids.map((id,i)=>(i+1)+'. '+launchNames[id]).join('\n');
 if(!valid||item.value||(single&&item.ids)||item.title!==title||item.caption!==caption){
   reviewPlan(null);pError(Error('The preview does not match the requested action.'));return
 }
 const token=crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 planRef={token,item,json:JSON.stringify(item)};
 rpc('barPlan',{token,caption:item.title+'\n'+item.caption,action:item.kind==='open'?'pilotOpen':'pilotBatch',items:ids.join(',')}).catch(error=>{if(planRef?.token===token){reviewPlan(null);pError(error)}});
}
const actionWords=/(?:^| )(?:open|close|delete|erase|remove|move|send|save|run|start|launch|copy|rename|upload|overwrite|change|touch|organi[sz]e|sort|tarteeb|ترتیب|तरतीब|khol\p{L}*|chala\p{L}*|hata\p{L}*|mita\p{L}*|bhej\p{L}*|band|کھول\p{L}*|چلا\p{L}*|ہٹا\p{L}*|مٹا\p{L}*|بھیج\p{L}*|حذف|ڈیلیٹ|ڈلیٹ|منتقل|محفوظ|سیو|بند|کاپی|موو|खोल[\p{L}\p{M}]*|चला[\p{L}\p{M}]*|हटा[\p{L}\p{M}]*|मिटा[\p{L}\p{M}]*|भेज[\p{L}\p{M}]*|डिलीट|डेलेट|मूव|सेव|बंद|कॉपी)(?: |$)/u;
// "Not Chrome, open Edge" names both targets. The second one still needs approval.
function replacement(text){
 const reply=pNorm(text).match(/^no[,،]? (open .+?)(?: instead)?$/),only=reply&&openId(reply[1],false);
 if(only)return {kind:'open',id:only,review:true};
 const m=pNorm(text).match(/^not (.+?)[,،;]? (?:but |instead )?(open .+?)(?: instead)?$/);
 const first=m&&openId(m[1],true),second=m&&openId(m[2],false);
 return first&&second&&first!==second?{kind:'open',id:second,review:true}:null
}
function correctionRoute(text){
 const s=spokenForm(text,true).replace(/[.!?]+(?= )/gu,'');
 // "No, open Paint instead" answers an earlier step. Only a clear target is offered.
 const reply=s.match(/^(?:no|nahi[n]?|nhi|نہیں|نہی|नहीं|नही) (.+)$/u);
 if(reply){const id=openId(everyday(reply[1].replace(/ instead$/u,'')),false);if(id)return {kind:'open',id,review:true}}
 const m=s.match(/^(.+?) (?:nahi[n]?|nhi|نہیں|نہی|नहीं|नही|sorry|بلکہ|बल्कि) (.+)$/u);
 if(!m)return /(?:^| )sorry(?: |$)/.test(s)?askTarget():{kind:'noAction'};
 if(/^(?:kholo|karo|karna|karni|kholna|kholni|khol do|کرنا|کرنی|کھولنا|کھولنی|کھولو|کرو|खोलो|खोलना|करो|करना)$/u.test(m[2]))return {kind:'noAction'};
 const first=openId(m[1],true),second=openId(everyday(m[2].replace(/ instead$/u,'').replace(/^(?:chahiye|kholna|hai|balke|چاہیے|چاہئے|کھولنا|ہے|بلکہ|चाहिए|खोलना|है|बल्कि) /u,'')),false);
 if(first&&second&&first!==second)return {kind:'open',id:second,review:true};
 return askTarget()
}
function askTarget(){
 return {kind:'question',message:window.displayUI?.choose('Which app or folder should I open?', 'Kaunsi app ya folder kholun?', 'کون سی ایپ یا فولڈر کھولوں؟')||'Which app or folder should I open?',choices:[]}
}
function missingSearchFolder(text){
 const s=pNorm(text);
 if(/[\\/:;<>*|]/u.test(s)||s.length>130)return '';
 const m=s.match(/^(?:find|search for|look for) (?:the )?(.+)$/u)
  ||s.replace(/ँ/g,'ं').match(/^(.+?) (?:dhundo|dhoondo|تلاش کرو|ڈھونڈو|ढूंढो|ढूंंढो|तलाश करो|खोजो|تلاش|तलाश)$/u)
  // The verb was cut off when the button was released.
  ||s.match(/^((?:\S+ ){1,6}(?:رپورٹ|रिपोर्ट|پی ڈی ایف|पीडीएफ))$/u);
 if(!m||/(?:^| )(?:in|from|میں|mein|में|on|and|اور|aur|then|پھر|delete|move|send|upload)(?: |$)/u.test(m[1]))return '';
 return m[1]
}
function resolve(text,route){
 const earlier=prev,result=resolveText(text,route);
 if(!['chat','error','question'].includes(result.kind))return result;
 const english=spokenEnglish(text);
 if(!english)return result;
 // English speech written by the Urdu or Hindi model. Retry it with the English grammar.
 const kept=prev;
 // The last word can be cut off, as in اوپن دا ڈاکیومنٹس فالو.
 const shorter=/^open (?:\S+ ){1,4}\S+$/.test(english)?english.replace(/ \S+$/,''):'';
 let asked=null;
 for(const request of [english,shorter].filter(Boolean)){
  prev=earlier;
  const again=resolveText(request,localFilesIntent(request)||pilotRoute(request,state,pilot.selection));
  if(['chat','error','confirm','record','command','web','control'].includes(again.kind))continue;
  if(again.kind!=='question')return again;
  asked=asked||{route:again,prev}
 }
 // Keep the choices that belong to the question that is actually asked.
 prev=asked?asked.prev:kept;return asked?asked.route:result
}
function resolveText(text,route){
 const phonetic=window.LocalPilotPhonetic;
 if(!phonetic)return route;
 text=withoutTag(text);
 const recent=pilot.messages.findLast(m=>m.files)?.files?.items||[];
 const items=[...Object.entries(launchNames).map(([id,name])=>({id,name,kind:['downloads','documents','desktop','pictures','music','videos','drafts'].includes(id)?'folder':'app'})),
 ...state.saved.map(entry=>({kind:'routine',name:entry.name,id:String(entry.id),entry})),
 ...recent.map(f=>({kind:'file',name:f.name,id:f.id}))];
 const prior=prev;prev=null;
 if(route.kind==='stop'||route.kind==='noAction')return route;
 const context=phonetic.context(text);
 if(context==='chat')return {kind:'chat',value:text};
 // A statement that contains "nahi" is a question for the chat model, not a withdrawn command.
 // Chat cannot run anything, so an unclear sentence is safest there.
 if(context==='negative'||context==='correction'){
   const plain=spokenForm(text,true),refusal=/^(?:do not|don.?t|never|stop|cancel)(?: |$)/u.test(plain);
   if((describes(text)&&!refusal)||(!actionWords.test(plain)&&!/(?:^| )(?:مت|mat) (?:کرو|کرنا|کریں|کر|करो|करना|करें|कर|karo|karna|karein|kar|لگاؤ|لگانا|lagao|lagana|लगाओ|लगाना)$/u.test(plain)&&plain.split(' ').length>3))return {kind:'chat',value:text}
 }
 if(context==='negative')return replacement(text)||{kind:'noAction'};
 if(context==='correction')return correctionRoute(text);
 if(prior?.query){
    const id=appId(text);
    if(routeFolders.includes(id))return {kind:'files',id,value:prior.query};
    return ['chat','error'].includes(route.kind)?{kind:'noAction'}:route
 }
 if(['chat','error'].includes(route.kind)){
   const query=missingSearchFolder(text);
   if(query){
     prev={query};
     return {kind:'question',message:window.displayUI?.choose('Which folder should I search?', 'Kis folder mein dhoondun?', 'کس فولڈر میں تلاش کروں؟')||'Which folder should I search?',choices:items.filter(i=>['desktop','documents','downloads'].includes(i.id))}
   }
 }
 const r=phonetic.match(text,prior||items,{clarified:!!prior});
 if(r.status==='negated')return {kind:'noAction'};
 if(!prior&&!['error','chat'].includes(route.kind))return route;
 if(r.status==='match'&&(prior||r.explicit)){
   if(r.item.kind==='routine')return {kind:'routine',entry:r.item.entry};
   if(r.item.kind==='file')return {kind:'fileReview',item:r.item};
   return {kind:'open',id:r.item.id,review:true}
 }
 if(r.status==='clarify'&&!prior){prev=r.choices;return {kind:'question',choices:prev}}
 if(prior)return {kind:'noAction'};
 return route
}
// Two resident models transcribe the finished utterance before Whisper starts.
// Skip Whisper only if both transcripts reach one safe route, or both spell the
// same Urdu or Hindi sentence. Every other case keeps the slower final decoder.
const answersOnly=['quick','stop','time','date','math','library','history'];
const urduGrammar=/^(?:ہے|ہیں|ہوں|ہو|تھا|تھی|تھے|کا|کی|کے|کو|میں|سے|پر|نے|کر|کرو|کریں|دو|کیا|کیوں|کیسے|یہ|وہ|اور|بتاؤ|بتاو|مجھے|میرا|میری|میرے|نہیں|گا|گی|گے|کب|کون|کیسا|کیسی|ایک|لیے|لئے|کروں|سکتا|سکتی|رہا|رہی|بھی|کوئی|کچھ|سناؤ|سناو|چاہیے|چاہئے|جو|کہ|ہوئے|گیا|گئی)$/u;
function sameRoute(a,b){
 if(a.kind!==b.kind)return false;
 const alike=window.LocalPilotPhonetic.alike,sameText=(x,y)=>(x||'')===(y||'')||!!(x&&y&&alike(x,y));
 switch(a.kind){
 case 'stop':case 'time':case 'date':case 'library':case 'history':case 'noAction':return true;
 case 'math':return a.expr===b.expr&&a.unitUrdu===b.unitUrdu;
 case 'quick':return a.id===b.id&&a.value===b.value;
 case 'open':return a.id===b.id;
 case 'question':return !!a.choices?.length&&a.choices.map(c=>c.id).join()===b.choices.map(c=>c.id).join();
 case 'batch':return a.ids.join()===b.ids.join();
 case 'routine':return a.entry?.id===b.entry?.id;
 case 'files':return a.id===b.id&&sameText(a.value,b.value);
 case 'organize':return a.mode===b.mode&&a.id===b.id&&sameText(a.value,b.value);
 }
 return false
}
// Kinds that a single transcript may start if the other model heard no command at all.
// None of them changes a file without a preview, and a batch still needs approval.
const commandKinds=['quick','open','batch','organize','files','math','time','date','library','history','routine','stop'];
const refuses=text=>/(?:^| )(?:مت|نہیں|mat|nahi[n]?|nhi|not|never)(?: |$)/u.test(spokenForm(text,true)+' '+spokenEnglish(text));
function agree(ur,hi){
 const phonetic=window.LocalPilotPhonetic;
 if(!phonetic||typeof ur!=='string'||typeof hi!=='string'||ur.length>1200||hi.length>1200||
    prev||pilot.selection||pilot.lang==='en'||(!ur.trim()&&!hi.trim()))return null;
 const look=text=>text.trim()?quickRoute(text)||resolve(text,localFilesIntent(text)||pilotRoute(text,state,null)):{kind:'none'};
 let a,b;
 // Looking at a route must not leave a clarifying question behind.
 try{a=look(ur);prev=null;b=look(hi)}finally{prev=null}
 const settled=r=>answersOnly.includes(r.kind)||(r.kind==='organize'&&r.mode==='summary');
 const use=(language,route)=>{
   // acceptSpeech may transliterate either transcript. Recheck the text it will actually send.
   const raw=language==='ur'?ur:hi,displayed=pilot.lang==='hi'?raw:urduScript(raw);
   if(displayed!==raw){
     let shown;try{shown=look(displayed)}finally{prev=null}
     if((commandKinds.includes(route.kind)||commandKinds.includes(shown.kind)||route.kind==='noAction')&&
        (!sameRoute(shown,route)||(route.review&&!shown.review)))return null
   }
   return {language,settled:settled(route)}
 };
 const first=pilot.lang==='hi'?'hi':'ur',routes={ur:a,hi:b},other=first==='ur'?'hi':'ur';
 if(sameRoute(a,b)){
   // A correction or a phonetic match must keep its preview even if the other
   // recognizer heard a direct launch of the same app.
   const key=routes[other].review&&!routes[first].review?other:first;
   return use(key,routes[key])
 }
 const heard=['ur','hi'].filter(k=>commandKinds.includes(routes[k].kind));
 if(heard.length===2){
   // The same folder search with two spellings of the name. Searching changes nothing.
   // Prefer a number that only one model wrote as digits.
   if(a.kind!=='files'||b.kind!=='files'||a.id!==b.id)return null;
   const digits=heard.find(k=>/^\d+$/.test(routes[k].value||''));
   return digits?use(digits,routes[digits]):use(first,routes[first])
 }
 if(heard.length===1){
   const key=heard[0],r=routes[key],alternate=key==='ur'?b:a,text=key==='ur'?hi:ur;
   // A cancellation can be a whole phrase ("rehne do"). A negated
   // request can also be classified as chat. Neither is silent consent.
   if(r.kind!=='stop'&&(['noAction','question','reminder'].includes(alternate.kind)||refuses(text)||
      phonetic.context(withoutTag(text))==='negative'))return null;
   return use(key,r)
 }
 // A phrase that stops at پر or میں is not finished. The speaker is still thinking.
 if([ur,hi].some(t=>/(?:^| )(?:پر|میں|کی|کے|کا|کو|سے|اور|پھر|the|in|on|and)$/u.test(spokenForm(t,true))))return null;
 if(a.kind==='question'&&b.kind==='question')return use(first,routes[first]);
 const refused=[first,other].find(k=>routes[k].kind==='noAction'&&refuses(k==='ur'?ur:hi));
 if(refused)return use(refused,{kind:'noAction'});
 const asks=['ur','hi'].filter(k=>routes[k].kind==='question'&&routes[k].choices?.length);
 if(asks.length&&['chat','error','question'].includes(a.kind)&&['chat','error','question'].includes(b.kind))return use(asks.includes(first)?first:other,{kind:'question'});
 if(!ur.trim()||!hi.trim()||a.kind!=='chat'||b.kind!=='chat')return null;
 const words=ur.trim().split(/\s+/u);
 // A short sentence that names a folder but matches no command was probably a misheard command.
 const about=[ur,hi].map(t=>spokenForm(t)).join(' ');
 if(words.length<=12&&/ڈاؤن لوڈز|ڈیسک ٹاپ|دستاویزات|ڈاکومنٹس/u.test(about)&&!/(?:^| )(?:کیا|کیوں|کیسے|کب|طریقہ|بتاؤ|سمجھاؤ)(?: |$)/u.test(about))return null;
 return words.length>=4&&words.filter(w=>urduGrammar.test(w)).length>=2&&phonetic.closeness(ur,hi)>=.8?use(first,{kind:'chat'}):null
}
function quick(info){
 let m,result=null;
 try{m=JSON.parse(info);result=agree(m.ur,m.hi)}catch{}
 const english=!result&&pilot.lang!=='hi'&&!!m&&(soundsEnglish(m.ur||'')||soundsEnglish(m.hi||''));
 if(m?.id)rpc('micQuick',{id:m.id,language:result?.language||'',settled:!!result?.settled,english}).catch(()=>{})
}
return {event,agree,isEnglish:soundsEnglish,show,bind,session,start,stop,resolve,prompts,clear(){stopReplay();++sessionId;discardPending();prev=null;bind(null);if(pilot.continuous||pilot.alongside)stop().catch(()=>{})}};
})();
