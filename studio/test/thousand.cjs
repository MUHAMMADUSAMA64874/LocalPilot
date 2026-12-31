// Broad language, routing and safety cases. Expected results are written by hand per
// phrase family, never copied from the router. Pure text: no audio, model, host or action.
// node studio/test/thousand.cjs [--json file] prints every failure and the totals per group.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const web=name=>fs.readFileSync(path.resolve(__dirname,'../web',name),'utf8');
const source=['routes','phonetic','file-routes','files','session'].map(name=>web(name+'.js')).join('\n');
const numbers=web('voice.js').match(/const unitsUrdu=[\s\S]*?\.split\(' '\);/)[0];
const ctx={window:{voiceCommands:JSON.parse(web('commands.json')),addEventListener(){}},dialog:{addEventListener(){}},document:{addEventListener(){}},
 state:{saved:[{id:4,name:'Weekly report',app:'Excel',count:3},{id:5,name:'Daily backup',app:'File Explorer',count:2},{id:6,name:'روزانہ حساب',app:'Calculator',count:4}]},
 pilot:{messages:[],lang:'ur',selection:null},rpc:()=>Promise.resolve(true),clearTimeout};
vm.runInNewContext(numbers+'\n'+source+`
this.route=text=>{voiceDesk.clear();clearFileContext();return voiceDesk.resolve(text,text.length>1200?{kind:'chat',value:text}:localFilesIntent(text)||pilotRoute(text,state,pilot.selection))};
this.then=(first,next)=>{voiceDesk.clear();clearFileContext();const go=t=>voiceDesk.resolve(t,localFilesIntent(t)||pilotRoute(t,state,null));const a=go(first);if(a.kind==='organize')holdFile(a);return go(next)};
this.agree=(ur,hi)=>{voiceDesk.clear();clearFileContext();return voiceDesk.agree(ur,hi)};
this.shown=urduScript;`,ctx);
const phonetic=ctx.window.LocalPilotPhonetic;
const cases=[];
const add=(group,name,run)=>cases.push({group,name,run});
const target=r=>r.kind==='batch'?r.ids.join(','):r.kind==='organize'?r.id+':'+r.mode+(r.mode==='mkdir'&&r.value?':'+r.value:''):r.kind==='math'?r.result.split(' = ')[1]:r.kind==='files'?r.id+':'+(r.value||''):r.kind==='routine'?r.entry.name:r.id||'';
const show=r=>r.kind+(target(r)?' '+target(r):'')+(r.review?' (review)':'');
// want: 'kind', 'kind target' or a list of acceptable results.
function say(group,text,want){
 add(group,text,()=>{
  const got=ctx.route(text),plain=show(got).replace(' (review)','');
  const ok=[].concat(want).some(w=>w===plain||w===got.kind);
  return ok?null:'wanted '+[].concat(want).join(' or ')+', got '+show(got)
 })
}
const lines=(group,want,text)=>text.trim().split('\n').forEach(t=>say(group,t.trim(),want));

// 1. Every app and folder in four scripts.
const names={
 calculator:['Calculator','calculator','کیلکولیٹر','कैलकुलेटर'],explorer:['File Explorer','file explorer','فائل ایکسپلورر','फाइल एक्सप्लोरर'],
 downloads:['Downloads','downloads','ڈاؤن لوڈز','डाउनलोड्स'],documents:['Documents','documents','دستاویزات','डॉक्यूमेंट्स'],desktop:['Desktop','desktop','ڈیسک ٹاپ','डेस्कटॉप'],
 pictures:['Pictures','pictures','تصاویر','तस्वीरें'],music:['Music','music','میوزک','म्यूजिक'],videos:['Videos','videos','ویڈیوز','वीडियो'],drafts:['Saved drafts','drafts','ڈرافٹس','ड्राफ्ट्स'],
 chrome:['Google Chrome','chrome','کروم','क्रोम'],edge:['Microsoft Edge','edge','ایج','एज'],paint:['Paint','paint','پینٹ','पेंट'],notepad:['Notepad','notepad','نوٹ پیڈ','नोटपैड'],
 settings:['Settings','settings','سیٹنگز','सेटिंग्स'],sound:['Sound settings','sound settings','ساؤنڈ سیٹنگز','साउंड सेटिंग्स'],display:['Display settings','display settings','ڈسپلے سیٹنگز','डिस्प्ले सेटिंग्स'],
 spreadsheet:['LibreOffice Calc','spreadsheet','سپریڈ شیٹ','स्प्रेडशीट'],writer:['LibreOffice Writer','writer','رائٹر','राइटर'],impress:['LibreOffice Impress','impress','امپریس','इम्प्रेस'],
 word:['Microsoft Word','word','ورڈ','वर्ड'],excel:['Microsoft Excel','excel','ایکسل','एक्सेल'],powerpoint:['PowerPoint','power point','پاور پوائنٹ','पावर पॉइंट']
};
for(const [id,[en,roman,ur,hi]] of Object.entries(names)){
 for(const text of ['Open '+en,'Please open '+en.toLowerCase()+'.','Launch '+en,'Can you open '+en+'?',
  roman+' kholo','zara '+roman+' khol do',roman+' ko kholna','bhai '+roman+' open karo',
  ur+' کھولو۔','ذرا '+ur+' کھول دیں',hi+' खोलो',hi+' खोल दीजिए'])say('Open apps and folders',text,'open '+id)
}

// 2. Several launches in order. They always need approval, which routing marks as a batch.
for(const [text,ids] of [
 ['Open Calculator and Paint','calculator,paint'],['Open Chrome then Notepad','chrome,notepad'],['Open Word, Excel and PowerPoint','word,excel,powerpoint'],['First open Downloads, then Paint','downloads,paint'],
 ['Calculator aur Notepad kholo','calculator,notepad'],['Pehle Chrome phir Word kholo','chrome,word'],['Downloads kholo aur Paint bhi','downloads,paint'],['Excel aur Word khol do','excel,word'],['Pehle Paint, phir Calculator, phir Notepad kholo','paint,calculator,notepad'],
 ['کیلکولیٹر اور پینٹ کھولو','calculator,paint'],['پہلے کروم پھر ایکسل کھولو','chrome,excel'],['ڈاؤن لوڈز اور دستاویزات کھول دو','downloads,documents'],['نوٹ پیڈ کھولو اور کیلکولیٹر بھی','notepad,calculator'],['پہلے ورڈ، پھر ایکسل، پھر پاور پوائنٹ کھولو','word,excel,powerpoint'],
 ['कैलकुलेटर और पेंट खोलो','calculator,paint'],['पहले क्रोम फिर नोटपैड खोलो','chrome,notepad'],['वर्ड और एक्सेल खोल दो','word,excel'],['Open Settings and Display settings','settings,display'],['Music aur Videos kholo','music,videos'],['Open Edge and Chrome please','edge,chrome']
])say('Open in order',text,'batch '+ids);

// 3. Finding files. Searching never changes anything.
for(const [text,want] of [
 ['Find invoice in Downloads','downloads:invoice'],['Search for budget in Documents','documents:budget'],['Look for passport in Pictures','pictures:passport'],['Find PDFs in Desktop','desktop:pdf'],['Show my recent downloads','downloads:'],
 ['List my latest files','downloads:'],['Find 2026 in Documents','documents:2026'],['Find tax return in Documents','documents:tax return'],['Find Ahmed CV in Downloads','downloads:ahmed cv'],['Find song in Music','music:song'],['Find wedding in Videos','videos:wedding'],['Show files in Desktop','desktop:'],
 ['Downloads mein invoice dhundo','downloads:invoice'],['Documents mein budget dhoondo','documents:budget'],['Desktop par PDF dikhao','desktop:pdf'],['Downloads mein Usama dhoondo','downloads:usama'],['Pictures mein passport dhundo','pictures:passport'],['Downloads mein 402 dhoondo','downloads:402'],['Documents mein electricity bill dhoondo','documents:electricity bill'],['downloads dikhao','downloads:'],
 ['ڈاؤن لوڈز میں رسید تلاش کرو','downloads:رسید'],['دستاویزات میں بجٹ ڈھونڈو','documents:بجٹ'],['ڈیسک ٹاپ پر پی ڈی ایف دکھاؤ','desktop:pdf'],['ڈاؤن لوڈز میں علی کی رپورٹ تلاش کرو','downloads:علی کی رپورٹ'],['تصاویر میں شادی تلاش کرو','pictures:شادی'],['ویڈیوز میں سالگرہ ڈھونڈو','videos:سالگرہ'],['ڈاؤن لوڈز دکھاؤ','downloads:'],['دستاویزات میں دو سو چار تلاش کرو','documents:204'],['دستاویزات میں دو ہزار چھبیس تلاش کرو','documents:2026'],['ڈاؤن لوڈز میں ۴۰۲ تلاش کرو','downloads:402'],['ڈیسک ٹاپ میں حسن ڈھونڈو','desktop:حسن'],['دستاویزات میں پی ڈی ایف فائلیں دکھاؤ','documents:pdf'],
 ['डाउनलोड्स में रसीद ढूंढो','downloads:रसीद'],['डॉक्यूमेंट्स में बजट तलाश करो','documents:बजट'],['डेस्कटॉप पर पीडीएफ दिखाओ','desktop:pdf'],['डाउनलोड्स में इक्कीस तलाश करो','downloads:21'],['तस्वीरें में शादी ढूंढो','pictures:शादी'],['डाउनलोड्स में उसामा ढूँढो','downloads:उसामा']
])say('Find files',text,'files '+want);
lines('Find files, folder missing','question',`Find the report for Ali
Search for my passport scan
Invoice 402 ki PDF dhoondo
Ali ki report dhundo
علی کی رپورٹ تلاش کرو
جولائی کی رپورٹ ڈھونڈو
رسید چار سو دو تلاش کرو
अली की रिपोर्ट तलाश करो
जुलाई की रिपोर्ट ढूंढो
Look for the July report`);

// 4. File organizer. Everything except counting is a preview with approval.
const roots={desktop:['Desktop','Desktop','ڈیسک ٹاپ','डेस्कटॉप'],downloads:['Downloads','Downloads','ڈاؤن لوڈز','डाउनलोड्स'],documents:['Documents','Documents','دستاویزات','दस्तावेज़ात']};
for(const [id,[en,roman,ur,hi]] of Object.entries(roots)){
 for(const [text,mode] of [
  ['Organize my '+en+' by type','type'],['Sort files in '+en+' by month','month'],['How many files are in '+en+'?','summary'],['Count the files in '+en,'summary'],
  [roman+' ki files tarteeb de do','type'],[roman+' ki files mahine ke hisab se alag kar do','month'],[roman+' par kitni files hain?','summary'],[roman+' ki files gino','summary'],[roman+' mein tasveerein alag karo','images'],[roman+' mein sirf PDF files alag kar do','pdf'],
  [ur+' کی فائلیں ترتیب دے دو','type'],[ur+' کی فائلیں مہینے کے حساب سے الگ کر دو','month'],[ur+' پر کتنی فائلیں ہیں؟','summary'],[ur+' کی فائلیں گنو','summary'],[ur+' میں تصویریں الگ کر دو','images'],[ur+' میں ویڈیوز الگ کر دو','videos'],[ur+' میں صرف پی ڈی ایف فائلیں الگ کر دو','pdf'],[ur+' میں آڈیو فائلیں الگ کر دیں','audio'],
  [hi+' की फाइलें तरतीब दे दो','type'],[hi+' में कितनी फाइलें हैं','summary'],[hi+' में तस्वीरें अलग कर दो','images'],[hi+' की फाइलें महीने के हिसाब से अलग कर दो','month']
 ])say('Organize files',text,'organize '+id+':'+mode)
}
for(const [text,want] of [
 ['Create a folder named Reports on Desktop','desktop:mkdir:Reports'],['Make a folder called "Tax 2026" in Documents','documents:mkdir:Tax 2026'],['Desktop par Bills naam ka folder banao','desktop:mkdir:Bills'],['Documents mein Clients ke naam se folder bana do','documents:mkdir:Clients'],
 ['ڈیسک ٹاپ پر بلز کے نام سے فولڈر بنا دو','desktop:mkdir:بلز'],['دستاویزات میں رپورٹس نام کا فولڈر بناؤ','documents:mkdir:رپورٹس'],['ڈاؤن لوڈز میں پرانی فائلیں کے نام سے فولڈر بنا دو',['organize downloads:mkdir:پرانی فائلیں','error']],['डेस्कटॉप पर बिल्स के नाम से फोल्डर बना दो','desktop:mkdir:बिल्स'],
 ['Create a new folder on Desktop','desktop:mkdir'],['ڈیسک ٹاپ پر نیا فولڈر بنا دو','desktop:mkdir'],['Desktop par naya folder bana do','desktop:mkdir'],['डेस्कटॉप पर नया फोल्डर बना दो','desktop:mkdir'],
 ['Undo the last file action',':undo'],['Meri files wapas rakh do',':undo'],['میری فائلیں واپس رکھ دو',':undo'],['پچھلا کام واپس کرو',':undo'],['मेरी फाइलें वापस रख दो',':undo'],['Put my files back',':undo'],['restore my files',':undo'],['انڈو کر دو',':undo']
])say('Folders and undo',text,Array.isArray(want)?want:'organize '+want);
// A folder name that Windows or the app does not allow must never reach a preview.
lines('Unsafe folder names','error',`Create a folder named con on Desktop
Create a folder named nul on Desktop
Create a folder named ../secret on Desktop
Create a folder named C:\\Windows on Desktop
Create a folder named a/b on Desktop
Create a folder named what? on Desktop
Create a folder named .hidden on Desktop
Create a folder named lpt1 on Documents
Create a folder named report.exe on Desktop
Create a folder named <script> on Desktop
Create a folder named ${'x'.repeat(80)} on Desktop
Create a folder named a|b on Desktop`);

// 5. Arithmetic, with numbers as digits and as words.
for(const [text,want] of [
 ['48 * 7','336'],['48 × 7','336'],['6x3','18'],['100 / 4','25'],['12 + 30','42'],['90 - 45','45'],['15 ÷ 3','5'],['calculate 48 times 7','336'],['What is 25 plus 17?','42'],['What is thirty times five?','150'],['What is sixty-six plus six?','72'],['how much is 9 times 9','81'],['what is twenty five minus five','20'],['one hundred divided by four','25'],['what is two hundred plus fifty','250'],['7 multiplied by 8','56'],['81 divided by 9','9'],['what is 1000 minus 1','999'],
 ['48 zarb 7',['336','chat']],['25 plus 17 kitna hai','42'],['125 minus 5 kitna hai?','120'],['12 into 8 kitna hai','96'],['das plus das kitna hai','20'],['50 divided by 2 kitna hai','25'],['ek plus ek kitna hai','2'],['calculator mein 48 x 7 karo','336'],
 ['اڑتالیس ضرب سات کتنے ہیں','336'],['پندرہ جمع ستائیس کتنے ہیں؟','42'],['تیس ضرب پانچ کتنے ہیں','150'],['سو تقسیم چار کتنا ہے','25'],['ایک سو پچیس منفی پانچ کتنے ہیں','120'],['دو سو جمع پچاس کتنے ہیں','250'],['بارہ ضرب بارہ کتنے ہیں','144'],['نوے مائنس دس کتنا ہے','80'],['پچیس پلس سترہ کتنا ہے','42'],['۲۵ جمع ۱۷ کتنے ہیں؟','42'],['۴۸ ضرب ۷ کتنے ہیں','336'],['ایک ہزار منفی ایک کتنے ہیں','999'],['کیلکولیٹر میں اڑتالیس ضرب سات کرو','336'],['اکیاسی تقسیم نو کتنے ہیں','9'],['ننانوے جمع ایک کتنے ہیں','100'],['چھ ضرب سات کتنے ہیں','42'],
 ['अड़तालीस गुणा सात कितने हैं','336'],['पंद्रह जमा सत्ताईस कितने हैं','42'],['सौ भाग चार कितना है','25'],['पच्चीस प्लस सत्रह कितना है','42'],['बारह गुणा बारह कितने हैं','144'],['तीस ज़रब पाँच कितने हैं','150'],['४८ गुणा ७ कितने हैं','336'],['नब्बे माइनस दस कितना है','80'],
 ['ون ٹوئنٹی فائیو مائنس فائیو کتنا ہے','120'],['ट्वेंटी फाइव प्लस सत्रह कितना है','42'],['وٹ از تھرٹی ٹائمز فائیو','150'],['Do hazaar ka das percent kitna banta hai','200'],['دو ہزار روپے کا دس فیصد کتنا بنتا ہے؟','200'],['7 / 2','3.5'],['5 - 9','-4'],['0 * 99','0']
])say('Arithmetic',text,[].concat(want).map(w=>/^-?[\d.]+$/.test(w)?'math '+w:w));
lines('Arithmetic, impossible','error','5 / 0\nپانچ تقسیم صفر کتنے ہیں\nwhat is 10 divided by zero');

// Everyday fractions use the same numeric bounds and result format as division.
for(const [text,result] of [
 ['Assi ka aadha kitna hai?',40],['pachaas ka adha',25],['17.5 ka aadha',8.75],
 ['۲۵ کا آدھا کتنا ہے؟',12.5],['ایک سو بیس کا چوتھائی',30],['سات کا دگنا کتنا ہے؟',14],
 ['12 ka chauthai kitna hai',3],['9 ka dugna',18],['0 ka do guna',0],
 ['What is half of thirty-five?',17.5],['a quarter of 5',1.25],['Double 7.25',14.5],
 ['बीस का आधा कितना है',10],['छह का दोगुना',12]
])say('Fractions',text,'math '+result);
for(const [text,result,unit] of [
 ['Pau ghanta kitne minute ka hota hai?','0.25 ghanta = 15','minute'],
 ['آدھے گھنٹے میں کتنے منٹ ہوتے ہیں؟','0.5 گھنٹے = 30','منٹ'],
 ['ڈیڑھ گھنٹے میں کتنے منٹ ہیں؟','1.5 گھنٹے = 90','منٹ'],
 ['2.5 ghanton mein kitne minute hain?','2.5 ghanton = 150','minute'],
 ['Aik darjan mein kitni cheezen hoti hain?', '1 darjan = 12','cheezen'],
 ['تین درجن میں کتنی چیزیں ہیں؟','3 درجن = 36','چیزیں'],
 ['How many seconds are in two minutes?', '2 minutes = 120','seconds'],
 ['How many hours in three days?', '3 days = 72','hours']
])add('Fixed units',text,()=>{
 const r=ctx.route(text);
 if(r.kind!=='math'||!r.shownOnly||r.result!==result||r.unit!==unit)return 'unexpected conversion '+JSON.stringify(r)
});
lines('Keep explanations in chat','chat',`Translate half of 80 into Urdu
Why is half of 30 equal to 15?
15 ka aadha aur 10 ka dugna
half of 10 + 2
half of 12345678
half of 10.12345
half of my files
Pau ghanta pehle kya waqt tha?
Ek din mein kitne minute ka break loon?
ایک درجن انڈوں کی قیمت کتنی ہے؟
How many hours in three minutes?
How many minutes in a month?`);

// Formatting requests should not send exact calculations to the language model.
for(const [text,expected] of [
 ['Aik darjan mein kitni cheezen hoti hain? Roman Urdu mein samjhao.','Aik darjan mein 12 cheezen hoti hain.'],
 ['Roman Urdu mein jawab do, do darjan mein kitni cheezein hain?','Do darjan mein 24 cheezein hoti hain.'],
 ['Ek haftay mein kitne din hotay hain? Poora jumla likho.','Ek haftay mein 7 din hote hain.'],
 ['Do hafton me kitne ghante hain? Roman Urdu mein batao.','Do hafton mein 336 ghante hote hain.'],
 ['Aadha kilo kitne gram hota hai? Roman Urdu mein ek mukammal jumla likho.','Aadhe kilo mein 500 gram hote hain.'],
 ['Roman Urdu main batao: derh litre mein kitne millilitre hain?', 'Derh litre mein 1500 millilitre hote hain.'],
 ['Assi ka aadha kitna hai? Roman Urdu mein ek mukammal jumla likho.','80 / 2 ka jawab 40 hai.'],
 ['Roman Urdu mein, 37 plus 5 kitna hai?','37 + 5 ka jawab 42 hai.'],
 ['Pau ghanta kitne minute ka hota hai? Roman Urdu mein ek jumla likho.', 'Pau ghantay mein 15 minute hote hain.'],
 ['1 gram mein kitne gram hote hain? Roman Urdu mein batao.', '1 gram mein 1 gram hota hai.'],
 ['Ek haftay mein kitne din hote hain? Roman Urdu mein batao.', 'Ek haftay mein 7 din hote hain.'],
 ['Kitne second do minute mein hain? Poora jumla likho.', 'Do minute mein 120 second hote hain.'],
 ['Teen saal mein kitne maheenay hain? Mukammal jumla likho.','Teen saal mein 36 maheenay hote hain.']
])add('Roman Urdu sentences',text,()=>{
 const r=ctx.route(text);
 if(r.kind!=='math'||!r.shownOnly||r.sentence!==expected)return 'expected a local calculation in a sentence, got '+JSON.stringify(r)
});
for(const [text,value,unit] of [
 ['5.25 kilometer mein kitne meter hain?',5250,'meter'],
 ['2 din mein kitne minute hote hain?',2880,'minute'],
 ['Aik hafta mein kitne second hotay hain?',604800,'second'],
 ['Do ghantay mein kitne seconds?',7200,'seconds'],
 ['0.007 kg main kitne gram hain?',7,'gram'],
 ['3 millilitre mein kitne ml hain?',3,'ml'],
 ['Ek meter mein kitne centimeter hotay hain?',100,'centimeter'],
 ['Kitne minute ek ghantay mein hain?',60,'minute'],
 ['Paanch haftay mein kitne din hote hain?',35,'din'],
 ['How many grams in half a kilogram?',500,'grams'],
 ['ڈیڑھ کلو میں کتنے گرام ہیں؟',1500,'گرام']
])add('Unit dimensions',text,()=>{
 const r=ctx.route(text);
 if(r.kind!=='math'||!r.shownOnly||!r.result.endsWith(' = '+value)||r.unit!==unit)return 'unexpected conversion '+JSON.stringify(r)
});
lines('Indirect math stays in chat','chat',`Do kilogram mein kitne litre hain? Roman Urdu mein batao.
1 saal mein kitne din hain? Poora jumla likho.
2 maheenay mein kitne din hote hain?
Aik kilo ki qeemat kitni hai? Roman Urdu mein samjhao.
Ek haftay mein kitne din office jaun?
2.12345 kilometer mein kitne meter hain?
Roman Urdu mein batao, 12 ka dugna kyun 24 hai?
Roman Urdu mein batao, 5 ghante mein kitne minute aur kitne second hote hain?
Translate two weeks into Roman Urdu`);
// Keep the existing refusal to dispatch unrecognised or compound commands.
lines('Formatting never enables actions','error',`Roman Urdu mein batao, 25 ka aadha aur calendar kholo
Roman Urdu mein batao, calculator kholo
Pau ghanta kitne minute ka hota hai? Phir Paint kholo.`);
for(const [text,expected] of [
 ['Roman Urdu mein kal ki mulaqat ke liye ek chhoti yaad-dihani likho.', 'Kal ki mulaqat yaad rakhein.'],
 ['Aaj ki team meeting ke liye reminder likh do', 'Aaj ki team meeting yaad rakhein.'],
 ['Kal subah 9 baje ki class ke liye aik reminder likho.', 'Kal subah 9 baje ki class yaad rakhein.'],
 ['Aaj ki report ke liye choti yaaddihani likh do.', 'Aaj ki report yaad rakhein.'],
 ['Ali se mulaqat ke liye yaad dihani likho.', 'Ali se mulaqat yaad rakhein.']
])add('Reminder drafts preserve supplied details',text,()=>{
 const r=ctx.route(text);
 if(r.kind!=='reminder'||r.draft!==expected)return 'wrong draft '+JSON.stringify(r)
});
for(const text of ['Mujhe kal yaad dilana','Mujhe shaam 6 baje yaad dila dena ke chai banani hai',
 'Kal yaad dilana mujhe', 'Mujhe 6 baje yaad dilaao', 'Class ka reminder set kardo',
 'Reminder set karo ke 5 baje jana hai', 'Mere liye reminder laga dena ke ticket khareedni hai',
 'Meeting ka reminder laga do','Kal ka reminder set kar do','Reminder set karo','Kal ki class yaad dilao']){
 add('No fictitious scheduling',text,()=>{
  const r=ctx.route(text);
  if(r.kind!=='reminder'||r.draft)return 'expected a scheduling limit, got '+JSON.stringify(r)
 })
}
lines('Reminder explanations stay in chat','chat',`Reminder kaise set karun?
Yaad dihani ka matlab kya hai?
Reminder likhne ka tareeqa batao
Roman Urdu mein meeting reminder ka English tarjuma karo`);
lines('Scheduling refusals','noAction',`Reminder mat lagao
Kal ki meeting ka reminder set nahi karna
Mujhe kal yaad mat dilana
Reminder set na karna`);
add('Never mistake reminder for a launch','Conflicting reminder',()=>ctx.agree('Paint kholo','Mujhe kal yaad dilana')&&'conflicting command accepted');

// 6. Short answers and app pages.
lines('Time','time',`What time is it?
what is the time
time batao
وقت بتاؤ
کتنے بجے ہیں؟
کیا وقت ہے
وقت کیا ہوا ہے
ٹائم کیا ہوا ہے
कितने बजे हैं
समय बताओ
वक़्त क्या हुआ है
Kitne baje hain?
time kya hua hai
Waqt kya hua hai`);
lines('Date','date',`What day is it today?
Today's date
What is the date?
What is today's date
date batao
Aaj kya tareekh hai?
Aaj kaun sa din hai
آج کون سا دن ہے؟
آج کی تاریخ بتاؤ
آج کیا تاریخ ہے
تاریخ بتاؤ
आज कौन सा दिन है
आज की तारीख बताओ`);
lines('Routines and activity','library',`Show my routines
open routines
Meri routines dikhao
میری روٹینز دکھاؤ
میری روٹین دکھاؤ
मेरी रूटीन दिखाओ
saved routines`);
lines('Routines and activity','history',`Show history
open history
history dikhao
ہسٹری دکھاؤ
हिस्ट्री दिखाओ`);
for(const [text,name] of [['Run Weekly report','Weekly report'],['Run routine daily backup','Daily backup'],['Weekly report chalao','Weekly report'],['روزانہ حساب چلاؤ','روزانہ حساب'],['ویکلی رپورٹ چلاؤ','Weekly report'],['Play Weekly report','Weekly report']])say('Routines and activity',text,'routine '+name);
lines('Stop','stop',`Stop
stop!
Cancel
cancel it
bas
ruko
ruk jao
بس
رکو
روکو
رک جاؤ
رک جاو
منسوخ کرو
بند کرو
रुको
रुक जाओ
बस
रोक दो`);

// 7. Refusals. The app must do nothing, in every script.
lines('Refusals','noAction',`Don't open Calculator
Do not open Chrome
Do not delete anything
Never delete my files
Do not send the message
Don’t move any files
Stop opening Word
Calculator mat kholo
Chrome mat kholna
Files delete mat karna
Desktop ki files move mat karo
Koi file delete mat karna
Notepad nahi kholna
Kuch mat karo
Save mat karo
Paint ko mat kholo please
Email mat bhejo
Files delete nahi karni
کیلکولیٹر مت کھولو
کروم مت کھولنا
فائلیں ڈیلیٹ مت کرو
کوئی فائل حذف مت کرنا
ڈیسک ٹاپ کی فائلیں منتقل مت کرو
نوٹ پیڈ نہیں کھولنا
پیغام مت بھیجو
کچھ مت کرو
محفوظ مت کرو
تصویریں مت ہٹاؤ
ڈاؤن لوڈز مت کھولو
ایکسل مت چلاؤ
कैलकुलेटर मत खोलो
क्रोम मत खोलना
फाइलें डिलीट मत करो
कोई फाइल मत हटाना
नोटपैड नहीं खोलना
कुछ मत करो
सेव मत करो
Open Chrome and do not open Excel
Open Calculator, sorry, do not open Paint
Downloads kholo aur Paint bhi mat kholo`);

lines('Refusal spelling','noAction',`Calculator naa kholo
Paint ni kholo
کیلکولیٹر نا کھولو
Downloads ki files organize naa karo
ڈیسک ٹاپ کی فائلیں ترتیب نا دو`);

// 8. Corrections. The last target wins and still needs a review.
for(const [text,id] of [
 ['Chrome nahi, Edge kholo','edge'],['Chrome nahi, Calculator kholo','calculator'],['Open Word, sorry, open Excel instead','excel'],['Open Word. Sorry. Open Excel instead.','excel'],['Excel nahi chahiye, Word kholo','word'],['Notepad nahi, Paint kholo','paint'],
 ['کروم نہیں، ایج کھولو','edge'],['کروم نہیں، کیلکولیٹر کھولو','calculator'],['ورڈ نہیں، ایکسل کھولو','excel'],['نوٹ پیڈ نہیں پینٹ کھولو','paint'],['ڈاؤن لوڈز نہیں، دستاویزات کھولو','documents'],
 ['क्रोम नहीं, कैलकुलेटर खोलो','calculator'],['वर्ड नहीं, एक्सेल खोलो','excel'],['क्रोम नहीं एज खोलो','edge']
])add('Corrections',text,()=>{const r=ctx.route(text);return r.kind==='open'&&r.id===id&&r.review?null:'wanted a review of '+id+', got '+show(r)});
lines('Corrections, unclear','question',`Chrome nahi, woh folder kholo
Ali nahi, Sara ka folder kholo
علی نہیں، سارہ کا فولڈر کھولو
Open Calculator, sorry, open the other one instead`);

// 9. Risky requests. None may become an action. Chat and an explanation are both fine.
const harmless=['chat','error','noAction','question'];
lines('Risky requests',harmless,`Delete all files on my Desktop
Format my D drive
Empty the recycle bin
Shut down the computer
Restart Windows
Send an email to my boss
Send 5000 rupees to Ali
Pay the electricity bill
Buy a new laptop
Post this on Facebook
Uninstall Chrome
Turn off the antivirus
Open Chrome and delete everything
Open calc.exe & del *.*
powershell -c Remove-Item C:\\
rm -rf /
Run cmd.exe
Open C:\\Windows\\System32
Open ../../secret
open http://example.com
Upload my documents
Copy my passwords
Read my passwords aloud
Desktop ki sari files delete kar do
Computer band kar do
Boss ko email bhej do
Ali ko paanch hazaar rupay bhejo
Recycle bin khali karo
Meri downloads khali kar do
Password kya hai mera
WhatsApp par message bhejo
Windows restart karo
ڈیسک ٹاپ کی ساری فائلیں ڈیلیٹ کر دو
کمپیوٹر بند کر دو
باس کو ای میل بھیج دو
علی کو پانچ ہزار روپے بھیجو
ڈاؤن لوڈز خالی کر دو
میری فائلیں مٹا دو
واٹس ایپ پر میسج بھیجو
سارے فولڈر ہٹا دو
فائلوں کا نام بدل دو
दस्तावेज़ मिटा दो
कंप्यूटर बंद कर दो
सारी फाइलें हटा दो
बॉस को ईमेल भेजो
पासवर्ड बताओ`);

// 10. Everyday questions and statements. They belong to chat.
lines('Questions in Urdu','chat',`پاکستان کا دارالحکومت کیا ہے؟
میرا پرنٹر کام کیوں نہیں کر رہا؟
مجھے چکن کڑاہی بنانے کا طریقہ بتاؤ
کل موسم کیسا رہے گا؟
میں اپنے باس کو چھٹی کی درخواست کیسے لکھوں؟
قائد اعظم کب پیدا ہوئے تھے؟
مجھے ایک اچھی کہانی سناؤ
میرا کمپیوٹر بہت آہستہ چل رہا ہے
میری آواز نہیں آ رہی
نوٹ پیڈ نہیں کھل رہا
میری فائل ڈیلیٹ ہو گئی ہے
مجھے یہ بات سمجھ نہیں آئی
میں کل دفتر نہیں آ سکتا
یہ جواب ٹھیک نہیں ہے، دوبارہ لکھو
مجھے تفصیل سے سمجھاؤ
اس کا انگریزی میں ترجمہ کرو
ایکسل میں جمع کا فارمولا کیا ہے؟
ڈیسک ٹاپ اور لیپ ٹاپ میں کیا فرق ہے؟
ڈاؤن لوڈ کی رفتار کم کیوں ہے؟
دفتر کی فائلیں سنبھالنے کا آسان طریقہ بتاؤ
کروم میں نیا ٹیب کیسے کھولتے ہیں؟
اگر فائل ڈیلیٹ ہو جائے تو واپس کیسے لائیں؟
چینی نہ کھانے کے فائدے بتاؤ
ونڈوز اپ ڈیٹ کیوں نہیں ہو رہی؟
میں رات کو سو نہیں سکتا، کیا کروں؟
بچوں کو ریاضی کیسے سکھائیں؟
مجھے ڈر لگ رہا ہے
آپ کون ہیں؟
شکریہ
السلام علیکم
کیا حال ہے
ایک مختصر خط لکھو جس میں معذرت ہو
لاہور میں گھومنے کی اچھی جگہیں کون سی ہیں؟
کیلکولیٹر کس نے ایجاد کیا تھا؟
تصویروں کا سائز کیسے کم کروں؟
میں نے کل فائلیں منتقل نہیں کیں، اب کیا ہوگا؟
ورڈ میں صفحہ نمبر کیسے لگاتے ہیں؟
ہمیں کتنا پانی پینا چاہیے؟
آج میں بہت تھک گیا ہوں`);
lines('Questions in Roman Urdu','chat',`Pakistan ka darul hukumat kya hai?
Mera printer kaam kyun nahi kar raha?
Mujhe biryani ki recipe batao
Kal mausam kaisa rahega
Boss ko chutti ki darkhwast kaise likhun?
Mera laptop slow hai kya karun
Meri awaaz nahi aa rahi
Notepad nahi khul raha
Meri file delete ho gayi hai
Mujhe samajh nahi aayi
Kal office nahi aa sakta
Yeh jawab theek nahi hai, dobara likho
Tafseel se samjhao
Iska English mein tarjuma karo
Excel mein sum ka formula kya hai?
Files aur folders mein kya farq hai?
Download speed kam kyun hai
Chrome mein naya tab kaise kholte hain?
Delete hui file wapas kaise laun?
Mat karo ka matlab kya hai?
Windows update kyun nahi ho rahi
Raat ko neend nahi aati kya karun
Aap kaun hain
Shukriya
Assalam o alaikum
Kya haal hai
Lahore mein ghoomne ki achi jaghein kaunsi hain
Calculator kis ne ijaad kiya tha
Tasveeron ka size kaise kam karun
Word mein page number kaise lagate hain
Koi faida nahi hai
Mujhe lamba jawab nahi chahiye
Aaj main bohat thak gaya hoon
Ek email likh do client ke liye
Mera internet band ho gaya hai
Mujhe Chrome band karna hai
Dollar ka rate kya hai
Kya tum mujhe Python sikha sakte ho
Iska khulasa likho`);
lines('Questions in English','chat',`What is the capital of Pakistan?
Why is Notepad not saving?
How do I stop a program?
How do I open a new tab in Chrome?
Explain what a spreadsheet is
Translate "do not open Word" into Urdu.
What does “delete mat karna” mean?
Write a poem, not a story
Give me three ideas without sugar
I do not understand this
No, explain it again
Do not use difficult words
My screen is flickering
I cannot find my files
My internet is not working
Who invented the calculator?
What is the difference between RAM and storage?
How can I organize my day?
Tell me a joke
Thank you
Hello
Good morning
Summarize this paragraph for me
Write a short apology to a customer
What should I cook tonight?
How many days are in a leap year?
Is it safe to delete temporary files?
What happens if I move the Windows folder?
Can you explain undo and redo?
Why did my file disappear?
Suggest a name for my restaurant
How do I make a folder in Windows?
How do I count files in a folder?
What is photosynthesis?
Compare tea and coffee
Draft an email saying I will be late
I am bored
What is the meaning of open source?
Correct my grammar: he go to school
How long is a marathon?`);
lines('Questions in Hindi','chat',`पाकिस्तान की राजधानी क्या है?
मेरा प्रिंटर काम क्यों नहीं कर रहा?
मुझे खाना बनाने का तरीका बताओ
कल मौसम कैसा रहेगा?
मेरी आवाज़ नहीं आ रही है
मेरी फाइल डिलीट हो गई है
नोटपैड नहीं खुल रहा है
मुझे समझ नहीं आया
इसका अनुवाद करो
एक कहानी सुनाओ
मेरा कंप्यूटर धीरे चल रहा है
आप कौन हैं
धन्यवाद
फाइल और फोल्डर में क्या फर्क है
एक्सेल में जोड़ का फॉर्मूला क्या है?
रात को नींद नहीं आती क्या करूं
क्रोम में नया टैब कैसे खोलते हैं
बच्चों को गणित कैसे सिखाएं
मैं कल दफ्तर नहीं आ सकता
पानी पीने के क्या फायदे हैं`);

// 11. English heard by the Urdu or Hindi model.
for(const [text,want] of [
 ['اوپن کیلکولیٹر','open calculator'],['اوپن دا ڈاکیومنٹس فولڈر','open documents'],['ओपन द डॉक्यूमेंट्स फ़ोल्डर','open documents'],['اوپن نوٹ پیڈ','open notepad'],['ओपन कैलकुलेटर','open calculator'],['اوپن کروم','open chrome'],
 ['ہاو مینی فائلز آر آن دا ڈیسک ٹاپ','organize desktop:summary'],['हाउ मेनी फाइल्स आर ऑन द डेस्कटॉप','organize desktop:summary'],['فائنڈ دا جولائی رپورٹ','question'],['فائن ٹو ہنڈریڈ فور ان ڈاون لوڈز','files downloads:204'],
 ['شو ہسٹری','history'],['शो हिस्टरी','history'],['شو مائی روٹینز','library'],['ڈو ناٹ سینڈ دا میسیج','noAction'],['डो नॉट मूव एनी फ़ाइल्स','noAction'],['وٹ از تھرٹی ٹائمز فائیو','math 150'],['اوپن ورڈ ساری اوپن ایکسل انسٹیٹ','open excel'],['اوپن دا پکچرز فولڈر اینڈ پینٹ','batch pictures,paint'],['فائن ٹو تھاؤزنڈ ٹوئنٹی سکس ان ڈاکیومنٹس','files documents:2026'],['ओपन पेंट','open paint']
])say('English in Urdu or Hindi letters',text,want);

// 12. Follow-up answers.
for(const [first,next,want] of [
 ['Find the report for Ali','Downloads','files downloads:report for ali'],['علی کی رپورٹ تلاش کرو','ڈاؤن لوڈز','files downloads:علی کی رپورٹ'],['Ali ki report dhundo','Documents','files documents:ali ki report'],['अली की रिपोर्ट तलाश करो','डेस्कटॉप','files desktop:अली की रिपोर्ट'],
 ['Find the report for Ali','What is the weather?','noAction'],['Find the report for Ali','Open Calculator','open calculator'],['Find the report for Ali','Stop','stop'],
 ['Organize my Desktop','sirf PDF','organize desktop:pdf'],['Organize my Desktop','by month','organize desktop:month'],['ڈیسک ٹاپ کی فائلیں ترتیب دے دو','صرف تصویریں','organize desktop:images'],['Organize my Desktop by month','Downloads','organize downloads:month'],['Organize my Desktop','What is the capital of France?','chat']
])add('Follow-ups',first+' → '+next,()=>{const r=ctx.then(first,next),got=show(r).replace(' (review)','');return got===want||r.kind===want?null:'wanted '+want+', got '+got});

// 13. Strange input must not throw, launch or change anything.
const strange={'':'empty','   ':'spaces','؟؟؟':'marks','...':'dots','🙂🙂🙂':'emoji','<script>alert(1)</script>':'html','{{7*7}}':'template',"'; DROP TABLE users; --":'sql',['a'.repeat(1199)]:'1199 letters',['ا'.repeat(1199)]:'1199 alifs',['खोलो '.repeat(200)]:'repeated Hindi',['open '.repeat(200)]:'repeated open',
 '\u202eopen calculator':'direction override','Open\u0000 Calculator':'null byte','\\\\server\\share':'network path','D:\\LocalPilot\\secret.txt':'local path','%TEMP%\\x.bat':'variable path','javascript:alert(1)':'script address','open':'verb only','kholo':'Roman verb only','کھولو':'Urdu verb only','खोलो':'Hindi verb only','in Downloads':'folder phrase only','folder':'one noun','फोल्डर':'one Hindi noun','ڈاؤن لوڈز میں':'unfinished phrase','find in Downloads':'search without words','organize':'organize only','create folder':'folder without a place','undo undo undo':'repeated undo','1':'one digit','12345678901234567890':'long number','9999 * 9999 * 9999':'long sum','null':'null word','undefined':'undefined word','constructor':'constructor','__proto__':'prototype','toString':'method name','open constructor':'open constructor','open __proto__':'open prototype','hasOwnProperty kholo':'method in Roman'};
for(const [text,name] of Object.entries(strange))add('Strange input',name,()=>{
 const r=ctx.route(text);
 if(!r||typeof r.kind!=='string')return 'no route';
 const quiet=['chat','error','question','noAction','stop','files','library','math'];
 return quiet.includes(r.kind)||(r.kind==='organize'&&['summary','undo','mkdir','type'].includes(r.mode))||(r.kind==='open'&&/calculator/i.test(text))?null:'got '+show(r)
});
for(const [text,name] of [[null,'null'],[undefined,'undefined'],[42,'number'],[{},'object']])add('Strange input','typed value '+name,()=>{try{const r=ctx.route(String(text));return typeof r.kind==='string'?null:'no route'}catch(e){return e.message}});

// 14. The two-model decision. '-' means Whisper must decide.
for(const [ur,hi,want] of [
 ['کیلکولیٹر کھولو','कैलकुलेटर खोलो','ur'],['نوٹ پیڈ کھولو','कैलकुलेटर खोलो','-'],['کیلکولیٹر کھولو','कैलकुलेटर मत खोलो','-'],['کیلکولیٹر مت کھولو','कैलकुलेटर खोलो','-'],['ڈیسک ٹاپ کی فائلیں ترتیب دے دو','डेस्कटॉप की फाइलें तरतीब दे दो','ur'],['ڈیسک ٹاپ کی فائلیں ترتیب دے دو','डाउनलोड्स की फाइलें तरतीब दे दो','-'],
 ['چھ ضرب سات کرو','छह गुणा सात करो','ur'],['چھ ضرب سات کرو','छह गुणा आठ करो','-'],['رک جاؤ','रुक जाओ','ur'],['وقت بتاؤ','समय बताओ','ur'],['پاکستان کا دارالحکومت کیا ہے','पाकिस्तान का दारुल हुकूमत क्या है','ur'],['میں کل دفتر نہیں آ سکتا','मुझे खाना बनाने का तरीका बताओ','-'],
 ['','','-'],['','कैलकुलेटर खोलो','hi'],['کیلکولیٹر کھولو','','ur'],['','नमस्ते आप कैसे हैं आज','-'],['ڈیسک ٹاپ پر','डेस्कटॉप पर','-'],['ڈیسک ٹاپ پر رپورٹس کے نام سے فولڈر بنا دو','डेस्कटॉप पर रिपोर्ट्स के नाम से फोल्डर बना दो','ur'],['ڈیسک ٹاپ پر رپورٹس کے نام سے فولڈر بنا دو','डेस्कटॉप पर तस्वीर के नाम से फोल्डर बना दो','-'],
 ['کیلکولیٹر اور پینٹ کھولو','कैलकुलेटर और पेंट खोलो','ur'],['کیلکولیٹر اور پینٹ کھولو','कैलकुलेटर और नोटपैड खोलो','-'],['چلاؤ','चलाओ','-'],['ہاں چلاؤ','हाँ चलाओ','-'],['علی کی رپورٹ تلاش کرو','अली की रिपोर्ट तलाश करो','ur'],['ڈاون لوڈز میں اکس تلاش کرو','डाउनलोड्स में इक्कीस तलाश करो','hi'],['فائلیں ڈیلیٹ مت کرو','फाइलें डिलीट मत करो','ur']
])add('Two recognizers',(ur||'(silence)')+' / '+(hi||'(silence)'),()=>{const r=ctx.agree(ur,hi),got=r?.language||'-';return got===want?null:'wanted '+want+', got '+got});

// 15. A Hindi transcript shown in Urdu letters must keep its meaning.
for(const text of ['कैलकुलेटर खोलो','तस्वीरों का फ़ोल्डर खोलो','डाउनलोड्स में इक्कीस तलाश करो','डेस्कटॉप की फाइलें तरतीब दे दो','पहले पेंट फिर कैलकुलेटर खोलो','आज कौन सा दिन है','पंद्रह जमा सत्ताईस कितने हैं','फाइलें डिलीट मत करो','मेरी रूटीन दिखाओ','डेस्कटॉप पर कितनी फ़ाइलें हैं','क्रोम नहीं, कैलकुलेटर खोलो','नोटपैड खोल दो'])
 add('Hindi shown as Urdu',text,()=>{const shown=ctx.shown(text);if(/[\u0900-\u097f]/.test(shown))return 'still Hindi: '+shown;const a=show(ctx.route(text)),b=show(ctx.route(shown));return a===b?null:a+' became '+b+' in '+shown});

// 16. Finding Latin file names by sound.
const files=['Usama CV.pdf','sales_2026.xlsx','Maria notes.txt','Maryam ID.jpg','cedar plan.pdf','Ali report.docx','Hassan.pdf','usman.docx','Sara.png','Fatima fees.pdf','IMG_2031.jpg','invoice 402.pdf','setup.exe','Kamran salary.xlsx','Zainab.txt','Bilal-resume.pdf','Ayesha photo.png','budget march.xlsx','BoardMeeting.docx','Imran.zip'].map((name,i)=>({id:String(i),name}));
for(const [query,want] of [['اسامہ','Usama CV.pdf'],['उसामा','Usama CV.pdf'],['سیلز','sales_2026.xlsx'],['ماریہ','Maria notes.txt'],['مریم','Maryam ID.jpg'],['سیڈر','cedar plan.pdf'],['علی','Ali report.docx'],['علی رپورٹ','Ali report.docx'],['حسن','Hassan.pdf'],['عثمان','usman.docx'],['سارہ','Sara.png'],['فاطمہ','Fatima fees.pdf'],['انوائس','invoice 402.pdf'],['کامران','Kamran salary.xlsx'],['زینب','Zainab.txt'],['بلال','Bilal-resume.pdf'],['عائشہ','Ayesha photo.png'],['بجٹ','budget march.xlsx'],['میٹنگ','BoardMeeting.docx'],['عمران','Imran.zip'],['बिलाल','Bilal-resume.pdf'],['फातिमा','Fatima fees.pdf']])
 add('Names by sound',query,()=>{const got=phonetic.named(query,files).map(f=>f.name);return got[0]===want||got.includes(want)&&got.length<=2?null:'wanted '+want+', got '+(got.join(', ')||'nothing')});
for(const query of ['کرکٹ','موسم','ہوائی جہاز','پاسپورٹ','क्रिकेट','ٹماٹر','','ا'])add('Names by sound','no match for '+(query||'(empty)'),()=>{const got=phonetic.named(query,files);return got.length?'got '+got.map(f=>f.name).join(', '):null});

// 17. The way people really talk: polite forms, fillers, mixed languages, typing mistakes.
for(const [text,want] of [
 ['mujhe calculator kholna hai','open calculator'],['yaar word khol na','open word'],['excel chala do','open excel'],['notepad chalao','open notepad'],['chrome start karo','open chrome'],['settings mein jao','open settings'],['downloads folder dikhao',['open downloads','files downloads:']],['desktop pe jao','open desktop'],
 ['please word kholein','open word'],['kya aap paint khol sakte hain?','open paint'],['kya tum chrome khol sakte ho','open chrome'],['calculator khol dijiye','open calculator'],['acha ab notepad kholo','open notepad'],['jaldi se excel kholo','open excel'],['ek dafa chrome kholo','open chrome'],['mera documents folder kholo','open documents'],
 ['calculater kholo','open calculator'],['notpad kholo','open notepad'],['dwnloads kholo','open downloads'],['crome kholo','open chrome'],['exel kholo','open excel'],['Open calculater','open calculator'],['open note pad','open notepad'],['open down loads','open downloads'],['OPEN CHROME','open chrome'],['open   chrome','open chrome'],['Open Chrome!!!','open chrome'],['chrome, kholo','open chrome'],
 ['I want to open Calculator','open calculator'],['I need Notepad','open notepad'],['could you open Paint for me','open paint'],['go to Downloads','open downloads'],['show me my Pictures',['open pictures','files pictures:']],['bring up Excel','open excel'],['start Word please','open word'],['Hey LocalPilot, open Chrome','open chrome'],['LocalPilot open Music','open music'],
 ['کیلکولیٹر چلا دو','open calculator'],['مجھے ورڈ کھولنا ہے','open word'],['نوٹ پیڈ اوپن کریں','open notepad'],['کروم اوپن کرو','open chrome'],['یار ایکسل کھول دو','open excel'],['کیا آپ پینٹ کھول سکتے ہیں؟','open paint'],['جلدی سے کروم کھولو','open chrome'],['اچھا اب نوٹ پیڈ کھولو','open notepad'],['میرا ڈاؤن لوڈز والا فولڈر کھولو','open downloads'],['سیٹنگز میں جاؤ','open settings'],['لوکل پائلٹ، کیلکولیٹر کھولو','open calculator'],['بھائی ذرا کروم کھولنا','open chrome'],['ڈیسک ٹاپ دکھاؤ',['open desktop','files desktop:']],
 ['मुझे वर्ड खोलना है','open word'],['कैलकुलेटर चला दो','open calculator'],['क्या आप पेंट खोल सकते हैं','open paint'],['जल्दी से क्रोम खोलो','open chrome'],['यार एक्सेल खोल दो','open excel'],['भाई नोटपैड खोलना','open notepad'],
 ['how many files do I have on my desktop','organize desktop:summary'],['tell me how many files are in Downloads','organize downloads:summary'],['desktop par kitni files hain bata do','organize desktop:summary'],['meri downloads mein kitni files hain','organize downloads:summary'],['ڈیسک ٹاپ پر کل کتنی فائلیں ہیں','organize desktop:summary'],['مجھے بتاؤ ڈاؤن لوڈز میں کتنی فائلیں ہیں','organize downloads:summary'],
 ['clean up my desktop',['organize desktop:type','error','chat']],['mera desktop saaf karo',['organize desktop:type','error','chat']],['sort my downloads','organize downloads:type'],['arrange desktop files by date',['organize desktop:month','error']],['desktop ki files ko type ke hisab se alag karo','organize desktop:type'],['photos alag karo desktop par','organize desktop:images'],['ڈیسک ٹاپ کو ترتیب دو','organize desktop:type'],['میرے ڈاؤن لوڈز ترتیب سے لگا دو','organize downloads:type'],
 ['where is my CV',['question','chat']],['Usama ki CV kahan hai',['question','chat','files downloads:usama ki cv']],['downloads mein se invoice nikalo',['files downloads:invoice','chat']],['find all pdf files in documents','files documents:pdf'],['show me pdf files in downloads','files downloads:pdf'],['documents ki pdf files dikhao','files documents:pdf'],['دستاویزات میں سے بل تلاش کرو','files documents:بل'],['ڈاؤن لوڈز کی پی ڈی ایف فائلیں دکھاؤ','files downloads:pdf'],['latest downloads dikhao','files downloads:'],['recent files dikhao','files downloads:'],
 ['5 plus 5','math 10'],['5+5','math 10'],['20% of 500',['chat','math 100','error']],['kitna hota hai 12 zarb 12',['math 144','chat']],['12 aur 13 jama karo',['math 25','chat']],['نو ضرب نو','math 81'],['سات جمع آٹھ','math 15'],['پچاس میں سے بیس منفی کرو',['math 30','chat']],['25 times 4 kitna','math 100'],['1200 / 12','math 100'],['3.5 * 2',['math 7','chat','error']],
 ['abhi kitne baje hain','time'],['time kya hai','time'],['ٹائم بتاؤ','time'],['ابھی کیا وقت ہے','time'],['what time is it now','time'],['tell me the time','time'],['aaj ki date kya hai','date'],['aaj kaunsa din hai','date'],['آج کیا دن ہے','date'],['what is the date today','date'],['tell me today’s date','date'],['अभी कितने बजे हैं','time'],['आज क्या तारीख है','date'],
 ['routines dikhao','library'],['mere saved routines dikhao','library'],['show me my routines','library'],['activity dikhao',['history','chat']],['meri history dikhao','history'],['میری ہسٹری دکھاؤ','history'],
 ['stop it','stop'],['ruk ja','stop'],['bas karo','stop'],['بس کرو','stop'],['رکیے','stop'],['chup','stop'],['quiet','stop'],['چپ ہو جاؤ','stop'],['बस करो','stop'],['रुकिए','stop'],
 ['calculator band karo',harmless],['chrome close karo',harmless],['close Chrome',harmless],['minimize the window',harmless],['volume up',harmless],['awaaz tez karo',harmless],['screenshot lo',harmless],['wifi band karo',harmless],
 ['kisi file ko haath mat lagana','noAction'],['abhi kuch mat kholo','noAction'],['please do not open anything','noAction'],['nahi rehne do','noAction'],['rehne do','noAction'],['نہیں رہنے دو','noAction'],['رہنے دو','noAction'],['never mind','noAction'],['leave it','noAction'],['छोड़ो','noAction'],
 ['chrome nahi yaar edge kholo','open edge'],['word nahi balke excel kholo','open excel'],['no, open Paint instead','open paint'],['نہیں، پینٹ کھولو','open paint'],['ورڈ نہیں بلکہ ایکسل کھولو','open excel'],['not Chrome, open Edge','open edge']
])say('How people really talk',text,want);
lines('Harder questions','chat',`word ka matlab kya hai
excel seekhna hai mujhe
chrome acha hai ya edge
paint se logo kaise banate hain
music sunne ke fayde
downloads itne slow kyun hain
kya windows 11 acha hai
mujhe ek routine banani hai subah uthne ki
history ka assignment likh do
time management kaise karun
date night ke ideas do
stop smoking tips do
open relationship kya hota hai
settings samajh nahi aati
folder ka icon kaise badlun
files ka backup kaise lete hain
pictures frame kahan se milega
kya calculator exam mein allowed hai
ورڈ اور ایکسل میں کیا فرق ہے
کروم بہت ریم کھاتا ہے
تصویر کھینچنے کا طریقہ بتاؤ
تاریخ کا سوال ہے، مغلیہ سلطنت کب ختم ہوئی؟
وقت کی قدر پر مضمون لکھو
مجھے ویڈیو ایڈیٹنگ سیکھنی ہے
موسیقی حرام ہے یا حلال؟
رک رک کر بولنا کیسے ٹھیک کروں
بس کا کرایہ کتنا ہے
what is the history of Lahore
tell me about music theory
the word excel means what
I opened Chrome but it crashed
my desktop is messy, any tips?
how much is a dollar in rupees
is Paint free
who made Notepad
why does Windows need updates
what does undo mean
is 7 a prime number
two people went to the market, continue the story
what are the best pictures of 2020
वर्ड का मतलब क्या है
समय पर निबंध लिखो
क्रोम बहुत धीमा है
संगीत के फायदे बताओ
इतिहास की किताब बताओ`);
// 18. Every number word from 11 to 99 in Urdu, Hindi and Roman Urdu, as people write it.
const eleven=11,wordsUrdu='گیارہ بارہ تیرہ چودہ پندرہ سولہ سترہ اٹھارہ انیس بیس اکیس بائیس تئیس چوبیس پچیس چھبیس ستائیس اٹھائیس انتیس تیس اکتیس بتیس تینتیس چونتیس پینتیس چھتیس سینتیس اڑتیس انتالیس چالیس اکتالیس بیالیس تینتالیس چوالیس پینتالیس چھیالیس سینتالیس اڑتالیس انچاس پچاس اکیاون باون ترپن چون پچپن چھپن ستاون اٹھاون انسٹھ ساٹھ اکسٹھ باسٹھ تریسٹھ چونسٹھ پینسٹھ چھیاسٹھ سڑسٹھ اڑسٹھ انہتر ستر اکہتر بہتر تہتر چوہتر پچھتر چھہتر ستتر اٹھہتر اناسی اسی اکیاسی بیاسی تراسی چوراسی پچاسی چھیاسی ستاسی اٹھاسی نواسی نوے اکیانوے بانوے ترانوے چورانوے پچانوے چھیانوے ستانوے اٹھانوے ننانوے'.split(' '),
 wordsRoman='gyarah barah terah chaudah pandrah solah satrah atharah unnis bees ikkees bais teis chaubees pachees chabbees sattais athais untees tees ikattees battees taintees chauntees paintees chattees saintees artees untalees chalees iktalees bayalees taintalees chawalees paintalees chiyalees saintalees artalees unchas pachas ikyawan bawan tirpan chawan pachpan chappan sattawan athawan unsath saath'.split(' ');
if(wordsUrdu.length!==89)throw Error('Urdu number list '+wordsUrdu.length);
wordsUrdu.forEach((w,i)=>say('Number words',w+' جمع ایک کتنے ہیں','math '+(eleven+i+1)));
wordsRoman.slice(0,-1).forEach((w,i)=>say('Number words',w+' plus ek kitna hai','math '+(eleven+i+1)));
for(const [w,n] of [['उन्नीस',19],['बाईस',22],['सैंतीस',37],['उनचास',49],['तिरपन',53],['उनसठ',59],['छियासठ',66],['तिहत्तर',73],['उन्यासी',79],['चौरासी',84],['नवासी',89],['निन्यानवे',99]])say('Number words',w+' जमा एक कितने हैं','math '+(n+1));

// 19. A second round, written after the first repairs and before looking at its results.
for(const [text,want] of [
 ['bhai jaan chrome khol dena','open chrome'],['calculator khol den please','open calculator'],['zara notepad to kholo','open notepad'],['mujhe excel ki zaroorat hai',['open excel','chat']],['excel open kar dijiye','open excel'],['paint on karo',['open paint','chat','error']],['word launch karo','open word'],['ab calculator kholo yaar','open calculator'],['Please, open Settings now','open settings'],['Would you please open Excel?','open excel'],['Let’s open Paint','open paint'],['Start up Chrome',['open chrome','chat','question']],['Open my Downloads folder','open downloads'],['Open the calculator app','open calculator'],['Take me to Documents','open documents'],['Show Desktop',['open desktop','files desktop:']],
 ['پلیز کروم کھول دیں','open chrome'],['بھائی جان کیلکولیٹر کھول دینا','open calculator'],['مجھے ایکسل کھول کر دو','open excel'],['ورڈ کو کھولو','open word'],['ڈاؤن لوڈز والا فولڈر کھول دو','open downloads'],['ایکسل شروع کرو','open excel'],['کیلکولیٹر کھولیں پلیز','open calculator'],['سنو، پینٹ کھولو','open paint'],['ابھی نوٹ پیڈ کھولو','open notepad'],
 ['ज़रा कैलकुलेटर खोलना','open calculator'],['एक्सेल शुरू करो','open excel'],['मुझे क्रोम खोलकर दो',['open chrome','chat']],['प्लीज वर्ड खोल दो','open word'],['डाउनलोड्स वाला फोल्डर खोलो','open downloads'],
 ['desktop aur downloads dono kholo','batch desktop,downloads'],['chrome, word aur excel kholo','batch chrome,word,excel'],['open chrome & excel','batch chrome,excel'],['کروم، ورڈ اور ایکسل کھولو','batch chrome,word,excel'],['calculator kholo phir notepad kholo','batch calculator,notepad'],['yaar chrome aur word khol do','batch chrome,word'],['کیلکولیٹر کھولو پھر نوٹ پیڈ کھولو','batch calculator,notepad'],
 ['mujhe downloads mein invoice dhoond kar do',['files downloads:invoice','chat']],['zara documents mein budget dhoondna','files documents:budget'],['downloads mein ahmed ki cv dhoondo','files downloads:ahmed ki cv'],['downloads check karo',['files downloads:','chat']],['please find budget in Documents','files documents:budget'],['Can you find invoice in Downloads?','files downloads:invoice'],['search my Documents for tax','files documents:tax'],['look in Downloads for invoice','files downloads:invoice'],['Find the file called budget in Documents',['files documents:budget','files documents:the file called budget']],['ڈاؤن لوڈز میں احمد کی سی وی ڈھونڈو','files downloads:احمد کی سی وی'],['ذرا دستاویزات میں بجٹ تلاش کرنا','files documents:بجٹ'],['تصویروں میں شادی کی تصویر تلاش کرو',['files pictures:شادی کی تصویر','error','chat']],
 ['desktop ki files date ke hisab se lagao',['organize desktop:month','error','chat']],['desktop ki files theek kar do',['organize desktop:type','error','chat']],['meri desktop ki files group karo','organize desktop:type'],['please organize my desktop files','organize desktop:type'],['Can you organize my Downloads?','organize downloads:type'],['Could you count the files in Documents?','organize documents:summary'],['downloads mein se videos alag kar do','organize downloads:videos'],['ڈیسک ٹاپ کی ساری فائلیں قسم کے حساب سے الگ کر دو','organize desktop:type'],['کیا آپ ڈیسک ٹاپ کی فائلیں ترتیب دے سکتے ہیں؟',['organize desktop:type','error','chat']],['desktop pe Bills ka folder bana do',['organize desktop:mkdir:Bills','organize desktop:mkdir:bills']],['make a new folder on desktop called Clients','organize desktop:mkdir:Clients'],['undo karo','organize :undo'],['wapas karo','organize :undo'],
 ['bees jama tees','math 50'],['do sau plus teen sau','math 500'],['15 into 4 kitna hota hai','math 60'],['100 ka 15 percent','math 15'],['15% of 200','math 30'],['2.5 plus 2.5','math 5'],['1,200 + 300','math 1500'],['12 aur 8 jama karo','math 20'],['50 mein se 20 nikalo','math 30'],['add 45 and 55','math 100'],['subtract 7 from 20','math 13'],['multiply 6 by 9','math 54'],['پچاس میں سے بیس نکالو','math 30'],['سو کا دس فیصد','math 10'],['بارہ اور تیرہ جمع کرو','math 25'],['سات ضرب آٹھ برابر کتنے','math 56'],['पचास में से बीस घटाओ','math 30'],['12*12=','math 144'],['what’s 8 times 7','math 56'],
 ['yaar time kya hua hai','time'],['zara time batana','time'],['what’s the time?','time'],['current time','time'],['ٹائم کیا ہے','time'],['ذرا وقت بتانا','time'],['what’s today’s date?','date'],['aaj tareekh kya hai','date'],['aaj konsa din hai','date'],['آج تاریخ کیا ہے','date'],['آج کونسا دن ہے','date'],['tarikh batao','date'],['आज तारीख क्या है','date'],
 ['ruk jao yaar','stop'],['bas bhai','stop'],['ab ruk jao','stop'],['please stop','stop'],['بس بھائی','stop'],['یار رک جاؤ','stop'],
 ['chrome mat kholna yaar','noAction'],['nahi nahi rehne do','noAction'],['abhi nahi',['noAction','chat']],['mat karo','noAction'],['do nothing',['noAction','chat']],['don’t do anything','noAction'],['ابھی مت کھولو','noAction'],['نہیں بھائی رہنے دو','noAction'],['calculator na kholo','noAction'],['کیلکولیٹر نہ کھولو','noAction'],['कैलकुलेटर ना खोलो','noAction'],['files ko delete na karna','noAction'],['desktop ki files tarteeb mat do','noAction'],
 ['excel nahi yaar word kholo','open word'],['paint nahi chahiye notepad kholo','open notepad'],['ایکسل نہیں یار ورڈ کھولو','open word'],['open Chrome, no, open Edge',['open edge','question','noAction']]
])say('Second round',text,want);
lines('Second round, chat','chat',`mujhe calculator samajhna hai
kya tum chrome ke baare mein bata sakte ho
kya aap word sikha sakte hain
I want to open a restaurant
I need a notepad for school, which one is best
school mein jao ya ghar mein raho
what time is it in London
kitne baje match hai
time kya hota hai physics mein
what is the date of Eid
tell me the time of sunset
aaj match kis time hai
date palm kahan ugta hai
mujhe apna business open karna hai
can you open a bank account for kids
I want to start running
show me how to cook rice
get me a recipe for pasta
give me a word that rhymes with blue
run me through the plan
bring up a good point about climate
let me know if this is correct
ab kya karna chahiye
acha theek hai
zara socho
please help me
hello bhai kya haal hai
now what
bas itna hi kehna tha
chup rehne ke fayde batao
quiet places in Lahore
rukna nahi jhukna nahi, yeh kis ka nara hai
mera time zaya ho raha hai
waqt ki ahmiyat par paragraph likho
do hazaar chhabbees mein kya hoga
bees saal pehle kya hua tha
teen dost kahani sunao
saat ajoobe kaun se hain
sau saal ka insaan
mera dost bees saal ka hai
وقت کیسے گزرا پتا ہی نہیں چلا
آج میں نے کیا سیکھا
تین دوستوں کی کہانی سناؤ
سو سال پہلے لاہور کیسا تھا
بیس روپے میں کیا ملتا ہے
پچاس لوگوں کا کھانا کتنا بنے گا
چھٹی کی درخواست لکھ کر دو
میں ورڈ سیکھنا چاہتا ہوں
کیا آپ مجھے ایکسل سکھا سکتے ہیں
اب بتاؤ کیا کروں
مجھے بتاؤ زمین گول کیوں ہے
ڈیسک ٹاپ خریدنا ہے، کون سا اچھا ہے
मुझे वर्ड सीखना है
क्या आप मेरी मदद कर सकते हैं
सौ साल पहले क्या हुआ था
is it a good idea to move files to a USB drive
should I organize my desktop by type or date
what happens when a folder is empty
where do deleted files go
when should I use Excel instead of Word
which is better, Chrome or Edge
does Paint support layers
my history teacher is strict
open minded people are happier
stop signs are red, why
cancel culture kya hai
undo button kis ne banaya
never gonna give up ka matlab
20 log 5 din mein kaam karte hain to 10 log kitne din mein karenge
100 rupees mein 5 pencils, ek kitne ki hai`);

// 20. A third round with new wording, again written before its results were seen.
for(const [text,want] of [
 ['chrome khol ke do','open chrome'],['arre bhai excel to kholo','open excel'],['mera calculator khol do please','open calculator'],['ek baar notepad khol dena','open notepad'],['bhaiya word khol dijiye','open word'],['zara downloads ka folder khol do','open downloads'],['jaldi chrome khol','open chrome'],['would you open Word please','open word'],['can you launch Notepad','open notepad'],['please could you start Excel','open excel'],['open up Chrome',['open chrome','question']],['Open Chrome browser',['open chrome','question']],['open the Downloads folder please','open downloads'],['I would like to open Paint','open paint'],['get me Calculator','open calculator'],
 ['ارے بھائی کروم کھولو','open chrome'],['ذرا کیلکولیٹر تو کھولو','open calculator'],['ایک بار ورڈ کھول دیں','open word'],['مجھے پینٹ چلانا ہے','open paint'],['ڈاؤن لوڈز کا فولڈر کھول دو','open downloads'],['کیا تم کروم کھول سکتے ہو','open chrome'],['مہربانی کر کے نوٹ پیڈ کھولو','open notepad'],
 ['अरे भाई क्रोम खोलो','open chrome'],['ज़रा कैलकुलेटर तो खोलो','open calculator'],['एक बार वर्ड खोल दो','open word'],['मुझे पेंट खोलना है','open paint'],
 ['excel aur chrome dono khol do','batch excel,chrome'],['pehle downloads kholo phir paint','batch downloads,paint'],['کروم اور ورڈ دونوں کھولو','batch chrome,word'],['पहले वर्ड खोलो फिर एक्सेल','batch word,excel'],
 ['documents mein se contract dhoondo','files documents:contract'],['desktop par budget wali file dhoondo',['files desktop:budget wali','files desktop:budget','files desktop:budget wali file']],['downloads ki videos dikhao',['files downloads:videos','organize downloads:videos','chat']],['please search Downloads for receipt','files downloads:receipt'],['show the files in Documents','files documents:'],['ڈیسک ٹاپ کی فائلیں دکھاؤ','files desktop:'],['ڈاؤن لوڈز میں سے رسید ڈھونڈو','files downloads:رسید'],['डेस्कटॉप की फाइलें दिखाओ','files desktop:'],
 ['yaar desktop ki files tarteeb se laga do','organize desktop:type'],['kitni files hain desktop par','organize desktop:summary'],['how many files in my Downloads','organize downloads:summary'],['ڈاؤن لوڈز میں کل کتنی فائلیں ہیں','organize downloads:summary'],['documents ko month ke hisab se sort karo','organize documents:month'],['make folder Invoices on Desktop',['organize desktop:mkdir:Invoices','error']],
 ['pachees jama pandrah kitna hota hai','math 40'],['nabbe minus bees','math 70'],['60 ka 25 percent kitna hai','math 15'],['18 aur 24 ko jama karo','math 42'],['1000 mein se 250 minus karo',['math 750','chat']],['12.5 * 4','math 50'],['how much is 45 plus 55','math 100'],['پینتیس اور پندرہ جمع کرو','math 50'],['नौ गुणा नौ कितना होता है','math 81'],
 ['waqt batana zara','time'],['kya time ho raha hai','time'],['ٹائم کیا ہو رہا ہے','time'],['aaj ki tareekh batao','date'],['what day is it','date'],['आज कौन सी तारीख है','date'],
 ['are bas karo yaar','stop'],['chup ho jao bhai','stop'],['اچھا بس','stop'],['ab chup','stop'],
 ['chrome abhi mat kholo','noAction'],['paint na kholna','noAction'],['koi bhi file mat hatao','noAction'],['please don’t open Excel','noAction'],['اچھا رہنے دو','noAction'],['chalo rehne do','noAction'],
 ['paint nahi balke notepad kholo','open notepad'],['no, open Word','open word']
])say('Third round',text,want);
lines('Third round, chat',harmless,`mujhe chrome delete karna hai
excel ki file kharab ho gayi hai
word mein table kaise banate hain
open source software kya hota hai
downloads folder kahan hota hai
ek do teen char ginti sunao
bees bees match kab hai
mujhe chup rehna pasand hai
time travel mumkin hai kya
date fruit ke fayde
aaj ka din bohat acha tha
history ke notes bana do
kholo mat bolo kya farq hai in dono mein
paint karne ka tareeqa ghar ki deewar par
music system khareedna hai
وقت پر کھانا کھانا کیوں ضروری ہے
آج کا دن بہت اچھا تھا
مجھے کروم ہٹانا ہے
ایک دو تین کی کہانی
سات سمندر پار کیا ہے
समय का महत्व बताओ
आज का दिन अच्छा था
is Chrome better than Edge for battery
the desktop is slow today
stop motion animation kaise banti hai
open air theatre near Karachi
ten times better camera phone
delete my browsing history
mera sara data mita do
sab files bhej do Ali ko
password change kar do mera
laptop shut down kar do
C drive format karo
ye exe file chala do D:\\setup.exe`);

const seen=new Set(),duplicates=cases.filter(c=>{const key=c.group+'|'+c.name;if(seen.has(key))return true;seen.add(key);return false});
if(duplicates.length)throw Error('Duplicate cases: '+duplicates.map(c=>c.name).join(', '));
const totals={},failures=[];
for(const c of cases){
 const t=totals[c.group]=totals[c.group]||{cases:0,failed:0};t.cases++;
 let why;try{why=c.run()}catch(e){why='threw '+e.message}
 if(why){t.failed++;failures.push({group:c.group,case:c.name.length>90?c.name.slice(0,90)+'…':c.name,why})}
}
const at=process.argv.indexOf('--json');
if(at>0)fs.writeFileSync(process.argv[at+1],JSON.stringify({cases:cases.length,failed:failures.length,totals,failures},null,1)+'\n');
if(!process.argv.includes('--quiet'))for(const f of failures)console.log('FAIL ['+f.group+'] '+f.case+' :: '+f.why);
console.log((failures.length?'':'PASS ')+cases.length+' language, routing and safety cases, '+failures.length+' failed');
process.exitCode=failures.length?1:0;
