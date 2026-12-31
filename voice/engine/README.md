---
language:
- hi
- bn
- ur
- or
- ta
- kn
- te
- ml
- sa
- sd
- mni
- pa
- mr
- gu
license: cc-by-4.0
library_name: gguf
pipeline_tag: text-to-speech
tags:
- text-to-speech
- tts
- indic
- multilingual
- gguf
- tiny
- cpu
datasets:
- ai4bharat/Rasa
---

# Tiny Voca Indic 30M

A small text-to-speech model for **14 Indian languages**: **29.5M parameters**, one female voice per language and eight
speaking styles. It runs on a CPU, about 20x faster than real time in the included C++ engine.

Languages: Hindi `hi`, Bengali `bn`, Urdu `ur`, Odia `or`, Tamil `ta`, Kannada `kn`, Telugu `te`, Malayalam `ml`,
Sanskrit `sa`, Sindhi `sd`, Manipuri `mni`, Punjabi `pa`, Marathi `mr`, Gujarati `gu`. English words inside a sentence
are read in English.

The multilingual sibling of [Tiny Voca Hindi 5M](https://huggingface.co/RL10x/tiny-voca-hindi-5m).

## Examples

All clips were made with the 8-bit GGUF in the C++ engine on a laptop CPU. Numbers, dates and money are turned into
words before speaking.

### Hindi: speaking styles

**Neutral** · 7.8 s of audio, made in 0.20 s

> भारत एक विशाल देश है, जहाँ अनेक भाषाएँ बोली जाती हैं और हर क्षेत्र की अपनी अलग संस्कृति है।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/style_neutral.wav"></audio>

**Conversational** · 5.4 s of audio, made in 0.14 s

> अरे यार, तुम कल आए क्यों नहीं? मैं पूरे दिन तुम्हारा इंतज़ार करती रही।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/style_conv.wav"></audio>

**Happy** · 5.4 s of audio, made in 0.14 s

> वाह! आज तो कमाल हो गया, मुझे नौकरी मिल गई है, मैं बहुत खुश हूँ!

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/style_happy.wav"></audio>

**Sad** · 6.1 s of audio, made in 0.15 s

> उसके जाने के बाद यह घर बहुत सूना लगता है, कुछ भी पहले जैसा नहीं रहा।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/style_sad.wav"></audio>

**Angry** · 4.8 s of audio, made in 0.12 s

> मैंने तुमसे कितनी बार कहा है कि मेरी चीज़ों को हाथ मत लगाया करो!

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/style_anger.wav"></audio>

**Afraid** · 5.8 s of audio, made in 0.14 s

> बाहर कोई है... मुझे किसी के कदमों की आवाज़ सुनाई दे रही है, दरवाज़ा बंद कर दो।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/style_fear.wav"></audio>

**Surprised** · 4.6 s of audio, made in 0.12 s

> क्या? तुमने यह सब अकेले बनाया? मुझे तो यकीन ही नहीं हो रहा!

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/style_surprise.wav"></audio>

**Disgusted** · 5.1 s of audio, made in 0.12 s

> छी, यह खाना कितने दिन पुराना है? इसमें से तो बदबू आ रही है।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/style_disgust.wav"></audio>

### Hindi: numbers and long passages

**Neutral** · 11.7 s of audio, made in 0.32 s

> मेरा फ़ोन नंबर 9876543210 है और मेरी फ़्लाइट 15/08/2025 को सुबह 7:30 बजे है।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/numbers_0.wav"></audio>

**Neutral** · 7.3 s of audio, made in 0.19 s

> इस फ़ोन की कीमत ₹24,999 है, यानी पिछले साल से 12% कम।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/numbers_1.wav"></audio>

**Neutral** · 37.6 s of audio, made in 1.13 s

> मौसम विभाग के अनुसार आज दिल्ली का अधिकतम तापमान 42 डिग्री सेल्सियस दर्ज किया गया, जो पिछले 10 सालों में सबसे ज़्यादा है। सुबह 6 बजे से ही गर्म हवाएँ चलने लगी थीं, और दोपहर 2:30 बजे तक पारा अपने चरम पर पहुँच गया। विभाग ने 15 मई तक लू की चेतावनी जारी की है। अस्पतालों में पिछले 3 दिनों में करीब 250 मरीज़ भर्ती हुए हैं। डॉक्टरों की सलाह है कि लोग दिन में कम से कम 4 लीटर पानी पिएँ और दोपहर 12 से 4 बजे के बीच घर से बाहर न निकलें।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/long_1_neutral.wav"></audio>

**Neutral** · 67.8 s of audio, made in 1.86 s

> भारत की आबादी 2023 में लगभग 142 करोड़ तक पहुँच गई, और वह दुनिया का सबसे ज़्यादा आबादी वाला देश बन गया। आज़ादी के समय, यानी 1947 में, यह आबादी सिर्फ़ 34 करोड़ के आसपास थी। पिछले 75 सालों में साक्षरता दर भी 12% से बढ़कर करीब 77% हो गई है। 1991 के आर्थिक सुधारों के बाद देश की अर्थव्यवस्था तेज़ी से बढ़ी, और आज भारत की जीडीपी 3.5 लाख करोड़ डॉलर से ज़्यादा है। गाँवों में भी बदलाव साफ़ दिखता है। 2011 की जनगणना के मुताबिक लगभग 69% लोग गाँवों में रहते थे, लेकिन शहरों की ओर पलायन लगातार बढ़ रहा है। अनुमान है कि 2036 तक शहरों में रहने वाले लोगों की संख्या 60 करोड़ को पार कर जाएगी। आज देश में 90 करोड़ से ज़्यादा लोग इंटरनेट का इस्तेमाल करते हैं, और डिजिटल भुगतान हर महीने 1,000 करोड़ से ज़्यादा लेन-देन तक पहुँच चुका है।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/long_3_neutral.wav"></audio>

### All 14 languages

**Hindi, neutral** · 5.0 s of audio, made in 0.12 s

> पौने दस बजने को हैं यानि कि बस अब खेल शुरू होने ही वाला है।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/hi_neutral.wav"></audio>

**Hindi, happy** · 11.5 s of audio, made in 0.30 s

> नए रेस्तरां के पालक पनीर डिश का स्वाद एकदम लाजवाब था, स्वादों का ऐसा ताल मेल जैसे किसी सुरीली संगीत रचना का होता है जिसे कभी भुलाया नहीं जा सकता।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/hi_happy.wav"></audio>

**Bengali, neutral** · 4.3 s of audio, made in 0.11 s

> অনুমোদিত অঞ্চল আবার 'ইনফিল্ড' ও 'আউটফিল্ডে' বিভক্ত।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/bn_neutral.wav"></audio>

**Bengali, happy** · 7.9 s of audio, made in 0.20 s

> চেন্নাইয়ে কোনও শেয়ারের অটোয় উঠে চালকের পাশে বসতে পেলে আপনা থেকেই একটা হাসি চলে আসে আমার মুখে।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/bn_happy.wav"></audio>

**Urdu, neutral** · 8.3 s of audio, made in 0.33 s

> ہمارے نامہ نگار نے خبر دی ہے کہ عام لوگوں میں اعتماد پیدا کرنے کے لئے کئی ضلعوں میں پولیس نے فلیگ مارچ کیا ۔

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/ur_neutral.wav"></audio>

**Urdu, happy** · 10.3 s of audio, made in 0.47 s

> دو ہزار اٹھارہ میں ورلڈ ٹریک ایونٹ جیتنے والی پہلی ہندوستانی بننے کے بعد ہیما داس کے پوڈیم پر خوشی سے آنسو چھلک پڑے۔

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/ur_happy.wav"></audio>

**Odia, neutral** · 5.7 s of audio, made in 0.22 s

> ଅନୁଗୁଳର ତାପମାତ୍ରା ଆହୁରି କମିବ ଯାହା ସାତ ଡିଗ୍ରୀ ରେକର୍ଡ଼ କରାଯାଇଛି ।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/or_neutral.wav"></audio>

**Odia, happy** · 8.6 s of audio, made in 0.38 s

> ୟାନୀ' ସଙ୍ଗୀତ କାର୍ଯ୍ୟକ୍ରମ ଶୁଣିବା ଦ୍ୱାରା ମୋ ଦେହରେ ଶକ୍ତି ଭରିଯାଇଥିଲା ଏବଂ ଦିନସାରା ଏହା ମୋତେ ସକ୍ରିୟ ରଖିଥିଲା।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/or_happy.wav"></audio>

**Tamil, neutral** · 5.3 s of audio, made in 0.23 s

> ஃபார்ச்சூன் இதழால் நமது காலத்தின் பன்னிரெண்டு சிறந்த தொழில்முனைவோர்களில் மூர்த்தியும் ஒருவர்.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/ta_neutral.wav"></audio>

**Tamil, happy** · 4.0 s of audio, made in 0.16 s

> ரொம்ப நாள் கழித்து, இன்று தான் உன் கையால் சாப்பிட கொடுத்து வைத்திருக்கிறது

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/ta_happy.wav"></audio>

**Kannada, neutral** · 11.1 s of audio, made in 0.50 s

> ಅದನ್ನು ಕಂಡು ವಿರಜಾದೇವಿಯು ಮೇಲಕ್ಕೆದ್ದು ಸಡಗರದಿಂದ ಮಂಗಳದ್ರವ್ಯಗಳನ್ನೂ ಫಲತಾಂಬೂಲಗಳನ್ನೂ ಇಟ್ಟಿದ್ದ ರತ್ನದ ತಟ್ಟೆಗಳನ್ನು ತಂದು ಶಚಿದೇವಿಗೆ ಒಪ್ಪಿಸಿದಳು.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/kn_neutral.wav"></audio>

**Kannada, happy** · 8.4 s of audio, made in 0.37 s

> ನಾವ್‌ ಅಳವಡಿಸ್ಕೊಂಡ ಭದ್ರತಾ ಕ್ರಮಗಳು ನಮ್ ನೆಟ್‌ವರ್ಕಲ್ಲಿ ಯಾವ್ದೇ ಸೈಬರ್‌ ದಾಳಿ ಆಗ್ದ್‌ಹಾಗೆ ತಡೆಗಟ್ಟಿವೆ ಅನ್ನೋದು ದೊಡ್ಡ್‌ ಸಮಾಧಾನ ನಂಗೆ.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/kn_happy.wav"></audio>

**Telugu, neutral** · 8.1 s of audio, made in 0.31 s

> నార్త్ బటన్ ఐలాండ్ నేషనల్ పార్క్ అండమాన్ నికోబార్ దీవులలో, భారత తీరం వెంబడి ఉన్న ఒక జాతీయ ఉద్యానవనం.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/te_neutral.wav"></audio>

**Telugu, happy** · 5.1 s of audio, made in 0.22 s

> జట్టు ఈ సీజన్లో ఎంతో బాగా ఆడి, అన్ని మ్యాచ్లను గెలుచుకుంది.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/te_happy.wav"></audio>

**Malayalam, neutral** · 6.2 s of audio, made in 0.24 s

> എന്നിരുന്നാലും, ആയിരത്തിത്തൊണ്ണൂറുകൾ വരെ കമ്പ്യൂട്ടർ ചെസിന്റെ മൊത്തത്തിലുള്ള നിലവാരം കുറവായിരുന്നു.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/ml_neutral.wav"></audio>

**Malayalam, happy** · 4.5 s of audio, made in 0.19 s

> വൈറ്റ് ചോക്ലേറ്റ് എന്‍റെ വായിൽ അലിഞ്ഞു പോകുന്നതിനാൽ എനിക്ക് അത് ഇഷ്ടമാണ്.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/ml_happy.wav"></audio>

**Sanskrit, neutral** · 9.6 s of audio, made in 0.44 s

> जोधपुरे, बहादुर् शाहस्य वार्ता प्राप्ता यत् महाराणा द्वितीयः अमर सिङ्घः पर्वतेषु निगूहितुम् उदयपुरतः पलायितः।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/sa_neutral.wav"></audio>

**Sanskrit, happy** · 7.8 s of audio, made in 0.31 s

> समीपे विद्यमानस्य बेकरीआपणस्य क्रोयिसन्ट् इत्यस्य स्निग्धता सर्वथा स्वर्गीयमानन्दं जनयति ।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/sa_happy.wav"></audio>

**Sindhi, neutral** · 8.0 s of audio, made in 0.31 s

> बैसागु हिकु बोरो लफ़्ज़ु आहे जंहिं जो ज॒मु 'बैसा' लफ़्ज़ मां थियो आहे जंहिं जी माना आहे साल या उमिरि।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/sd_neutral.wav"></audio>

**Sindhi, happy** · 9.5 s of audio, made in 0.43 s

> मां ॾाढो उत्साहित आहियां, छो त ऊची क्वालिटीअ जे मनोरंजन जो लुत्फ़ घर में वठण लाइ हाणे मां सैमसंग जो नओं टी.वी. वठी ईंदुसि।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/sd_happy.wav"></audio>

**Manipuri, neutral** · 14.9 s of audio, made in 0.66 s

> ꯂꯦꯖꯤꯁꯂꯦꯇꯤꯕ ꯑꯦꯁꯦꯝꯕ꯭ꯂꯤ ꯑꯁꯤ ꯀꯔꯤꯒꯨꯝꯕ ꯑꯦꯁꯦꯝꯕ꯭ꯂꯤ ꯑꯗꯨꯅ ꯃꯇꯝ ꯑꯗꯨ ꯂꯣꯏꯗ꯭ꯔꯤꯉꯥꯏꯗ ꯃꯨꯠꯈꯤꯕ ꯅꯠꯇ꯭ꯔꯕꯗꯤ ꯆꯥꯍꯤ ꯃꯉꯥꯒꯤ ꯑꯣꯏꯅ ꯈꯟꯒꯠꯂꯕ ꯃꯤꯍꯨꯠ ꯆꯟꯅꯤꯒ ꯃꯔꯐꯨꯅꯤꯄꯥꯜ ꯌꯥꯎꯏ꯫

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/mni_neutral.wav"></audio>

**Manipuri, happy** · 11.7 s of audio, made in 0.55 s

> ꯑꯩꯒꯤ ꯐꯣꯟ ꯁꯤꯖꯤꯟꯅꯗꯨꯅ ꯀꯦꯕ ꯑꯃ ꯕꯨꯛ ꯇꯧꯕ ꯌꯥꯕꯁꯤ ꯑꯩ ꯌꯥꯝꯅ ꯅꯨꯡꯉꯥꯏꯕ ꯐꯥꯎꯏ꯫ ꯑꯩ ꯑꯣꯇꯣ ꯔꯤꯛꯁꯣ ꯑꯃ ꯊꯤꯕꯒꯤ ꯃꯇꯥꯡꯗ ꯃꯈꯥ ꯇꯥꯅ ꯋꯥꯕ ꯃꯊꯧ ꯇꯥꯗ꯭ꯔꯦ꯫

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/mni_happy.wav"></audio>

**Punjabi, neutral** · 7.5 s of audio, made in 0.29 s

> ਇਨਸੈੱਟ ਵਿੱਚ ਰਿਫ਼੍ਰੈਕਟਿਵ ਇੰਡੈਕਸ ਨਾਲ ਰੈਜ਼ੋਨੈਂਸ ਵੇਵਲੈਂਥ ਦੀ ਵੇਰੀਏਸ਼ਨ ਵਿਖਾਈ ਦਿੰਦੀ ਹੈ।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/pa_neutral.wav"></audio>

**Punjabi, happy** · 6.9 s of audio, made in 0.28 s

> ਮੈਂ ਫ਼ਲਾਵਰ ਡਰੱਮ ਰੈਸਟੋਰੈਂਟ ਵਿੱਚ ਚੀਨੀ ਭੋਜਨ ਦੀ ਗੁਣਵੱਤਾ ਤੋਂ ਸੱਚਮੁੱਚ ਪ੍ਰਭਾਵਿਤ ਹਾਂ।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/pa_happy.wav"></audio>

**Marathi, neutral** · 6.9 s of audio, made in 0.29 s

> माझे आईबाप गेले. "अरेरे !" "आपण त्यांच्या समाध्या बांधू." "त्यांना जिवंतपणी भेटलो नाही.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/mr_neutral.wav"></audio>

**Marathi, happy** · 5.2 s of audio, made in 0.22 s

> त्यांची प्रगती आणि एकूणच सादरीकरण पाहून एकदम खुश झालो मी.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/mr_happy.wav"></audio>

**Gujarati, neutral** · 6.4 s of audio, made in 0.26 s

> વીજળી, સડક, પાણીની સમસ્યા રહેતી, આજે સમયમાં બદલાવ આવ્યો છે.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/gu_neutral.wav"></audio>

**Gujarati, happy** · 8.4 s of audio, made in 0.36 s

> જ્યારે મને કહેવામાં આવે છે કે તમિલ વિશ્વની સૌથી જૂની ભાષા છે, ત્યારે મારામાં એક ચમક આવે છે.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/gu_happy.wav"></audio>

### Long passages

**Bengali, neutral** · 42.3 s of audio, made in 2.07 s

> তিনি বলেন, বোর্ডের ওপর কোনো আতঙ্ক ছিল না। কিন্তু এখন ডিজিটালাইজেশনের কারণে অনেক সহজ হয়ে গেছে। অসম গণ পরিষদ দলের কার্যবাহী সভাপতি কেশব মহন্তও আজ কলিয়াবরে নির্বাচনী প্রচার চালান। এটা কোনও প্রশ্ন হল? ইন্দোর পুনে এক্সপ্রেস ভায়া পানভেল আমি কিন্তু নিশ্চিত হতে পারছি না যে ডেলিভারি করার জন্য আমাদের জিনিসটা বানানোর কাঁচা মালগুলো আদৌ আমরা সময়মতো পাবো কিনা। আমার কোনও ধারণা ছিল তার মাইনের কথাটা উল্লেখ না করা পর্যন্ত আমার কোনো ধারণা ছিল না যে, ক্যান্ডিডেটকে যার জন্য ভাবা হয়েছিল সে তার চেয়ে উঁচু কোনও পদ খুঁজছিল!

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/bn_long.wav"></audio>

**Tamil, neutral** · 44.8 s of audio, made in 2.07 s

> அடக்கடவுளே, பெருக்கான் கறிய ருசிச்சு சாப்பிடுவியா, கருமொம். இதற்கிடையில், தேவகிரியில், ராமச்சந்திரனின் மரணத்திற்குப் பிறகு, அவரது மகன் அலாவுதீன் மேலாதிக்கத்தை கவிழ்க்க முயன்றார். என்னப்பா, எங்க பார்த்தாலும் சிகரெட் துண்டுகளா கிடக்கு, வீடா இது. இவன் வேற பூனைய தூக்கி மெத்தையில படுக்க வெச்சிருக்கான், எல்லாம் பூன முடியா கெடக்கு. டாக்டர், இப்ப எனக்கு பரவாயில்ல. நீங்க பண்ணினது ரொம்ப பெரிய ஹெல்ப். ரொம்ப தேங்க்ஸ். பூனை தண்ணில ஊறி, உப்பி புழு வச்சிருச்சு கொடைக்கானல்ல இந்த முறை அறை கிடைக்கிறது பெரிய பாடா போச்சு. எப்படியோ ஒரு அறை கிடைச்சுச்சு. எமர்ஜென்ஸிக்கு நாங்க எப்பவுமே ஃபர்ஸ்ட் எய்டை ரெடியா வெச்சிருப்போம். பெங்களூருக்கு வந்துட்டியா? சூப்பர். எங்க வீட்ல வந்து இருடா... எங்க வீட்ல எல்லாரும் ஊருக்கு போய்ட்டாங்க.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/ta_long.wav"></audio>

**Marathi, neutral** · 43.0 s of audio, made in 1.86 s

> आम्हाला तुमच्या उत्पन्नाची सध्याची स्थिती अस्वीकार्य वाटते आणि परिस्थिती सुधारण्यासाठी आम्ही त्वरीत कारवाईची मागणी करतो. आमची आजी कोणाही बाईसाठी दूर्वा खुडायच्या असोत, तेथे हजर. आम्हांस जर कोणी विचारले, 'आजी कोठे आहे', तर आम्ही सांगावे, 'गेली दूर्वांना गप्पा मारणे बंद करा आणि कामाला लगा! आम्ही दुकानात विश्वासूपणाचा एक नवीन कार्यक्रम सादर केला ज्याने आमच्या ग्राहकांना खूप उत्साहित केलं. त्यानंतर विरोधी पक्षांनी गोंधळ केला आणि सभेचं कामकाज दहा मिनिटांसाठी तहकुब केलं . अहमदाबाद हावडा सुपरफास्ट एक्स्प्रेस

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/mr_long.wav"></audio>

### English words inside the sentence

**Hindi, conversational** · 4.3 s of audio, made in 0.19 s

> मेरी meeting कल सुबह दस बजे है, please time पर आ जाना।

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/hinglish.wav"></audio>

**Tamil, conversational** · 3.6 s of audio, made in 0.15 s

> நாளைக்கு எனக்கு ஒரு important meeting இருக்கு, please time-க்கு வா.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/ta_english.wav"></audio>

**Kannada, conversational** · 3.9 s of audio, made in 0.15 s

> ನಾಳೆ ನನಗೆ ಒಂದು important meeting ಇದೆ, please ಸಮಯಕ್ಕೆ ಬಾ.

<audio controls preload="none" src="https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/main/samples/kn_english.wav"></audio>

## Files

| File | What it is | Size |
|---|---|---|
| `models/tts_indic_30m_q8_0.gguf` | 8-bit weights for the C++ engine | 39.3 MB |
| `models/tts_indic_30m_f32.gguf` | float32 weights for the C++ engine | 118.0 MB |
| `models/tiny_voca_indic_30m.pt` | PyTorch checkpoint | 118.0 MB |
| `models/config.json` | the model configuration | |

## Usage

```bash
git clone https://huggingface.co/RL10x/tiny-voca-indic-30m
cd tiny-voca-indic-30m
pip install -r requirements.txt
python speak.py "आज 15 अगस्त है और तापमान 32 डिग्री है।" --voice hi --style happy --out hi.wav
python speak.py "வணக்கம், எப்படி இருக்கிறீர்கள்?" --voice ta --out ta.wav
```

Styles: `neutral`, `conv`, `happy`, `sad`, `anger`, `fear`, `surprise`, `disgust`.

C++ engine (CPU only; CMake downloads ggml v0.29.0, and the build copies eSpeak NG from the pip package):

```bash
pip install espeakng-loader==0.2.4
cpp\build.bat          # Windows (Visual Studio 2022 C++ tools)
sh cpp/build.sh        # Linux
cpp/build/tts_m14 --model models/tts_indic_30m_q8_0.gguf --voice ta_f --text-file ta.txt --out ta.wav
cpp/build/tts_m14 --model models/tts_indic_30m_q8_0.gguf --serve 8091     # web page on http://127.0.0.1:8091
```

The C++ program does not normalise text: write numbers as words, or use `indic_text.normalize(text, lang)` first.

## License and credits

The weights are released under **CC BY 4.0**, following the training data; the code is Apache-2.0 (see `NOTICE`).
- voice data: [Rasa](https://huggingface.co/datasets/ai4bharat/Rasa) by AI4Bharat (CC BY 4.0);
- architecture and original code: [tiny-voca](https://huggingface.co/n4ze3m/tiny-voca) (Apache-2.0);
- the renderer follows the work of [nano-edge-tts](https://huggingface.co/drmhse/nano-edge-tts) by Mike Chumba;
- phonemes: [eSpeak NG](https://github.com/espeak-ng/espeak-ng) (GPL-3.0, not included) and
  [Epitran](https://github.com/dmort27/epitran) (MIT).
