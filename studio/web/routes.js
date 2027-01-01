// Only direct user input reaches the action matcher. Chat output and window labels never become instructions.
const launchNames={
 downloads:'Downloads',documents:'Documents',desktop:'Desktop',pictures:'Pictures',music:'Music',videos:'Videos',drafts:'Saved drafts',
 calculator:'Calculator',explorer:'File Explorer',paint:'Paint',notepad:'Notepad',
 chrome:'Google Chrome',edge:'Microsoft Edge',settings:'Settings',display:'Display settings',sound:'Sound settings',
 spreadsheet:'LibreOffice Calc',writer:'LibreOffice Writer',impress:'LibreOffice Impress',
 word:'Word',excel:'Excel',powerpoint:'PowerPoint'
};
const pNorm=t=>String(t||'').normalize('NFKC').toLowerCase()
 .replace(/[\u064b-\u065f\u0670\u093c\u200c\u200d]/g,'').replace(/[’‘]/g,"'").replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/ه/g,'ہ')
 .replace(/[۰-۹٠-٩०-९]/g,x=>String(x.charCodeAt(0)-(x>='۰'? (x>='०'?0x966:0x6f0):0x660)))
 .trim().replace(/[!?.,،۔؟।]+$/g,'').replace(/\s+/g,' ').trim();
const launchWords={
 calculator:'calc|calculator|the calculator|کیلکولیٹر|کلکولیٹر|کیلکیولیٹر|کیلیکیولیٹر|کیلکولیٹر ایپ|कैलकुलेटर|कैलक्युलेटर|कैल्को लिटर',
 
 explorer:'files|file explorer|my computer|windows explorer|explorer|فائل ایکسپلورر|فائلیں|फाइल एक्सप्लोरर|फ़ाइल एक्सप्लोरर',
 downloads:'downloads|download|ڈاؤن لوڈ|ڈاؤن لوڈز|ڈاون لوڈز|ڈاؤنلوڈز|ڈاؤنلوڈ|ڈاؤن لوڈس|डाउनलोड|डाउनलोड्स',
 documents:'documents|my documents|ڈاکومنٹس|ڈاکیومنٹس|دستاویزات|डॉक्यूमेंट्स',
 desktop:'desktop|ڈیسک ٹاپ|ڈیسکٹاپ|डेस्कटॉप',pictures:'pictures|images|photos|تصاویر|تصویریں|تصویروں|فوٹوز|پکچرز|फोटो|तस्वीरें',
 music:'music|میوزک|موسیقی|म्यूजिक',videos:'videos|ویڈیوز|वीडियो',drafts:'drafts|saved drafts|ڈرافٹس',
 chrome:'chrome|google chrome|کروم|گوگل کروم|کروں|क्रोम|गूगल क्रोम|करोम|करूम|करूं|करूँ|करो',edge:'edge|microsoft edge|ایج|مائیکروسافٹ ایج|एज',
 paint:'paint|ms paint|پینٹ|पेंट',notepad:'notepad|note pad|نوٹ پیڈ|نوٹپیڈ|नोटपैड|नोट पैड',
 settings:'settings|windows settings|سیٹنگ|سیٹنگز|سیٹنگس|ترتیبات|सेटिंग|सेटिंग्स',sound:'sound settings|sound|ساؤنڈ سیٹنگز|آواز کی سیٹنگ|साउंड सेटिंग्स',
 display:'display settings|display|ڈسپلے سیٹنگز|डिस्प्ले सेटिंग्स',
 spreadsheet:'spreadsheet|libreoffice calc|libre office calc|calc sheet|شیٹ|سپریڈ شیٹ|اسپریڈ شیٹ|لیبر آفس کیلک|स्प्रेडशीट',
 writer:'writer|libreoffice writer|libre office writer|رائٹر|رائیٹر|राइटर',impress:'impress|libreoffice impress|libre office impress|امپریس|इम्प्रेस',
 word:'word|ms word|microsoft word|ورڈ|माइक्रोसॉफ्ट वर्ड|वर्ड',excel:'excel|ms excel|microsoft excel|ایکسل|ایکسِل|एक्सेल',
 powerpoint:'powerpoint|power point|پاور پوائنٹ|पावर पॉइंट'
};
// Speech recognizers spell the same spoken word in several ways and scripts. These
// forms are used only to retry a request that the exact grammar did not understand.
const spokenVariants={
 'کھولو':'खोल|کھول|کھول د|खो|کھولو|کھوولو|کھو لو|کھلو|कھولو|खोलो|खोल्लो|कھول لو','کھول دو':'کھول دیں|کھول دے|کھول دیجیے|کھول دیجئے|खोल दो|खोल दें|खोल दीजिए',
 'دکھاؤ':'دکھاؤ|دکھاؤو|دکھا دو|دکھائیں|دکھا دیں|दिखाओ|दिखा दो|दिखाएं|दिखा हो','تلاش کرو':'تلاش کر|तलाश कर|ڈھونڈ|ढूंढ|ڈھنڈو|ڈونڈو|تلاش کر دو|تلاش کریں|ڈھونڈو|ڈھونڈ دو|तलाश करो|तलाश कर दो|ढूंढो|ढूंडो|खोजो',
 'بتاؤ':'بتاؤ|بتاو|بتا دو|بتائیں|बताओ|बता दो|बताएं','چلاؤ':'چلاؤ|चलाओ|चला दो','رک جاؤ':'رک جاؤ|رک جاو|رک جا|روک دو|रुक जाओ|रुक जा|रोक दो|रोको|रुको',
 'میں':'में|मे|मैं','پر':'पर|پہ|पे','کا':'का','کی':'की','کے':'के','کو':'को','اور':'और','پھر':'फिर','پہلے':'पहले','بھی':'भी','سے':'से',
 'میری':'मेरी|مری','میرے':'मेरे','میرا':'मेरा','مت':'मात|मत','نہیں':'नहीं|नही|नहींन|नहिं|نہی|نہین','آج':'आज','کون سا':'कौन सा|کونسا|कौनसा','دن':'दिन','ہے':'है','ہیں':'हैं|है्ं',
 'تاریخ':'तारीख|तारिख|تا رخ','وقت':'ٹائم|टाइम|वक्त|वक़्त|समय|टैम','کیا':'क्या','ہوا':'हुआ|हुवा','کتنے':'कितने','بجے':'बजे','کتنا':'कितना',
 'فولڈر':'फॉल्डर|फोल्डर|فولٹر|फ़ोल्डर|फोल्डर|فولڈَر|فولدر','فائلیں':'फाइलें|फाइल|फाइलों|फाइले|فائلز|فائلوں','پی ڈی ایف':'پی ٹی ایف|पी डी एफ|पीडीएफ|पी डी एफ|पीडी एफ|پیڈی ایف',
 'روٹینز':'روٹینس|روٹین|روٹینیں|रोटीनस|रोटी नस|रोटीन|रूटीन|रूटीन्स|रूटीनस|रुटीन','ہسٹری':'हिस्टरी|हिस्ट्री|हिस्टॉरी|ہسٹوری|ہسٹری','تاریخچہ':'तारीखचा',
 'کروم':'کاروم|کووم|करोम|करूम|क्रोम|کرووم|کروم','ایج':'एज|ऐज','پینٹ':'पैंट|पेंट|पेन्ट|پینٹ','ورڈ':'वर्ड','ایکسل':'ایک سل|एक्सेल|एक्सल|एकसल|इक्सेल',
 'کیلکولیٹر':'कैकुलेटर|जलकुलेटर|कालकुलेटर|کالکولیٹر|کلکولیٹر|कैलकुलेटर|कैलकोलेटर|कैल्कोलेटर|कैलकोलीटर|कैल्कुलेटर|कैलक्यूलेटर|کیل کو لیٹر|کیلکو لیٹر|कैलकॉ लिटर|कैल कोलीटर','نوٹ پیڈ':'نوٹ پیٹ|नोटपैड|नोट पैड|नोट पेट|नोटपैट|नोट पैट',
 'ڈاؤن لوڈز':'डावनलोड|डाउनलोडस|डावनलोड्स|ڈان لوڈز|ڈاون لوڈز|ڈاؤن لوڈ|डाउनलोड्स|डाउन लोड्स|डाउनलोड','دستاویزات':'दस्तबीजात|दस्तावीजात|تاویزات|دتاویزات|दस्तावेजात|दस्तावेजाद|दास्तावेजात|दस्तावेज|दस्तावेजों','ڈاکومنٹس':'ڈاکومنٹ|डॉक्यूमेंट|ڈاکیومنٹ|ڈاکوں منٹس|ڈاکوومنٹس|डाको मिनट्स|डॉकू मिनट्स|डॉक्यूमेंट्स|डाकोमिनट्स|डाकोमनेट्स|डॉकूमेंट्स|डाकूमेंट्स',
 'پلیز':'پلیس|प्लीज|पलीज|पलिस','ذرا':'जरा','ساؤنڈ':'ساوونڈ|ساوڈ|साउंड','مائیکروسافٹ':'مائیکرو سافٹ|ماائیکرو سافٹ|माइक्रोसॉफ्ट','پکچرز':'پک چرز|पक चर्स|पिक्चर्स',
 'ڈیسک ٹاپ پر':'ڈیسک ٹاپر|ڈیس ٹاپر|डिस्क टॉपर|डेस् टापर','ڈیسک ٹاپ':'نیکسٹوپ|ڈییکس ٹاپ|ڈیکس ٹاپ|डेस्कटप|ڈیس ٹاپ|डेस्कटॉप|डेस्क टॉप|डिस्क टॉप|डेस् टॉप','تصویروں':'तस्वीरों','تصویریں':'तस्वीरें','تصاویر':'तसावीर|तशाविर|तसवीर','ویڈیوز':'वीडियो|वीडियोज|वेडियोज|ویڈیو','میوزک':'म्यूजिक','سیٹنگز':'सेटिंग्स|सेटिंग|سیٹنگ|سیٹنگس',
 'ضرب':'जरब|जर्ब|ذرب|زرب|سرب|सरब|गुणा','جمع':'जमा|जोड़','تقسیم':'तकसीम|भाग','منفی':'من فی|मनफी|मन्फी|मंफी','مائنس':'माइनस|माइंस|मिनस|मानेस','پلس':'प्लस|प्ल्स',
 // English number words inside Urdu speech.
 one:'ون|वन',two:'ٹو|टू',three:'تھری|थ्री',four:'فور|फोर|फॉर',five:'فائیو|فائو|فائیف|फाइव|फाइप',six:'سکس|सिक्स',seven:'سیون|सेवन',eight:'ایٹ|एट',nine:'نائن|नाइन',ten:'ٹین|टेन',
 eleven:'الیون|इलेवन',twelve:'ٹویلو|ट्वेल्व',fifteen:'ففٹین|फिफ्टीन',zero:'زیرو|जीरो|ज़ीरो',twenty:'त्वेंटी|ٹوئنٹی|ٹوینٹی|ٹوونٹی|ٹوئونٹی|ٹونٹی|ट्वेंटी',thirty:'تھرٹی|थर्टी',forty:'فورٹی|फोर्टी',fifty:'ففٹی|फिफ्टी',
 sixty:'سکسٹی|सिक्सटी',seventy:'سیونٹی|सेवंटी',eighty:'ایٹی|एटी',ninety:'نائنٹی|नाइंटी',hundred:'ہنڈریڈ|हंड्रेड|हड्रेड',thousand:'تھاؤزنڈ|تھاوزنڈ|थाउजेंड|थाउजंड'
};
const spokenKey=s=>pNorm(s).replace(/ँ/g,'ं').replace(/ؤ/g,'و').replace(/([\u093e-\u094c])[\u093e-\u094c]+/g,'$1').replace(/ं+/g,'ं').replace(/\u094d(?= |$)/g,'');
const spokenForms=new Map(Object.entries(spokenVariants).flatMap(([word,list])=>[word,...list.split('|')].map(x=>[spokenKey(x),word])));
const launchSounds=Object.fromEntries(Object.entries(launchWords).map(([id,list])=>[id,list.split('|')]));
const spokenKept=new Map();
function spokenForm(text,exactOnly=false){
 const key=(exactOnly?'1':'0')+text,kept=spokenKept.get(key);
 if(kept!=null)return kept;
 const result=writeSpoken(text,exactOnly);
 if(spokenKept.size>200)spokenKept.clear();
 spokenKept.set(key,result);return result
}
function writeSpoken(text,exactOnly){
 const parts=spokenKey(text).replace(/[،,]/g,' ').split(' ').filter(Boolean),out=[];
 const phonetic=typeof window==='undefined'?null:window.LocalPilotPhonetic;
 for(let i=0;i<parts.length;){
  let word='',used=0;
  for(let n=Math.min(3,parts.length-i);n>0&&!word;n--){word=spokenForms.get(parts.slice(i,i+n).join(' '))||'';used=n}
  // App and folder names only. The vocabulary is closed and a near tie is no match.
  for(let n=Math.min(3,parts.length-i);n>0&&!word&&!exactOnly&&phonetic?.word;n--){
   // A split name such as "केल को लीटर" may contain a small word, but never at its edges.
   if(spokenForms.has(parts[i])||spokenForms.has(parts[i+n-1]))continue;
   const id=phonetic.word(parts.slice(i,i+n).join(' '),launchSounds);
   if(id){word=launchSounds[id].find(x=>/[\u0600-\u06ff]/.test(x))||launchSounds[id][0];used=n}
  }
  out.push(word||parts[i]);i+=word?used:1
 }
 return out.join(' ')
}
// An English command heard by the Urdu or Hindi model, such as اوپن دا ڈاکیومنٹس فولڈر.
// The result is Latin text for the normal English grammar, or an empty string.
const englishVariants={'how many':'ا منی|ا مینی|ہا منی|ہو منی',open:'اوپین|اوبن|ओपेन|اوپن|ओपन',the:'تھے|थ|थे|ध|دا|دی|د|द|दी',find:'فائندہ|فائندا|فائنڈا|فاید|फाइ|फइंड|फाइंडा|فائنڈ|فائن|فوائنٹ|फाइंड|फाइन|फॉइंड|फॉइंट|फाइट',in:'اڈ|اِن|ان|इन',on:'آن|ऑन',are:'آر|आर',how:'ہاو|ہاوو|हाउ|हाऊ',many:'مینی|منی|مین|मेनी|मिनी',
 do:'ڈوٹ|डोट|ڈونٹ|ڈو|डो|डू',not:'नोट|نوٹ|ناٹ|नॉट',move:'موو|मूव|मोव',any:'اینی|एनी',send:'سینڈ|सेंड',message:'مسیج|मेसेज|میسیج|मैसेज',show:'شو|शो',my:'مائی|माय|माई',what:'واٹ|व्हहाट|وٹ|ویٹ|व्हट|वॉट|व्हाट',is:'از|इज|इसज|इ',times:'ٹائمز|टाइम्स',
 and:'اینڈ|एंड|एड',sorry:'سوری|ساری|سیاری|सॉरी|सारी|सैरी',instead:'انسٹیڈ|انسٹیٹ|इंस्टेड|इंस्टेट',please:'پلیز|प्लीज',close:'کلوز|क्लोज',delete:'ڈیلیٹ|डिलीट',time:'ٹائم|टाइम',it:'اٹ|इट',calculator:'کیلکولیٹر|कैलकुलेटर|कैलक्युलेटर',
 files:'فائلز|فائلس|फाइल्स|फॉइल्स',folder:'फॉल्डर|فولڈر|فولٹر|फोल्डर',desktop:'ڈیکسٹ|ڈیکسٹو|ڈیکس ٹاپ|डेक्स्ट|डेक्सटॉप|ڈیسک ٹاپ|ڈسٹپ|ڈیس ٹپ|ڈیسٹ اپ|ڈیسک ٹپ|डेस्कटॉप|डेस्क टॉप|डेस्कटप|डे स्टॉप|डेस्टअप',downloads:'ڈاؤن لوڈ|ڈاون لوڈ|डाउनलोड|डानलोड|ڈاؤن لوڈز|ڈاون لوڈز|ڈان لوڈز|डाउनलोड्स',
 documents:'ڈاکومنٹ|ڈاکومنٹس|ڈاکیومنٹس|ڈاکیومنٹ|डॉक्यूमेंट्स|डॉक्यूमेंट',pictures:'پکچر|पिक्चर|पिक्चर्ज|پکچرز|پکچرس|पिक्चर्स',paint:'پینٹ|पेंट|पैंट|पैट|पैट्ट',word:'ورلڈ|वर्ल्ड|ورڈ|वर्ड',excel:'ایکسل|एक्सेल',chrome:'کروم|क्रोम',report:'رپورٹ|रिपोर्ट',history:'اسٹری|स्टरी|ہسٹری|ہسٹریی|हिस्टरी|हिस्ट्री',
 routines:'روٹینز|रूटीनस|रूटीन्स',plus:'پلس|प्लस',minus:'مائنس|माइनस|मिनस',july:'جولائی|جولئے|जुलाई|जूलाई'};
const englishForms=new Map(Object.entries(englishVariants).flatMap(([word,list])=>list.split('|').map(x=>[spokenKey(x),word])));
for(const [word,list] of Object.entries(spokenVariants))if(/^[a-z]+$/.test(word))for(const x of list.split('|'))englishForms.set(spokenKey(x),word);
const englishStarts=new Set(['open','find','show','how','do','what','please','close','delete']);
function spokenEnglish(text){
 if(/[a-z]/i.test(text)||text.length>200)return '';
 const parts=spokenKey(text).replace(/[،,]/g,' ').split(' ').filter(Boolean),out=[];let known=0;
 for(let i=0;i<parts.length;){
  let word='',used=1;
  for(let n=Math.min(2,parts.length-i);n>0&&!word;n--){word=englishForms.get(parts.slice(i,i+n).join(' '))||'';used=n}
  if(word)known++;
  out.push(word||parts[i]);i+=word?used:1
 }
 // Find is often heard as five when a number follows.
 if(out[0]==='five'&&out.length>3&&out.includes('in'))out[0]='find';
 return out.length&&englishStarts.has(out[0].split(' ')[0])&&known>=2&&known*3>=out.length*2?out.join(' '):''
}
// Enough English verbs and small words to let Whisper decode the same audio as English.
// App names, folders and please are also normal Urdu speech, so they do not count.
const englishOnly=new Set(['open','find','how','how many','many','do','not','move','any','send','show','my','what','times','and','sorry','instead','close','are','it','is','the','on']);
function soundsEnglish(text){
 const parts=spokenKey(text).split(' ').filter(Boolean);
 const n=parts.filter(x=>englishOnly.has(englishForms.get(x))&&!/^(?:دا|دی|د|از|آر|نوٹ|ا|ہ|इ|द|दी|थे|थ|ध)$/.test(x)).length;
 return n>=2||(n===1&&parts.length<=3)
}
// Show a Hindi transcript in the Urdu alphabet when Urdu is the chosen language,
// and a plain English request in English.
function urduScript(text){
 const english=spokenEnglish(text);
 if(english&&!/[\u0600-\u097f]/.test(english))return english;
 if(!/[\u0900-\u097f]/.test(text))return text;
 const letters={'क':'ک','ख':'کھ','ग':'گ','घ':'گھ','ङ':'ن','च':'چ','छ':'چھ','ज':'ج','झ':'جھ','ञ':'ن','ट':'ٹ','ठ':'ٹھ','ड':'ڈ','ढ':'ڈھ','ण':'ن','त':'ت','थ':'تھ','द':'د','ध':'دھ','न':'ن','प':'پ','फ':'پھ','ब':'ب','भ':'بھ','म':'م','य':'ی','र':'ر','ल':'ل','व':'و','श':'ش','ष':'ش','स':'س','ह':'ہ',
  'अ':'ا','आ':'آ','इ':'ا','ई':'ای','उ':'ا','ऊ':'او','ए':'اے','ऐ':'اے','ओ':'او','औ':'او','ऑ':'آ','ा':'ا','ी':'ی','ू':'و','ो':'و','ौ':'و','ॉ':'ا','ि':'','ु':'','्':'','ँ':'ں','़':''};
 const numbers=hindiNumbers.map(spokenKey);
 return spokenForm(text,true).split(' ').map(word=>numbers.indexOf(word)>10?String(numbers.indexOf(word)):word).map(word=>word.normalize('NFD').replace(/ज\u093c/g,'ز').replace(/फ\u093c/g,'ف').replace(/ख\u093c/g,'خ').replace(/ग\u093c/g,'غ').replace(/क\u093c/g,'ق').replace(/ड\u093c/g,'ڑ').replace(/ढ\u093c/g,'ڑھ')
  .replace(/ं(?=.)/gu,'ن').replace(/ं/gu,'ں').replace(/[ेै](?=.)/gu,'ی').replace(/[ेै]/gu,'ے').replace(/[\u0900-\u097f]/g,c=>letters[c]??'')).join(' ')
}
function appId(t){
 t=pNorm(t).replace(/^(?:(?:the|my|mera|meri|mere|میرا|میرے|میری|मेरा|मेरे|मेरी) )+/,'').replace(/ (?:ka |کا |का )?(?:folder|فولڈر|फोल्डर|app|ایپ|ऐप|browser|براؤزر|ब्राउज़र)$/,'');
 const simple=x=>/[\u0600-\u06ff]/.test(x)?x.replaceAll(' ',''):x;
 return Object.keys(launchWords).find(k=>launchWords[k].split('|').some(x=>simple(pNorm(x))===simple(t)))
}
function openId(s,bare){
 const core=s.replace(/^(?:open|start|launch|show|go to|کھولو|کھولیں|खोलो|اوپن|ओपन) /,'')
  .replace(/ (?:کو |ko |को )?(?:khol(?:o|en|ein|na|iye| do| dein| den| dijiye| dijiyega| dena| kar do| ke do)?|open (?:kar dijiye|kar dena|karo|kardo|kar do|karein|karen|kar dein|kar den|karna)|(?:start|run|launch|shuru) (?:karo|kardo|kar do|karein|karen)|chalao|chala do|chala dein|chala den|کھولو|کھولیں|کھول دو|کھول دیجئے|کھول دیں|کھول دے|کھول دیجیے|کھول دینا|کھول کر دو|کھولنا|اوپن کرو|اوپن کر دو|اوپن کریں|اوپن کر دیں|شروع کرو|شروع کریں|شروع کر دو|چلاؤ|چلاو|چلا دو|چلا دیں|چلائیں|खोलो|खूलो|खोल दो|खोलें|खोल दीजिए|खोल दें|खोलना|ओपन करो|ओपन करें|ओपन कर दो|शुरू करो|चलाओ|चला दो|चला दें)$/,'');
 return (bare||core!==s)?appId(core):'';
}
const routeFolders=['downloads','desktop','documents','pictures','music','videos','drafts'];
const hindiNumbers=('शून्य एक दो तीन चार पांच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस '+
 'बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस '+
 'चालीस इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ '+
 'साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी '+
 'अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे').split(' ');
// The voice list above follows pronunciation. People and speech models also write these.
const urduNumbers=Object.fromEntries(('نو 9 چھہ 6 تئس 23 تیئیس 23 ستائس 27 انتیس 29 اکتیس 31 ترپن 53 چون 54 اکسٹھ 61 باسٹھ 62 تریسٹھ 63 ترسٹھ 63 چونسٹھ 64 پینسٹھ 65 چھیاسٹھ 66 سڑسٹھ 67 اڑسٹھ 68 انہتر 69 ستر 70 '+
 'اکہتر 71 بہتر 72 تہتر 73 چوہتر 74 پچھتر 75 پچہتر 75 چھہتر 76 چھیتر 76 ستتر 77 اٹھتر 78 اٹھہتر 78 اناسی 79 اسی 80 اکیاسی 81 بیاسی 82 تراسی 83 تریاسی 83 چوراسی 84 پچاسی 85 چھیاسی 86 ستاسی 87 اٹھاسی 88 نواسی 89 '+
 'نوے 90 اکیانوے 91 اکانوے 91 بانوے 92 ترانوے 93 تریانوے 93 چورانوے 94 پچانوے 95 چھیانوے 96 ستانوے 97 اٹھانوے 98 ننانوے 99').split(' ').reduce((rows,x,i,all)=>i%2?rows:[...rows,[pNorm(x),+all[i+1]]],[]));
// Roman Urdu has no fixed spelling. Compare a reduced form: pachees, pachis and pachhees are one word.
const romanKey=w=>w.replace(/ee|ii|ea/g,'i').replace(/oo|uu/g,'u').replace(/([kgcjtdpb])h+/g,'$1').replace(/(.)\1+/g,'$1').replace(/h$/,'');
const romanNumbers=new Map(('sifar ek do teen char panch chhe saat aath nau das gyarah barah terah chaudah pandrah solah satrah atharah unnees bees ikkees baees teees chaubees pachees chhabees sattaees atthaees untees tees ikattees battees taintees chauntees paintees chhattees saintees artees untalees '+
 'chalees iktalees bayalees taintalees chawalees paintalees chhiyalees saintalees artalees unchaas pachaas ikyawan bawan tirpan chawan pachpan chhappan sattawan atthawan unsath saath iksath basath tirsath chaunsath painsath chhiyasath sarsath arsath unhattar sattar ikhattar bahattar tihattar chauhattar pachhattar chhihattar satattar athattar unasi '+
 'assi ikyasi bayasi tirasi chaurasi pachasi chhiyasi sattasi atthasi nawasi nawway ikyanway banway tiranway chauranway pachanway chhiyanway sattanway atthanway ninyanway').split(' ').map((w,i)=>[romanKey(w),i]).filter(([w])=>w!=='do'));
for(const [w,n] of Object.entries({nabbe:90,nabay:90,naway:90,navve:90,unnis:19,baais:22,bais:22,teis:23,teyis:23,tees:30,chaalees:40,pachas:50,saath:60,assi:80}))romanNumbers.set(romanKey(w),n);
romanNumbers.delete('sat');
const smallNumbers=['zero|صفر|शून्य|सिफर','one|ek|ایک|एक','two|do|دو|दो','three|teen|تین|तीन','four|char|چار|चार','five|panch|پانچ|पांच','six|chhe|چھ|چھے|छह|छः|छ|छे','seven|saat|سات|सात','eight|aath|آٹھ|آٹ|आठ','nine|nau|نو|नौ','ten|das|دس|दस'].map(x=>x.split('|').map(pNorm));
const hundreds=new Set(['سو','सौ','sau','hundred']),thousands=new Set(['ہزار','हजार','hazar','hazaar','thousand']);
// دو سو چار becomes 204. A digit string stays as it is.
function joinNumbers(words){
 // Two zero four, read digit by digit.
 if(words.length>1&&words.length<7&&words.every(w=>/^\d$/.test(w))&&words.includes('0'))return [words.join('')];
 const out=[],value=i=>/^\d{1,2}$/.test(words[i]??'')?+words[i]:null;
 for(let i=0;i<words.length;){
  let total=0,j=i,scaled=false;
  for(const [names,size] of [[thousands,1000],[hundreds,100]]){
   if(value(j)!=null&&names.has(words[j+1])){total+=value(j)*size;j+=2;scaled=true}
   else if(names.has(words[j])){total+=size;j++;scaled=true}
  }
  if(!scaled){
   // One twenty five and twenty twenty six are how English years and hundreds are often said.
   if(/^(?:[1-9]|19|20)$/.test(words[i])&&/^[2-9]\d$/.test(words[i+1]??'')&&value(i+2)==null){out.push(words[i]+words[i+1]);i+=2;continue}
   out.push(words[i++]);continue
  }
  if(value(j)!=null)total+=value(j++);
  out.push(String(total));i=j
 }
 return out
}
function numberWords(s){
 return joinNumbers(normalizeMathWords(s).split(' ').map(v=>{const i=smallNumbers.findIndex(k=>k.includes(v));return i>=0?String(i):/^[a-z]+$/.test(v)&&romanNumbers.has(romanKey(v))?String(romanNumbers.get(romanKey(v))):v})).join(' ')
}
function normalizeMathWords(s){
 const low='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
 const high='zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
 const literals=typeof unitsUrdu==='undefined'?[]:unitsUrdu.map(pNorm);
 const hindi=hindiNumbers.map(pNorm),plain=w=>w.replace(/ँ/g,'ं');
 const words=s.replace(/([a-z])-([a-z])/g,'$1 $2').split(' '),out=[];
 for(let i=0;i<words.length;i++){
    const word=words[i],n=low.indexOf(word),tens=high.indexOf(word),ur=literals.indexOf(word)>=0?literals.indexOf(word):Object.hasOwn(urduNumbers,word)?urduNumbers[word]:hindi.indexOf(plain(word));
    if(n>=0)out.push(n);
    else if(tens>=2){
      const ones=low.indexOf(words[i+1]);
      if(ones>0&&ones<10){out.push(tens*10+ones);i++}
      else out.push(tens*10)
    }else out.push(ur>=0?ur:word)
 }
 return out.join(' ')
}
const mathWords={
 '*':'multiply by|multiplied by|times|into|x|ضرب|زرب|ذرب|گنا|गुणा|इंटू|जरब|guna|zarb|zarab',
 '/':'divided by|divide by|تقسیم|भाग|तकसीम|taqseem|taqsim',
 '+':'plus|پلس|جمع|प्लस|जोड़|जोड|जमा|jama',
 '-':'minus|مائنس|منفی|مائینس|माइनस|मनफी|घटा|manfi|tafreeq|تفریق'
};
const mathForms=Object.entries(mathWords).map(([op,list])=>[op,new RegExp(' (?:'+pNorm(list)+') ')]);
const mathEnds=/ (?:ka hisab karo|(?:کا )?حساب کرو|(?:karo|kar do|کرو|کر دو|کریں|करो|कर दो)|(?:(?:barabar|برابر|बराबर) )?(?:kitna|kitne|kitni|کتنا|کتنے|کتنی|कितना|कितने|कितनी|kya|کیا|क्या)(?: (?:hota|hote|banta|bante|ہوتا|ہوتے|بنتا|بنتے|होता|होते|बनता))?(?: (?:hai|hain|hen|hua|hue|ہے|ہیں|ہوا|ہوئے|है|हैं|हुआ))?|equals(?: what)?)$/u;
// Only convert named units with a fixed ratio. A clock question, a price,
// or a request with an extra clause must stay with the chat model.
// Give each family its own base unit. Calendar months have no fixed length
// in days, and weight cannot be converted to volume without a density.
const fixedUnits=new Map();
for(const [family,scale,urdu,names] of [
 ['time',604800,'ہفتے','week weeks hafta hafte haftay hafton ہفتہ ہفتے ہفتوں'],
 ['time',86400,'دن','day days din دن'],
 ['time',3600,'گھنٹے','hour hours ghanta ghante ghantay ghanton گھنٹہ گھنٹے گھنٹوں'],
 ['time',60,'منٹ','minute minutes منٹ'],
 ['time',1,'سیکنڈ','second seconds سیکنڈ'],
 ['calendar',12,'سال','year years sal saal سال'],
 ['calendar',1,'مہینے','month months mahina maheena mahine maheene mahinay maheenay مہینہ مہینے'],
 ['count',12,'درجن','dozen darjan درجن'],
 ['count',1,'چیزیں','items pieces cheezen cheezein cheezain چیزیں'],
 ['length',100000,'کلومیٹر','km kilometer kilometers kilometre kilometres کلومیٹر'],
 ['length',100,'میٹر','meter meters metre metres میٹر'],
 ['length',1,'سینٹی میٹر','cm centimeter centimeters centimetre centimetres'],
 ['mass',1000,'کلوگرام','kg kilo kilos kilogram kilograms کلو کلوگرام'],
 ['mass',1,'گرام','gram grams گرام'],
 ['volume',1000,'لیٹر','liter liters litre litres لیٹر'],
 ['volume',1,'ملی لیٹر','ml milliliter milliliters millilitre millilitres']
])for(const alias of names.split(' '))fixedUnits.set(pNorm(alias),{family,scale,urdu});
const spokenQuantities=new Map([
 ['a',1],['an',1],['aik',1],
 ['pau',0.25],['pao',0.25],['quarter',0.25],['پاو',0.25],['پاؤ',0.25],
 ['aadha',0.5],['aadhe',0.5],['adha',0.5],['adhe',0.5],['half',0.5],['آدھا',0.5],['آدھے',0.5],
 ['derh',1.5],['dedh',1.5],['ڈیڑھ',1.5]
]);
function fixedQuantity(text){
 const local=text.match(/^(\S+) (\S+) (?:(?:mein|main|me|میں) )?(?:kitne|kitnay|kitni|کتنے|کتنی) (\S+)(?: (?:ka|کا))?(?: (?:hot[iae]|hotay|ہوتا|ہوتے|ہوتی))?(?: (?:hai|hain|hen|ہے|ہیں))?$/u);
 const first=text.match(/^(?:kitne|kitnay|kitni) (\S+) (\S+) (\S+) (?:mein|main|me)(?: hai[n]?)?$/)
  ||text.replace(/ in (half|quarter) an? /,' in $1 ').match(/^how many (\S+)(?: are there| are)? in (\S+) (\S+)$/);
 if(!local&&!first)return null;
 const [amount,from,to]=local?local.slice(1):[first[2],first[3],first[1]];
 const source=fixedUnits.get(from),target=fixedUnits.get(to);
 if(!source||source.family!==target?.family)return null;
 const factor=source.scale/target.scale;
 if(!Number.isInteger(factor))return null;
 const n=/^\d{1,7}(?:\.\d{1,4})?$/.test(amount)?Number(amount):spokenQuantities.get(amount);
 if(n===undefined)return null;
 const scale=Number.isInteger(n)?1:10000,scaled=Math.round(n*scale)*factor;
 if(!Number.isSafeInteger(scaled))return null;
 return {kind:'math',expr:n+' * '+factor,shownOnly:true,result:n+' '+from+' = '+scaled/scale,unit:to,unitUrdu:target.urdu}
}
// Only unwrap a requested answer format around arithmetic. Never pass the
// stripped text through app, file or approval routing.
function romanCalculation(s){
 if(s.length>200||!/\b(?:roman urdu|jumla)\b/.test(s)||/[^\x20-\x7e×÷]/u.test(s))return null;
 const question=s.replace(/^roman urdu (?:mein|main|me)(?: (?:batao|jawab do|samjhao|(?:ek |aik )?(?:mukammal |poora |pura )?jumla likho))?[,:]? /,'')
  .replace(/[?.,!]? (?:roman urdu (?:mein|main|me)(?: (?:batao|jawab do|samjhao))?|(?:roman urdu (?:mein|main|me) )?(?:ek |aik )?(?:mukammal |poora |pura )?jumla likho)$/,'');
 if(question===s)return null;
 const r=pilotMath(question);
 if(r?.kind!=='math')return r;
 const [input,value]=r.result.split(' = ');
 if(!r.unit)return {...r,shownOnly:true,sentence:input+' ka jawab '+value+' hai.'};
 const [word,measure]=question.replace(/^(?:kitne|kitnay|kitni) \S+ /,'').split(' ');
 const supplied=fixedUnits.has(measure)?word+' '+measure:input;
 const subject=supplied.replace(/^aa?dha /,'aadhe ').replace(/ (ghant|haft)a$/,' $1ay').replace(/^./,x=>x.toUpperCase());
 const feminine=fixedUnits.get(r.unit).family==='count';
 const ends=value==='1'?(feminine?'hoti hai':'hota hai'):(feminine?'hoti hain':'hote hain');
 const sentence=subject+' mein '+value+' '+r.unit+' '+ends+'.';
 return {...r,shownOnly:true,sentence}
}
function pilotMath(s){
 let t=s.replace(/^(?:(?:calculate|what is|what's|whats|calculator|calc|how much is|solve|کیلکولیٹر|کلکولیٹر|حساب|حساب کرو|کیا ہے|کتنا ہے|कैलकुलेटर|कितना है|(?:kitna|kitne) (?:hota|hote) (?:hai|hain)|mein|me|میں|में) )+/,'')
  .replace(/ ?= ?\??$/,'').replace(mathEnds,'').replace(/ (?:ko|کو|को) /g,' ');
 // Add 12 and 13, 12 aur 13 jama, and take 20 from 50.
 let m=t.match(/^(?:add|sum|(multiply)) (.+?) (?:and|by|to|with) (.+)$/)||t.match(/^()(.+?) (?:aur|اور|और|and) (.+?) (?:jama|جمع|जमा|जोड)$/u);
 if(m)t=m[2]+(m[1]?' * ':' + ')+m[3];
 m=t.match(/^(.+?) (?:aur|اور|और) (.+?) (?:zarb|ضرب|गुणा|जरब)$/u);if(m)t=m[1]+' * '+m[2];
 m=t.match(/^subtract (.+?) from (.+)$/);if(m)t=m[2]+' - '+m[1];
 m=t.match(/^(.+?) (?:mein se|me se|میں سے|में से) (.+?) (?:manfi|minus|nikalo|ghatao|منفی|نکالو|گھٹاؤ|घटाओ|निकालो)$/u);if(m)t=m[1]+' - '+m[2];
 for(const [op,form] of mathForms)t=t.replace(form,' '+op+' ');
 t=t.replace(/×|(?<=\d) ?x ?(?=\d)/g,'*').replace('÷','/').replace(/(?<=\d),(?=\d{3}(?:\D|$))/g,'');
 t=numberWords(t.replace(/ (?:rupees|rupay|rupaye|rupe|rs|روپے|روپیے|रुपये|रुपए)(?= )/gu,''));
 // ضرب between two numbers is often heard as ذرا.
 if(/^\d+ (?:ذرا|زرا|ज़रा|जरा|जर) \d+$/.test(t))t=t.replace(/ \S+ /,' * ');
 const number='(\\d{1,7}(?:\\.\\d{1,4})?)';
 const conversion=fixedQuantity(t);if(conversion)return conversion;
 // Reduce a complete spoken fraction to a single ordinary calculation.
 t=t.replace(/^half of (.+)$/,'$1 / 2').replace(/^(?:a )?quarter of (.+)$/,'$1 / 4').replace(/^double (.+)$/,'$1 * 2')
  .replace(/ (?:ka|کا|का) (?:aa?dhaa?|آدھا|आधा)$/u,' / 2')
  .replace(/ (?:ka|کا|का) (?:cha?uthai|chothai|چوتھائی|चौथाई)$/u,' / 4')
  .replace(/ (?:ka|کا|का) (?:dugna|doguna|2 guna|دگنا|دوگنا|2 گنا|दोगुना)$/u,' * 2');
 m=new RegExp('^'+number+' ?(?:%|percent|per cent|فیصد|प्रतिशत|फीसदी) (?:of|ka|کا|का) '+number+'$').exec(t);
 let a,b,op,shown;
 if(m){a=+m[1];b=+m[2];op='%';shown=m[1]+'% of '+m[2]}
 else if((m=new RegExp('^'+number+' (?:ka|کا|का) '+number+' ?(?:%|percent|per cent|فیصد|प्रतिशत|फीसदी)$').exec(t))){a=+m[2];b=+m[1];op='%';shown=m[2]+'% of '+m[1]}
 else{
  m=new RegExp('^(-?)'+number+'\\s*([+\\-*/])\\s*'+number+'$').exec(t);
  if(!m)return null;
  a=+m[2]*(m[1]?-1:1);b=+m[4];op=m[3];shown=a+' '+op+' '+b
 }
 const n=op==='%'?a*b/100:op==='+'?a+b:op==='-'?a-b:op==='*'?a*b:a/b;
 if(!Number.isFinite(n))return {kind:'error',message:'Division by zero is undefined.'};
 // The Calculator preview accepts two whole numbers of up to four digits.
 const plain=op!=='%'&&[a,b].every(v=>Number.isInteger(v)&&v>=0&&v<10000);
 return {kind:'math',expr:a+' '+op+' '+b,...(plain?{}:{shownOnly:true}),result:shown+' = '+String(Number(n.toPrecision(12))).slice(0,24)}
}
// Greetings, politeness and small words around a request that the grammar already knows:
// "yaar jaldi se Chrome kholo", "could you open Paint for me", مجھے ورڈ کھولنا ہے. Only a
// known app or folder name is moved, so an ordinary sentence comes back unchanged.
const opening=/^(?:hey|hi|arre|arrey|arey|are|oye|ارے|اوئے|अरे|ओए|hello|ok|okay|so|now|well|please|plz|kindly|just|local ?pilot|bhai(?: jaan| jan)?|bhaiya|yaar|yar|zara|acha|accha|achha|ab|abhi|chalo|suno|jaldi(?: se)?|ek (?:dafa|baar|bar)|یار|بھائی(?: جان)?|اچھا|اب|ابھی|چلو|سنو|جلدی(?: سے)?|ایک (?:دفعہ|بار)|ذرا|لوکل پائلٹ|پلیز|مہربانی کر کے|यार|भाई|अच्छा|अब|अभी|चलो|सुनो|जल्दी(?: से)?|एक बार|जरा|प्लीज|कृपया|लोकल पायलट)[,،]? (?=\S)/u;
const closing=/[,،]? (?:please|plz|for me|now|right now|yaar|yar|bhai|jaldi(?: se)?|abhi|thanks|thank you|zara|پلیز|یار|بھائی|جلدی(?: سے)?|ابھی|ذرا|यार|भाई|जल्दी(?: से)?|अभी|जरा|प्लीज)$/u;
function everyday(s){
 let t=withoutTag(s),before,m;
 do{before=t;t=t.replace(opening,'').replace(closing,'')}while(t!==before);
 t=t.replace(/^(?:can|could|would|will) (?:you|u) (?:please |kindly |just )*/,'').replace(/^(?:i (?:want|need|would like|wish) to|i'd like to|let me|let's|help me(?: to)?) /,'')
  .replace(/^(?:mujhe|mujhay) (?:batao|bata do|bataen) /,'').replace(/^(?:مجھے|मुझे) (?:بتاؤ|بتاو|بتا دو|बताओ) /u,'')
  .replace(/ (?:wala|wali|والا|والی|वाला|वाली)(?= (?:folder|app|فولڈر|ایپ|फोल्डर|ऐप))/u,'')
  .replace(/ (?:to|toh|hi|dono|donon|تو|ہی|دونوں|तो|ही|दोनों)(?= (?:khol|chala|open|کھول|چلا|اوپن|खोल|चला|ओपन))/u,'')
  .replace(/ (?:batana|بتانا|बताना)$/u,' batao').replace(/ (?:dhoondna|dhundna|dhoondhna)$/,' dhoondo').replace(/ تلاش کرنا$/u,' تلاش کرو').replace(/ ڈھونڈنا$/u,' ڈھونڈو').replace(/ (?:ढूंढना|तलाश करना)$/u,' ढूंढो');
 const open=name=>name&&appId(name)?'open '+name:'';
 return (m=t.match(/^(?:i (?:need|want)|bring up|pull up|get me|give me|take me to|go to|switch to|jump to|show me|run) (.+)$/))&&open(m[1])
  ||(m=t.match(/^(?:(?:mujhe|mujhay|main|mein|میں|مجھے|ہمیں|मुझे|मैं) )?(.+?) (?:(?:ko|کو|को) )?(?:kholna|kholni|chalana|chalani|کھولنا|کھولنی|چلانا|چلانی|खोलना|खोलनी|चलाना)(?: (?:hai|he|hy|ہے|है|chaht[ai] h(?:oo|u)n|چاہتا ہوں|چاہتی ہوں|चाहता हूं|चाहती हूं))?$/u))&&open(m[1])
  ||(m=t.match(/^(?:(?:kya|کیا|क्या) )?(?:(?:aap|ap|tum|آپ|تم|आप|तुम) )?(.+?) (?:khol|open kar|chala|کھول|اوپن کر|چلا|खोल|ओपन कर|चला) (?:sakt[eiay]+|سکتے|سکتی|سکتا|सकते|सकती|सकता|do ge|den ge|dein ge|دو گے|دیں گے|दोगे|देंगे)(?: (?:hain|hen|ho|hai|ہیں|ہو|ہے|हैं|हो|है))?$/u))&&open(m[1])
  ||(m=t.match(/^(.+?) (?:mein|me|pe|par|per|میں|پر|پہ|में|पर|पे) (?:jao|chalo|jana|le chalo|جاؤ|جاو|چلو|लाओ|जाओ|चलो)$/u))&&open(m[1])
  ||(m=t.match(/^(.+?) (?:dikhao|dikha do|دکھاؤ|دکھاو|دکھا دو|دکھائیں|दिखाओ|दिखा दो|दिखाएं)$/u))&&(routeFolders.includes(appId(m[1]))?appId(m[1])+' mein files dikhao':open(m[1]))
  ||t
}
// Draft only the event that was supplied. There is no alarm service.
function romanReminder(raw){
 if(raw.length>200||/[\r\n]/.test(raw)||!/\b(?:reminder|yaad(?:dihani)?)\b/i.test(raw))return null;
 const text=raw.trim().replace(/[.!?]+$/,'').replace(/^(?:please |roman urdu (?:mein|main|me)[,:]? )/i,'');
 if(/\b(?:kaise|kyun|kyon|matlab|tarjuma|translate|explain)\b/i.test(text))return null;
 if(/\b(?:reminder(?: set)?|yaad) (?:na|nahi[n]?|nhi|mat) (?:lagao|lagana|karna|karo|dilana|dilao)$/i.test(text))return {kind:'noAction'};
 if(/\b(?:nahi[n]?|nhi|mat|na|naa|ni|nai|never|dont|not)\b/i.test(text))return null;
 const draft=text.match(/^([a-z0-9][a-z0-9 :'’-]{0,99}) (?:ke|k) (?:liye|lie|liay) (?:(?:ek|aik) )?(?:(?:chh?oti|short) )?(?:yaad[ -]?dihani|reminder) (?:likho|likh do|likh dein)$/i);
 if(draft){
   const event=draft[1].trim();
   return {kind:'reminder',draft:event[0].toUpperCase()+event.slice(1)+' yaad rakhein.'}
 }
 if(/(?:^| )(?:reminder|yaad[ -]?dihani) (?:set (?:karo|kar ?do|kar dena)|laga (?:do|dena)|lagao)(?: (?:ke|ki) .+)?$/i.test(text)
   ||/(?:^| )yaad (?:dilaa?o|dilana|dila (?:do|dena|dein))(?: mujhe)?(?: (?:ke|ki) .+)?$/i.test(text))return {kind:'reminder'};
 return null
}
function pilotRoute(raw,session,selection){
 const reminder=romanReminder(raw);if(reminder)return reminder;
 const exact=parsePilotRoute(raw,session,selection);
 if(!['chat','error'].includes(exact.kind)||String(raw).length>200)return exact;
 let seen=pNorm(raw);
 for(const listed of [true,false]){
  const plain=spokenForm(raw,listed);
  if(plain===seen)continue;
  seen=plain;
  const again=parsePilotRoute(plain,session,selection);
  // Never reach an approval, a typed command or a web search through a corrected spelling.
  if(['chat','error','confirm','record','command','web','control'].includes(again.kind))continue;
  // A listed spelling is exact. A name matched only by its sound still needs a review.
  return listed||again.kind!=='open'?again:{...again,review:true}
 }
 for(const [plain,listed] of [[pNorm(raw),true],[spokenForm(raw,true),true],[spokenForm(raw),false]]){
  const request=everyday(plain);
  if(request===plain)continue;
  const again=parsePilotRoute(request,session,selection);
  // Approvals, typed text and web searches are never reached this way either.
  if(!['open','batch','files','time','date','math','library','history','routine','noAction','stop'].includes(again.kind))continue;
  return listed||again.kind!=='open'?again:{...again,review:true}
 }
 // The last word is often cut off when the button is released early: ڈاؤن لوڈز میں اسامہ ڈ.
 const cut=spokenForm(raw).match(/^(.+?) (?:میں|mein) ([^ ]{2,}(?: [^ ]{2,}){0,2})(?: [^ ])?$/);
 if(cut&&!describes(raw)&&!/(?:^| )(?:کیا|کون|کتن|کیسے|کیوں|سے|کر|کرو|دو|kya|kaun|kitn|kaise|kyun|se|kar|karo|do)/.test(cut[2])){
  const id=appId(cut[1]);
  if(routeFolders.includes(id))return {kind:'files',id,value:cut[2]==='پی ڈی ایف'?'pdf':cut[2]}
 }
 return exact
}
function parsePilotRoute(raw,session,selection){
 let text=raw.trim();
 let s=pNorm(text).replace(/^(?:(?:local ?pilot|لوکل پائلٹ|hey|please|plz|bhai|zara|ذرا|براہ کرم|پلیز|مجھے|मुझे|प्लीज|कृपया)[,،]? )+/,'').replace(/ (?:please|پلیز|پلیز جی|plz)$/,'');
 if(/^(?:stop|cancel|cancel it|(?:stop|cancel)(?: (?:it|this|that|now|talking|speaking|karo|kar do))|be quiet|quiet|silence|رکو|روکو|رکیں|رکیے|رک|بس|بند کرو|رک جاؤ|رک جاو|رک جائیں|بس کرو|بس کر دو|بس کریں|چپ|چپ کرو|چپ رہو|چپ ہو جاؤ|چپ ہو جاو|خاموش|خاموش ہو جاؤ|خاموش ہو جاو|ٹھہرو|ٹھہر جاؤ|منسوخ کرو|रुको|रुकिए|रुकें|रोक दो|बस|बस करो|चुप|चुप हो जाओ|चुप करो|ठहरो|ruk|ruk ja|ruk jao|ruko|rukiye|rukein|bas|bas karo|bas kar do|bas bas|chup|chup karo|chup raho|chup ho jao|khamosh|khamosh ho jao|thehro|رکھو|रखो)$/.test(s))return {kind:'stop'};
 if(/^(?:never ?mind|leave it|forget it|no thanks|no thank you|(?:(?:no|nahi|نہیں|नहीं)(?: (?:bhai|yaar|بھائی|یار|भाई|यार))? )*(?:rehne do|rehne dein|rehne de|rahne do|chhoro|choro|chhor do|chor do|رہنے دو|رہنے دیں|چھوڑو|چھوڑ دو|چھوڑیں|रहने दो|रहने दें|छोडो|छोड दो|छोड़ो|छोड़ दो)|kuch nahi|کچھ نہیں|कुछ नहीं)$/u.test(s))return {kind:'noAction'};
 if(/^(?:run it|go ahead|confirm|yes run it|chalao|haan chalao|چلاؤ|چلاو|ہاں چلاؤ|ہاں چلاو|چلا دو|کر دو|चला दो|चलाओ|हाँ चलाओ)$/.test(s))return {kind:'confirm'};
 if(/^(?:start recording|record a routine|record routine|routine record karo|ریکارڈنگ شروع کرو|روٹین ریکارڈ کرو|रिकॉर्डिंग शुरू करो)$/.test(s))return {kind:'record'};
 if(/^(?:(?:show|list|open|view|show me) )?(?:(?:my|saved|all|meri|mere|mera|saari|sari|میری|میرے|میرا|मेरी|सेव) )*(?:routines?|روٹینز?|روٹینیں|रूटीन|रोटीन)(?: (?:دکھاو|دکھاؤ|دکھا دو|دکھائیں|کھولو|dikhao|kholo|दिखाओ|खोलो))?$/.test(s))return {kind:'library'};
 if(/^(?:(?:show|open|view|show me) )?(?:(?:my|recent|meri|میری|मेरी) )?(?:history|activity|ہسٹری|ایکٹیویٹی|تاریخچہ|हिस्ट्री)(?: (?:dikhao|dikha do|kholo|دکھاؤ|دکھاو|دکھا دو|دکھائیں|کھولو|दिखाओ|दिखा दो|खोलो))?$/.test(s))return {kind:'history'};
 if(/^(?:select (?:a )?window|choose (?:a )?window|show windows|control (?:a )?window|ونڈو دکھاؤ|ونڈو منتخب کرو|विंडो चुनो)$/.test(s))return {kind:'window'};
 if(/^(?:what time is it|what is the time|time|time batao|کتنے بجے ہیں|کیا وقت ہے|وقت بتاؤ|وقت بتاو|ٹائم بتاؤ|ٹائم بتاو|وقت کیا ہے|وقت کیا ہوا ہے|کیا وقت ہوا ہے|وقت کیا ہے|وقت کیا ہو رہا ہے|समय बताओ|कितने बजे हैं|वक्त क्या है|वक्त क्या हुआ है|क्या वक्त हुआ है|वक्त बताओ|टाइम बताओ)$/.test(s))return {kind:'time'};
 // The clock on this PC. A place, an event or a later day belongs to the chat model.
 if(/^(?:tell me the time|what's the time|(?:the )?current time|(?:kya |کیا )?(?:time|waqt|وقت|ٹائم) (?:kya |کیا )?(?:hai|hua hai|ho raha hai|ho gaya hai|batao|bata do|batain|bataiye|ہے|ہوا ہے|ہو رہا ہے|ہو گیا ہے|بتاؤ|بتاو|بتا دو|بتائیں)|(?:kitne|kitnay|کتنے) (?:baje|bajay|بجے) (?:hain|hai|hen|ہیں|ہے)|(?:kitne|کتنے) (?:baj|بج) (?:rahe|gaye|رہے|گئے) (?:hain|hen|ہیں))$/u.test(s))return {kind:'time'};
 if(/^(?:today's date|what is the date|what day is it(?: today)?|date|date batao|آج کون سا دن ہے|آج کی تاریخ|آج کی تاریخ بتاؤ|آج کی تاریخ بتاو|آج کی تاریخ کیا ہے|تاریخ بتاؤ|تاریخ بتاو|آج کون سی تاریخ ہے|آج کیا دن ہے|آج کیا تاریخ ہے|आज की तारीख|आज कौन सा दिन है|आज क्या तारीख है)$/.test(s))return {kind:'date'};
 if(/^(?:tell me (?:today's |the )date|what(?:'s| is) (?:today's date|the date today|today)|what day is today|date today|(?:aaj|آج|आज) (?:(?:ki|ka|کی|کا|की|का) )?(?:(?:kya|kaun ?s[ai]|kon ?s[ai]|کیا|کون ?س[اےی]|क्या|कौन ?स[ाी]) )?(?:date|tareekh|tarikh|tareek|din|day|تاریخ|ڈیٹ|دن|तारीख|दिन)(?: (?:kya|kaun ?s[ai]|kon ?s[ai]|کیا|کون ?س[اےی]|क्या|कौन ?स[ाी]))?(?: (?:hai|batao|bata do|ہے|بتاؤ|بتاو|بتا دو|है|बताओ))?|(?:date|tareekh|tarikh|تاریخ) (?:kya hai|batao|bata do|batain|کیا ہے|بتا دو|بتائیں))$/u.test(s))return {kind:'date'};
 const batch=s.replace(/^(?:first|pehle|pahle|پہلے|पहले) /u,'')
  .split(/(?:[,،]? (?:and then|then|aur phir|phir|اور پھر|پھر|फिर|and|&|aur|اور|और) |[,،] )/u);
 if(batch.length>1&&batch.length<=4){
   const ids=batch.map((x,i)=>openId(i?x.replace(/ (?:bhi|بھی|भी|too|as well)$/u,''):x,true));
   if(ids.every(Boolean)&&new Set(ids).size===ids.length&&batch.some(x=>openId(x,false)))return {kind:'batch',ids}
 }
 if(/^(?:show|list) (?:my )?(?:recent |latest )?downloads$/.test(s))return {kind:'files',id:'downloads',value:''};
 const target=openId(s,false);if(target)return {kind:'open',id:target};
 let routine=s.replace(/^(?:run|play|start|chalao|چلاؤ|چلاو|चलाओ) (?:routine )?/,'').replace(/ (?:routine )?(?:chalao|run karo|چلاؤ|چلاو|چلا دو|चलाओ|चला दो)$/,'');
 if(routine!==s){let rows=session.saved.filter(r=>pNorm(r.name)===routine);if(rows.length===1)return {kind:'routine',entry:rows[0]}}
 const queryValue=value=>{
  if(/^(?:pdfs?|پی ڈی ایف|پیڈی ایف|पीडीएफ|पी डी एफ)(?: files?| فائلیں| फाइलें)?$/.test(value))return 'pdf';
  const digits=numberWords(value);return /^\d{2,}$/.test(digits)?digits:value
 };
 const anyFile=/^(?:my |the |all |any |sab |saari |sari |meri |saare |سب |ساری |میری |सब |सारी |मेरी )*(?:recent |latest |newest |new |last |nayi |naye |نئی |नई )*(?:files?|items|downloads|فائلیں|فائلز|فائل|فائلوں|فائلز کو|फाइल|फाइलें)$/u;
 const wanted=value=>anyFile.test(value)?'':queryValue(value.replace(/^(?:all|any|my|saari|sari|sab|ساری|سب|सारी|सब) (?=\S)/u,'').replace(/ (?:files?|فائلیں|فائلز|فائل|फाइलें|फाइल)$/u,''));
 const find=s.match(/^(?:find|search for|look for|show|list|get)(?: me)? (.+?) (?:in|from|on|inside) (.+)$/);
 const within=s.match(/^(?:search|look|check)(?: in| inside)? (.+?) for (.+)$/);
 if(within){const id=appId(within[1]);if(routeFolders.includes(id))return {kind:'files',id,value:wanted(within[2])}}
 if(find){const id=appId(find[2]);if(routeFolders.includes(id))return {kind:'files',id,value:wanted(find[1])}}
 const recent=s.match(/^(.*?) (?:(?:mein|me|main|میں|में)(?: se| سے| से)?|par|pe|per|پر|پہ|पर|पे|ki|ka|ke|کی|کا|کے|की|का|के) (.*?) (?:dikhao|dikha do|dhundo|dhoondo|dhoond do|dhund do|talash karo|دکھاؤ|دکھاو|دکھا دو|تلاش کرو|ڈھونڈو|ڈھونڈ دو|दिखाओ|दिखा दो|ढूंढो|तलाश करो)$/);
 if(recent){const id=appId(recent[1]);if(routeFolders.includes(id)&&recent[2])return {kind:'files',id,value:wanted(recent[2])}}
 if(/^(?:(?:show|list)(?: me)? (?:my )?(?:latest |recent |newest |last )?(?:files|downloads)|recent downloads|(?:(?:meri|mere|my|recent|latest|nayi|new) )*(?:downloads|files) (?:folder )?(?:dikhao|dikha do)|ڈاؤن لوڈز دکھاؤ|فائلیں دکھاؤ|فائلیں دکھاو|फाइलें दिखाओ)$/.test(s))return {kind:'files',id:'downloads',value:''};
 let web=text.match(/^(?:search |open )?(google|youtube)(?: search| for| par)?\s+(.{1,240})$/i);
 if(web)return {kind:'web',id:web[1].toLowerCase(),value:web[2].replace(/ search karo$/i,'')};
 if(selection){
   let choices=selection.controls.filter(c=>{
      const name=pNorm(c.label);
      if(c.kind==='scrollDown')return ['scroll down','neeche karo','نیچے کرو','नीचे करो'].includes(s);
      if(c.kind==='scrollUp')return ['scroll up','upar karo','اوپر کرو','ऊपर करो'].includes(s);
      if(c.kind==='fill')return false;
      return ['click '+name,'click on '+name,'select '+name,name+' par click karo',name+' پر کلک کرو',name+' पर क्लिक करो'].includes(s)
   });
   if(choices.length===1)return {kind:'control',control:choices[0]};
   const fill=text.match(/^fill (.+?) with (.+)$/i)||text.match(/^(.+?) (?:mein|me|میں|में) (.+?) (?:likho|type karo|لکھو|لکھ دو|لکھیں|लिखो)$/i);
   if(fill){choices=selection.controls.filter(c=>c.kind==='fill'&&pNorm(c.label)===pNorm(fill[1]));if(choices.length===1)return {kind:'control',control:choices[0],value:fill[2]}}
 }
 const math=romanCalculation(s)||pilotMath(s);if(math)return math;
 if(/(?:notepad|نوٹ پیڈ|نوٹپیڈ|नोटपैड|note pad)/.test(s)&&/(?:likh|type|write|لکھ|लिख|save|محفوظ|सेव)/.test(s)&&text.length<=360)return {kind:'command',value:text};
 if(/^(?:calculate|calculator|کیلکولیٹر|کلکولیٹر|कैलकुलेटर) /.test(s)&&/\d/.test(s))return {kind:'error',message:'Please check the numbers and operator. Try 48 × 7.'};
 if(!describes(s)&&!/ (?:is|are|was|were|has|have|will) /.test(s)&&(/^(?:open |launch |click |select |fill |run routine |scroll |start app )/.test(s)||/(?: kholo| کھولو| खोलो| پر کلک کرو| par click karo)$/.test(s)))
   return {kind:'error',message:'I could not match that action. Choose a window, or open the list of supported apps and routines.'};
 return {kind:'chat',value:text}
}
// Words that ask for something to be done on the PC. The local model then decides whether
// the request is a task or only talk, so a doubtful sentence costs half a second, never an action.
const taskStart=/^(?:please |can you |could you )?(?:play|press|type|go to|visit|browse|turn (?:on|off|up|down)|switch (?:on|off|to)|enable|disable|mute|unmute|increase|decrease|raise|lower|close|minimi[sz]e|maximi[sz]e|search|send|message|call|connect|download) /;
const taskEnd=/(?:^| )(?:khol(?:o| do| dein)|chala(?:o| do| dein)|baja(?:o| do| dein)|laga(?:o| do| dein)|daba(?:o| do| dein)|bhej(?:o| do| dein)|barha(?:o| do| dein)|(?:band|on|off|click|type|search|play|send|kam|tez|mute|set|download|connect|message|call) kar(?:o| do| dein)|(?:mein|me|par|pe) .*likh(?:o| do| dein)|کھول(?:و| دو|یں| دیں)|چلا(?:ؤ| دو|ئیں| دیں)|بجا(?:ؤ| دو|ئیں)|لگا(?:ؤ| دو|ئیں| دیں)|دبا(?:ؤ| دو|ئیں)|بھیج(?:و| دو|یں| دیں)|بڑھا(?:ؤ| دو|ئیں| دیں)|(?:بند|آن|آف|کلک|ٹائپ|سرچ|پلے|سینڈ|کم|تیز|میوٹ|سیٹ|کنیکٹ|میسج|کال) کر(?:و| دو|یں| دیں)|(?:میں|پر) .*لکھ(?:و| دو|یں| دیں)|खोल(?:ो| दो|ें| दें)|चला(?:ओ| दो|एं| दें)|बजा(?:ओ| दो|एं)|लगा(?:ओ| दो|एं| दें)|दबा(?:ओ| दो|एं)|भेज(?:ो| दो|ें| दें)|बढा(?:ओ| दो|एं| दें)|(?:बंद|ऑन|ऑफ|क्लिक|टाइप|सर्च|प्ले|कम|तेज|म्यूट|सेट|कनेक्ट|मैसेज|कॉल) कर(?:ो| दो|ें| दें)|(?:में|पर) .*लिख(?:ो| दो|ें| दें))$/u;
const taskNot=/(?:^| )(?:don.?t|do not|never|mat|nahi[n]?|na|kya|kyun|kaise|kab|kahan|what|why|how|when|where|who|مت|نہیں|نہ|کیا|کیوں|کیسے|کب|کہاں|मत|नहीं|न|क्या|क्यों|कैसे|कब|कहां)(?: |$)/u;
function taskRoute(text,route){
 const s=pNorm(text);
 const asked=route.kind==='error'&&/^I could not match/.test(route.message)||route.kind==='chat'&&(taskStart.test(s)||taskEnd.test(s));
 return asked&&text.length<=400&&!/[?؟\n]/.test(text)&&!taskNot.test(s)?{kind:'task',value:text}:route
}
// One app and nothing else: it opens at once, without the model.
function appName(text){
 const s=pNorm(text),m=s.match(/^(?:please )?(?:open|launch|start)(?: the| my)? (.+)$/)||s.match(/^(.+?)(?: ko| کو| को)? (?:khol(?:o| do| dein)|کھول(?:و| دو|یں| دیں)|खोल(?:ो| दो|ें| दें))$/u);
 return m&&m[1].split(' ').length<=4&&!/[.\\/:]|(?:^| )(?:and|then|in|on|with|aur|phir|mein|par|اور|پھر|میں|پر|और|फिर|में|पर)(?: |$)/u.test(m[1])?m[1]:''
}
// Device commands that Windows does at once. The forms are those that pNorm leaves.
const quickRoute=(()=>{
 const up='up|barha(?:o|ein| do)|(?:tez|zyada) kar(?:o|ein| do)|بڑھا(?:ؤ|ئیں| دو)|(?:تیز|زیادہ) کر(?:و|یں| دو)|बढा(?:ओ|एं| दो)|(?:तेज|ज्यादा) कर(?:ो|ें| दो)',
  down='down|ghata(?:o| do)|(?:kam|dheemi|halki) kar(?:o|ein| do)|گھٹا(?:ؤ| دو)|(?:کم|دھیمی|ہلکی) کر(?:و|یں| دو)|घटा(?:ओ| दो)|(?:कम|धीमी) कर(?:ो|ें| दो)',
  on='on|laga(?:o| do)|(?:on|chalu) kar(?:o|ein| do)|لگا(?:ؤ| دو)|(?:آن|چالو) کر(?:و|یں| دو)|लगा(?:ओ| दो)|(?:ऑन|चालू) कर(?:ो|ें| दो)',
  off='off|hata(?:o| do)|(?:off|band) kar(?:o|ein| do)|ہٹا(?:ؤ| دو)|(?:آف|بند) کر(?:و|یں| دو)|हटा(?:ओ| दो)|(?:ऑफ|बंद) कर(?:ो|ें| दो)',
  ko='(?: ko| کو| को)? ',set='(?: (?:par )?kar(?:o| do)| (?:پر )?کر(?:و| دو)| (?:पर )?कर(?:ो| दो))?',
  sound='(?:the )?(?:volume|sound|awaa?z|آواز|والیوم|ساؤنڈ|आवाज|वॉल्यूम)',
  light='(?:the )?(?:(?:screen )?brightness|(?:screen ki )?roshni|برائٹنس|(?:ا?سکرین کی )?روشنی|ब्राइटनेस|(?:स्क्रीन की )?रोशनी)',
  song='(?:the )?(?:song|music|track|video|gaana|gana|گانا|ویڈیو|गाना|वीडियो)';
 const rules=[];
 const rule=(id,value,...forms)=>rules.push([id,value,RegExp('^(?:please )?(?:'+forms.join('|')+')$','u')]);
 for(const [id,name] of [['volume',sound],['brightness',light]]){
  rule(id,'up',name+ko+'(?:'+up+')','(?:turn up|raise|increase) '+name,'turn '+name+' up');
  rule(id,'down',name+ko+'(?:'+down+')','(?:turn down|lower|reduce|decrease) '+name,'turn '+name+' down');
  rule(id,'','(?:set )?'+name+'(?: to| at| ko| کو| को)? (\\d{1,3})(?: ?%| percent| feesad| فیصد| प्रतिशत)?'+set)
 }
 for(const [id,name] of [['dark','(?:dark (?:mode|theme)|ڈارک موڈ|डार्क मोड)'],['wifi','(?:the )?(?:wi-?fi|وائی فائی|वाई-?फाई|वाई फाई)'],['bluetooth','(?:the )?(?:blue ?tooth|بلی?وٹوتھ|ब्लूटूथ)']]){
  rule(id,'on',name+ko+'(?:'+on+')','(?:turn|switch) on '+name,'(?:turn|switch) '+name+' on','enable '+name);
  rule(id,'off',name+ko+'(?:'+off+')','(?:turn|switch) off '+name,'(?:turn|switch) '+name+' off','disable '+name)
 }
 rule('dark','off','(?:turn|switch) on light mode','light (?:mode|theme)'+ko+'(?:'+on+')','لائٹ موڈ'+ko+'(?:'+on+')');
 rule('mute','on','mute(?: '+sound+')?','(?:mute|میوٹ|म्यूट) kar(?:o| do)','(?:میوٹ) کر(?:و| دو)','(?:म्यूट) कर(?:ो| दो)',sound+ko+'(?:'+off+')','turn off '+sound);
 rule('mute','off','unmute(?: '+sound+')?',sound+ko+'(?:'+on+')','turn on '+sound);
 rule('media','play','(?:play|pause|resume|stop) '+song,'pause|resume',song+'(?: ko| کو| को)? (?:rok(?:o| do)|روک(?:و| دو)|रोक(?:ो| दो))');
 rule('media','next','next(?: '+song+')?','(?:play )?(?:the )?next '+song,'agl(?:a|i) '+song+'(?: .{2,9})?','اگل(?:ا|ی) '+song+'(?: .{2,9})?','अगल(?:ा|ी) '+song+'(?: .{2,9})?');
 rule('media','previous','previous(?: '+song+')?','(?:play )?(?:the )?previous '+song,'pichl(?:a|i) '+song+'(?: .{2,9})?','پچھل(?:ا|ی) '+song+'(?: .{2,9})?','पिछल(?:ा|ी) '+song+'(?: .{2,9})?');
 rule('desktop','','show (?:me )?(?:the )?desktop','minimi[sz]e (?:all|everything)(?: windows)?','sab(?: windows)? minimi[sz]e kar(?:o| do)');
 rule('screenshot','','(?:take (?:a )?)?screenshot','screen ?shot l(?:o|e lo|e do)','ا?سکرین شاٹ ل(?:و|ے لو)','स्क्रीनशॉट ल(?:ो|े लो)');
 return text=>{
  const s=pNorm(text);
  for(const [id,value,form] of rules){const m=form.exec(s);if(m)return {kind:'quick',id,value:value||m[1]||'on',text}}
  return null
 }
})();
