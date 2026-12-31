// Deterministic PCM boundary and delayed final recognizer. No microphone, speaker or desktop action.
using System;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Map=System.Collections.Generic.Dictionary<string,object>;
namespace LocalPilotStudio {
internal sealed class AudioCapture:IDisposable {
    public bool EchoCancelled{get{return true;}}
    internal static Action<byte[]> input;
    public void Start(Action<byte[]> next,Action<string> error,bool mode){input=next;}
    public void Stop(){}
    public void Dispose(){}
}
internal sealed class CoreClient:IDisposable {
    internal CoreClient(string root,object notify,bool voice){}
    internal static bool Hears;
    internal static readonly ManualResetEvent PacketHeld=new ManualResetEvent(false),ReleasePacket=new ManualResetEvent(false);
    internal Map Query(string op,Map m,Func<bool> aborted){
        if(op=="asr"&&Hears){
            var pcm=Convert.FromBase64String((string)m["pcm"]);
            string more=Array.IndexOf(pcm,(byte)2)>=0?"+more":"";
            var rows=new System.Collections.ArrayList();
            rows.Add(new Map{{"language","ur"},{"text","urdu"+more}});
            rows.Add(new Map{{"language","hi"},{"text","hindi"+more}});
            return new Map{{"text","urdu"+more},{"candidates",rows}};
        }
        if(op!="vad")return new Map();
        byte code=Convert.FromBase64String((string)m["pcm"])[0];
        if(code==4){PacketHeld.Set();if(!ReleasePacket.WaitOne(2000))throw new TimeoutException();}
        return new Map{{"speech",code==1||code==2},{"ended",code==3}};
    }
    public void Cancel(){}
    public void Dispose(){}
}
internal sealed class SpeechInput {
    internal int calls;internal bool noise;
    internal readonly ManualResetEvent release=new ManualResetEvent(false);
    public Task<string> Transcribe(byte[] pcm,string language,Func<bool> aborted){
        return Task.Run(delegate{
            Interlocked.Increment(ref calls);
            while(!release.WaitOne(5))if(aborted())throw new OperationCanceledException();
            if(noise)throw new InvalidOperationException("No clear speech detected.");
            bool first=Array.IndexOf(pcm,(byte)1)>=0,second=Array.IndexOf(pcm,(byte)2)>=0;
            return (first?"Calculator kholo":"")+(second?" mat kholo":"");
        });
    }
    public void Cancel(){}
}
internal static class VoiceLogic {
    static int failures;
    static void Check(bool pass,string test){Console.WriteLine((pass?"PASS ":"FAIL ")+test);if(!pass)failures++;}
    static void Feed(byte marker,int n){
        for(int j=0;j<n;j++){var pcm=new byte[320];pcm[0]=marker;AudioCapture.input(pcm);}
    }
    static void Trial(bool continuous,int gap,bool noise){
        string result="";int errors=0,muted=0,wake=0,cancelled=0,final=0;
        var decoder=new SpeechInput{noise=noise};
        using(var t=new VoiceTurns("",decoder,(type,s,current)=>{
            if(!current())return;
            if(type=="micText"){result=s;Interlocked.Increment(ref final);}
            if(type=="micFinish")Interlocked.Increment(ref final);
            if(type=="micPause")Interlocked.Increment(ref muted);
            if(type=="micResume")Interlocked.Increment(ref wake);
            if(type=="micError")Interlocked.Increment(ref errors);
        },()=>"Your meeting is tomorrow at noon.",current=>{if(current())Interlocked.Increment(ref cancelled);})){
            var mode=continuous?"conversation":"push";
            t.Begin("ur","off",continuous,false).Wait();
            Feed(1,24);Feed(0,Math.Min(58,gap));
            if(gap>=59){Feed(3,1);Feed(0,gap-59);}
            Thread.Sleep(100);
            Check(cancelled==0&&final==0&&muted==1,mode+" pause at "+gap*10+"ms without premature execution");
            if(!noise){
                Feed(2,25);Feed(0,58);Feed(3,1);
                Thread.Sleep(65);
                Check(final==0&&decoder.calls>0,"speculative decode held");
            }
            decoder.release.Set();Thread.Sleep(30);Feed(0,120);
            SpinWait.SpinUntil(()=>final>0||errors>0||wake>0,800);
            if(noise){
                Check(errors==0&&wake>0&&cancelled==0&&final==0&&t.Continuous,"cough resumes without losing conversation");
            }else{
                if(!continuous&&final==1)try{result=t.Finish().Result;}catch{}
                Check(errors==0&&final==1&&cancelled==1&&result=="Calculator kholo mat kholo",mode+" merged correction after "+gap*10+"ms");
            }
        }
    }
    static string Id(string info){
        return (string)new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<Map>(info)["id"];
    }
    static void TailCaption(){
        int partials=0,final=0;string caption="";
        CoreClient.Hears=true;
        using(var t=new VoiceTurns("",new SpeechInput(),(type,s,current)=>{
            if(!current())return;
            if(type=="micPartial"){caption=s;Interlocked.Increment(ref partials);}
            if(type=="micText"||type=="micQuick")Interlocked.Increment(ref final);
        },()=>"",current=>{})){
            t.Begin("ur","both",true,false).Wait();
            Feed(1,55);Feed(0,10);
            Check(SpinWait.SpinUntil(()=>partials==1,700)&&caption=="urdu"&&final==0,"caption uses the silent tail while waiting for the detector");
            Feed(0,42);Thread.Sleep(60);
            Check(partials==1&&final==0,"silence alone never starts a second caption or ends the turn");
            Feed(2,50);
            Check(SpinWait.SpinUntil(()=>partials==2,700)&&caption=="urdu+more"&&final==0,"new speech still updates the caption");
        }
        CoreClient.Hears=false;
    }
    // A complete proposed caption can be shown before the correction window
    // closes. It must never authorize a turn or survive a queued correction.
    static void PendingCorrection(){
        // The first use loads the JSON library. On a slow PC that outlasts the 0.8 s offer.
        Id(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new Map{{"id","warm"}}));
        int offers=0,final=0,interrupts=0,captions=0;string text="",caption="";
        Func<bool> first=null;VoiceTurns turns=null;
        CoreClient.Hears=true;
        using(var t=new VoiceTurns("",new SpeechInput(),(type,s,current)=>{
            if(!current())return;
            if(type=="micQuick"){turns.Accept(Id(s),"ur",false);Interlocked.Increment(ref offers);}
            if(type=="micCandidate"){
                if(first==null)first=current;
                caption=s;Interlocked.Increment(ref captions);
            }
            if(type=="micText"){text=s;Interlocked.Increment(ref final);}
        },()=>"",current=>{if(current())Interlocked.Increment(ref interrupts);})){
            turns=t;t.Begin("ur","both",true,false).Wait();
            Feed(1,24);Feed(0,58);Feed(3,1);
            Check(SpinWait.SpinUntil(()=>offers==1,1000),"received a full recognizer proposal");
            // Real packets arrive every 10 ms. A slow PC needs that time to settle the proposal.
            for(int i=0;i<51;i++){Feed(0,1);Thread.Sleep(10);}
            Feed(4,1);
            Check(CoreClient.PacketHeld.WaitOne(1000),"at the final guard packet");
            Check(captions==1&&caption=="urdu"&&first!=null&&first()&&final==0&&interrupts==0,"one tentative caption during silence, no action");
            Feed(2,1);CoreClient.ReleasePacket.Set();
            SpinWait.SpinUntil(()=>final>0||(first!=null&&!first()),1000);
            Check(first!=null&&!first()&&final==0&&interrupts==0,"a queued correction invalidates the pending caption and action");
            Feed(2,24);Feed(0,58);Feed(3,1);
            SpinWait.SpinUntil(()=>offers==2,1000);Thread.Sleep(60);
            Feed(0,60);SpinWait.SpinUntil(()=>final>0,1000);
            Check(final==1&&interrupts==1&&text=="urdu+more","only the complete corrected utterance reaches the page");
        }
        CoreClient.Hears=false;
    }
    // reply: ur, hi, none or silent. Whisper is released only when it is expected.
    static void Quick(string name,string reply,bool settled,bool resume,string expected,bool usesWhisper){
        string result="",offer="";int final=0,offers=0;VoiceTurns turn=null;
        CoreClient.Hears=true;
        var decoder=new SpeechInput();
        using(var t=new VoiceTurns("",decoder,(type,s,current)=>{
            if(!current())return;
            if(type=="micText"){result=s;Interlocked.Increment(ref final);}
            if(type=="micQuick"){
                offer=s;Interlocked.Increment(ref offers);
                turn.Accept("another-id","ur",true);
                if(reply!="silent")turn.Accept(Id(s),reply=="none"?"":reply,settled);
            }
        },()=>"",current=>{})){
            turn=t;
            t.Begin("ur","both",true,false).Wait();
            Feed(1,24);Feed(0,58);Feed(3,1);
            SpinWait.SpinUntil(()=>offers>0,800);Thread.Sleep(60);
            Check(offers==1&&offer.Contains("urdu")&&offer.Contains("hindi"),name+" both transcripts offered once");
            Feed(0,20);Thread.Sleep(80);
            Check(final==0,name+" nothing before 0.26 s of silence");
            if(resume){
                Feed(2,25);Feed(0,58);Feed(3,1);
                SpinWait.SpinUntil(()=>offers>1,800);Thread.Sleep(60);
                Feed(0,20);Thread.Sleep(60);
                Check(final==0&&offers==2,name+" resumed speech replaces the first offer");
            }
            Feed(0,12);Thread.Sleep(80);
            Check((final==1)==settled,name+(settled?" answer starts after the short pause":" waits for the long pause"));
            if(usesWhisper){
                Check(SpinWait.SpinUntil(()=>decoder.calls==1,1500),name+" falls back to Whisper");
                decoder.release.Set();Thread.Sleep(60);
            }
            Feed(0,60);
            SpinWait.SpinUntil(()=>final>0,800);
            Check(final==1&&result==expected&&decoder.calls==(usesWhisper?1:0),name+" final text "+result);
        }
        CoreClient.Hears=false;
    }
    static int Main(){
        Check(!VoiceTurns.Echo("yes","your answer is yes"),"one repeated word is not echo");
        Check(VoiceTurns.Echo("your answer is yes","Your answer is yes!"),"echo of a sentence");
        foreach(var continuous in new[]{false,true})foreach(int g in new[]{40,80,150})Trial(continuous,g,false);
        Trial(true,150,true);
        TailCaption();
        PendingCorrection();
        Quick("agreed","ur",false,false,"urdu",false);
        Quick("hindi","hi",false,false,"hindi",false);
        Quick("settled","ur",true,false,"urdu",false);
        Quick("resumed","ur",false,true,"urdu+more",false);
        Quick("disagreed","none",false,false,"Calculator kholo",true);
        Quick("no page reply","silent",false,false,"Calculator kholo",true);
        return failures==0?0:1;
    }
}
}
