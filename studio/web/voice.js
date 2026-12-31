// UI only. Speech runs in the offline host. Preview text never enters the library.
const voiceButton=$('#voiceButton');
let resetVoicePanel=null;
let voiceInfo={enabled:false,ready:false},voiceSession=0,previewActive=false;
const speakPath='M11 4 5.5 8H2v8h3.5l5.5 4zM15 8a5 5 0 0 1 0 8M18 5a9 9 0 0 1 0 14';
shapes.speaker=speakPath;
shapes.silent='M11 4 5.5 8H2v8h3.5l5.5 4zM16 9l6 6m0-6-6 6';
function applyVoice(info){
 voiceInfo=info||{ready:false,enabled:false};
 const live=voiceInfo.enabled&&voiceInfo.ready;
 voiceButton.classList.toggle('live',live);
 voiceButton.title='Urdu voice: '+(!voiceInfo.ready?'Unavailable':live?'On':'Off');
 voiceButton.setAttribute('aria-label','Urdu voice');
 voiceButton.innerHTML=icon(live?'speaker':'silent',18)+'<span>Urdu voice</span>';
}
function stopPreview(){
 voiceSession++;
 if(previewActive){previewActive=false;rpc('voiceStop').catch(()=>{});if(resetVoicePanel)resetVoicePanel()}
}
function voicePanel(){
 if(busy||phase||dialog.open)return;
 stopPreview();
 if($('#hearAnswer'))$('#hearAnswer').innerHTML=icon('speaker',17)+'Hear answer in Urdu';
 rpc('voiceStop').catch(()=>{});
 const samples=['لوکل پائلَٹ تیار ہے۔','آپ کی روٹین محفوظ ہو گئی ہے۔','آپ کا کام مکمل ہو گیا ہے۔'];
 modal('Urdu voice',
  '<p class="voiceIntro">The voice runs on this PC and works offline.</p>'+
  '<div class="voicePanel"><label for="voiceText" class="field">Try a reply</label>'+
  '<textarea dir="auto" translate="no" spellcheck="false" autocomplete="off" id="voiceText" maxlength="50000" rows="2">'+samples[0]+'</textarea>'+
  '<div class="voiceChoices" role="group" aria-label="Example phrases">'+['Ready','Saved','Completed'].map((label,i)=>'<button class="voiceChip" data-sample="'+i+'">'+label+'</button>').join('')+'</div>'+
  '<div class="listenLine"><button class="btn" id="listen">'+icon('play',17)+'Listen</button><span class="quiet" id="speechStatus" role="status">Reads Urdu, Roman Urdu and English, with numbers and dates.</span></div></div>'+
  '<label class="detail voiceSetting"><input type="checkbox" id="voiceEnabled"><div><b>Speak status updates</b><p>Hear when recording starts, a plan is ready or a task finishes. Notes and form entries stay private.</p></div></label>');
 const t=$('#voiceText'),listen=$('#listen'),status=$('#speechStatus'),setting=$('#voiceEnabled');
 const chips=[...document.querySelectorAll('[data-sample]')];
 function refresh(){
   const allowed=voiceInfo.ready;
   setting.checked=!!voiceInfo.enabled&&allowed;
   setting.disabled=!allowed;
   listen.disabled=!allowed||!t.value.trim();
   t.readOnly=previewActive;
   listen.innerHTML=icon(previewActive?'stop':'play',17)+(previewActive?'Stop':'Listen');
   for(let b of chips){b.setAttribute('aria-pressed',String(samples[+b.dataset.sample]===t.value));b.disabled=previewActive}
   if(!allowed)status.textContent='The voice files are unavailable. Repair LocalPilot to restore them.';
 }
 resetVoicePanel=()=>{if(listen.isConnected){status.textContent='Stopped';refresh()}};
 refresh();
 setting.onchange=async()=>{
   setting.disabled=true;
   try{applyVoice(await rpc('voiceSet',{enabled:setting.checked}))}
   catch(e){issue(e)}
   finally{if(setting.isConnected)refresh()}
 };
 t.oninput=()=>{status.textContent='Reads Urdu, Roman Urdu and English, with numbers and dates.';$('#modalError').hidden=true;refresh()};
 for(const chip of chips)chip.onclick=()=>{t.value=samples[+chip.dataset.sample];t.oninput()};
 listen.onclick=async()=>{
   if(previewActive){stopPreview();status.textContent='Stopped';refresh();return}
   $('#modalError').hidden=true;
   const id=++voiceSession;
   previewActive=true;refresh();status.textContent='Preparing audio…';
   const when=setTimeout(()=>{if(id===voiceSession)status.textContent='Playing…'},300);
   try{
     const r=await rpc('voiceDemo',{text:t.value.trim()});
     if(id===voiceSession)status.textContent=r.duration?'Played '+(r.duration/1000).toFixed(1)+' s':'Stopped';
   }catch(e){if(id===voiceSession){status.textContent='';issue(e)}}
   finally{clearTimeout(when);if(id===voiceSession){previewActive=false;refresh()}}
 };
}
voiceButton.addEventListener('click',voicePanel);
dialog.addEventListener('close',()=>{if(!dialog.open){stopPreview();resetVoicePanel=null}});
rpc('voiceState').then(applyVoice).catch(()=>applyVoice(null));
// Only read the numeric answer in a reviewed Calculator preview on request.
const unitsUrdu=(
  'صفر ایک دو تین چار پانچ چھے سات آٹھ نَو '+
  'دس گیارہ بارہ تیرہ چودہ پندرہ سولہ سترہ اٹھارہ انیس '+
  'بیس اکیس بائیس تئیس چوبیس پچیس چھبیس ستائیس اٹھائیس انتیس '+
  'تیس اکتیس بتیس تینتیس چونتیس پینتیس چھتیس سینتیس اڑتیس انتالیس '+
  'چالیس اکتالیس بیالیس تینتالیس چوالیس پینتالیس چھیالیس سینتالیس اڑتالیس انچاس '+
  'پچاس اکیاون باون تِرپَن چَوْوَن پچپن چھپن ستاون اٹھاون انسٹھ '+
  'ساٹھ اِکسَٹھ باسَٹھ تِرسَٹھ چونسَٹھ پینسَٹھ چھیاسَٹھ سَڑسَٹھ اَڑسَٹھ انہتر '+
  'سَتّر اِکہتّر بَہَتّر تِہَتّر چَوْہَتّر پَچَہتّر چھِہتّر سَتَتّر اَٹھَتّر اُناسی '+
  'اَسّی اِکیاسی بَیاسی تِراسی چَوراسی پچاسی چھیاسی ستاسی اٹھاسی نواسی '+
  'نَوْوے اِکَانوے بانوے تِرانوے چورانوے پچانوے چھیانوے ستانوے اٹھانوے نِنّانوے'
).split(' ');
function answerUrdu(result,unit=''){
 const match=/= (-?\d{1,8})(?:\.(\d{1,3}))?$/.exec(result);
 if(!match)return '';
 const n=Number(match[1]);
 if(n< -9999||n>99980001)return '';
 let rem=Math.abs(n),words=match[1][0]==='-'?['منفی']:[];
 for(const [size,unit] of [[10000000,'کروڑ'],[100000,'لاکھ'],[1000,'ہزار'],[100,'سو']]){
  let count=Math.floor(rem/size);rem%=size;
  if(count)words.push(unitsUrdu[count],unit)
 }
 if(rem||n===0)words.push(unitsUrdu[rem]);
 if(match[2])words.push('اعشاریہ',...[...match[2]].map(d=>unitsUrdu[+d]));
 if(unit)words.push(unit);
 return 'جواب '+words.join(' ')+' ہے۔'
}
function readingButton(p){
 if(!voiceInfo.ready||p.kind!=='calculate')return;
 const say=answerUrdu(p.text);
 if(!say)return;
 const read=document.createElement('button');
 read.className='link gap';
 read.id='hearAnswer';
 const idle=icon('speaker',17)+'Hear answer in Urdu';
 read.innerHTML=idle;
 const targets=$('#preview .actions');
 targets.parentNode.insertBefore(read,targets);
 read.onclick=async()=>{
    if(previewActive){stopPreview();read.innerHTML=idle;return}
    const id=++voiceSession;
    previewActive=true;read.innerHTML=icon('stop',17)+'Stop reading';
    try{await rpc('voiceDemo',{text:say})}
    catch(e){if(voiceSession===id)issue(e)}
    finally{if(voiceSession===id){previewActive=false;read.innerHTML=idle}}
 }
}
