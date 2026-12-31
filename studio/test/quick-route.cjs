// Offline checks for the two-model decision that lets a finished utterance skip Whisper.
// quick-transcripts.json holds real output of both IndicConformer models on the existing
// synthetic and public clips. No audio, model, host or action is used here.
// --serve answers JSONL {id,ur,hi} for TurnTiming.ps1 -Quick.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const web=name=>fs.readFileSync(path.resolve(__dirname,'../web',name),'utf8');
const source=['routes','phonetic','file-routes','files','session'].map(name=>web(name+'.js')).join('\n');
const numbers=web('voice.js').match(/const unitsUrdu=[\s\S]*?\.split\(' '\);/)[0];
const sent=[];
const ctx={window:{voiceCommands:JSON.parse(web('commands.json')),addEventListener(){}},dialog:{addEventListener(){}},
 document:{addEventListener(){}},state:{saved:[{id:4,name:'Weekly report',app:'notepad',count:3},{id:5,name:'Daily backup',app:'explorer',count:2}]},
 pilot:{messages:[],lang:'ur',selection:null},rpc:(op,data)=>{sent.push({op,...data});return Promise.resolve(true)},clearTimeout};
vm.runInNewContext(numbers+'\n'+source+`
this.agree=(ur,hi)=>{voiceDesk.clear();clearFileContext();return voiceDesk.agree(ur,hi)};
this.desk=voiceDesk;
this.route=text=>{voiceDesk.clear();clearFileContext();return voiceDesk.resolve(text,localFilesIntent(text)||pilotRoute(text,state,null))};
`,ctx);
const plain=v=>v==null?null:JSON.parse(JSON.stringify(v));
if(process.argv.includes('--serve')){
 const stream=require('node:readline').createInterface({input:process.stdin,crlfDelay:Infinity});
 stream.on('line',line=>{
  const q=JSON.parse(line),r=plain(ctx.agree(q.ur,q.hi));
  process.stdout.write(JSON.stringify({id:q.id,language:r?.language||'',settled:!!r?.settled,english:!r&&(ctx.desk.isEnglish(q.ur)||ctx.desk.isEnglish(q.hi))})+'\n')
 });
}else test();
function describe(text){
 const r=ctx.route(text);
 return r.kind+(r.kind==='organize'?' '+r.id+':'+r.mode:r.kind==='math'?' '+r.expr:r.id?' '+r.id:'')
}
function test(){
 const rows=JSON.parse(fs.readFileSync(path.join(__dirname,'quick-transcripts.json'),'utf8'));
 const expected={
  count:'organize desktop:summary',folder:'organize desktop:mkdir',named:'organize desktop:mkdir',negative:'noAction',
  organize:'organize desktop:type',pdf:'organize downloads:pdf',photos:'organize desktop:images',undo:'organize :undo',
  videos:'organize downloads:videos',calculate:'math 48 * 7',calculator:'open calculator','open-en':'open calculator',routines:'library'
 };
 const total={},wrong=[];
 for(const row of rows){
  const result=plain(ctx.agree(row.ur,row.hi));
  // acceptSpeech renders the chosen transcript in Urdu before routing it.
  const route=result?describe(ctx.urduScript(row[result.language])):'',kind=route.split(' ')[0];
  const t=total[row.set]=total[row.set]||{clips:0,commands:0,sentences:0,whisper:0};t.clips++;
  if(!result)t.whisper++;else if(kind==='chat')t.sentences++;else t.commands++;
  const want=row.set==='commands'?expected[row.clip]:null;
  if(want){if(!result||route!==want)wrong.push([row.clip,want,route,result])}
  // Outside the command set any accepted route must be harmless.
  else if(result&&!['chat','noAction','question'].includes(kind)&&!(row.clip==='speech/show-en.wav'&&kind==='library'))wrong.push([row.clip,'no action',route,result]);
 }
 assert.deepEqual(wrong,[]);
 assert.equal(total.commands.commands,13);
 assert.ok(total.people.sentences>=10,'Human sentences should not need Whisper: '+JSON.stringify(total.people));
 // Everyday sentences, typed or spoken. A stray "nahi" or a folder name does not make a command.
 for(const [text,kind] of [
 ['مجھے چینی نہ کھانے کے فائدے بتاؤ','chat'],['میری فائل ڈیلیٹ ہو گئی ہے','chat'],['نوٹ پیڈ نہیں کھل رہا','chat'],['Meri file delete ho gayi hai','chat'],['Notepad nahi khul raha','chat'],
 ['Mujhe samajh nahi aa raha','chat'],['Kal office nahi jaunga','chat'],['Meri awaaz nahi aa rahi','chat'],['یہ کام نہ کروں تو کیا ہوگا','chat'],['Files aur folders mein kya farq hai?','chat'],
 ['Excel nahi chahiye, Word kholo','open'],['Do not open Calculator','noAction'],['فائلیں ڈیلیٹ مت کرو','noAction'],['Files delete nahi karni','noAction'],['Notepad nahi kholna','noAction'],
 ['Mujhe Chrome band karna hai','chat'],['Please open Calculator','open'],['Calculator khol dein','open'],['kholo calculator','open'],['Downloads kholo','open'],['downloads folder khol do','open'],
 ['Mera laptop slow hai kya karun','chat'],['Aaj ka mausam kaisa hai','chat'],['Ek email likh do boss ke liye','chat'],['Delete the old files','error'],['میری ڈاؤن لوڈز خالی کر دو','error'],['ڈیسک ٹاپ کی فائلیں ڈیلیٹ کر دو','error'],
 ['Koi faida nahi hai','chat'],['ye theek nahi hai, dobara likho','chat'],['nahi, mujhe lamba jawab chahiye','chat'],['یہ جواب ٹھیک نہیں ہے، دوبارہ لکھو','chat'],['مجھے یہ نہیں، دوسرا طریقہ بتاؤ','chat'],['نہیں، مجھے تفصیل سے سمجھاؤ','chat'],['Do not use difficult words','chat'],['Write a poem, not a story','chat'],['Give me 3 ideas without sugar','chat'],['I do not understand this','chat'],['No, explain it again','chat'],['میں نے کہا تھا کہ یہ نہ لکھو','chat'],['میں نے کل فائلیں منتقل نہیں کیں، اب کیا ہوگا؟','chat'],['میں رات کو سو نہیں سکتا، کیا کروں؟','chat'],['میرا انٹرنیٹ بند ہو گیا ہے','chat'],['मेरी आवाज़ नहीं आ रही है','chat'],
 ['रुक जाओ','stop'],['رک جاو','stop'],['रुको','stop'],['آج کی تاریخ بتاؤ','date'],['वक़्त क्या हुआ है','time'],['तस्वीरों का फ़ोल्डर खोलो','open'],['सौ तकसीम चार कितना है','math'],
 ['ڈاؤن لوڈز میں دو سو چار تلاش کرو','files'],['نوٹ پیٹ کھولو','open'],['कैलकोलेटर मत खोलो','noAction'],['پہلے پینٹ پھر کیلکولیٹر کھوولو','batch'],
 ['اوپن دا ڈاکیومنٹس فولڈر','open'],['فائن ٹو ہنڈریڈ فور ان ڈاون لوڈز','files'],['ڈو ناٹ سینڈ دا میسیج','noAction'],['وٹ از تھرٹی ٹائمز فائیو','math'],['اوپن ورڈ ساری اوپن ایکسل انسٹیٹ','open'],['شو ہسٹری','history'],['اوپن دا ڈاکیومنٹس فالو','open'],['اوپن ورلڈ سوری اوپن ایکسل انسٹیٹ','open'],['ا منی فائلز آر آن دا ڈیکسٹ','organize'],['डोट नोट मूव एनी','noAction'],['فائو ٹو زیرو فور ان ڈاؤن لوڈ','files'],
 ['ون ٹوونٹی فائیو مائنس فائیو کتنا ہے','math'],['Open Word. Sorry. Open Excel instead.','open'],['ڈاؤن لوڈز میں اسامہ ڈ','files'],['انوائس چار سو دو کی پی ڈی ایف','question'],['دستاویزات کی فائلیں مہینے کے حساب سے الگ کر دوں','organize'],
 ['ڈیسک ٹاپ میں کیا مسئلہ ہے','chat'],['ڈاؤن لوڈز میں جگہ کم ہے','chat']
 ]){const got=ctx.route(text).kind;if(got!==kind)wrong.push([text,kind,got])}
 assert.deepEqual(wrong,[]);
 const none=(ur,hi,why)=>assert.equal(ctx.agree(ur,hi),null,why);
 const yes=(ur,hi,want,why)=>assert.deepEqual(plain(ctx.agree(ur,hi)),want,why);
 none('نوٹ پیڈ کھولو','कैलकुलेटर खोलो','different apps');
 none('کیلکولیٹر کھولو','कैलकुलेटर मत खोलो','one model heard a negation');
 for(const [command,refusal] of [
  ['Calculator kholo','Calculator na kholo'],['کیلکولیٹر کھولو','کیلکولیٹر نہ کھولو'],
  ['Calculator kholo','Calculator naa kholo'],['کیلکولیٹر کھولو','کیلکولیٹر نا کھولو'],
  ['Open Calculator','Open Calculator, sorry, open the other one instead'],
  ['کیلکولیٹر کھولو','कैलकुलेटर न खोलो'],['Open Paint',"Don't open Paint"],
  ['Open Paint','Rehne do'],['Open Paint','No thanks'],['Open Paint','Leave it'],
  ['Open Paint','Paint nai kholo'],['Paint kholo','Paint mat kholo'],
  ['Chrome nahi, Paint kholo','Paint nahi kholna'],
  ['Find invoices in Downloads','Rehne do'],['Show files in Downloads','Do not show files in Downloads'],
  ['Show history','Never mind'],['Open Word and Excel','Word aur Excel na kholo']
 ]){
  none(command,refusal,'refusal from second recognizer: '+refusal);
  none(refusal,command,'refusal from first recognizer: '+refusal);
 }
 yes('Calculator kholo','Calculator khol na',{language:'ur',settled:false},'friendly final na');
 yes('Calculator kholo','Calculator khol do naa',{language:'ur',settled:false},'friendly final naa');
 none('How many seconds in two minutes?','How many minutes in two hours?','same factor, different units');
 yes('Open Paint','Chrome nahi, Paint kholo',{language:'hi',settled:false},'keep the corrected request for review');
 yes('Chrome nahi, Paint kholo','Open Paint',{language:'ur',settled:false},'keep review in either order');
 yes('Stop','Rehne do',{language:'ur',settled:true},'stop remains immediate');
 none('ڈیسک ٹاپ پر رپورٹس کے نام سے فولڈر بنا دو','डेस्कटॉप पर तस्वीर के नाम से फोल्डर बना दो','different folder names');
 none('ڈیسک ٹاپ کی فائلیں ترتیب دے دو','डाउनलोड्स की फाइलें तरतीब दे दो','different folders');
 none('چھ ضرب سات کرو','छह गुणा आठ करो','different numbers');
 none('ڈیسک ٹاپ پر','डेस्कटॉप पर','unfinished phrase waits for the rest');
 yes('','कैलकुलेटर खोलो',{language:'hi',settled:false},'one model heard nothing');
 none('','','nobody heard anything');
 none('','नमस्ते आप कैसे हैं आज','a sentence needs both models');
 none('فوٹوشاپ بند کرو','फोटोशॉप बंद करो','a short unknown command gets a second opinion');
 none('چلاؤ','चलाओ','approval is never quick');
 none('میں کل دفتر نہیں آ سکتا','मुझे खाना बनाने का तरीका बताओ','different sentences');
 none('پلیز سینڈ آ میسیج ٹو مائی فرینڈ','प्लीज़ सेंड अ मैसेज टू माय फ्रेंड','unknown English request');
 none('ڈیسک ٹاپ کی فائلیں ترتیب دے دو','डेस्कटॉप की फाइलें तरतीब मत दो','only one model heard the refusal');
 yes('کیل کھولو','कैलकुलेटर खोलो',{language:'hi',settled:false},'one clear command is enough');
 yes('ڈاون لوڈز میں اکس تلاش کرو','डाउनलोड्स में इक्कीस तलाश करो',{language:'hi',settled:false},'digits win in a harmless search');
 yes('ہاو مینی فائلز آر آن دا ڈیسک ٹاپ','हाउ मेनी फ़ाइल्स आर ऑन द डेस्कटॉप',{language:'ur',settled:true},'English question in Urdu letters');
 yes('کیلکولیٹر کھولو','कैलकुलेटर खोलो',{language:'ur',settled:false},'app launch keeps the long pause');
 yes('ڈیسک ٹاپ پر رپورٹس کے نام سے فولڈر بنا دو','डेस्कटॉप पर रिपोर्ट्स के नाम से फोल्डर बना दो',{language:'ur',settled:false},'same folder name');
 yes('کیلکولیٹر کھولو اور پینٹ کھولو','कैलकुलेटर खोलो और पेंट खोलो',{language:'ur',settled:false},'batch still needs approval');
 yes('وقت کیا ہوا ہے','वक़्त क्या हुआ है',{language:'ur',settled:true},'time');
 yes('میرا پرنٹر کام کیوں نہیں کر رہا','मेरा प्रिंटर काम क्यों नहीं कर रहा',{language:'ur',settled:false},'question with a negative');
 yes('پاکستان کا دارالحکومت کیا ہے','पाकिस्तान का दारुल हुकूमत क्या है',{language:'ur',settled:false},'plain question');
 ctx.pilot.lang='hi';yes('کیلکولیٹر کھولو','कैलकुलेटर खोलो',{language:'hi',settled:false},'keep the chosen script');
 ctx.pilot.lang='en';none('کیلکولیٹر کھولو','कैलकुलेटर खोलो','English uses Whisper');
 ctx.pilot.lang='ur';ctx.pilot.selection={controls:[]};none('کیلکولیٹر کھولو','कैलकुलेटर खोलो','a selected window needs exact labels');
 ctx.pilot.selection=null;
 // A pending clarification belongs to the final transcript. Looking must not consume it or create one.
 ctx.desk.clear();ctx.desk.resolve('Find the report for Ali.',{kind:'chat',value:'x'});
 assert.equal(ctx.desk.agree('ڈاؤن لوڈز','डाउनलोड्स'),null);
 assert.equal(ctx.desk.resolve('Downloads',{kind:'chat',value:'Downloads'}).kind,'files');
 ctx.desk.clear();ctx.desk.agree('علی کی رپورٹ ڈھونڈو','अली की रिपोर्ट ढूंढो');
 assert.equal(ctx.desk.resolve('Downloads',{kind:'chat',value:'Downloads'}).kind,'chat');
 // The page names a transcript. It never sends text back to the host.
 ctx.desk.event({event:'micQuick',info:JSON.stringify({id:'k1',ur:'کیلکولیٹر کھولو',hi:'कैलकुलेटर खोलो'})});
 ctx.desk.event({event:'micQuick',info:JSON.stringify({id:'k2',ur:'نوٹ پیڈ کھولو',hi:'कैलकुलेटर खोलो'})});
 ctx.desk.event({event:'micQuick',info:JSON.stringify({id:'k3',ur:'کیلکولیٹر نہ کھولو',hi:'कैलकुलेटर खोलो'})});
 ctx.desk.event({event:'micQuick',info:'not json'});
 assert.deepEqual(sent,[{op:'micQuick',id:'k1',language:'ur',settled:false,english:false},{op:'micQuick',id:'k2',language:'',settled:false,english:false},{op:'micQuick',id:'k3',language:'',settled:false,english:false}]);
 console.log('PASS quick decision on '+rows.length+' recorded transcript pairs',JSON.stringify(total));
}
