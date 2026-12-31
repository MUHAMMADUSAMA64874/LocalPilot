// Direct human utterances only. Produces a proposal, never paths or file operations.
// Whole tokens prevent "no" matching "notes" and "organize" matching "organized".
const fileGrammar=(()=>{
 const clean=s=>s.normalize('NFKC').toLowerCase()
  .replace(/[\u064b-\u065f\u0670\u0640\u093c\u200c\u200d]/g,'')
  .replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/ه/g,'ہ').replace(/ؤ/g,'و')
  .replace(/ँ/g,'ं').replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
 const words=new Map();
 let longest=1;
 function add(key,list){
  for(const phrase of list.split('|')){
   const n=clean(phrase);words.set(n,key);longest=Math.max(longest,n.split(' ').length);
  }
 }
 add('desktop','desktop|desk top|देस्क ताब|देस्क तोब|देस्क्टाप|دسک ٹاب|دسکٹاپ|دسک ٹاپ|دسک ٹاپر|دیسکٹاپ|ڈیسک ٹاپ|ڈیسک ٹوپ|ڈیسکٹاپ|ڈسک ٹاپ|ڈیسک ٹاپ پہ|ڈیسک ٹاپ پے|डेस्कटॉप|डेस्क टॉप|डेस्कटाप|डेस्क टाप|डेस्कटोप|डिस्क टॉप|डेस् टॉप|ڈیس ٹاپ|ڈیسک ٹاپر|ڈیس ٹاپر|डिस्क टॉपर|डेस् टापर');
 add('downloads','download|downloads|داونلوڈز|دونلوڈز|داون لوڈز|दाउन लोड़्ज|down loads|ڈاؤن لوڈز|ڈاؤن لوڈ|ڈاؤنلوڈز|ڈاؤنلوڈ|ڈاؤن لوڈس|ڈون لوڈز|डाउनलोड|डाउनलोड्स|डाउनलोडस|डाउन लोड|डाउन लोड्स|ڈان لوڈز');
 add('documents','documents|ڈاکومنٹس|ڈاکیومنٹس|ڈاکیومینٹس|ڈاکومنٹز|دستاویزات|डॉक्यूमेंट्स|डाक्यूमेंट्स|डॉक्युमेंट्स|डॉक्यूमेंटस|दस्तावेज़|दस्तावेजों|दस्तावेज़ात|दस्तावेज़ाद|दास्तावेज़ात|تاویزات|دتاویزات|ڈاکوومنٹس|डाकोमिनट्स|डाकोमनेट्स|डॉकूमेंट्स|डाकूमेंट्स|ڈاکومنٹ|डॉक्यूमेंट|दस्तबीजात');
 add('demo','demo|sample|samples|practice|ڈیمو|ڈیموں|سیمپل|نمونے|پریکٹس|डेमो|सैंपल|नमूने|प्रैक्टिस');
 add('files','file|files|फाँले|फायले|फायलें|फालें|filein|fileen|fileon|failen|فائل|فائلز|فائلین|فائلے|فائلیں|فائلوں|فائلس|فائیلیں|فایلیں|فایلز|फाइल|फ़ाइलें|फाइल्स|फाइलों|फाइले|फाईल|फाइलेँ|फाईलें');
 add('folder','folder|directory|فولڈر|فولڈَر|فولدر|फोल्डर|फ़ोल्डर');
 add('folders','folders|subfolders|sub folders|فولڈرز|فولڈروں|فولڈرس|फोल्डर्स|फोल्डरों');
 add('type','types|type|kind|kinds|file type|file types|filetype|filetype wise|type wise|typewise|categories|category|extension|extensions|format|formats|qism|qisam|kisam|kism|ٹائپ|ٹائپس|قسم|اقسام|قسموں|کیٹیگری|کیٹگری|ایکسٹینشن|ٹائپ وائز|टाइप|प्रकार|किस्म|फॉर्मेट|कैटेगरी|टाइप वाइज|एक्सटेंशन');
 add('month','month|months|monthly|month wise|monthwise|mahina|maheena|mahine|maheene|mahinay|maheenay|mahino|mahinoon|مہینہ|مہینے|مہینوں|ماہ|ماہانہ|منتھ وائز|महीना|महीने|महीनों|मासिक|मंथ वाइज');
 add('pdf','pdf|pdfs|p d f|p d fs|پی ڈی ایف|پی ڈی ایفز|پی ڈی اف|پیڈی ایف|پیڈیایف|پی ڈی یف|पी डी एफ|पीडीएफ|पीडीएफ़्स|पीडी एफ');
 add('images','images|image|tasveerein|pictures|picture|pics|photos|photo|tasveer|tasveeren|tasweeren|tasviren|tasveerein|tasweerein|tasveerain|taswerain|tasviron|tasveeron|تصویر|تصاویر|تصویریں|تصویروں|فوٹو|فوٹوز|امیجز|امیج|پکچرز|तस्वीर|तस्वीरें|तस्वीरों|फोटो|फोटोज|इमेज|इमेजेस|चित्र');
 add('docs','docs|doc|document|word files|word documents|text documents|ورڈ فائلیں|ڈاکیومنٹ|ورڈ ڈاکومنٹس|वर्ड फाइलें|डॉक्यूमेंट');
 add('spreadsheets','spreadsheet|spreadsheets|spread sheets|excel|excel sheets|workbooks|xlsx|csv|ایکسل|ایکسل شیٹس|اسپریڈ شیٹس|سپریڈ شیٹ|اسپریڈ شیٹ|एक्सेल|स्प्रेडशीट|स्प्रेडशीट्स');
 add('audio','audio|music|audio recordings|songs|آڈیو|اوڈیو|گانے|میوزک|موسیقی|ऑडियो|गाने|म्यूजिक');
 add('videos','video|videos|ویڈیو|ویڈیوز|وڈیوز|ویڈیوس|वीडियो|वीडियोज');
 add('archives','archive files|archives|zip files|zip|zips|compressed files|archive|زپ|آرکائیوز|آرکائیو|ज़िप|आर्काइव|आर्काइव्स');
 add('sort','organize|organise|sort out|arrange|sort|group|categorize|categorise|tidy|tidy up|tarteeb|तरतीप|ترتیب سے|tarteeb se|munazzam|ترتیب|منظم|آرگنائز|آرگنایز|ارگنائز|سورٹ|ساٹ|ارینج|व्यवस्थित|क्रमबद्ध|तरतीब|ऑर्गनाइज|ऑर्गेनाइज|ऑर्गनाइज़|सॉर्ट|सोर्ट|सार्ट|ग्रुप|سارٹ|سالٹ|शॉर्ट|शार्ट|सॉल्ट');
 add('separate','separate|गलग|علک|separately|split|alag|alag-alag|alag alag|الگ-الگ|अलग-अलग|جدا|الگ|الگ الگ|علیحدہ|الگ سے|अलग|अलग अलग|जुदा');
 add('new','new|naya|nayi|nya|نیا|نئی|نئے|नया|नई|नए');
 add('create','create|make|add|mkdir|bana|banao|banado|banayein|بناؤ|بناو|بنا|بنائیں|بنائیے|بنادیں|بنادو|بنانا|बना|बनाओ|बनाएं|बनाइए|बनाकर|बनाना');
 add('named','named|called|with the name|name it|naam ka|nam ka|naam se|nam se|ke naam se|ka naam|نام کا|نام سے|کے نام سے|کا نام|नाम का|नाम से|के नाम से|का नाम');
 add('summary','tell me how many|let me know how many|how many total|kul kitni|kul kitne|کل کتنی|کل کتنے|कुल कितनी|कुल कितने|how many|count|summarize|summarise|summary|file count|kitni|kitne|kitnay|gino|gin lo|tadaad|تعداد|کتنی|کتنے|کتنا|گنو|گن|خلاصہ|کاؤنٹ|कितनी|कितने|गिनो|गनो|गिन|گن لو|गिनती|संख्या|सारांश|काउंट');
 add('undo','undo|un-do|un do|undo that|انڈو کر دو|ان ڈو کر دو|revert|undo it|reverse|restore|واپس|انڈو|ان ڈو|اَن ڈو|انڈو کرو|واپس کر|واپس رکھ|wapas|wapis|vaapas|vapas|वापस|वापिस|अनडू|अन डू|पूर्ववत');
 add('back','back|put back|move back|لوٹا|लौटा');
 add('all','all|everything|sab|sari|saari|sare|saare|tamam|تمام|سب|ساری|سارے|سرا|تمام کی تمام|सब|सारी|सभी|सारे');
 add('only','only|just|sirf|siraf|bas|صرف|بس|सिर्फ|केवल|बस');
 add('do','karo|kardo|krdo|kar do|kr do|kar dein|kar den|kar dena|kar dijye|kar dijiye|do|de do|dein|dena|dijiye|rakh do|rakho|dal do|daal do|ڈال دو|ڈال دیں|डाल दो|कर सकते हैं|کر سکتے ہیں|kar sakte ho|karein|karen|kro|کرو|کر دو|کر دیں|کر دیجیے|کرنا|کردو|کردیں|کیجیے|کیجئے|کریں|دو|دیں|دے دو|دینا|دے دیں|رکھ دو|رکھیں|رکھو|لگا دو|لگا دیں|لگاؤ|لگاو|laga do|laga dein|lagao|लगा दो|लगाओ|करो|देदो|रख्दो|कर दो|कर दें|कर देना|कर दीजिए|करें|करना|दीजिए|दो|दे दो|देना|रखो|रख दो|कर दीजिये|کر دوں|कर दू|कर दूं|कर दूँ');
 add('countEnd','are there|are|there|do i have|i have|are in|hai|hain|hen|batao|bata do|ہیں|ہے|بتاؤ|بتاو|بتا دو|بتائیں|हैं|है|बताओ|बता दो|बताएं');
 add('neg','no|not|never|without|except|exclude|negative|stop|cancel|neither|don’t|dont|do not|cannot|can’t|won’t|shouldn’t|mat|nahin|nahi|nhi|nai|na|naa|ni|bina|chhor|نہیں|نہی|مت|نہ|نا|بغیر|روکو|چھوڑ|چھوڑ کر|नहीं|नही|मत|ना|न|बिना|छोड़|रुको');
 add('danger','delete|देलेट|erase|remove|wipe|empty|purge|trash|destroy|format disk|clear|clean|clean up|cleanup|permanently|unlink|overwrite|replace|rename|copy|send|upload|share|compress|unzip|extract|encrypt|hide|merge|delete karo|saaf|khali|hata|hatao|hata do|mita|mita do|khatam|صاف|خالی|ڈیلیٹ|ڈلیٹ|ڈیلیٹ کرو|ہٹاؤ|ہٹا|مٹا|مٹاؤ|حذف|ختم|ضائع|کاپی|بھیج|اپلوڈ|ری نیم|डिलीट|डिलीट करो|हटाओ|हटा|मिटा|मिटाओ|खाली|साफ|हटा दो|डिलिट|रिमूव|कॉपी|भेज|मिटाना');
 add('move','move|transfer|shift|migrate|cut|relocate|muntakil|منتقل|موو|شفٹ|کٹ|لے جاؤ|मूव|शिफ्ट|स्थानांतरित');
 add('show','show|list|find|open|search|look for|dikhao|kholo|dhundo|dhoondo|دکھاؤ|دکھاو|دکھا دو|دکھائیں|تلاش|ڈھونڈو|کھولو|کھول|दिखाओ|दिखा दो|तलाश|खोलो|ढूंढो');
 add('talk','how to|how do|how can|what if|what is|why|explain|example|about|can i|should i|i said|say|saying|can you explain|teach me|tell me how|just asking|i was|kaise|kesay|kaisy|مثال|کیسے|بارے|مطلب|سمجھاؤ|سمجھاو|اگر|جب|کیوں|कैसे|समझाओ|उदाहरण|बारे|अगर|जब|क्यों|فرق|کیا فرق|farq|difference|फर्क|अंतर');
 add('and','and|or|also|then|plus|aur|ya|phir|اور|یا|پھر|और|या|फिर');
 add('place','mein se|me se|میں سے|में से|in|on|at|under|from|par|per|pe|mein|main|me|men|سے|پر|پہ|پے|میں|کے اندر|اندر|पर|पे|में|से|के अंदर|अंदर');
 add('to','to|into|towards');
 add('by','by|according to|ke hisab se|ke hisaab se|k hisab se|kay hisab say|wise|hisab se|hisaab se|کے حساب سے|کے لحاظ سے|کے مطابق|وائز|کے حساب|کی بنیاد پر|के हिसाब से|के अनुसार|के आधार पर|की तरह');
 add('article','my|the|a|an|these|those|your|mera|meri|mere|apni|apne|mujhe|میرے|میری|میرا|میری ساری|مجھے|اپنی|اپنے|میرے لیے|मेरे|मेरी|मेरा|अपनी|अपने|मुझे|मेरे लिए');
 add('glue','jitni bhi|jitne bhi|jitni|jitne|jo bhi|jo|hain unko|hain un ko|hain inko|hain unhein|hen unko|hai unko|hain in ko|جتنی بھی|جتنے بھی|جتنی|جتنے|جو بھی|جو|ہیں ان کو|ہیں انکو|ہیں ان کو بھی|ہیں انہیں|हैं उनको|हैं उन को|हैं उन्हें|हैं उनको भी|जितनी भी|जितने भी|जितनी|जितने|जो भी|जो|of|for|by their|their|each|every|ek|aik|ka|ki|ke|ko|k|wali|wale|کو|کی|کا|کے|ایک|والی|والے|کا ایک|को|की|का|के|एक|वाली|वाले');
 add('polite','acha|accha|achha|jaldi|jaldi se|quickly|now|اچھا|جلدی|جلدی سے|अच्छा|जल्दी|जल्दी से|mujhe batao|مجھے بتاؤ|मुझे बताओ|chatgpt|chat gpt|چیٹ جی پی ٹی|चैट जीपीटी|please|kindly|plz|pls|hey|hello|ok|okay|localpilot|local pilot|bhai|yaar|yar|zara|jara|ab|ji|can you|will you|could you|would you|go ahead and|i want you to|for me|kya aap|kya tum|یار|بھائی|لوکل پائلٹ|ارے|چلو|ذرا|اب|جی|پلیز|براہ کرم|آپ|کیا آپ|یار ذرا|مجھے ذرا|कृपया|प्लीज|प्लीज़|लोकल पायलट|यार|भाई|जरा|अब|जी|आप|क्या आप');
 add('last','last|previous|the last|the previous|action|operation|change|organization|organisation|sorting|changes|moves|put|them|it|this|that|bring|last action|pichla|pichli|pichhla|pichlay|inhe|inhen|inko|unko|isey|ise|kaam|kam|انہیں|ان کو|انھیں|اسے|یہ|پچھلا|پچھلی|آخری|کام|کارروائی|تبدیلی|کر|رکھ|पिछला|पिछली|आखिरी|काम|इन्हें|इनको|इसको|उन्हें|इसे|रख|कर');
 return {clean,words,longest};
})();

// A recognizer can bend a folder or file type name. Retry only a request that the
// exact grammar rejected, and never while a new folder is being named.
const fileSounds={
 desktop:['desktop','ڈیسک ٹاپ'],downloads:['downloads','ڈاؤن لوڈز'],documents:['documents','دستاویزات'],
 files:['files','فائلیں'],images:['tasveerein','تصویریں'],videos:['videos','ویڈیوز'],folder:['folder','فولڈر']
};
// "My files got deleted" and "Notepad is not opening" describe a problem. They are for the
// chat model, which cannot run anything. A request ends with a verb such as کرو instead.
const describes=text=>/(?:^| )(?:ہے|ہیں|ہوں|ہو|تھا|تھی|تھے|گا|گی|گے|گیا|گئی|گئے|رہا|رہی|رہے|چاہیے|چاہئے|سکتا|سکتی|سکتے|ہوگا|ہوگی|ہوا|ہوئی|کروں|है|हैं|हूं|हूँ|हो|था|थी|थे|गा|गी|गे|गया|गई|गए|रहा|रही|रहे|चाहिए|होगा|होगी|हुआ|हुई|करूं|करूँ|hai|hain|hoon|tha|thi|thay|gaya|gayi|gaye|raha|rahi|rahe|chahiye|sakta|sakti|sakte|hoga|hogi|hua|hui|karun|karoon|(?:kar|ho|jaa|kha|bana|de|le)?(?:unga|ungi|ega|egi|enge))$/u.test(String(text).normalize('NFKC').toLowerCase().replace(/[!?,،۔؟।.\s]+$/u,'').replace(/\s+/gu,' '));
// "Kholo na" and "kar do na" are friendly requests. The small word at the end is no refusal.
const withoutTag=text=>String(text).replace(/(?<=(?:^|\s)(?:khol|kholo|kar|karo|do|chala|chalao|dikha|dikhao|bata|batao|gin|gino|کھول|کھولو|کر|کرو|دو|چلا|چلاؤ|دکھا|دکھاؤ|بتا|بتاؤ|گن|گنو|खोल|खोलो|कर|करो|दो|चला|चलाओ|दिखा|दिखाओ|बता|बताओ)) (?:na|naa|ना|نا)(?=[\s!?,،۔؟।.]*$)/iu,'');
// "Is it safe to delete temporary files?" asks about an action. It does not request one.
const asksAbout=text=>/^(?:is|are|was|were|does|did|what|why|who|where|when|which|should|shall|may|am)(?:'s)? /i.test(String(text).trim())&&!/how many/i.test(text);
function fileRoute(text,context={}){
 if(typeof text==='string')text=withoutTag(text);
 let exact=parseFileRoute(text,context);
 if(exact?.kind==='error'&&(describes(text)||asksAbout(text)||/^\s*(?:please )?(?:go|switch|jump|take me) to /i.test(text)))exact=null;
 const phonetic=typeof window==='undefined'?null:window.LocalPilotPhonetic;
 if(!phonetic?.word||(exact&&exact.kind!=='error')||typeof text!=='string'||text.length>200)return exact;
 const {clean,words}=fileGrammar,parts=text.normalize('NFKC').trim().split(/\s+/u);
 if(parts.length>16||parts.some(p=>['create','named','new','neg','danger','talk'].includes(words.get(clean(p.replace(/[!?,،۔؟।.]+$/u,''))))))return exact;
 const out=[];let changed=false;
 for(let i=0;i<parts.length;){
  let used=0;
  for(let n=Math.min(3,parts.length-i);n>0&&!used;n--){
   const span=parts.slice(i,i+n);
   if(words.has(clean(span.join(' ')))){out.push(span.join(' '));used=n;break}
   if(span.some(p=>words.has(clean(p))))continue;
   const key=phonetic.word(span.join(' '),fileSounds);
   if(key){out.push(fileSounds[key][0]);used=n;changed=true}
  }
  if(!used){out.push(parts[i]);used=1}
  i+=used
 }
 if(!changed)return exact;
 const again=parseFileRoute(out.join(' '),context);
 return again?.kind==='organize'&&again.mode!=='mkdir'?again:exact
}
function parseFileRoute(text,context={}){
 if(typeof text!=='string'||text.length>1200||!text.trim())return null;
 const {clean,words,longest}=fileGrammar;
 const src=text.normalize('NFKC').trim().replace(/[!?,،۔؟।.]+$/u,'').replace(/[,،]+/g,' ').replace(/\s+/gu,' ');
 const parts=src.match(/"[^"]+"|“[^”]+”|‘[^’]+’|[^\s]+/gu)||[];
 if(!parts.length||/^(?:stop|cancel|cancel it|بس|رکو|روکو|बंद करो|रुको|bas)$/u.test(clean(src)))return null;
 const tokens=[];
 for(let i=0;i<parts.length;){
  let n=Math.min(parts.length-i,longest);
  for(;n>1&&!words.has(clean(parts.slice(i,i+n).join(' ')));n--){}
  const raw=parts.slice(i,i+n).join(' '),s=clean(raw);
  tokens.push({k:words.get(s)||'?',raw,s});i+=n;
 }
 while(tokens[0]?.k==='polite')tokens.shift();
 while(tokens[tokens.length-1]?.k==='polite')tokens.pop();
 if(!tokens.length)return null;
 const roots=['desktop','downloads','documents','demo'];
 // The folder can also come last, as in "photos alag karo desktop par".
 if(tokens.length>3&&tokens[tokens.length-1].k==='place'&&roots.includes(tokens[tokens.length-2].k)&&tokens[tokens.length-3].k==='do')tokens.unshift(...tokens.splice(-2));
 const categories=['pdf','images','docs','spreadsheets','audio','videos','archives'];
 const modes=['type','month',...categories,'documents','mkdir','summary','undo'];
 const id0=roots.includes(context?.id)?context.id:'';
 const mode0=modes.includes(context?.mode)?context.mode:'';
 const prior=!!(id0||mode0);
 const has=(...keys)=>tokens.some(t=>keys.includes(t.k));
 const count=key=>tokens.filter(t=>t.k===key).length;
 const error=message=>({kind:'error',message});
 const blocked=()=>error('Nothing changed. Use one folder and one action. I can group files, count them, create a folder or undo the last file action.');
 const unsupported=()=>error('Choose Desktop, Downloads, Documents or the sample folder. Ask for one file type or group by type or month.');
 const result=(mode,id='',value='')=>({kind:'organize',id,mode,value});
 const end=tokens[tokens.length-1];
 const first=tokens[0];
 const domain=has(...roots,'files','folder','folders') || (has(...categories)&&has('sort','separate','move','danger','summary')) ||
    (prior&&has(...categories,'by','month','type','only','named','summary','do','move','danger','neg','sort','separate','create'));
 const undo=has('undo','back') && (has('files','last','move')||first.k==='undo'||prior);
 if(!domain&&!undo)return null;
 if(has('talk'))return null;
 if(has('show')&&!has('danger','move','sort','separate','create','summary','undo','back'))return null;
 // A short correction may replace a proposed filter. It cannot negate or append a command.
 if(prior&&first.k==='neg'&&/^(?:no|nahi|nahin|nhi|نہیں|نہی|नहीं|नही)$/.test(first.s)&&tokens[1]?.k==='only'&&
     [...categories,'documents'].includes(tokens[2]?.k)&&tokens.slice(3).every(t=>t.k==='files')){
  return result(tokens[2].k==='docs'?'documents':tokens[2].k,id0);
 }
 if(has('neg','danger','and')||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\\/:;|<>*]/u.test(text)||
    /(?:^|\s)\.{2,}(?:\s|$)/u.test(text)||/(?:^|\s)[a-z]+n['’]t(?:\s|$)/iu.test(text))return blocked();
 if(undo){
  if(has('?')&&!has('files',...roots))return null;
  if(has(...roots,...categories,'month','new','create','summary','type','separate','only','to','place','show','sort','folder'))return blocked();
  if(tokens.some(t=>!['undo','back','last','files','folders','article','do','glue','move','all','polite'].includes(t.k)))return null;
  if(first.k==='undo' || (has('back')&&has('last','move')) || (has('undo')&&has('files','last')&&(end.k==='do'||/^(?:انڈو کر دو|ان ڈو کر دو|انڈو کرو)$/.test(end.s))))return result('undo');
  return null;
 }
 if(has('move'))return blocked();
 if(first.s==='archive'||first.s==='zip')return error('Compressing files is not supported. I can group existing archives.');
 if(!has('create','named')&&tokens.some((t,i)=>['images','videos','audio','archives'].includes(t.k)&&
      ['in','from','under'].includes(tokens[i-1]?.s)))return unsupported();
 if(has('show')&&!has('summary'))return blocked();
 const imperative=['sort','separate','create','summary'].includes(first.k)||end.k==='do'||end.k==='create';
 const isCreate=has('create')&&has('folder','folders')||first.s==='mkdir'||(mode0==='mkdir'&&has('named'));
 const nameError=()=>error('Give one new folder name of up to 56 characters. Use letters, numbers, spaces, hyphens or underscores.');
 function allowedName(name){
  return !!name && name.length<=56 && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]*$/u.test(name)
    && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(name);
 }
 let requestedName='';
 if(isCreate){
  if(/(?:^|\s)\.{1,}(?:\s|$)/.test(text))return nameError();
  if(count('folder')>1 || count('create')>1 || count('named')>1 || has('folders','sort','separate','summary','by'))return blocked();
  let a=-1,b=-1;
  const marker=tokens.findIndex(t=>t.k==='named');
  if(marker>=0){
   const suffix=/^(?:naam |nam |ke naam|نام |کے نام|नाम |के नाम)/u.test(tokens[marker].s);
   if(suffix){
    b=marker;a=b;
    while(a>0&&!['place','article','new','folder','glue','create','do','polite'].includes(tokens[a-1].k))a--;
   }else{
    a=marker+1;b=a;
    while(b<tokens.length&&!['place','create','do','polite'].includes(tokens[b].k))b++;
   }
  }else{
   a=tokens.findIndex(t=>t.k==='?');b=a;
   if(a>=0){
    while(b<tokens.length&&tokens[b].k==='?')b++;
    // Bills ka folder means a folder named Bills.
    if(tokens[b]?.k==='glue'&&/^(?:ka|کا|का)$/u.test(tokens[b].s)&&tokens[b+1]?.k==='folder')tokens.splice(b,1);
    // Free-form names only adjacent to an explicit folder request.
    if(tokens[a-1]?.k!=='folder'&&tokens[a-1]?.s!=='mkdir'&&tokens[b]?.k!=='folder')return nameError();
   }
  }
  if(a>=0&&b>a){
   const name=tokens.slice(a,b).map(t=>t.raw).join(' ').replace(/^(?:"(.+)"|“(.+)”|‘(.+)’)$/u,'$1$2$3');
   if(!allowedName(name))return nameError();
   requestedName=name;tokens.splice(a,b-a);
  }
  if(has('?'))return nameError();
 }
 // "Documents" is a folder unless another source is named or the user specifies a filter.
 const folders=tokens.filter(t=>['desktop','demo','downloads'].includes(t.k));
 let docFilter=false;
 if(has('documents')){
  if(count('documents')>1)return blocked();
  const i=tokens.findIndex(t=>t.k==='documents');
  const filter=tokens[i-1]?.k==='only' || (folders.length>0&&tokens[i+1]?.k!=='folder'&&
     !['in','on','from','under'].includes(tokens[i-1]?.s)&&
     !['mein','me','par','per','میں','پر','में','पर'].includes(tokens[i+1]?.s));
  if(filter)docFilter=true;else folders.push(tokens[i]);
 }
 if(folders.length>1 || count('sort')>1 || count('separate')>1)return blocked();
 const source=folders[0]?.k||'';
 const id=source||id0;
 const filters=tokens.filter(t=>categories.includes(t.k)||t.k==='month'||t.k==='type').map(t=>t.k==='docs'?'documents':t.k);
 if(docFilter)filters.push('documents');
 if(filters.length>1 || (has('only')&&!filters.length&&!isCreate) || (has('to')&&!has('folders')) ||
    (has('by')&&!filters.length&&!has('summary')))return blocked();
 if(has('?')){
  if(imperative&&has('sort','separate','summary','create'))return unsupported();
  return null;
 }
 if(isCreate){
  if(has('last','countEnd','to','all')||filters.length)return blocked();
  if(!imperative&&!(mode0==='mkdir'&&has('named')))return null;
  return result('mkdir',id,requestedName);
 }
 if(has('summary')){
  if(has('sort','create','separate','last','new','to')||filters.some(f=>f!=='type'))return blocked();
  if(!has('files',...roots)&&!prior)return null;
  return result('summary',id);
 }
 if(has('last','countEnd','create','new','named','undo','back'))return null;
 if(has('sort','separate')){
  if(!imperative)return null;
  if(has('separate')&&!has('sort','files','folder','folders')&&!filters.length)return unsupported();
  if(!id&&!has('files','folder','folders')&&!filters.length)return null;
  return result(filters[0]||'type',id);
 }
 if(!prior)return null;
 if(tokens.some(t=>!['place','article','only','files','folder','glue','by','polite','type','month',...roots,...categories].includes(t.k)))return null;
 if(filters.length===1)return result(filters[0],id);
 if(source && mode0 && mode0!=='undo'){
  if(mode0==='mkdir'&&context.value&&!allowedName(context.value))return nameError();
  return result(mode0,source,mode0==='mkdir'?context.value||'':'');
 }
 return null;
}

