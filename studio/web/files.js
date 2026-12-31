'use strict';
// The native bridge resolves all paths. Only a short-lived plan ID is sent back at confirmation.
const fmSources=[['desktop','Desktop'],['downloads','Downloads'],['documents','Documents'],['demo','Sample files']];
const fmModes=[['type','Group by file type'],['month','Group by month modified'],['pdf','PDFs only'],['images','Pictures only'],['documents','Documents only'],['spreadsheets','Spreadsheets only'],['audio','Audio only'],['videos','Videos only'],['archives','Archives only'],['summary','Count files by type'],['mkdir','Create a folder']];
let fileSession=null;
const fmLabel=(list,name)=>list.find(v=>v[0]===name)?.[1]||'';
function fileContext(){
 if(!fileSession||Date.now()>fileSession.expires)return {};
 return {id:fileSession.id,mode:fileSession.mode,value:fileSession.value}
}
function clearFileContext(){fileSession=null;}
function holdFile(r){fileSession={id:r.id||'',mode:r.mode,value:r.value||'',expires:Date.now()+120000}}
function localFilesIntent(text){
 const c=fileContext();
 if(/^(?:apply sample|run sample|sample chalao|سیمپل چلاؤ|سیمپل چلاو|سیمپل چلو|نمونا چلاو|نمونہ چلاؤ|نمونہ چلاو|सैंपल चलाओ)$/.test(pNorm(text))){
    if(pilot.plan?.kind==='filePlan'&&pilot.plan.source==='demo'&&!pilot.plan.data.canUndo&&pilot.plan.data.mode!=='mkdir')return {kind:'sampleApply'};
    return {kind:'error',message:'Voice approval is available only for an active sample preview. No files changed.'}
 }
 return fileRoute(text,c)
}
function openFileMenu(f=fileContext()){
 if(dialog.open)close();
 reviewPlan(null);
 if(pilot.provider!=='local'){notify('Switch to Local for file tasks.');return}
 const mode=f.mode==='undo'?'type':f.mode||'type';
 modal('Organize files','<p>Review the changes before moving any files. Your subfolders stay as they are.</p><div class="pPrefs">'+
 pSelect('orgFolder','Folder',fmSources,f.id||'demo')+
 pSelect('orgMode','Action',fmModes,mode)+
 '<label class="pSelect" id="orgNameBox">New folder name<input id="orgName" dir="auto" maxlength="56" autocomplete="off" value="'+esc(f.value||'')+'" placeholder="Weekly reports"></label>'+
 '<p id="orgNote"></p><div class="buttons actions">'+button('close','Cancel','','plain')+PButton('filePreview','Preview','arrow','btn')+'</div>'+
 PLink('fileDemo','Try an Urdu command on sample files','signal')+
 (pilot.info.canUndo?PLink('undoFiles','Review last changes for undo','back'):'')+'</div>');
 function changed(){
    $('#orgNameBox').hidden=$('#orgMode').value!=='mkdir';
    $('#orgNote').textContent=$('#orgFolder').value==='demo'?'Sample files are created once in LocalPilot’s own demo folder. Your personal folders stay untouched.':'Only regular files directly in this folder are included. Nothing will be overwritten.';
 }
 $('#orgMode').onchange=$('#orgFolder').onchange=changed;changed();
 if(!$('#orgNameBox').hidden)$('#orgName').focus()
}
function fileRows(moves){
 return '<div class="fmRows" tabindex="0" aria-label="Changes to review">'+moves.map(m=>
 '<div class="fmRow">'+icon('doc',15)+'<span dir="auto" translate="no">'+esc(m.name)+'</span>'+icon('arrow',14)+'<b>'+esc(m.to)+'</b></div>').join('')+'</div>'
}
function paintFilePlan(box,item){
 const f=item.data,undo=f.mode==='undo',create=f.mode==='mkdir'||f.undoMode==='mkdir';
 box.innerHTML='<div class="fmTop"><div class="pReviewTitle">'+icon(undo?'back':'folder',16)+esc(f.folder)+'</div>'+(undo?'':PLink('fileMenu','Change','edit'))+'</div>'+
 '<h3>'+esc(item.title)+'</h3>'+
 (create?'<p class="fmNew" dir="auto" translate="no">'+esc(item.value||f.moves[0]?.name)+'</p>':fileRows(f.moves))+
 '<div class="fmEnd"><small>'+esc(item.caption)+'</small><div class="pPlanBar">'+PButton('discardPlan','Cancel','','plain')+
 PButton('confirm',item.action,'check','btn')+'</div></div>';
 updateControls()
}
function fmWord(n){return n===100?'سو':unitsUrdu[n]||''}
function fileSpeak(t){
 if(!voiceInfo.enabled||!voiceInfo.ready||!t)return;
 stopTalk();
 rpc('voiceDemo',{text:t}).catch(()=>{})
}
function fileAsk(text,speech,spoken,extra){
 answer(text,{speak:speech,...extra},spoken)
}
async function fileTask(r,spoken=false){
 if(pilot.provider!=='local')throw Error('Choose Local to work with files.');
 if(dialog.open)close();
 reviewPlan(null);holdFile(r);pilot.spoken=spoken;
 if(r.mode!=='undo'&&!r.id){
    fileAsk('Which folder should I use? Say Desktop, Documents or Downloads. You can also try sample files.','کون سا فولڈر استعمال کروں؟ ڈیسک ٹاپ، ڈاکومنٹس یا ڈاؤن لوڈز؟',spoken,{chooseFolder:true,fileRequest:{...r}});return
 }
 if(r.mode==='mkdir'&&!r.value){
    fileAsk('What should I call the folder? Say “named Weekly reports” or choose Enter name.','نئے فولڈر کا نام بتائیں۔',spoken,{chooseName:true,fileRequest:{...r}});return
 }
 const result=await workWith('Checking files on this PC…',()=>rpc('pilotFilePlan',{id:r.id||'',mode:r.mode,value:r.value||''}));
 if(!result)return;
 const f=result.result;
 if(f.folderId==='demo')f.folder='Sample files';
 pilot.info.canUndo=!!f.canUndo;
 const undo=f.mode==='undo',create=f.mode==='mkdir',n=f.total;
 const skipped=f.skipped?' '+f.skipped+' skipped.':'';
 if(f.mode==='summary'){
    const lines=f.groups.map(g=>T(g.name)+': '+g.count).join('\n');
    fileAsk(T(f.folder)+': '+T(n+(n===1?' file':' files'))+T(skipped)+(lines?'\n'+lines:''),fmWord(n)?'فائلوں کی تعداد '+fmWord(n)+' ہے۔':'فائلوں کی تعداد سکرین پر ہے۔',spoken,{fileMenu:true});return
 }
 if(!f.id){
   fileAsk((undo?'There are no saved changes to undo.':'No matching files in '+f.folder+'.')+skipped,'کوئی تبدیلی نہیں ہوئی۔',spoken,{fileMenu:true});return
 }
 const title=undo?(f.undoMode==='mkdir'?'Remove this empty folder?':'Restore '+n+(n===1?' file?':' files?')):create?'Create this folder?':'Move '+n+(n===1?' file':' files')+' · '+fmLabel(fmModes,f.mode);
 const action=undo?(f.undoMode==='mkdir'?'Remove empty folder':'Undo changes'):create?'Create folder':n===1?'Move file':'Move files';
 let caption=undo?(f.undoMode==='mkdir'?'Only this empty folder will be removed.':'Review each item before restoring.'):f.canUndo?'This will replace the previous undo.':'No changes yet.';
 const sample=r.id==='demo'&&!undo&&r.mode!=='mkdir'&&pilot.instant&&!f.canUndo;
 if(sample)caption='Sample files only. Say “Sample chalao” or click Move files.';
 reviewPlan({kind:'filePlan',id:f.id,source:undo?'':r.id,data:f,title,caption:caption+skipped,action,value:r.value||''});
 if(spoken)fileSpeak(sample?'نمونے کی فائلیں تیار ہیں۔ اگر فہرست ٹھیک ہے تو کہیں، سیمپل چلاؤ۔':undo?'پچھلی تبدیلی واپس کرنے سے پہلے فہرست دیکھ لیں۔':create?'فولڈر کا نام دیکھ کر تصدیق کریں۔':'فائلوں کی فہرست تیار ہے۔ براہ کرم تصدیق کریں۔')
}
async function applyFiles(plan){
 if(pilot.plan!==plan||plan.kind!=='filePlan'||!plan.id||Date.now()>plan.until)throw Error('Review the files again.');
 reviewPlan(null);clearFileContext();
 const undo=plan.data.mode==='undo',create=plan.data.mode==='mkdir';
 const out=await workWith(undo?'Restoring files…':'Applying reviewed changes…',()=>rpc('pilotFileApply',{id:plan.id,approved:true}),'filing');
 if(!out)return;
 const done=out.result;pilot.info.canUndo=!!done.canUndo;
 const words=undo?'Undid the last file task':create?'Created “'+plan.value+'”':'Moved '+done.completed+(done.completed===1?' file':' files');
 answer(T(words)+' ('+T(plan.data.folder)+')',{speak:undo?'پچھلی تبدیلی واپس کر دی گئی ہے۔':create?'فولڈر بن گیا ہے۔':'فائلیں ترتیب دے دی گئی ہیں۔',fileMenu:true,undoFiles:done.canUndo},pilot.spoken);
 if(!undo)holdFile({id:plan.source,mode:plan.data.mode,value:''});
 try{await sync()}catch{notify('Refresh history to see this task.')}
}
function fileLinks(m,i,actions){
 if(m.chooseFolder)for(const [id,label] of fmSources)actions.push(PLink('fileFolder',label,'folder',i+'-'+id));
 if(m.chooseName)actions.push(PLink('fileName','Enter name','edit',i));
 if(m.undoFiles&&pilot.info.canUndo)actions.push(PLink('undoFiles','Review undo','back'));
 if(m.fileMenu)actions.push(PLink('fileMenu','Organize files','folder'))
}
async function fileAct(a,k){
 if(a==='fileDemo'){
    if(dialog.open)close();
    reviewPlan(null);clearFileContext();setDraft('',false);
    const o=await workWith('Listening to the Urdu file command…',()=>rpc('pilotFileSample'),'transcribing');
    if(!o)return;
    const text=o.result,r=fileRoute(text,{});
    pushMsg({me:true,text});
    if(r?.kind!=='organize'||r.mode!=='type')throw Error('Could not match the sample. No changes made.');
    pushMsg({label:'Voice sample',text:'Using the sample folder in place of your Desktop.'});
    await fileTask({...r,id:'demo'},true);return
 }
 if(a==='fileMenu'){openFileMenu();return}
 if(a==='undoFiles'){await fileTask({mode:'undo',id:'',value:''});return}
 if(a==='fileFolder'){
    const [i,id]=k.split('-'),r=pilot.messages[+i]?.fileRequest;
    if(r)await fileTask({...r,id});return
 }
 if(a==='fileName'){openFileMenu(pilot.messages[+k].fileRequest);return}
 if(a==='filePreview'){
    const mode=$('#orgMode').value,id=$('#orgFolder').value,value=mode==='mkdir'?$('#orgName').value.trim():'';
    if(mode==='mkdir'&&!value)throw Error('Enter a folder name.');
    await fileTask({mode,id,value});return
 }
}
