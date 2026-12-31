// Persist the approved local destination, never the conversation. The native bridge
// validates loopback destinations independently and owns all network traffic.
const modelsPanel = (() => {
 const names = {builtin:'Built-in',ollama:'Ollama',atomic:'Atomic Chat',custom:'Other server'};
 const defaults = {ollama:'127.0.0.1:11434',atomic:'127.0.0.1:1337'};
 let selected={runtime:'builtin'}, data=null, checkedUrl='', draft='', addressOpen=false;
 let loading=false, testing=false, stopping=false, result=null, problem='', notice='', invalid='';
 let request=0, fileListOpen=false;
 const picks=new Map();
 const size = n => Number.isFinite(n) ? (n/1024).toFixed(2)+' GiB' : 'Unknown';
 const timeMs = n => n<1000 ? Math.round(n)+' ms' : (n/1000).toFixed(2)+' s';
 const device = value => value==='cuda'?'GPU':value==='cpu'?'CPU':value==='external'?'selected server':String(value||'');
 const action = (id,text,cls='link',glyph='',disabled=false) =>
   '<button id="model-'+id+'" type="button" data-model-action="'+id+'" class="'+cls+'"'+
   (disabled?' disabled':'')+'>'+(glyph?icon(glyph,16):'')+esc(text)+'</button>';
 const badge = text => '<span class="mdState">'+esc(text)+'</span>';
 const picked = runtime => data?.providers.find(p=>p.id===runtime);
 const list = p => p?.online && Array.isArray(p.models) ? p.models.filter(x=>typeof x==='string'&&x.trim()) : [];
 function reset(runtime) {
   if(selected.runtime!==runtime || runtime==='builtin')return;
   selected={runtime:'builtin'};result=null;
   notice=names[runtime]+' is unavailable. Local chat has switched back to Built-in.';
   if(page==='models')draw();
 }

 function failureLabel(item) {
   const parts=/^([1-7])-(en|ur|roman)$/.exec(item);
   if(!parts)return esc(item);
   const language={en:'English',ur:'Urdu',roman:'Roman Urdu'}[parts[2]];
   const task=['','Write a note','Save a calculation','Add a heading','Calculate','Save a note','Copy a calculation','Save a heading'][parts[1]];
   return language+': '+task;
 }
 function benchmark() {
   if(testing)return '<div class="mdProgress"><progress id="model-meter" value="0" max="21" aria-label="Command test"></progress>'+
     '<span role="status" id="model-progress">'+(stopping?'Stopping test…':'Starting test…')+'</span></div>';
   if(!result)return '<p class="mdHelp">Check 21 sample commands in Urdu, Roman Urdu and English without running them.</p>';
   const r=result;
   const cells=[['Correct',r.passed+' / '+r.total],['Median',timeMs(r.p50Ms)],['95th percentile',timeMs(r.p95Ms)]];
   if(Number.isFinite(r.cachedTokens))cells.push(['Cached tokens',r.cachedTokens]);
   return '<div class="mdResults" role="status"><dl>'+cells.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>'+
     (r.failed?.length?'<details><summary>Missed commands ('+r.failed.length+')</summary><ul>'+
       r.failed.map(item=>'<li>'+failureLabel(item)+'</li>').join('')+'</ul></details>':'')+
     '<p><span>Sample test'+(r.device?' on '+esc(device(r.device)):'')+'.</span> <span>No desktop actions ran.</span></p></div>';
 }
 function active(s) {
   const builtin=selected.runtime==='builtin', title=builtin?'Qwen3.5 4B':selected.model;
   const hot=!builtin&&s.gpuTempC>=80;
   const missing=builtin&&!s.running&&!data.installed.some(m=>m.active);
   const state=testing?'Testing commands':missing?'Model file missing or invalid':hot?'Cooling down':s.ready?'Ready on '+device(s.device):s.running?'Starting':'Loads on demand';
   const subtitle=builtin?['Built-in',state]:[names[selected.runtime],'Local connection'];
   return '<section class="mdActive" aria-label="Selected chat model"><div class="mdBar">'+
     '<div class="mdName"><span class="mdChip">'+icon('modelChip',23)+'</span><div><h2 dir="auto" translate="no">'+esc(title)+
     '</h2>'+facts(...subtitle)+'</div></div>'+
     (testing?action('stop',stopping?'Stopping…':'Stop','outline','stop',stopping):
       action('test',result?'Test again':'Test model','btn','play',loading||hot||missing))+
     '</div>'+benchmark()+'</section>';
 }
 function provider(id) {
   const builtin=id==='builtin', p=picked(id), models=list(p), current=id===selected.runtime;
   const name=names[id], address=id==='custom'?checkedUrl:defaults[id];
   const pick=models.includes(picks.get(id))?picks.get(id):models[0];
   const changed=current && !builtin && pick!==selected.model;
   const option = builtin?'Qwen3.5 4B':models.length?
     '<select id="model-choice-'+id+'" data-model-choice="'+id+'" aria-label="'+name+' model"'+(loading||testing?' disabled':'')+'>'+
     models.map(m=>'<option translate="no"'+(m===pick?' selected':'')+' value="'+esc(m)+'">'+esc(m)+'</option>').join('')+'</select>':
     badge(p?.online?'No models':p?'Offline':'Not checked');
   const control=current&&!changed?'<span class="mdSelected">'+icon('check',16)+'Selected</span>':
     builtin||models.length?action('use-'+id,changed?'Apply':'Use','outline','',loading||testing):'';
   return '<div class="mdRow"><div><strong>'+name+'</strong>'+
     (builtin?'':('<small dir="ltr" translate="no">'+esc(address)+'</small>'))+'</div><div class="mdChoice">'+option+'</div>'+
     '<div class="mdControl">'+control+'</div></div>';
 }
 function providers() {
   return '<section aria-labelledby="mdProviders"><div class="mdBar mdSub"><h2 id="mdProviders">Chat provider</h2>'+
     action('address',checkedUrl?'Edit server':'Add local server','link',checkedUrl?'edit':'plus',loading||testing)+'</div>'+
     '<p class="mdPrivacy" id="mdTrust">Choosing Use shares your next questions and recent messages from this provider’s chat with that server. It may relay them outside this PC. No history from other providers is shared.</p>'+
     (addressOpen?'<div class="mdAddress"><label for="model-url">OpenAI-compatible server on this PC</label><div>'+
     '<input type="text" dir="ltr" id="model-url" placeholder="http://127.0.0.1:8080/v1" autocomplete="off" spellcheck="false" maxlength="256" value="'+esc(draft)+'" aria-describedby="model-invalid" aria-invalid="'+!!invalid+'"'+(loading||testing?' disabled':'')+'>'+
     action('check','Check','outline','',loading||testing)+action('close','Cancel','link','',loading||testing)+'</div>'+
     '<p id="model-invalid" role="alert">'+esc(invalid)+'</p></div>':'')+
     '<div class="mdRows">'+['builtin','ollama','atomic',...(checkedUrl?['custom']:[])].map(provider).join('')+'</div></section>';
 }
 function hardware(s) {
   const memory=s.gpu && s.totalMiB>0 && Number.isFinite(s.freeMiB);
   const loaded=s.running && s.device==='cuda';
   const fit=loaded?'Built-in loaded':!memory?'GPU data unavailable':s.fits?'Built-in fits':'Low free memory';
   const reason=s.reason && s.reason!=='GPU available' && s.reason!=='GPU monitoring unavailable'?esc(s.reason):'';
   const description=facts(Number.isFinite(s.gpuTempC)?s.gpuTempC+' °C':'',s.ac?'Plugged in':'AC power unconfirmed');
   return '<section aria-labelledby="mdMemory"><div class="mdBar mdSub"><h2 id="mdMemory">GPU memory</h2>'+description+'</div>'+
     (memory?'<div class="mdBar mdCapacity"><span>'+size(s.freeMiB)+' free of '+size(s.totalMiB)+'</span><span>'+fit+'</span></div>'+
       '<progress aria-label="Free GPU memory" max="'+Number(s.totalMiB)+'" value="'+Number(s.freeMiB)+'"></progress>':
       '<p>'+fit+'</p>')+
     '<div class="mdBar mdNote"><p><span>Built-in needs '+size(s.requiredMiB)+' free to load on GPU</span>'+(reason?' <span>'+reason+'</span>':'')+'</p>'+
       (s.running?action('unload','Unload built-in','link','',loading||testing):'')+'</div>'+
     '<details id="model-files"'+(fileListOpen?' open':'')+'><summary>Installed model files ('+data.installed.length+')</summary>'+
       (data.installed.length?'<p>Only the built-in model can run directly in LocalPilot.</p><ul>'+
         data.installed.map(m=>'<li><span><bdi translate="no">'+esc(m.name)+'</bdi>'+(m.active?' <b>Built-in</b>':'')+'</span><span>'+size(m.sizeMiB)+' on disk</span>'+
           '<span>'+size(m.requiredMiB)+' required</span></li>').join('')+'</ul>':'<p>No local model files found.</p>')+
     '</details></section>';
 }
 function draw(focus) {
   if(page!=='models'||!$('#modelsView'))return;
   const view=$('#modelsView');
   if(!focus && view.contains(document.activeElement))focus=document.activeElement.id;
   view.innerHTML='<div class="mdBar mdTitle"><h1>Models</h1>'+
     action('refresh',loading?'Checking…':'Refresh','link','refresh',testing||loading)+'</div>'+
     '<p>Choose a model for local chat. Your selection is remembered on this PC.</p>'+
     (notice?'<p class="mdNotice" role="status">'+esc(notice)+'</p>':'')+
     (problem?'<p class="mdProblem" role="alert" translate="no">'+esc(window.displayUI?.problem(problem)??problem)+'</p>':'')+
     (data?active(data.status)+providers()+hardware(data.status):
       loading?'<div class="mdLoading" role="status">Checking local models…</div>':'');
   $('#model-address')?.setAttribute('aria-expanded',String(addressOpen));
   const files=$('#model-files');
   if(files)files.ontoggle=()=>{if(files.isConnected)fileListOpen=files.open};
   for(const b of view.querySelectorAll('[data-model-action^="use-"]')){
     b.setAttribute('aria-label',b.textContent+' '+names[b.dataset.modelAction.slice(4)]);
     if(b.id!=='model-use-builtin')b.setAttribute('aria-describedby','mdTrust');
   }
   if(focus)document.getElementById(focus)?.focus({preventScroll:true});
 }
 async function refresh(url=checkedUrl,focus='model-refresh') {
   const token=++request;
   loading=true;problem='';draw();
   try {
     const next=await rpc('pilotModels',{url});
     if(request!==token)return;
     if(!next?.status||!Array.isArray(next.providers)||!Array.isArray(next.installed))throw Error('Unable to read local model status. Try Refresh.');
     data=next;
     if(url!==checkedUrl){picks.delete('custom');checkedUrl=url}
     if(selected.runtime!=='builtin' && (!list(picked(selected.runtime)).includes(selected.model)||
       (selected.runtime==='custom'&&selected.url!==url)))reset(selected.runtime);
     if(url && addressOpen) {
       const custom=picked('custom');
       if(!custom?.online){invalid=custom?.error||'Could not connect. Check the address and start the server.';focus='model-url'}
       else {addressOpen=false;invalid='';focus='model-address'}
     }
   } catch(e){if(request===token){data=null;problem=e.message}}
   finally {if(request===token){loading=false;draw(focus)}}
 }
 async function choose(id) {
   const runtime=id.slice(4), model=$('#model-choice-'+runtime)?.value;
   if(runtime!=='builtin' && !list(picked(runtime)).includes(model))return;
   if(selected.runtime==='builtin' && runtime!=='builtin') {
     const token=request;
     loading=true;draw();
     try {await rpc('pilotModelUnload')}
     catch(e){problem=e.message;return}
     finally {if(token===request){loading=false;draw()}}
     if(page!=='models'||token!==request)return;
   }
   const preference=runtime==='builtin'?{runtime}:{runtime,model,url:runtime==='custom'?checkedUrl:''};
   loading=true;draw();
   try{await rpc('pilotPreference',preference)}
   catch(e){problem=e.message;return}
   finally{loading=false;draw()}
   selected=preference;
   result=null;
   notice=names[runtime]+' selected for local chat.';
   await refresh(checkedUrl,'model-test');
 }
 async function test() {
   if(phase||busy)return;
   begin('modelTest');testing=true;stopping=false;result=null;
   draw('model-stop');
   try {
     const r=await rpc('pilotModelTest',{model:'',url:'',...selected});
     if(!r || r.total!==21 || !Number.isInteger(r.passed) || r.passed<0 || r.passed>r.total ||
        !Number.isFinite(r.p50Ms)||r.p50Ms<0||!Number.isFinite(r.p95Ms)||r.p95Ms<r.p50Ms||!Array.isArray(r.failed))throw Error('The test did not return complete results.');
     if(!stopping)result=r;
   }catch(e){if(!stopping)problem=e.message}
   finally {
     if(stopping)notice='Test stopped. No command was executed.';
     testing=false;stopping=false;end();draw('model-test');
   }
   if(!problem)await refresh(checkedUrl,'model-test');
 }
 function progress({done,total,passed}) {
   if(!testing||stopping||page!=='models'||total!==21||!Number.isInteger(done)||done<0||done>total||
      !Number.isInteger(passed)||passed<0||passed>done)return;
   $('#model-meter').value=done;
   $('#model-progress').textContent=done+' of '+total+' tested · '+passed+' correct';
 }
 async function stop() {
   if(!testing||stopping)return;
   stopping=true;draw();
   try{await rpc('cancel')}
   catch(e){if(testing){stopping=false;problem=e.message;draw('model-stop')}}
 }
 async function handle(id) {
   if(id==='stop')return stop();
   if(loading||testing||busy||phase)return;
   problem='';notice='';
   if(id==='refresh')return refresh();
   if(id==='test')return test();
   if(id.startsWith('use-'))return choose(id);
   if(id==='unload'){
     loading=true;draw();
     try{await rpc('pilotModelUnload');notice='Built-in unloaded. It will load again when needed.'}
     catch(e){problem=e.message;return}
     finally {loading=false;draw()}
     return refresh();
   }
   if(id==='address'||id==='close'){
     addressOpen=id==='address'&&!addressOpen;
     invalid='';draft=checkedUrl;draw(addressOpen?'model-url':'model-address');
   }
   if(id==='check'){
     const url=draft.trim();
     const match=/^http:\/\/(localhost|\[::1\]|127(?:\.(?:0|[1-9]\d{0,2})){3})(?::([1-9]\d{0,4}))?(\/[a-zA-Z0-9_./~-]*)?$/i.exec(url);
     const base=(match?.[3]||'').replace(/\/+$/,'');
     if(!match||Number(match[2])>65535||match[1].split('.').some(x=>Number(x)>255)||
        base.split('/').some(x=>x==='.'||x==='..')){
       invalid='Use a local HTTP address such as http://127.0.0.1:8080/v1.';draw('model-url');return;
     }
     invalid='';return refresh('http://'+match[1].toLowerCase()+(match[2]?':'+match[2]:'')+(base||'/v1'));
   }
 }
 function home() {
   nav('models');
   root.innerHTML='<section id="modelsView" aria-label="Models"></section>';
   notice='';invalid='';addressOpen=false;
   return refresh(checkedUrl,'');
 }
 document.addEventListener('click',e=>{
   const b=e.target.closest('#modelsView [data-model-action]');
   if(b && !b.disabled)handle(b.dataset.modelAction).catch(e=>{problem=e.message;draw()});
 });
 document.addEventListener('input',e=>{if(e.target.id==='model-url')draft=e.target.value});
 document.addEventListener('change',e=>{
   const id=e.target.dataset.modelChoice;
   if(page==='models' && id){picks.set(id,e.target.value);draw(e.target.id)}
 });
 document.addEventListener('keydown',e=>{
   if(page!=='models'||e.isComposing||e.repeat||dialog.open)return;
   if(e.key==='Escape' && testing){e.preventDefault();e.stopImmediatePropagation();stop()}
   else if(e.key==='Enter' && e.target.id==='model-url'){e.preventDefault();$('#model-check').click()}
   else if(e.key==='Escape' && addressOpen){e.preventDefault();$('#model-close').click()}
 },true);
 shapes.modelChip='M6 4h12q2 0 2 2v12q0 2-2 2H6q-2 0-2-2V6q0-2 2-2ZM9 9h6v6H9zM8 1v3m4-3v3m4-3v3M8 20v3m4-3v3m4-3v3M1 8h3m-3 4h3m-3 4h3m16-8h3m-3 4h3m-3 4h3';
 function restore(pref){
   if(!pref||!Object.hasOwn(names,pref.runtime)||pref.runtime==='builtin'||!pref.model)return;
   selected={runtime:pref.runtime,model:pref.model,url:pref.url||''};picks.set(pref.runtime,pref.model);
   if(pref.runtime==='custom')checkedUrl=draft=selected.url
 }
 return {home,progress,reset,restore,selection:()=>({...selected})};
})();
function modelsHome(){return modelsPanel.home()}
function modelSelection(){return modelsPanel.selection()}
function modelProgress(info){modelsPanel.progress(info)}
function modelReset(runtime){modelsPanel.reset(runtime)}
