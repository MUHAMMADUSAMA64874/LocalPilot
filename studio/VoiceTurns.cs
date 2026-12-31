using System;
using System.Collections.Concurrent;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace LocalPilotStudio {
// The capture thread never waits for either neural decoder or the WebView.
internal sealed class VoiceTurns : IDisposable {
    readonly CoreClient detector,preview;
    readonly SpeechInput whisper;
    readonly Action<string,string,Func<bool>> notify;
    readonly Func<string> speaking;
    readonly Action<Func<bool>> interrupt;
    volatile Turn live;
    volatile Offer offer;
    int decoding;
    bool disposed;
    sealed class Turn {
        internal readonly AudioCapture Capture=new AudioCapture();
        internal readonly BlockingCollection<byte[]> Input=new BlockingCollection<byte[]>(256);
        internal readonly TaskCompletionSource<byte[]> Done=new TaskCompletionSource<byte[]>(TaskCreationOptions.RunContinuationsAsynchronously);
        internal volatile bool Aborted,Ending;
        internal bool Continuous,Sample,Voiced;
        internal int Echoes;
        internal string Final;
        internal Task<Decoded> Probe;
        internal string Language,Partial,During="";
        internal volatile string Fallback; // Whisper language for this utterance only
        internal volatile int Serial;
        internal Task Worker;
        internal void Finish(){
            Ending=true;
            if(!Input.IsAddingCompleted)Input.CompleteAdding();
        }
        internal void Abandon(){Aborted=true;Finish();Done.TrySetCanceled();}
    }
    internal VoiceTurns(string root,SpeechInput whisper,Action<string,string,Func<bool>> notify,Func<string> speaking,Action<Func<bool>> interrupt){
        detector=new CoreClient(root,null,true);preview=new CoreClient(root,null,true);
        this.whisper=whisper;this.notify=notify;this.speaking=speaking;this.interrupt=interrupt;
    }
    internal bool Active {get{return live!=null;}}
#if FOCUS_FLOW
    internal bool Probing {get{var t=live;return t!=null&&t.Probe!=null;}}
#endif
    internal bool Continuous {get{return live!=null&&live.Continuous;}}
    internal async Task Begin(string language,string partial,bool conversation,bool sample){
        if(disposed||live!=null)throw new InvalidOperationException("Finish the current recording first.");
        var t=live=new Turn{Language=language,Partial=partial,Continuous=conversation,Sample=sample};
        try{
            await Task.Run(delegate{
                if(!sample)detector.Query("vadReset",new Map(),()=>t.Aborted);
                if(t.Aborted)throw new OperationCanceledException();
                t.Capture.Start(bytes=>{
                    if(t.Ending){Clear(bytes);return;}
                    try{if(t.Input.TryAdd(bytes))return;}catch(InvalidOperationException){}
                    Clear(bytes);if(!t.Ending)Fail(t,"Voice input fell behind. Press Speak to retry.");
                },msg=>Fail(t,msg),conversation);
                if(t.Aborted){t.Capture.Stop();throw new OperationCanceledException();}
                if(conversation&&!t.Capture.EchoCancelled)
                    throw new InvalidOperationException("Echo cancellation unavailable. Use push-to-talk.");
            });
            if(t.Aborted)throw new OperationCanceledException();
            t.Worker=Task.Factory.StartNew(()=>Pump(t),CancellationToken.None,TaskCreationOptions.LongRunning,TaskScheduler.Default);
        }catch{if(live==t)Cancel();t.Capture.Dispose();throw;}
    }
    static void Clear(byte[] bytes){if(bytes!=null)Array.Clear(bytes,0,bytes.Length);}
    static bool Yes(Map map,string key){object value;return map.TryGetValue(key,out value)&&true.Equals(value);}
    void Fail(Turn t,string error){
        if(t.Aborted||live!=t)return;
        t.Abandon();notify("micError",error,()=>live==t);
    }
    static Map Pcm(byte[] bytes,int pos,int count,string language){
        return new Map{{"pcm",Convert.ToBase64String(bytes,pos,count)},{"language",language}};
    }
    // PCM16 at 16 kHz. If the next caption would fall inside Silero's
    // 450 ms silence window, start it after two silent 512-sample frames.
    // This is only a scheduling hint. Never trim PCM or infer a turn end here.
    const int CaptionPeriod=24000,VadSilence=14400,SilentFrames=2048;
    bool Preview(Turn t,MemoryStream audio){
        if(Interlocked.Exchange(ref decoding,1)!=0)return false;
        int n=(int)Math.Min(audio.Length,256000),serial=t.Serial;
        var data=Pcm(audio.GetBuffer(),(int)audio.Length-n,n,t.Partial);
        data["preferred"]=t.Language=="hi"?"hi":"ur";
        Task.Run(delegate{
            try{
                var result=preview.Query("asr",data,()=>t.Aborted||t.Serial!=serial);
                string text=result["text"] as string;
                if(live==t&&!t.Ending&&t.Serial==serial&&!string.IsNullOrWhiteSpace(text))notify("micPartial",text,()=>live==t&&t.Serial==serial&&!t.Ending);
            }catch(Exception){} // never promote a speculative transcript to an instruction
            finally{Interlocked.Exchange(ref decoding,0);}
        });
        return true;
    }
    internal static bool Echo(string heard,string output){
        if(String.IsNullOrWhiteSpace(output)||String.IsNullOrWhiteSpace(heard))return false;
        Func<string,string> norm=s=>System.Text.RegularExpressions.Regex.Replace(s.Normalize().ToLowerInvariant(),@"[^\p{L}\p{N}]+"," ").Trim();
        string a=norm(heard),b=norm(output);
        if(a.Length<9||b.Length<9||!a.Contains(" ")||!b.Contains(" "))return false;
        if(a==b)return true;
        // A repeated keyword or short new instruction is not a copy of a sentence.
        return a.Split(' ').Length>=3 && a.Length*10>=b.Length*6 && (" "+b+" ").Contains(" "+a+" ");
    }
    // Trailing silence required after the endpoint, in PCM bytes. An answer that
    // changes nothing can start after 0.26 s. Everything else waits for 0.52 s.
    const int Guard=16640,ShortGuard=8320,QuickBytes=256000;
    sealed class Decoded {
        internal string Text="",Error="";
        internal int Wait=Guard;
    }
    // One utterance heard by both resident models. The page compares the two
    // routes and names a transcript. It never supplies text of its own.
    sealed class Offer {
        internal readonly string Id=Guid.NewGuid().ToString("N");
        internal string Urdu="",Hindi="";
        internal volatile bool English;
        internal readonly TaskCompletionSource<Decoded> Reply=new TaskCompletionSource<Decoded>(TaskCreationOptions.RunContinuationsAsynchronously);
    }
    internal void Accept(string id,string language,bool settled,bool english=false){
        var o=offer;
        if(o==null||o.Id!=id)return;
        o.English=english;
        string words=language=="ur"?o.Urdu:language=="hi"?o.Hindi:"";
        o.Reply.TrySetResult(words==""?null:new Decoded{Text=words,Wait=settled?ShortGuard:Guard});
    }
    static string Candidate(Map result,string language){
        var rows=result["candidates"] as System.Collections.IEnumerable;
        if(rows!=null)foreach(object row in rows){
            var item=row as Map;object lang,text;
            if(item!=null&&item.TryGetValue("language",out lang)&&(lang as string)==language&&item.TryGetValue("text",out text))
                return ((text as string)??"").Trim();
        }
        return "";
    }
    async Task<Decoded> Quick(Turn t,byte[] bytes,int serial){
        t.Fallback=null;
        if(t.Language=="en"||t.Partial=="off"||bytes.Length>QuickBytes)return null;
        var o=new Offer();offer=o;
        Func<bool> current=()=>live==t&&!t.Aborted&&t.Serial==serial&&!o.Reply.Task.IsCompleted;
        var request=Pcm(bytes,0,bytes.Length,"both");
        request["preferred"]=t.Language=="hi"?"hi":"ur";
        var query=Task.Run(delegate{
            try{
                preview.Cancel(); // the live caption for this utterance is obsolete
                var result=preview.Query("asr",request,()=>!current());
                o.Urdu=Candidate(result,"ur");o.Hindi=Candidate(result,"hi");
                if(o.Urdu==""&&o.Hindi==""){o.Reply.TrySetResult(null);return;}
                notify("micQuick",new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(
                    new Map{{"id",o.Id},{"ur",o.Urdu},{"hi",o.Hindi}}),current);
            }catch(Exception){o.Reply.TrySetResult(null);}
        });
        // Never hold Whisper back for longer than this, even on a cold start.
        await Task.WhenAny(o.Reply.Task,Task.Delay(800)).ConfigureAwait(false);
        o.Reply.TrySetResult(null);
        if(o.English)t.Fallback="en";
        return o.Reply.Task.Result;
    }
    async Task<Decoded> Settle(Turn t,byte[] bytes,int serial){
        Decoded quick=await Quick(t,bytes,serial).ConfigureAwait(false);
        if(quick==null)return await Decode(t,bytes,serial).ConfigureAwait(false);
        Clear(bytes);return quick;
    }
    async Task<Decoded> Decode(Turn t,byte[] bytes,int serial){
        try{
            string words=await whisper.Transcribe(bytes,t.Fallback??t.Language,()=>live!=t||t.Aborted||serial!=t.Serial).ConfigureAwait(false);
            return new Decoded{Text=(words??"").Trim()};
        }catch(OperationCanceledException){return new Decoded();}
        catch(InvalidOperationException ex){
            return new Decoded{Error=ex.Message.StartsWith("No clear speech",StringComparison.Ordinal)?"":ex.Message};
        }catch(Exception){return new Decoded{Error="Local transcription failed."};}
        finally{Clear(bytes);}
    }
    static void ResetAudio(MemoryStream stream){
        Clear(stream.GetBuffer());stream.SetLength(0);stream.Position=0;
    }
    // Detector end is provisional. Keep appending PCM until both trailing silence
    // and final decoding are satisfied. New speech replaces the inference only.
    void Pump(Turn t){
        using(var audio=new MemoryStream()){
            bool speakingNow=false,captioned=false;long next=CaptionPeriod,quietSince=0;
            int silentBytes=0;
            Func<bool> valid=()=>live==t&&!t.Aborted;
            try{
                foreach(byte[] packet in t.Input.GetConsumingEnumerable()){
                    if(!valid()){Clear(packet);continue;}
                    audio.Write(packet,0,packet.Length);
                    if(t.Sample){Clear(packet);continue;}
                    if(t.Partial!="off"){
                        silentBytes=Math.Min(VadSilence,silentBytes+packet.Length);
                        for(int i=0;i<packet.Length;i++)if(packet[i]!=0){silentBytes=0;break;}
                    }
                    Map frame;
                    try{frame=detector.Query("vad",Pcm(packet,0,packet.Length,""),()=>t.Aborted);}
                    finally{Clear(packet);}
                    if(!valid())break;
                    if(!speakingNow&&Yes(frame,"speech")&&!Yes(frame,"ended")){
                        speakingNow=true;
                        if(t.Probe!=null){
                            t.Serial++;t.Probe=null;
                            whisper.Cancel();preview.Cancel();
                        }else{
                            t.During=speaking();
                            notify("micPause","",valid);
                        }
                        t.Voiced=true;notify("micSpeech","",valid);
                    }
                    if(!speakingNow&&t.Probe==null&&audio.Length>32000){
                        Buffer.BlockCopy(audio.GetBuffer(),(int)audio.Length-16000,audio.GetBuffer(),0,16000);
                        audio.SetLength(16000);audio.Position=16000;
                    }
                    if(speakingNow&&Yes(frame,"ended")){
                        speakingNow=false;captioned=false;quietSince=audio.Length;
                        int serial=++t.Serial;
                        t.Probe=Settle(t,audio.ToArray(),serial);
                        notify("micDecoding","",()=>valid()&&t.Serial==serial);
                    }else if(speakingNow&&t.Partial!="off"&&silentBytes<VadSilence){
                        bool dueInSilence=silentBytes>=SilentFrames&&audio.Length-silentBytes+VadSilence>=next;
                        if((audio.Length>=next||dueInSilence)&&Preview(t,audio))next=audio.Length+CaptionPeriod;
                    }
                    if(t.Probe==null||!t.Probe.IsCompleted)continue;
                    if(!valid())break;
                    var heard=t.Probe.Result;
                    string error=heard.Error,words=heard.Text;
                    // Even one queued packet can contain the start of a correction.
                    // During the silence guard only a caption may leave this thread.
                    if(audio.Length-quietSince<heard.Wait||t.Input.Count!=0){
                        if(!captioned&&!t.Ending&&t.Partial!="off"&&error==""&&words!=""&&!Echo(words,t.During)){
                            captioned=true;
                            int proposed=t.Serial;
                            notify("micCandidate",words,()=>valid()&&!t.Ending&&t.Serial==proposed);
                        }
                        continue;
                    }
                    ++t.Serial; // expire any queued caption before dispatch
                    bool echo=Echo(words,t.During);
                    if(error!=""||words==""||echo){
                        notify("micResume",error,valid);
                        if(echo&&++t.Echoes>=2){Fail(t,"Repeated playback echo. Use push-to-talk.");break;}
                    }else{
                        t.Echoes=0;
                        interrupt(valid);
                        if(!t.Continuous){
                            t.Final=words;t.Finish();notify("micFinish","",valid);break;
                        }
                        notify("micText",words,valid);
                    }
                    t.Probe=null;t.Voiced=false;t.During="";next=CaptionPeriod;silentBytes=0;
                    ResetAudio(audio);
                }
                if(!t.Aborted)t.Done.TrySetResult(t.Sample||t.Probe==null?audio.ToArray():new byte[0]);
            }catch(OperationCanceledException){t.Done.TrySetCanceled();}
            catch(Exception e){Fail(t,e.Message);}
            finally{
                Clear(audio.GetBuffer());
                t.Capture.Dispose();byte[] packet;
                while(t.Input.TryTake(out packet))Clear(packet);
            }
        }
    }
    internal async Task<byte[]> End(bool sample){
        var t=live;if(t==null||t.Sample!=sample||t.Continuous)throw new InvalidOperationException("No matching voice input.");
        t.Finish();t.Capture.Stop();
        byte[] pcm=await t.Done.Task;
        if(t.Aborted){Clear(pcm);throw new OperationCanceledException();}
        return pcm;
    }
    internal async Task<string> Finish(){
        var t=live;var pcm=await End(false);
        try{
            if(t.Final!=null)return t.Final;
            if(!t.Voiced)throw new InvalidOperationException("No clear speech detected. Try speaking again.");
            var heard=await (t.Probe??Settle(t,pcm,t.Serial));
            if(t.Aborted||live!=t)throw new OperationCanceledException();
            if(heard.Text==""||Echo(heard.Text,t.During)){
                notify("micResume","",()=>!t.Aborted&&live==t);
                throw new InvalidOperationException(heard.Error==""?"No clear speech detected. Try speaking again.":heard.Error);
            }
            interrupt(()=>!t.Aborted&&live==t);
            return heard.Text;
        }
        finally{Clear(pcm);}
    }
    internal void Cancel(){
        var t=live;live=null;
        if(t!=null){
            t.Abandon();t.Capture.Stop();
            detector.Cancel();preview.Cancel();whisper.Cancel();
        }
    }
    public void Dispose(){disposed=true;Cancel();preview.Dispose();detector.Dispose();}
}
}
