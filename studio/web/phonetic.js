// Resolve user-supplied names only against caller-provided metadata. No command execution.
(() => {
 'use strict';
 const categories=new Map([
  ['app','app'],['application','app'],['ایپ','app'],['ऐप','app'],
  ['folder','folder'],['فولڈر','folder'],['फ़ोल्डर','folder'],['फोल्डर','folder'],
  ['file','file'],['فائل','file'],['फ़ाइल','file'],['फाइल','file'],
  ['routine','routine'],['روٹین','routine'],['रूटीन','routine']
 ]);
 const kinds=new Set(categories.values());
 const negative=/^(?:no|not|never|dont|cannot|cant|without|except|stop|cancel|mat(?:karo|karna|kholo)?|nahi[n]?|nhi|na|naa|ni|nai|bina|مت|نہ|نا|نہیں|نہی|بغیر|روکو|मत|नहीं|नही|ना|न|बिना|रुको)$/u;
 const unrelated=/^(?:delete|erase|remove|send|upload|overwrite|rename|move|replace|pay|email|publish|and|then|aur|hatao|bhejo|mitao|اور|پھر|حذف|بھیجو|مٹاؤ|ڈیلیٹ|और|फिर|भेजो|मिटाओ|डिलीट)$/u;
 const letters={
  'آ':'a','ا':'a','أ':'a','إ':'i','ب':'b','پ':'p','ت':'t','ٹ':'t','ث':'s','ج':'j','چ':'ch','ح':'h','خ':'kh',
  'د':'d','ڈ':'d','ذ':'z','ر':'r','ڑ':'r','ز':'z','ژ':'zh','س':'s','ش':'sh','ص':'s','ض':'z','ط':'t','ظ':'z',
  'ع':'a','غ':'gh','ف':'f','ق':'q','ک':'k','گ':'g','ل':'l','م':'m','ن':'n','ں':'n','ہ':'h','ھ':'h','ة':'a',
  'ؤ':'o','ئ':'i','ء':'','ی':'i','ے':'e',
  'क':'k','ख':'kh','ग':'g','घ':'gh','ङ':'n','च':'ch','छ':'ch','ज':'j','झ':'jh','ञ':'n','ट':'t','ठ':'th',
  'ड':'d','ढ':'dh','ण':'n','त':'t','थ':'th','द':'d','ध':'dh','न':'n','प':'p','फ':'f','ब':'b','भ':'bh',
  'म':'m','य':'y','र':'r','ल':'l','व':'v','श':'sh','ष':'sh','स':'s','ह':'h','ा':'a','ि':'i','ी':'i',
  'ु':'u','ू':'u','े':'e','ै':'ai','ो':'o','ौ':'o','ॉ':'o','ं':'n','ँ':'n','अ':'a','आ':'a','इ':'i',
  'ई':'i','उ':'u','ऊ':'u','ए':'e','ऐ':'ai','ओ':'o','औ':'o','्':'','़':''
 };
 function normalize(s){
  return s.normalize('NFKC').toLowerCase().replace(/[\u064b-\u065f\u0670\u0640\u200c\u200d’']/gu,'')
   .replace(/[يى]/gu,'ی').replace(/ك/gu,'ک').replace(/ه/gu,'ہ')
   .replace(/[۰-۹٠-٩०-९]/gu,x=>String(x.charCodeAt(0)-(x>='०'?0x966:x>='۰'?0x6f0:0x660)))
   .replace(/\s+/gu,' ').trim();
 }
 // The vocabulary is compared with every spoken word, so keep its converted forms.
 const known=new Map();
 function sounds(name){
  const kept=known.get(name);if(kept)return kept;
  const result=convert(name);
  if(name.length<=64){if(known.size>3000)known.clear();known.set(name,result)}
  return result
 }
 function convert(name){
  // A final ہ after a consonant is the vowel in سارہ and اسامہ.
  const literal=normalize(name).replace(/(?<=[\p{L}])ہ(?![\p{L}\p{M}])/gu,'ا').replace(/[^\p{L}\p{M}\p{N}]/gu,'');
  // Persian sounds in Devanagari carry a nukta. Read them before the plain letters.
  const roman=literal.replace(/ज\u093c/gu,'z').replace(/फ\u093c/gu,'f').replace(/[डढ]\u093c/gu,'r').replace(/چھ/gu,'ch').replace(/^ای/u,'e').replace(/و(?=[ایے])/gu,'v').replace(/^و/u,'v').replace(/و/gu,'o')
   .replace(/[^\x00-\x7f]/gu,c=>letters[c]??c)
   .replace(/ph/g,'f').replace(/ch(?=[rl])/g,'k').replace(/ck/g,'k').replace(/dg(?=[eiy])/g,'j').replace(/c(?=[eiy])/g,'s')
   .replace(/c(?!h)/g,'k').replace(/q/g,'k').replace(/x/g,'ks').replace(/z/g,'s')
   .replace(/([aeiou])w/g,'$1').replace(/w/g,'v').replace(/(.)\1+/g,'$1');
  const key=roman.replace(/[aeiouy]/g,'').replace(/(.)\1+/g,'$1');
  return {literal,roman,key,numbers:name.match(/\d+/g)?.join(':')||''};
 }
 function similarity(a,b){
  if(a===b)return 1;
  const n=Math.max(a.length,b.length);
  if(!a||!b||Math.abs(a.length-b.length)>n*.45)return 0;
  let row=Array.from({length:b.length+1},(_,i)=>i), older;
  for(let i=1;i<=a.length;i++){
   const next=[i];
   for(let j=1;j<=b.length;j++){
    let v=Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));
    if(i>1 && j>1 && a[i-1]===b[j-2] && a[i-2]===b[j-1])v=Math.min(v,older[j-2]+1);
    next.push(v);
   }
   older=row;row=next;
  }
  return 1-row[b.length]/n;
 }
 function score(a,b){
  if(!a.literal||!b.literal||a.numbers!==b.numbers)return 0;
  if(a.literal===b.literal)return 1;
  if(Math.min(a.literal.length,b.literal.length)<3)return 0;
  if(a.roman===b.roman)return .97;
  const text=similarity(a.roman,b.roman), key=similarity(a.key,b.key);
  if(a.key===b.key && a.key.length>=3 && text>=.48)return .9+.07*text;
  if(text>=.8 && key>=.74 && a.roman.length>=5)return .88+.08*text;
  return Math.min(.85,.55*text+.45*key);
 }
 // Distinguish language tasks and negative questions from prohibitions.
 // Never use a fuzzy match to choose a replacement target after a correction.
 function context(text){
  const s=normalize(text),tokens=s.split(/[^\p{L}\p{N}\p{M}]+/u);
  const negated=tokens.some(w=>negative.test(w))||/\b(?:wont|wouldnt|isnt|doesnt|didnt|dont|wasnt)\b/u.test(s);
  const correction=tokens.some(w=>/^(?:sorry|instead|بلکہ|معاف|बल्कि)$/u.test(w));
  const translation=/^(?:please )?(?:translate|explain|define|write (?:an? |that |to )|draft (?:an? |that )|ترجمہ|سمجھاؤ|अनुवाद)(?: |$)/u.test(s)
    || /(?:^| )(?:ka matlab|کا مطلب|کا ترجمہ|का मतलब|अनुवाद करो|likho (?:ke|ki)|لکھو کہ|لکھیں کہ|लिखो कि)(?: |$)/u.test(s);
  const info=/^(?:why|how (?:do|can|to|should|would)|what (?:is|does|if|should)|where (?:is|are)|can you explain|kya wajah)(?: |$)/u.test(s)
    || /(?:^| )(?:kyun|kyon|kaise|کیوں|کیسے|क्यों|कैसे)(?:[ ?؟।]|$)/u.test(s);
  if(translation||((negated||correction)&&info))return 'chat';
  if(tokens.some(w=>/^(?:never|dont|not|mat(?:karo|karna|kholo)?|مت|نہ|मत|ना|cancel|stop|روکو|रुको)$/u.test(w)))return 'negative';
  if(correction||/(?:^| )(?:nahi[n]?|nhi|نہیں|نہی|नहीं|नही)(?:[,،]? )/u.test(s))return 'correction';
  return negated?'negative':'normal'
 }
 function parse(text){
  let s=normalize(text);
  const tokens=s.split(/[^\p{L}\p{N}\p{M}]+/u);
  if(tokens.some(word=>negative.test(word)))return {negated:true};
  if(!s || tokens.some(word=>unrelated.test(word)) || /[\\/;:<>=|&\x00-\x1f]/u.test(s))return null;
  s=s.replace(/[!?,،۔؟।.]+$/u,'').replace(/^(?:please|plz|براہ کرم|कृपया) /u,'').trim();
  const before=s;
  s=s.replace(/^(?:open|launch|start|run|kholo|chalao|کھولو|چلاؤ|खोलो|चलाओ) (?:the )?/u,'')
   .replace(/ (?:ko |کو |को )?(?:kholo|khol do|kholna|chalao|chala do|کھولو|کھول دو|کھولیں|چلاؤ|چلا دو|چلائیں|खोलो|खोल दो|चलाओ|चला दो|(?:open|run|start|launch)(?: (?:karo|kro|kar do|kardo|کرو|کر دو|करो|कर दो))?)$/u,'');
  const explicit=s!==before;
  const parts=s.split(' ');
  let category=null;
  if(parts.length>1 && categories.has(parts[0]))category=categories.get(parts.shift());
  else if(parts.length>1 && categories.has(parts[parts.length-1])){
   category=categories.get(parts.pop());
   if(/^(?:wali|wala|والی|والا|वाली|वाला)$/u.test(parts[parts.length-1]))parts.pop();
  }
  s=parts.join(' ').replace(/^["“]|["”]$/gu,'').trim();
  if(!s || s.length>96 || /(?:^|\s)(?:open|launch|run|start|kholo|chalao)(?:$|\s)/u.test(s))return null;
  return {name:s,category,explicit};
 }
 function match(text,items,options={}){
  const result={status:'none',item:null,choices:[],score:0,explicit:false};
  if(typeof text!=='string' || text.length>256 || !Array.isArray(items))return result;
  const parsed=parse(text);
  if(!parsed)return result;
  if(parsed.negated)return {...result,status:'negated'};
  result.explicit=parsed.explicit;
  const query=sounds(parsed.name);
  const seen=new Set(), best=[];
  if(!query.literal || items.length>4096)return result;
  const extension=parsed.name.match(/\.[a-z0-9]{1,10}$/u)?.[0];
  for(const item of items){
   if(!item || !kinds.has(item.kind) || (parsed.category && item.kind!==parsed.category) ||
      typeof item.name!=='string' || !item.name.trim() || item.name.length>240 ||
      !((typeof item.id==='string' && item.id.trim()) || Number.isSafeInteger(item.id)))continue;
   const id=item.kind+':'+item.id;
   if(seen.has(id))continue;
   let name=normalize(item.name);
   if(extension && (item.kind!=='file'||!name.endsWith(extension)))continue;
   if(item.kind==='file' && !extension)name=name.replace(/\.[a-z0-9]{1,10}$/u,'');
   let n=score(query,sounds(name));
   if(item.kind==='app' && name.includes(' ')){
    const alias=name.split(' ').pop();
    if(alias.length>=3)n=Math.max(n,.98*score(query,sounds(alias)));
   }
   if(n<.61)continue;
   seen.add(id);best.push({item,n});
  }
  if(!best.length)return result;
  best.sort((a,b)=>b.n-a.n);
  result.score=Math.round(best[0].n*1000)/1000;
  const clear=best.length===1 || best[0].n-best[1].n>=.085;
  if(clear && result.score>=.875)return {...result,status:'match',item:best[0].item};
  if(options?.clarified)return result;
  return {...result,status:'clarify',choices:best.slice(0,3).map(x=>x.item)};
 }
 // One spoken word or short phrase against a small closed vocabulary. The caller
 // decides what the key means. Ambiguous or weak matches return an empty string.
 const answers=new WeakMap();
 function word(text,vocabulary){
  const heard=sounds(text);
  if(heard.key.length<3)return '';
  if(!answers.has(vocabulary))answers.set(vocabulary,new Map());
  const seen=answers.get(vocabulary);
  if(seen.has(text))return seen.get(text);
  // A match needs at least 74% of the consonants, so very different lengths cannot win.
  const possible=p=>p.literal===heard.literal||(p.key[0]===heard.key[0]&&Math.abs(p.key.length-heard.key.length)<=Math.max(p.key.length,heard.key.length)*.26);
  const ranked=Object.entries(vocabulary).map(([key,names])=>
    ({key,n:Math.max(0,...names.map(name=>{const p=sounds(name);return possible(p)?score(heard,p):0}))})).sort((a,b)=>b.n-a.n);
  const found=ranked[0]?.n>=.9&&ranked[0].n-(ranked[1]?.n||0)>=.085?ranked[0].key:'';
  if(seen.size>2000)seen.clear();
  seen.set(text,found);return found
 }
 // The same name written in two scripts, for example چھٹیوں and छुट्टियों.
 const alike=(a,b)=>score(sounds(a),sounds(b))>=.9;
 // Files whose Latin names sound like a name spoken in Urdu or Hindi. Every spoken word must be present.
 function named(query,items){
  const wanted=normalize(query).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).map(sounds);
  if(!wanted.length||wanted.length>8||wanted.some(w=>w.literal.length<2))return [];
  return items.map(item=>{
   const parts=item.name.replace(/\.[A-Za-z0-9]{1,10}$/u,'').replace(/(\p{Ll})(\p{Lu})/gu,'$1 $2').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).map(sounds);
   // Names such as مری and Maria have only two consonants. Require both and most of the vowels.
   const near=(w,p)=>w.key.length===2&&w.key===p.key&&w.roman[0]===p.roman[0]&&similarity(w.roman,p.roman)>=.55?.9:score(w,p);
   return {item,n:Math.min(...wanted.map(w=>Math.max(0,...parts.map(p=>near(w,p)))))}
  }).filter(x=>x.n>=.9).sort((a,b)=>b.n-a.n).map(x=>x.item)
 }
 // Consonant agreement between Urdu and Devanagari transcripts of one utterance.
 // Neither model reports a confidence, so their agreement stands in for one.
 const closeness=(a,b)=>similarity(sounds(a).key,sounds(b).key);
 window.LocalPilotPhonetic=Object.freeze({match,context,word,alike,closeness,named});
})();
