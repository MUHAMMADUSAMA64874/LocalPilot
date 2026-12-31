// Local, memory-only speech. A private worker synthesizes bounded phrases
// while the shell accepts full replies and streams, with immediate Stop.
using System.Globalization;
using System.Text.RegularExpressions;
using System;
using System.Diagnostics;
using System.IO;
using System.Media;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Collections.Generic;

namespace LocalPilotStudio {
// Normalize only the spoken copy. The visible reply, filenames and tool inputs
// stay byte-for-byte unchanged. Unrecognized Latin names use the model's own
// multilingual frontend instead of a guessed spelling.
internal static class SpeechText {
    internal const int MaxInput=50000;
    static readonly string[] Small=(
        "صفر ایک دو تین چار پانچ چھے سات آٹھ نَو "+
        "دس گیارہ بارہ تیرہ چودہ پندرہ سولہ سترہ اٹھارہ انیس "+
        "بیس اکیس بائیس تئیس چوبیس پچیس چھبیس ستائیس اٹھائیس انتیس "+
        "تیس اکتیس بتیس تینتیس چونتیس پینتیس چھتیس سینتیس اڑتیس انتالیس "+
        "چالیس اکتالیس بیالیس تینتالیس چوالیس پینتالیس چھیالیس سینتالیس اڑتالیس انچاس "+
        "پچاس اکیاون باون تِرپَن چَوْوَن پچپن چھپن ستاون اٹھاون انسٹھ "+
        "ساٹھ اِکسَٹھ باسَٹھ تِرسَٹھ چونسَٹھ پینسَٹھ چھیاسَٹھ سَڑسَٹھ اَڑسَٹھ انہتر "+
        "سَتّر اِکہتّر بَہَتّر تِہَتّر چَوْہَتّر پَچَہتّر چھِہتّر سَتَتّر اَٹھَتّر اُناسی "+
        "اَسّی اِکیاسی بَیاسی تِراسی چَوراسی پچاسی چھیاسی ستاسی اٹھاسی نواسی "+
        "نَوْوے اِکَانوے بانوے تِرانوے چورانوے پچانوے چھیانوے ستانوے اٹھانوے نِنّانوے"
    ).Split(' ');
    static readonly string[] Month=("جنوری فروری مارچ اپریل مئی جون جولائی اگست ستمبر اکتوبر نومبر دسمبر").Split(' ');
    static readonly Dictionary<string,string> Terms=Words(
        "pdf:پی_ڈی_ایف pdfs:پی_ڈی_ایف csv:سی_ایس_وی txt:ٹی_ایکس_ٹی png:پی_این_جی jpg:جے_پی_جی jpeg:جے_پیگ "+
        "docx:ڈاک_ایکس xlsx:ایکس_ایل_ایس_ایکس zip:زپ mp3:ایم_پی_تھری mp4:ایم_پی_فور exe:ای_ایکس_ای "+
        "ai:اے_آئی usb:یو_ایس_بی cpu:سی_پی_یو gpu:جی_پی_یو pc:پی_سی gb:جی_بی mb:ایم_بی "+
        "localpilot:لوکل_پائلَٹ downloads:ڈاؤن_لوڈز desktop:ڈیسک_ٹاپ chrome:کروم windows:ونڈوز "+
        "excel:ایکسل word:ورڈ notepad:نوٹ_پیڈ calculator:کیلکولیٹر save:سیو email:ای_میل "+
        "file:فائل files:فائلز folder:فولڈر folders:فولڈرز report:رپورٹ reports:رپورٹس "+
        "meeting:میٹنگ office:آفس team:ٹیم backup:بیک_اپ download:ڈاؤن_لوڈ online:آن_لائن "+
        "january:جنوری february:فروری march:مارچ april:اپریل june:جون july:جولائی august:اگست "+
        "september:ستمبر october:اکتوبر november:نومبر december:دسمبر "+
        "salam:سلام salaam:سلام assalam:السلام alaikum:علیکم wa:و aap:آپ ap:آپ ko:کو ka:کا ki:کی ke:کے "+
        "kya:کیا kaise:کیسے kaisay:کیسے kese:کیسے kahan:کہاں kab:کب kyun:کیوں ab:اب aaj:آج aj:آج kal:کل "+
        "main:میں mein:میں mai:میں mera:میرا meri:میری mere:میرے mujhe:مجھے hum:ہم tum:تم tumhara:تمہارا "+
        "hai:ہے hain:ہیں ho:ہو hon:ہوں hoon:ہوں hui:ہوئی hua:ہوا gayi:گئی gai:گئی gaye:گئے gaya:گیا "+
        "theek:ٹھیک thik:ٹھیک haan:ہاں han:ہاں nahi:نہیں nahin:نہیں na:نہ mat:مت karo:کرو kardo:کر_دو "+
        "karein:کریں karen:کریں kar:کر karna:کرنا karni:کرنی do:دو de:دے dein:دیں diya:دیا dena:دینا "+
        "kaam:کام kam:کم mukammal:مکمل chuka:چکا tayyar:تیار taiyar:تیار chahiye:چاہیے "+
        "kholo:کھولو khol:کھول band:بند ruk:رک ruko:رکو sirf:صرف phir:پھر "+
        "likho:لکھو batao:بتاؤ dikhao:دکھاؤ banao:بناؤ dekh:دیکھ dekho:دیکھو rakho:رکھو karlo:کر_لو "+
        "alag:الگ naam:نام yeh:یہ ye:یہ woh:وہ wo:وہ aur:اور ya:یا ek:ایک aik:ایک se:سے par:پر tak:تک "+
        "tasveer:تصویر tasveerein:تصویریں tasveeron:تصویروں pehle:پہلے baad:بعد liye:لیے liya:لیا "+
        "shukriya:شکریہ bohat:بہت bahut:بہت acha:اچھا achha:اچھا suno:سنو bataiye:بتائیے "+
        "dobara:دوبارہ wapas:واپس bhejo:بھیجو waqt:وقت bajay:بجے baje:بجے yaad:یاد dilana:دلانا subah:صبح sham:شام shaam:شام");
    static Dictionary<string,string> Words(string pairs){
        var words=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        foreach(string pair in pairs.Split(' ')){
            var item=pair.Split(':');words.Add(item[0],item[1].Replace('_',' '));
        }
        return words;
    }
    static string Digits(string input){
        var value=new StringBuilder();
        foreach(char c in input){
            if(value.Length!=0)value.Append(' ');
            value.Append(Small[c-'0']);
        }
        return value.ToString();
    }
    static string Number(string s){
        if(s.Length>9 || (s.Length>1&&s[0]=='0'))return Digits(s);
        return Number(Int32.Parse(s,CultureInfo.InvariantCulture));
    }
    static string Number(int n){
        if(n<100)return Small[n];
        int scale=n>=10000000?10000000:n>=100000?100000:n>=1000?1000:100;
        string unit=scale==10000000?"کروڑ":scale==100000?"لاکھ":scale==1000?"ہزار":"سو";
        return Number(n/scale)+" "+unit+(n%scale==0?"":" "+Number(n%scale));
    }
    static string Date(Match m){
        string[] fields=m.Value.Split('/','-');
        bool iso=fields[0].Length==4;
        int year=int.Parse(fields[iso?0:2]),mon=int.Parse(fields[1]),day=int.Parse(fields[iso?2:0]);
        if(year<1||mon<1||mon>12||day<1||day>DateTime.DaysInMonth(year,mon))return m.Value;
        return " "+Number(day)+" "+Month[mon-1]+" "+Number(year)+" ";
    }
    internal static string Normalize(string source){
        string s=(source??"").Trim();
        if(s.Length<1||s.Length>MaxInput)throw new InvalidOperationException("Enter a reply of up to 50,000 characters.");
        var buffer=new StringBuilder(s.Length);
        foreach(char c in s){
            if(Char.IsDigit(c)){buffer.Append((char)('0'+(int)Char.GetNumericValue(c)));continue;}
            if(Char.IsWhiteSpace(c)){buffer.Append(' ');continue;}
            if(c=='\u200c'||c=='\u200d'){buffer.Append(' ');continue;}
            if(Char.IsControl(c)||Char.GetUnicodeCategory(c)==UnicodeCategory.Format)
                throw new InvalidOperationException("Unsupported hidden characters in speech.");
            buffer.Append(c);
        }
        s=buffer.ToString().Replace('٫','.').Replace('٬',',').Replace("٪"," فیصد ").Replace("%"," فیصد ");
        s=Regex.Replace(s,@"(?<=\w)\.(?=[a-zA-Z][a-zA-Z0-9]{0,7}\b)"," ڈاٹ ");
        s=Regex.Replace(s,@"(?<!\d)(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})(?!\d)",Date);
        s=Regex.Replace(s,@"(?<!\d)([01]?[0-9]|2[0-3]):([0-5][0-9])(?!\d)",m=>{
            int h=int.Parse(m.Groups[1].Value),mins=int.Parse(m.Groups[2].Value);
            return " "+Number(h)+(mins==0?" بجے ":" بج کر "+Number(mins)+" منٹ ");
        });
        s=Regex.Replace(s,@"(?<=\d),(?=\d{3}(?:\D|$))","");
        s=Regex.Replace(s,@"(?i)\b(mp[34])\b",m=>Terms[m.Value]);
        s=Regex.Replace(s,@"(?<![\w])-(?=\d)"," منفی ");
        s=Regex.Replace(s,@"(\d+)(?:\.(\d+))?",m=>" "+Number(m.Groups[1].Value)+(m.Groups[2].Success?" اعشاریہ "+Digits(m.Groups[2].Value):"")+" ");
        bool roman=Regex.IsMatch(s,@"(?i)\b(hai|hain|kya|aap|karo|kar|ki|ka|ke|mein|aaj|kal|ho|doon|mujhe|salam|ko|kholo|likho|phir|nahi|ruko|sirf)\b");
        s=Regex.Replace(s,@"[a-zA-Z]+",m=>{
            if(!roman&&Regex.IsMatch(m.Value,@"(?i)^(main|do|par|ap|na|wa|de)$"))return m.Value;
            string term;
            return Terms.TryGetValue(m.Value,out term)?term:m.Value;
        });
        s=Regex.Replace(s,@"[^\u0600-\u06ff\u0900-\u097fA-Za-z.,!?' ]"," ");
        s=Regex.Replace(s,@"\s+"," ").Trim();
        s=Regex.Replace(s,@" +([.,!،?؟۔])","$1");
        if(!Regex.IsMatch(s,@"[\u0620-\u064a\u066e-\u06d3\u0904-\u0939a-zA-Z]"))throw new InvalidOperationException("No speakable words in this sentence.");
        return s;
    }
    // Incremental sentence boundaries. A trailing ASCII dot may be the start
    // of an extension or decimal, so retain it until the next character.
    internal static bool Take(StringBuilder text,bool final,out string phrase){
        phrase=null;
        while(text.Length>0){
            int soft=0,cut=0;
            for(int i=0;i<text.Length;i++){
                char c=text[i];
                if(c=='۔'||c=='؟'||c=='?'||c=='!'||c=='\u0964'||c=='\n'||
                   (c=='.' && i+1<text.Length && Char.IsWhiteSpace(text[i+1]))){
                    cut=i+1;break;
                }
                if(Char.IsWhiteSpace(c))soft=i+1;
                // Also keep unpunctuated text within the worker's per-phrase
                // audio and input budgets. Prefer word breaks.
                if(i>=127){cut=soft>32?soft:i+1;break;}
            }
            if(cut==0){
                if(!final)return false;
                cut=text.Length;
            }
            var piece=text.ToString(0,cut).Trim();
            text.Remove(0,cut);
            if(Regex.IsMatch(piece,@"[\p{L}\d]")){phrase=piece;return true;}
        }
        return false;
    }
}

internal sealed class Voice : IDisposable {
    readonly string directory,exe,setting;
    readonly object gate=new object();
    readonly SemaphoreSlim serial=new SemaphoreSlim(1,1);
    readonly Dictionary<string,byte[]> cues=new Dictionary<string,byte[]>();
    volatile bool enabled,disposed;
    int epoch;
    SoundPlayer current;
    Process worker;
    const int MaxWave=1500044;
    static readonly Encoding utf8=new UTF8Encoding(false,true);
    internal bool Enabled {get{return enabled;}}
    internal bool Ready {get{return !disposed && File.Exists(exe) && File.Exists(Path.Combine(directory,"tts_indic_30m_q8_0.gguf")) && File.Exists(Path.Combine(directory,"espeak-ng.dll")) &&
        File.Exists(Path.Combine(directory,"espeak-ng-data","phondata")) && File.Exists(Path.Combine(directory,"espeak-ng-data","ur_dict"));}}
    internal Voice(string folder,string user){
        directory=folder;
        exe=Path.Combine(folder,"LocalPilot.Voice.exe");
        setting=Path.Combine(user,"voice.setting");
        try{enabled=!File.Exists(setting)||File.ReadAllText(setting)=="on";}catch(Exception){enabled=false;}
    }
    internal void SetEnabled(bool on){
        if(on&&!Ready)throw new InvalidOperationException("The Urdu voice package is missing. Repair LocalPilot before enabling it.");
        if(File.Exists(setting) && (File.GetAttributes(setting)&FileAttributes.ReparsePoint)!=0)
            throw new InvalidOperationException("Linked voice settings are unsupported.");
        string temp=setting+"."+Guid.NewGuid().ToString("N")+".tmp";
        try{
            File.WriteAllText(temp,on?"on":"off",utf8);
            if(File.Exists(setting))File.Replace(temp,setting,null);else File.Move(temp,setting);
        }finally{if(File.Exists(temp))File.Delete(temp);}
        lock(gate){enabled=on;if(!on){StopLocked();if(!rendering)CloseWorker();}}
    }
    internal static string Cue(string key){
        switch(key){
            case "ready":return "لوکل پائلَٹ تیار ہے۔";
            case "recording":return "ریکارڈنگ شروع ہو گئی ہے۔";
            case "review":return "ریکارڈنگ مکمل ہو گئی ہے۔ تفصیل دیکھ لیں۔";
            case "saved":return "آپ کی روٹین محفوظ ہو گئی ہے۔";
            case "plan":return "منصوبہ تیار ہے۔ آگے بڑھنے سے پہلے اسے دیکھ لیں۔";
            case "done":return "آپ کا کام مکمل ہو گیا ہے۔";
            case "stopped":return "کام رُک گیا ہے۔ تفصیل دیکھ لیں۔";
            default:throw new InvalidOperationException("Unknown status.");
        }
    }
    internal static string CheckText(string input){return SpeechText.Normalize(input);}
    internal static void CheckWave(byte[] audio){
        if(audio==null || audio.Length<46 || audio.Length>MaxWave || audio.Length%2!=0 ||
           Encoding.ASCII.GetString(audio,0,4)!="RIFF" ||
           BitConverter.ToInt32(audio,4)!=audio.Length-8 ||
           Encoding.ASCII.GetString(audio,8,8)!="WAVEfmt " ||
           BitConverter.ToInt32(audio,16)!=16 || BitConverter.ToInt16(audio,20)!=1 ||
           BitConverter.ToInt16(audio,22)!=1 || BitConverter.ToInt32(audio,24)!=24000 ||
           BitConverter.ToInt32(audio,28)!=48000 || BitConverter.ToInt16(audio,32)!=2 ||
           BitConverter.ToInt16(audio,34)!=16 || Encoding.ASCII.GetString(audio,36,4)!="data" ||
           BitConverter.ToInt32(audio,40)!=audio.Length-44)
            throw new InvalidOperationException("Unexpected audio from the voice engine.");
    }
    // One exchange at a time. The read watchdog and Stop kill only our
    // in-flight child. An idle worker stays warm across foreground turns.
    readonly object exchange=new object();
    bool rendering;
    long request;
#if RESIDENT_CORE
    WorkerJob job;
#endif
    static void ReadExact(Stream stream,byte[] bytes,int offset,int count){
        while(count>0){
            int n=stream.Read(bytes,offset,count);
            if(n<=0)throw new EndOfStreamException();
            offset+=n;count-=n;
        }
    }
    static byte[] Collect(Stream stream){
        var header=new byte[12];
        ReadExact(stream,header,0,header.Length);
        int size=BitConverter.ToInt32(header,4);
        if(size<38||size>MaxWave-8||size%2!=0||Encoding.ASCII.GetString(header,0,4)!="RIFF"||
           Encoding.ASCII.GetString(header,8,4)!="WAVE")throw new InvalidOperationException("Unexpected audio response.");
        var bytes=new byte[size+8];
        Array.Copy(header,bytes,header.Length);
        ReadExact(stream,bytes,header.Length,bytes.Length-header.Length);
        CheckWave(bytes);
        return bytes;
    }
    static void Kill(Process p){
        if(p!=null)try{if(!p.HasExited)p.Kill();}catch(Exception){}
    }
    void CloseWorker(){
        Kill(worker);
#if RESIDENT_CORE
        if(job!=null){job.Dispose();job=null;}
#endif
        if(worker!=null){worker.Dispose();worker=null;}
    }
    void Connect(){
        if(worker!=null && !worker.HasExited)return;
        CloseWorker();
        if(!Ready)throw new InvalidOperationException("The local voice package is unavailable.");
        var start=new ProcessStartInfo(exe,"--resident"){
            WorkingDirectory=directory,UseShellExecute=false,CreateNoWindow=true,
            RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true
        };
        start.EnvironmentVariables["OMP_NUM_THREADS"]="4";
        start.EnvironmentVariables["OMP_WAIT_POLICY"]="PASSIVE";
        try{
#if RESIDENT_CORE
            job=new WorkerJob();
#endif
            worker=Process.Start(start);
#if RESIDENT_CORE
            job.Add(worker);
#endif
            worker.ErrorDataReceived+=delegate{};
            worker.BeginErrorReadLine();
#if VOICE_TEST
            ++Starts;
#endif
        }catch(Exception){
            CloseWorker();
            throw new InvalidOperationException("Could not start the local speech engine.");
        }
    }
#if VOICE_TEST
    internal int Starts;
    internal int WorkerId {get{lock(gate)return worker==null?0:worker.Id;}}
    internal bool Rendering {get{lock(gate)return rendering;}}
    internal bool Queued {get{lock(gate)return pumping;}}
    internal readonly List<string> Heard=new List<string>();
#endif
    internal byte[] Render(string text){return RenderPhrase(CheckText(text),Volatile.Read(ref epoch));}
    byte[] RenderPhrase(string text,int id){
        var phrase=utf8.GetBytes(text);
        if(phrase.Length>1000)throw new InvalidOperationException("Speech segment too large.");
        lock(exchange){
            Process process; long ticket;
            lock(gate){
                if(id!=epoch||disposed)throw new OperationCanceledException();
                Connect();
                process=worker;
                ticket=++request;
                rendering=true;
            }
            bool ok=false;
            try{
                using(var watchdog=new Timer(delegate{
                    lock(gate)if(rendering&&ticket==request&&worker==process)Kill(process);
                },null,9000,Timeout.Infinite)){
                    var pipe=process.StandardInput.BaseStream;
                    var size=BitConverter.GetBytes(phrase.Length);
                    pipe.Write(size,0,size.Length);
                    pipe.Write(phrase,0,phrase.Length);
                    pipe.Flush();
                    byte[] audio=Collect(process.StandardOutput.BaseStream);
                    ok=true;
                    return audio;
                }
            }catch(Exception){
                if(id!=Volatile.Read(ref epoch)||disposed)throw new OperationCanceledException();
                throw new InvalidOperationException("Could not render this speech segment. Try again.");
            }finally{
                lock(gate){
                    rendering=false;
                    if(!ok||disposed||id!=epoch)CloseWorker();
                }
            }
        }
    }

    // Only the currently playing sentence is exposed for the echo check.
    volatile string last="";
    internal string LastSpoken {get{return last;}}
    internal bool Playing {get{lock(gate)return current!=null&&!paused;}}
    internal bool Pending {get{lock(gate)return current!=null||streaming||rendering||pumping;}}
    readonly Queue<string> sentences=new Queue<string>();
    readonly StringBuilder pending=new StringBuilder();
    bool streaming,pumping;
    int received;
    bool paused;
    int pauseSerial;
    internal void Pause(){
        lock(gate){
            if(paused||disposed)return;
            paused=true;pauseSerial++;
#if !VOICE_TEST && !STUDIO_TEST
            if(current!=null)try{current.Stop();}catch(Exception){}
#endif
        }
    }
    internal void Resume(){
        lock(gate){paused=false;Monitor.PulseAll(gate);}
    }
    // The worker emits 24 kHz mono PCM16 WAV. Resume from the last played
    // sample with a fresh header. Never mutate the cached status waveform.
    internal static byte[] Remainder(byte[] wav,int ms){
        if(ms<=0)return wav;
        int skip=Math.Min(wav.Length-46,ms*48);
        byte[] result=new byte[wav.Length-skip];
        Buffer.BlockCopy(wav,0,result,0,44);
        Buffer.BlockCopy(wav,44+skip,result,44,result.Length-44);
        Buffer.BlockCopy(BitConverter.GetBytes(result.Length-8),0,result,4,4);
        Buffer.BlockCopy(BitConverter.GetBytes(result.Length-44),0,result,40,4);
        return result;
    }
    void StopLocked(){
        paused=false;Monitor.PulseAll(gate);
        Interlocked.Increment(ref epoch);
        streaming=false;
        received=0;
        pending.Clear();
        sentences.Clear();
        if(rendering)Kill(worker);
        if(current!=null){
#if !VOICE_TEST && !STUDIO_TEST
            try{current.Stop();}catch(Exception){}
#endif
            current=null;
        }
    }
    internal void Stop(){lock(gate)StopLocked();}
    internal void BeginStream(){
        lock(gate){
            StopLocked();
            streaming=!disposed&&enabled&&Ready;
        }
    }
    internal void StreamToken(string token){Feed(token,false);}
    internal void FlushStream(){Feed("",true);}
    void Feed(string token,bool final){
        lock(gate){
            if(!streaming||disposed||!enabled)return;
            if(token!=null){
                if(token.Length>SpeechText.MaxInput-received){StopLocked();return;}
                received+=token.Length;
                pending.Append(token);
            }
            string phrase;
            while(SpeechText.Take(pending,final,out phrase))sentences.Enqueue(phrase);
            if(final)streaming=false;
            if(!pumping&&sentences.Count!=0){
                pumping=true;
                Task.Run((Action)Drain);
            }
        }
    }
    void Drain(){
        for(;;){
            string text;int id;
            lock(gate){
                if(sentences.Count==0){pumping=false;return;}
                text=sentences.Dequeue();
                id=epoch;
            }
            try{Play(CheckText(text),null,id);}
            catch(Exception){
                // Speech is optional. Never let a failed segment abort the
                // textual reply or leak any text into a diagnostic.
                lock(gate)if(id==epoch)StopLocked();
            }
        }
    }
    internal bool Status(string op,bool success){
        if(!enabled || !Ready)return false;
        string key=null;
        if(op=="play"||op=="run")key=success?"done":"stopped";
        else if(success){
            switch(op){
                case "start":key="recording";break;
                case "finish":key="review";break;
                case "save":key="saved";break;
                case "plan":key="plan";break;
            }
        }
        if(key==null)return false;
        var job=Speak(Cue(key),key);
        job.ContinueWith(t=>{var ignored=t.Exception;},TaskContinuationOptions.OnlyOnFaulted);
        return true;
    }
    // Explicit previews remain available when automatic cues are muted.
    internal Task<int> Preview(string value){return Speak(CheckText(value),null);}
    Task<int> Speak(string text,string key){
        int id;
        lock(gate){StopLocked();id=epoch;}
        return Task.Run(()=>Play(text,key,id));
    }
    int Play(string text,string key,int id){
        serial.Wait();
        try{
            if(id!=epoch || disposed || (key!=null&&!enabled))return 0;
            var parts=new StringBuilder(text);
            string line;int duration=0;
            while(SpeechText.Take(parts,true,out line)){
                if(id!=Volatile.Read(ref epoch)||disposed)return 0;
                byte[] audio;
                // Only fixed status phrases enter this cache. Multi-sentence
                // cues have one entry per line so no sentence is repeated.
                string cue=key==null?null:key+" "+line;
                if(cue==null || !cues.TryGetValue(cue,out audio)){
                    audio=RenderPhrase(line,id);
                    if(cue!=null)cues[cue]=audio;
                }
                if(id!=Volatile.Read(ref epoch)||disposed)return 0;
                int ms=(audio.Length-44)/48;
                int elapsed=0;
#if VOICE_TEST || STUDIO_TEST
                int hold=150;
#else
                int hold=ms+60;
#endif
                do{
                    int pass;
                    using(var stream=new MemoryStream(Remainder(audio,Math.Min(elapsed,ms)),false))
                    using(var sound=new SoundPlayer(stream)){
                        sound.Load();
                        lock(gate){
                            while(paused&&id==epoch&&!disposed)Monitor.Wait(gate);
                            if(id!=epoch||disposed)return 0;
                            pass=pauseSerial;last=line;
#if VOICE_TEST
                            if(elapsed==0)Heard.Add(line);
#endif
#if !VOICE_TEST && !STUDIO_TEST
                            sound.Play();
#endif
                            current=sound;
                        }
                        var timer=Stopwatch.StartNew();
                        try{
                            while(timer.ElapsedMilliseconds+elapsed<hold&&id==Volatile.Read(ref epoch)&&pass==Volatile.Read(ref pauseSerial))Thread.Sleep(5);
                            elapsed+=Math.Max(1,(int)timer.ElapsedMilliseconds);
                        }finally{lock(gate){if(current==sound)current=null;}}
                    }
                }while(elapsed<hold&&id==Volatile.Read(ref epoch));
                duration+=ms;
            }
            return id==Volatile.Read(ref epoch)?duration:0;
        }catch(Exception ex){
            if(id!=Volatile.Read(ref epoch)||disposed)return 0;
            if(ex is InvalidOperationException)throw;
            throw new InvalidOperationException("Could not play the local voice. Check your audio device and voice files.");
        }finally{serial.Release();}
    }
    public void Dispose(){
        lock(gate){
            if(disposed)return;
            disposed=true;
            StopLocked();
            last="";
            if(!rendering)CloseWorker();
        }
    }
}
}
