// Node only. Run from D:\LocalPilot with node studio\test\file-routes.cjs.
// Pure text fixtures, including synthetic local TTS-to-Whisper transcriptions.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path'),vm=require('node:vm');
const box=vm.createContext(Object.create(null));
vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../web/file-routes.js'),'utf8'),box,{timeout:2000});
let checked=0,failures=0;
function check(phrase,expected,ctx){
 const actual=JSON.parse(JSON.stringify(box.fileRoute(phrase,ctx)));
 checked++;
 try {
  if(expected==='error')assert.ok(actual?.kind==='error'&&actual.message?.length);
  else assert.deepStrictEqual(actual,expected);
 }catch(e){console.error(phrase,ctx||'',expected,actual);failures++}
}
const ok=(phrase,id,mode='type',value='',ctx)=>check(phrase,{kind:'organize',id,mode,value},ctx);
const base=Object.freeze({id:'desktop',mode:'type',value:''});
for(const phrase of ['Organize my desktop','Hey LocalPilot, could you please organize my desktop files by type?',
 'Desktop ki files tarteeb de do','Yaar mere desktop ki files arrange kar do',
 'یار میرے ڈیسک ٹاپ کی فائلیں ترتیب دے دو۔','یار میرے دسک ٹاب کی فائلیں ترتیب دے دو',
 'कृपया डेस्कटॉप की फ़ाइलें व्यवस्थित कर दो','यार मेरे देस्क ताब की फाँले तरतीप देदो'])ok(phrase,'desktop');
for(const phrase of ['Separate my PDFs in Downloads','Downloads mein sirf PDF files alag kar do',
 'ڈاؤن لوڈز میں صرف پی ڈی ایف فائلیں الگ کر دو','داونلوڈز میں صرف PDF فائلیں علک کر دو',
 'डाउनलोड्स में सिर्फ पीडीएफ फाइलें अलग कर दो'])ok(phrase,'downloads','pdf');
for(const phrase of ['Desktop par tasveeren alag karo','ڈیسک ٹاپ پر تصویریں الگ کر دو',
 'دسکٹاپ پر تصویریں علک کر دو','डेस्कटॉप पर तस्वीरें अलग कर दो'])ok(phrase,'desktop','images');
ok('Organize my files','','type');
ok('Group files by month','','month');
ok('Sort the sample files by month','demo','month');
ok('organize the sample files','demo');
ok('organize the demo folder','demo');
ok('Separate the videos in the demo folder','demo','videos');
ok('ڈیمو کی فائلیں ترتیب دو','demo');
ok('میرے دونلوڈز میں ویڈیوز علک کر دو','downloads','videos');
ok('Organize my Documents by month','documents','month');
ok('Documents ko mahine ke hisab se sort kar do','documents','month');
ok('ڈاکومنٹس کی فائلیں مہینے کے حساب سے الگ کر دو','documents','month');
ok('दस्तावेज़ की फाइलें महीने के हिसाब से अलग कर दो','documents','month');
ok('Separate documents in downloads','downloads','documents');
ok('Group all spreadsheets on my desktop','desktop','spreadsheets');
ok('Downloads mein excel files alag karo','downloads','spreadsheets');
ok('ڈاؤن لوڈز میں آڈیو فائلیں الگ کر دیں','downloads','audio');
ok('Separate zip files in Downloads','downloads','archives');
for(const phrase of ['How many files are on my Desktop?','Count all desktop files',
 'Desktop par kitni files hain?', 'ڈیسک ٹاپ پر کتنی فائلیں ہیں؟','دیسکٹاپ پر کتنی فائلے ہیں',
 'डेस्कटॉप पर कितनी फाइलें हैं','देस्क्टाप पर कितनी फायले है'])ok(phrase,'desktop','summary');
for(const phrase of ['Create a new folder on Desktop','Desktop par naya folder bana do',
 'ڈیسک ٹاپ پر نیا فولڈر بنا دو','دسک ٹاپر نیا فولڈر بنادو','डेस्कटॉप पर नया फोल्डर बना दो'])ok(phrase,'desktop','mkdir');
ok('Create a folder named Work Reports in Documents','documents','mkdir','Work Reports');
ok('Make a folder called "Tax 2026" on desktop','desktop','mkdir','Tax 2026');
ok('create folder Budget 2026','','mkdir','Budget 2026');
ok('Desktop par Reports naam ka folder bana do','desktop','mkdir','Reports');
ok('یار ڈیسک ٹاپ پر چھٹیوں کے نام سے ایک فولڈر بنا دو۔','desktop','mkdir','چھٹیوں');
ok('YAR DESK TOP پر چھوٹیوں کے نام سے ایک فولڈر بنا دو','desktop','mkdir','چھوٹیوں');
ok('डेस्कटॉप पर काम के नाम से फोल्डर बना दो','desktop','mkdir','काम');
for(const phrase of ['undo','undo it','undo last file action','restore my files','move them back','put my files back',
 'ab inhe wapas rakh do','pichla kaam wapis karo','پچھلا کام واپس کرو','میری فائلیں واپس رکھ دو',
 'ان ڈو کرو','پچھلا کام انڈو کر دو','मेरी फाइलें वापस रख दो','मेरी फायले वापस रख्दो'])ok(phrase,'','undo');
ok('Desktop par','desktop','pdf','',{id:'',mode:'pdf'});
ok('Downloads','downloads','month','',{id:'desktop',mode:'month'});
ok('sirf pdf','desktop','pdf','',base);
ok('nahi sirf tasveeren','desktop','images','',base);
ok('by month','desktop','month','',base);
ok('صرف پی ڈی ایف','desktop','pdf','',base);
ok('صرف دستاویزات','desktop','documents','',base);
ok('सिर्फ एक्सेल','desktop','spreadsheets','',base);
ok('نہیں صرف تصویریں','desktop','images','',base);
ok('Desktop','desktop','mkdir','Quarterly',{id:'',mode:'mkdir',value:'Quarterly'});
for(const p of ['Show my files','find PDFs in Downloads','open downloads','show my recent downloads','show recent files in Documents',
 'Downloads mein files dikhao','ڈاؤن لوڈز میں فائلیں دکھاؤ','फाइलें दिखाओ','How can I organize files?',
 'Tell me how to sort desktop files','What is file organization?','I like organized files','We organize desktop files every week.',
 'File organization is useful','I said organize my files','should I sort my files?','मेरी फाइलें कैसे व्यवस्थित करूं',
 'ڈیسک ٹاپ کی فائلیں کیسے ترتیب دوں؟','آج کیا وقت ہے','open excel','help me write a note','24 + 6','undo in Photoshop',
 'show my routines','stop','ڈیسک ٹاپ','Downloads','sirf pdf','by month','organize my schedule','create a note in notepad'])check(p,null);
for(const p of ['Delete desktop files','don’t organize my downloads','Never sort files','no desktop files','desktop files delete mat karna',
 'ڈیسک ٹاپ کی فائلیں ڈیلیٹ مت کرنا','دسک ٹاپ کی فائلین ڈیلیٹ مت کرنا','ڈیسک ٹاپ کی فائلیں ترتیب نہ دو',
 'देस्क तोब की फायलें देलेट मत करना','डेस्कटॉप की फाइलें डिलीट मत करना','डेस्कटॉप की फाइलें मत रखना',
 'archive and delete files in downloads','move files from Desktop to Downloads',
 'Organize my desktop and documents','Organize desktop files by type and month','separate PDFs and photos on desktop',
 'sort Desktop files by date','arrange files on D:\\work','organize all files except PDFs','sort monthly PDFs in downloads',
 'rename Desktop files','copy my Desktop files','create a folder named CON on Desktop','create folder ../oops on Desktop',
 'create a folder named "a/b" on Desktop','create folder called bad:name','create folder named '+ 'a'.repeat(57),
 'create a folder named .','create folder called LPT1 in Downloads','organize desktop files then open Notepad',
 'separate PDFs on downloads and delete them','दाउन लोड़्ज में सर्फ पीदी अप फालें गलग कर दो'])check(p,'error');
for(const p of ['don’t','mat karo','no','do not','nahi sirf tasveeren mat karo','delete them','بس نہیں'])check(p,'error',base);
for(const p of ['yes','run it','continue','please','hello','downloads dikhao','open my downloads','what is today’s date?'])check(p,null,base);
ok('named Weekly reports','desktop','mkdir','Weekly reports',{id:'desktop',mode:'mkdir'});
ok('Organize these files','','type');
ok('how many files by type in downloads','downloads','summary');
ok('please sort the desktop files into folders','desktop');
ok('ان ڈو کر دو','','undo');
ok('کیا آپ میری فائلیں الگ کر سکتے ہیں','','type');
ok('ڈاؤن لوڈز کی فائلوں کو الگ الگ فولڈرز میں ڈال دو','downloads');
for(const p of ['stop','cancel it','cancel','بس','bas','undo in Photoshop'])check(p,null,base);
for(const p of ['sort files from Desktop into documents folder','organize desktop files in documents','organize files in Pictures',
 'zip the files in Downloads','organize my desktop files and then upload them'])check(p,'error');
for(const p of ['Yaar desktop pe jitni bhi files hain unko alag alag folders mein rakh do',
'یار میرے ڈیسک ٹاپ پر جتنی بھی فائلیں ہیں ان کو الگ الگ فولڈر میں رکھ دو',
'ChatGPT please organize the files on my desktop into folders by type',
'LocalPilot please organize the files on my desktop into folders by type',
'यार मेरे डेस्कटॉप पर जितनी भी फाइलें हैं उनको अलग अलग फोल्डर में रख दो'])ok(p,'desktop');
ok('Downloads mein jo PDF hain unko alag kar do','downloads','pdf');
for(const p of ['Organize desktop files by client','sort downloads by date','sort my files by project'])check(p,'error');
if(failures){console.error(failures+' failures of '+checked);process.exitCode=1}
else console.log('PASS '+checked+' synthetic file routes, speech variants, follow-ups and safety checks.');

