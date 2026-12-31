using System;
using System.IO;
using System.Threading.Tasks;
using System.Windows;
using Map=System.Collections.Generic.Dictionary<string,object>;
namespace LocalPilotStudio {
internal sealed partial class Studio {
    readonly TakePlayback takePlayback=new TakePlayback();
    VoiceTurns turns;
    VoiceOverlay bar;
    volatile bool narrating,replyActive;
    bool escapeForTask;
    int sampling,armEpoch;
    bool finishingVoice;
    readonly System.Windows.Threading.DispatcherTimer sampleWatch=new System.Windows.Threading.DispatcherTimer{Interval=TimeSpan.FromSeconds(2)};
    void PulseSample(){sampleWatch.Stop();sampleWatch.Start();}
    string lastHeard="";
    void InitVoice(){
        sampleWatch.Tick+=delegate{
            sampleWatch.Stop();
            if(sampling!=0){CancelMic();Event("sampleLost",null);}
        };
        bar=new VoiceOverlay(delegate{CancelWork();Event("micAborted",null);bar.Dismiss();},id=>Event("barApprove",id));
        bar.Keep=()=>micArmed||replyActive||voice.Pending;
        var prefs=Profile.Appearance(data);
        bar.Theme(Field(prefs,"language"),Field(prefs,"theme")=="dark");
        turns=new VoiceTurns(Root,speech,VoiceEvent,()=>voice.Playing?voice.LastSpoken:"",delegate(Func<bool> current){
            if(!current())return;
            voice.Stop();
            Action confirm=delegate{
                if(!micArmed||!current())return;
                bar.Bind(null);
                if(replyActive){cancelled=true;core.Cancel();chat.Cancel();}
                Event("micInterrupt",null);
            };
            if(Dispatcher.CheckAccess())confirm();else Dispatcher.InvokeAsync(confirm);
        });
        Deactivated+=delegate{takePlayback.Stop();if(sampling!=0){CancelMic();Event("sampleLost",null);}};
    }
    void ShowVoice(string step,string line){
        bar.Present(step,line,micArmed&&turns.Active);
    }
    string Listening(){return turns.Continuous?bar.T("Conversation on","Guftagu jaari","گفتگو جاری"):bar.T("Listening","Sun raha hoon","سن رہا ہوں");}
    void VoiceEvent(string type,string text,Func<bool> current){
        if(!current())return;
        if(type=="micPause"){voice.Pause();return;}
        if(type=="micResume")voice.Resume();
        Dispatcher.InvokeAsync(delegate{
            if(!micArmed||exiting||closing||!current())return;
            if(type=="micError"){CancelMic();bar.Present(bar.T("Mic off","Mic band","مائیک بند"),text,false);}
            if(type=="micSpeech")bar.Bind(null);
            if(type=="micSpeech"||type=="micPartial"||type=="micResume")ShowVoice(Listening(),text);
            // A full proposal can be displayed while waiting for a correction.
            // It must take the caption-only path even in conversation mode.
            if(type=="micCandidate"){
                ShowVoice(bar.T("Transcribing","Likh raha hoon","لکھ رہا ہوں"),text);
                Event("micPartial",text);return;
            }
            if(type=="micText"){lastHeard=text;ShowVoice(Listening(),text);}
            if(type=="micDecoding")ShowVoice(bar.T("Transcribing","Likh raha hoon","لکھ رہا ہوں"),"");
            Event(type,text);
        });
    }
    void ResetVoice(){
        sampleWatch.Stop();armEpoch++;finishingVoice=false;
        if(micArmed&&!escapeForTask)UnregisterHotKey(handle,Escape);
        micArmed=false;sampling=0;turns.Cancel();voice.Resume();bar.Dismiss();
    }
    int SampleNumber(Map m){
        object index;
        if(!m.TryGetValue("number",out index)||!(index is int)||(int)index<1||(int)index>40)
            throw new InvalidOperationException("Choose a command.");
        return (int)index;
    }
    static bool IsVoice(string op){
        return op=="pilotMic"||op=="pilotFinish"||op=="micQuick"||op=="micStop"||op=="barPlan"||
            op=="voiceAppearance"||op=="samplePulse"||op=="sampleList"||op=="samplePlay"||op=="sampleStop"||op=="sampleDelete"||op=="sampleStart"||op=="sampleEnd"||op=="sampleCancel";
    }
    async Task VoiceMessage(int seq,string op,Map m){
        try{
            var result=await VoiceAction(op,m);
            if(!exiting)Post(new {seq,ok=true,result});
        }catch(Exception e){
            if(!exiting)Post(new {seq,ok=false,error=e is InvalidOperationException?e.Message:e is OperationCanceledException?"Stopped.":"Voice input unavailable. Check the microphone or local files."});
        }
    }
    async Task<object> VoiceAction(string op,Map m){
        if(op=="micStop"||op=="sampleCancel"){CancelMic();return true;}
        if(op=="micQuick"){turns.Accept(Field(m,"id"),Field(m,"language"),Flag(m,"settled"),Flag(m,"english"));return true;}
        if(op=="voiceAppearance"){
            if(!IsActive)throw new InvalidOperationException("Return to LocalPilot to change settings.");
            var result=Profile.Appearance(data,Field(m,"language"),Field(m,"theme"));
            bar.Theme(Field(result,"language"),Field(result,"theme")=="dark");TitleBar(Field(result,"theme"));return result;
        }
        if(op=="barPlan"){
            bar.Bind(null);
            if(Field(m,"token")!=""){
                var plan=new VoiceApproval(Field(m,"token"),Field(m,"caption"),Field(m,"action"),Field(m,"items"));
                bar.Bind(plan);
                ShowVoice(bar.T("Review action","Pehle dekh lein","جائزہ لیں"),plan.Caption);
            }else if(!micArmed&&!replyActive)bar.Dismiss();
            return true;
        }
        if(op=="samplePulse"){
            if(sampling==0||finishingVoice||!IsActive||SampleNumber(m)!=sampling)return false;
            PulseSample();return true;
        }
        if(op=="sampleList")return Profile.Samples(data);
        if(op=="sampleStop"){takePlayback.Stop();return true;}
        if(op=="samplePlay"){
#if !VOICE_FLOW
            if(!IsActive)throw new InvalidOperationException("Return to LocalPilot to play a recording.");
#endif
            if(recording||micArmed||closing||exiting||busy||finishingVoice||replyActive)
                throw new InvalidOperationException("Finish the current task first.");
            int take=SampleNumber(m);
            voice.Stop();
            return await takePlayback.Play(data,take);
        }
        if(op=="sampleDelete"){
            if(!IsActive||!Flag(m,"confirmed")||micArmed)throw new InvalidOperationException("Confirm removal in LocalPilot.");
            takePlayback.Stop();
            if(Flag(m,"all"))return Profile.Samples(data,true);
            Profile.DeleteSample(data,SampleNumber(m));return Profile.Samples(data);
        }
        if(op=="pilotMic"||op=="sampleStart"){
#if STUDIO_TEST && !FOCUS_FLOW
            throw new InvalidOperationException("Microphone capture is disabled in the test build.");
#else
            bool sample=op=="sampleStart",conversation=!sample&&Flag(m,"conversation");
            if(recording||micArmed||closing||(busy&&(!replyActive||sample)))throw new InvalidOperationException("Finish the current task first.");
            if((sample||conversation)&&!IsActive)throw new InvalidOperationException("Enable this mode in LocalPilot.");
            int number=sample?SampleNumber(m):0;
            if(sample&&Array.IndexOf(Profile.Samples(data),number)>=0)throw new InvalidOperationException("Delete the previous take first.");
            if(!escapeForTask&&!RegisterHotKey(handle,Escape,0x4000,27))throw new InvalidOperationException("Esc is in use. Release it and try again.");
            takePlayback.Stop();
            int arm=++armEpoch;
            sampling=number;micArmed=true;lastHeard="";
            if(sample)voice.Stop();
            try{
                bar.Present(bar.T("Starting mic","Mic shuru","مائیک شروع"),"",true);
                await turns.Begin(Field(m,"language"),Field(m,"partial"),conversation,sample);
                if(!micArmed||arm!=armEpoch)throw new OperationCanceledException();
                if(sample)PulseSample();
                ShowVoice(sample?bar.T("Recording","Record ho raha hai","ریکارڈنگ"):Listening(),sample?number+" / 40":"");
                return true;
            }catch{if(arm==armEpoch)CancelMic();throw;}
#endif
        }
        if(op=="pilotFinish"||op=="sampleEnd"){
            if(finishingVoice||!micArmed||turns.Continuous||(op=="sampleEnd")!=(sampling!=0))throw new InvalidOperationException("Listening has stopped.");
            int arm=armEpoch;finishingVoice=true;sampleWatch.Stop();
            try{
                if(sampling!=0){
                    int number=sampling;var pcm=await turns.End(true);
                    try{
                        if(arm!=armEpoch||number!=sampling||!IsActive||SampleNumber(m)!=number)throw new OperationCanceledException();
                        Profile.SaveSample(data,number,pcm);
                        return Profile.Samples(data);
                    }finally{Array.Clear(pcm,0,pcm.Length);}
                }
                bar.Present(bar.T("Transcribing","Likh raha hoon","لکھ رہا ہوں"),lastHeard,false);
                string result=await turns.Finish();if(arm!=armEpoch)throw new OperationCanceledException();
                lastHeard=result;return lastHeard;
            }finally{if(arm==armEpoch)CancelMic();}
        }
        throw new InvalidOperationException("Unknown voice action.");
    }
}
}
