// Translate UI strings only. Preserve untrusted text, command text and original values.
window.displayUI=(()=>{
 let lang='en',theme='light';
 const origins=new WeakMap();
 const dictionary=Object.assign(Object.create(null),window.pilotDictionary||{},{
  'Display language':['Zaban','زبان'],'Appearance':['Rang','ظاہری انداز'],'Light':['Roshan','روشن'],'Dark':['Gehra','گہرا'],
  'Voice recordings':['Awaaz ki recordings','آواز کی ریکارڈنگ'],'Live captions':['Bolte waqt likhai','براہ راست تحریر'],
  'Start conversation':['Guftagu shuru karein','گفتگو شروع کریں'],'Stop conversation':['Guftagu rokein','گفتگو روکیں'],
  'Mic off':['Mic band','مائیک بند'],'Stop listening':['Sunna band karein','سننا بند کریں'],
  'Common requests are understood at once. Whisper checks the rest.':['Aam hidayaat fauran samajh li jaati hain. Baqi Whisper check karta hai.','عام ہدایات فوراً سمجھ لی جاتی ہیں۔ باقی وِسپر جانچتا ہے۔'],
  'Push-to-talk is the default. Conversation keeps the microphone on until you stop it. Requires Windows echo cancellation.':['Aam tor par mic button se chalta hai. Guftagu mein mic tab tak chalta hai jab tak aap band na karein. Windows ki goonj rokne ki sahulat zaroori hai.','عام طور پر بٹن سے مائیک چلتا ہے۔ گفتگو کے دوران مائیک آپ کے بند کرنے تک چلتا ہے۔ ونڈوز میں گونج روکنے کی سہولت درکار ہے۔']
 });
 const choose=(a,b,c)=>lang==='ur'?c:lang==='roman'?b:a;
 // Sentences with a number, folder or name inside. $1 is translated when the dictionary
 // knows it and shown as it is otherwise. The first matching line wins.
 const patterns=[
  [/^1 step$/,'1 qadam','1 قدم'],[/^(\d+) steps$/,'$1 qadam','$1 اقدامات'],[/^(\d+) saved steps?$/,'$1 qadam','$1 اقدامات'],
  [/^1 file$/,'1 file','1 فائل'],[/^(\d+) files$/,'$1 files','$1 فائلیں'],[/^1 app$/,'1 app','1 ایپ'],[/^(\d+) apps$/,'$1 apps','$1 ایپس'],
  [/^Last run (.+)$/,'Aakhri baar $1','آخری بار $1'],
  [/^Found 1 file in ((?:(?!\. ).)+)\.$/,'$1 mein 1 file mili.','$1 میں 1 فائل ملی۔'],[/^Found (\d+) files in ((?:(?!\. ).)+)\.$/,'$2 mein $1 files milin.','$2 میں $1 فائلیں ملیں۔'],
  [/^Showing (\d+) of (\d+) files in ((?:(?!\. ).)+)\.$/,'$3 ki $2 mein se $1 files.','$3 کی $2 میں سے $1 فائلیں۔'],[/^No matching files in ((?:(?!\. ).)+)\.$/,'$1 mein aisi koi file nahi mili.','$1 میں ایسی کوئی فائل نہیں ملی۔'],
  [/^(\d+) skipped\.?$/,'$1 chhor di gayin.','$1 چھوڑ دی گئیں۔'],
  [/^Move 1 file$/,'1 file muntaqil karein','1 فائل منتقل کریں'],[/^Move (\d+) files$/,'$1 files muntaqil karein','$1 فائلیں منتقل کریں'],
  [/^Restore 1 file\?$/,'1 file wapas rakhein?','1 فائل واپس رکھیں؟'],[/^Restore (\d+) files\?$/,'$1 files wapas rakhein?','$1 فائلیں واپس رکھیں؟'],
  [/^Created “(.+)”$/,'“$1” folder ban gaya','”$1“ فولڈر بن گیا'],[/^Moved 1 file$/,'1 file muntaqil ho gayi','1 فائل منتقل ہو گئی'],[/^Moved (\d+) files$/,'$1 files muntaqil ho gayin','$1 فائلیں منتقل ہو گئیں'],
  [/^Opening ((?:(?!\. ).)+) on this PC\.$/,'$1 khol raha hoon.','$1 کھول رہا ہوں۔'],[/^Opened (\d+) of (\d+)$/,'$2 mein se $1 khul gayin','$2 میں سے $1 کھل گئیں'],
  [/^Requested: (.+)\. Check the window before you continue\.$/,'$1: darkhwast bhej di. Aage barhne se pehle window dekh lein.','$1: درخواست بھیج دی۔ آگے بڑھنے سے پہلے ونڈو دیکھ لیں۔'],
  [/^“Run (.+)”$/,'“$1 chalao”','”$1 چلاؤ“'],[/^Run ([^.]+)$/,'$1 chalayein','$1 چلائیں'],[/^Fill ([^.]+)$/,'$1 mein likhein','$1 میں لکھیں'],[/^Search (Google|YouTube)$/,'$1 par dhoondein','$1 پر تلاش کریں'],
  [/^Thinking with (.+)…$/,'$1 soch raha hai…','$1 سوچ رہا ہے…'],[/^Reading section (.+)$/,'Hissa $1 parh raha hoon','حصہ $1 پڑھ رہا ہوں'],[/^Writing section (.+)$/,'Hissa $1 likh raha hoon','حصہ $1 لکھ رہا ہوں'],
  // The steps and the end of a task.
  [/^open (.+) in Settings$/,'Settings mein $1 khola','سیٹنگز میں $1 کھولا'],[/^open (.+)$/,'$1 khola','$1 کھولا'],[/^click (.+)$/,'$1 dabaya','$1 دبایا'],
  [/^search (the web|YouTube) for (.+)$/,'$1 par talash kiya: $2','$1 پر تلاش کیا: $2'],[/^(type|enter) (.+) in (.+)$/,'$3 mein likha: $2','$3 میں لکھا: $2'],[/^press (.+)$/,'$1 key dabayi','$1 کلید دبائی'],
  [/^“(.+)” is in (.+)\.$/,'$2 mein “$1” likh diya.','$2 میں ”$1“ لکھ دیا۔'],[/^The results for “(.+)” are open\.$/,'“$1” ke nateeje khul gaye.','”$1“ کے نتائج کھل گئے۔'],
  [/^Asked (.+) to close\.$/,'$1 ko band hone ka keh diya.','$1 کو بند ہونے کا کہہ دیا۔'],
  [/^([^.]+) is on\.$/,'$1 on hai.','$1 آن ہے۔'],[/^([^.]+) is off\.$/,'$1 band hai.','$1 بند ہے۔'],[/^([^.]+) is open\.$/,'$1 khul gaya.','$1 کھل گیا۔'],
  [/^I could not finish this task\. Last step: (.+)$/,'Yeh kaam poora nahi ho saka. Aakhri qadam: $1','یہ کام پورا نہیں ہو سکا۔ آخری قدم: $1'],
  [/^Volume is (\d+)%\.$/,'Awaaz $1% hai.','آواز $1% ہے۔'],[/^Brightness is (\d+)%\.$/,'Roshni $1% hai.','روشنی $1% ہے۔'],
  [/^about (\d+)s left$/,'taqreeban $1 second baqi','تقریباً $1 سیکنڈ باقی'],[/^Expires in (\d+)s$/,'$1 second baqi','$1 سیکنڈ باقی'],[/^Running step (\d+)…$/,'Qadam $1 chal raha hai…','قدم $1 جاری ہے…'],
  [/^Type (a title|this line) in a fresh Notepad window\.$/,'Notepad ki nayi window mein $1 likhein.','نوٹ پیڈ کی نئی ونڈو میں $1 لکھیں۔'],[/^Save a new (text|Markdown) file in the LocalPilot folder\.$/,'LocalPilot ke folder mein nayi $1 file save karein.','لوکل پائلٹ کے فولڈر میں نئی $1 فائل محفوظ کریں۔'],
  [/^Played (.+) s$/,'$1 second suna diya','$1 سیکنڈ سنا دیا'],[/^Copied (\d+) items\. Restart LocalPilot to load them\.$/,'$1 cheezein copy ho gayin. LocalPilot dobara kholein.','$1 چیزیں نقل ہو گئیں۔ لوکل پائلٹ دوبارہ کھولیں۔'],
  [/^Remove step (\d+)$/,'Qadam $1 hatayein','قدم $1 ہٹائیں'],[/^Add input after step (\d+)$/,'Qadam $1 ke baad entry','قدم $1 کے بعد اندراج'],[/^Add text or key after step (\d+)$/,'Qadam $1 ke baad matn ya key lagayein','قدم $1 کے بعد متن یا کلید لگائیں'],[/^Position (-?\d+), (-?\d+)$/,'Jagah $1, $2','جگہ $1، $2'],
  [/^(\d+) interactions skipped\. Review before saving\.$/,'$1 qadam chhor diye gaye. Save karne se pehle dekh lein.','$1 اقدامات چھوڑ دیے گئے۔ محفوظ کرنے سے پہلے دیکھ لیں۔'],[/^(\d+) unsupported interactions skipped\. Check the steps carefully\.$/,'$1 qadam chhor diye gaye. Har qadam ghaur se dekhein.','$1 اقدامات چھوڑ دیے گئے۔ ہر قدم غور سے دیکھیں۔'],
  [/^(.+) free of (.+)$/,'$2 mein se $1 khaali','$2 میں سے $1 خالی'],[/^Built-in needs (.+) free to load on GPU$/,'Andarooni model ko GPU par $1 khaali jagah chahiye','اندرونی ماڈل کو جی پی یو پر $1 خالی جگہ چاہیے'],
  [/^Installed model files \((\d+)\)$/,'Install shuda model files ($1)','نصب شدہ ماڈل فائلیں ($1)'],[/^Missed commands \((\d+)\)$/,'Jo hidayaat samajh nahi aayin ($1)','جو ہدایات سمجھ نہیں آئیں ($1)'],
  [/^Sample test on ([^.]+)$/,'$1 par namoone ki jaanch','$1 پر نمونے کی جانچ'],[/^(.+) on disk$/,'disk par $1','ڈسک پر $1'],[/^(.+) required$/,'$1 zaroori','$1 ضروری'],
  [/^(\d+) of (\d+) tested$/,'$2 mein se $1 jaanche','$2 میں سے $1 جانچے'],[/^(\d+) correct$/,'$1 durust','$1 درست'],[/^(.+) selected for local chat\.$/,'Local chat ke liye $1 chuna gaya.','مقامی گفتگو کے لیے $1 منتخب ہوا۔'],
  [/^(.+) is unavailable\. Local chat has switched back to Built-in\.$/,'$1 dastiyab nahi. Local chat dobara andarooni model par aa gayi hai.','$1 دستیاب نہیں۔ مقامی گفتگو دوبارہ اندرونی ماڈل پر آ گئی ہے۔'],
  [/^(Urdu voice|English|Urdu|Roman Urdu): (.+)$/,'$1: $2','$1: $2'],
  [/^(.+) mode$/,'$1 mode','$1 موڈ'],[/^(.+) model$/,'$1 ka model','$1 کا ماڈل'],[/^(Use|Apply) (Built-in|Ollama|Atomic Chat|Other server)$/,'$2: $1','$2: $1'],
  [/^Stopped at step (\d+)(.*)$/,'Qadam $1 par ruk gaya$2','قدم $1 پر رک گیا$2']
 ];
 // A Latin name, path or size keeps its own reading order inside an Urdu sentence.
 const alone=text=>lang==='ur'&&/[A-Za-z]|\d \/ \d/.test(text)?'\u2068'+text+'\u2069':text;
 const known=key=>dictionary[key]?choose(key,...dictionary[key]):null;
 function phrase(key){
  const exact=known(key);if(exact!=null)return exact;
  for(const [form,roman,urdu] of patterns){
   const m=form.exec(key);
   if(m)return choose('',roman,urdu).replace(/\$(\d)/g,(_,i)=>m[i]===undefined?'':alone(phrase(m[i])))
  }
  if(/[^.]\.$/.test(key)){const bare=key.slice(0,-1),out=phrase(bare);if(out!==bare)return out+(lang==='ur'?'۔':'.')}
  return key
 }
 // Text made of several parts: lines, items after a middle dot, then whole sentences.
 function compose(text){
  const direct=phrase(text);if(direct!==text)return direct;
  for(const mark of [/(\s*\n\s*)/,/(\s+·\s+)/,/((?<=[.?!…])\s+(?=[A-Z“\d]))/]){
   const parts=text.split(mark);if(parts.length<3)continue;
   const done=parts.map((part,i)=>i%2||!part.trim()?part:compose(part));
   if(done.join('')!==text)return done.map((part,i)=>i%2||part!==parts[i]?part:alone(part)).join('')
  }
  return text
 }
 function translate(value){
   const text=String(value??''),key=text.trim();
   if(!key||lang==='en')return text;
   const hot=key.match(/^(Ctrl \+ .+?)( to talk)$/);
   const out=hot?choose('',hot[1]+' se bolein','بولنے کے لیے '+hot[1]):compose(key);
   return out===key?text:text.replace(key,()=>out)
 }
 // A message from Windows or the engine that has no translation keeps its own words.
 function problem(text){
  const out=translate(text);
  return lang==='en'||out!==text||/[\u0600-\u06ff]/.test(text)?out:choose('','Kaam mukammal nahi hua. ','کام مکمل نہیں ہوا۔ ')+text
 }
 // Digits stay Latin so that times, file dates and results look the same everywhere.
 const when=(date,format)=>new Date(date).toLocaleString(lang==='ur'?'ur-PK-u-nu-latn':lang==='roman'?'en-GB':undefined,format);
 // Names, messages and typed text belong to the person. Pages mark them with translate="no".
 const exclude='[translate=no],script,style,svg,textarea:not(#ask),[dir=auto]:not(#ask),code,kbd,pre';
 function change(el,key,val,write){
    if(!val?.trim())return;
    let memo=origins.get(el);if(!memo){memo={};origins.set(el,memo)}
    const pair=memo[key],source=pair?.out===val?pair.original:val;
    const out=translate(source);memo[key]={original:source,out};
    if(out!==val)write(out)
 }
 function walk(el){
  if(el.nodeType===3){
   if(!el.parentElement?.closest(exclude))change(el,'text',el.data,t=>el.data=t);
   return
  }
  if(el.nodeType!==1)return;
  // The hint inside a text box belongs to the app even though its value belongs to the person.
  const value=el.matches('input,textarea')&&!el.closest('[translate=no]');
  if(!value&&el.closest(exclude))return;
  for(const a of ['placeholder','title','aria-label'])if(el.hasAttribute(a))change(el,a,el.getAttribute(a),s=>el.setAttribute(a,s));
  if(value)return;
  for(const node of el.childNodes)walk(node)
 }
 function set(p={}){
   lang=['roman','ur'].includes(p?.language)?p.language:'en';theme=p?.theme==='dark'?'dark':'light';
   const doc=document.documentElement;
   doc.lang=lang==='roman'?'ur-Latn':lang;doc.dir=lang==='ur'?'rtl':'ltr';doc.dataset.theme=theme;doc.dataset.lang=lang;walk(document.body)
 }
 function settings(){
   return '<div class="appearance">'+pSelect('displayLang','Display language',[['en','English'],['roman','Roman Urdu'],['ur','اردو']],lang)+
    pSelect('displayTheme','Appearance',[['light','Light'],['dark','Dark']],theme)+'</div>'
 }
 async function apply(){
   const pref={language:$('#displayLang').value,theme:$('#displayTheme').value};
   if(pref.language===lang&&pref.theme===theme)return false;
   await rpc('voiceAppearance',pref);set(pref);return true
 }
 new MutationObserver(records=>{
   if(lang==='en')return;
   for(const r of records){if(r.type==='childList'){for(const el of r.addedNodes)walk(el)}else walk(r.target)}
 }).observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['placeholder','title','aria-label']});
 return {set,settings,apply,choose,translate,problem,when}
})();
