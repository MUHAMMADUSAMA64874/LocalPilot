// WPF bridge for the Pilot page. This code accepts a closed set of verbs, never a shell command.
using System;
using System.IO;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Media;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Threading;
using System.Runtime.InteropServices;
using Map = System.Collections.Generic.Dictionary<string,object>;
using Path=System.IO.Path;

namespace LocalPilotStudio{
internal sealed partial class Studio {
    const int TalkKey=0x51b4;
    bool hasTalkKey=false,mini,micArmed;
    PilotTools tools;
    FileOrganizer files;
    string talkLabel="";
    PilotWindow selected;
    SpeechInput speech;
    PilotChat chat;
    CoreClient hands;
    Window highlight;
    Rect normalArea;

    void InitPilot(){
        string project=Profile.Project;
        tools=new PilotTools(Path.Combine(data,"drafts"));
#if ORGANIZER_FLOW || MODELS_FLOW
        files=new FileOrganizer(data,Path.Combine(data,"synthetic"));
#else
        files=new FileOrganizer(data);
#endif
        selected=new PilotWindow();
        speech=new SpeechInput(project);
        chat=new PilotChat(project,data);
        core=new CoreClient(Root,ModelEvent);
        // Volume, apps and other quick work never wait for the model.
        hands=new CoreClient(Root,null,true);
        inference=Classify;
        lp_set_inference(inference);
        InitVoice();
    }
    void PilotKeys(){
#if !STUDIO_TEST || FOCUS_FLOW
        hasTalkKey=RegisterHotKey(handle,TalkKey,0x4003,32);
        if(hasTalkKey)talkLabel="Ctrl + Alt + Space";
        else if(RegisterHotKey(handle,TalkKey,0x4007,32)){hasTalkKey=true;talkLabel="Ctrl + Alt + Shift + Space";}
#endif
    }
    void CancelMic(){
        ResetVoice();
    }
    void DisposePilot(){
        if(hasTalkKey)UnregisterHotKey(handle,TalkKey);
        CancelMic();turns.Dispose();bar.Close();
        if(highlight!=null)highlight.Close();
        lp_set_inference(null);core.Dispose();hands.Dispose();speech.Dispose();chat.Dispose();selected.Clear();tools.Forget();
    }
    void Float(bool value){
        if(value==mini)return;
        if(value){
            if(WindowState!=WindowState.Normal)WindowState=WindowState.Normal;
            normalArea=new Rect(Left,Top,Width,Height);
            var work=SystemParameters.WorkArea;
            MinWidth=Math.Min(work.Width-20,400);MinHeight=Math.Min(work.Height-20,400);
            Width=Math.Min(work.Width-20,474);Height=Math.Min(work.Height-32,590);
            Left=work.Right-Width-10;Top=work.Bottom-Height-12;Topmost=true;
        }else{
            Topmost=false;WindowState=WindowState.Normal;
            Width=normalArea.Width;Height=normalArea.Height;
            MinWidth=Math.Min(752,Width);MinHeight=Math.Min(560,Height);
            Left=normalArea.Left;Top=normalArea.Top;
        }
        mini=value;
    }
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int process);
    [DllImport("user32.dll",SetLastError=true)] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int cx,int cy,uint flags);
    void Mark(object item){
        var m=(Map)Decode(Json().Serialize(item));
        if(highlight!=null)highlight.Close();
        var box=new Window{AllowsTransparency=true,WindowStyle=WindowStyle.None,ShowActivated=false,ShowInTaskbar=false,
            ResizeMode=ResizeMode.NoResize,Topmost=true,IsHitTestVisible=false,Focusable=false,
            Width=20,Height=20,Background=Brushes.Transparent,
            Content=new Border{BorderBrush=new SolidColorBrush(Color.FromRgb(223,101,29)),BorderThickness=new Thickness(3),CornerRadius=new CornerRadius(7)}};
        box.SourceInitialized+=delegate{
            var h=new WindowInteropHelper(box).Handle;
            HwndSource.FromHwnd(h).AddHook(delegate(IntPtr hwnd,int msg,IntPtr wParam,IntPtr lParam,ref bool handled){
                if(msg==0x84){handled=true;return new IntPtr(-1);}return IntPtr.Zero;
            });
        };
        highlight=box;box.Show();
        SetWindowPos(new WindowInteropHelper(box).Handle,new IntPtr(-1),Convert.ToInt32(m["x"])-4,Convert.ToInt32(m["y"])-4,
          Math.Max(16,Convert.ToInt32(m["width"])+8),Math.Max(16,Convert.ToInt32(m["height"])+8),0x0010);
        var t=new DispatcherTimer{Interval=TimeSpan.FromMilliseconds(1600)};
        t.Tick+=delegate{t.Stop();if(highlight==box){box.Close();highlight=null;}};
        t.Start();
    }
    static Map RuntimeFields(Map m){
        return new Map{{"runtime",Field(m,"runtime")},{"model",Field(m,"model")},{"url",Field(m,"url")}};
    }
    async Task<object> PilotAction(string op,Map m){
        if(op=="pilotModels"||op=="pilotModelTest"||op=="pilotModelUnload"){
            string action=op=="pilotModels"?"models":op=="pilotModelTest"?"test":"unload";
            return await Task.Run(()=>core.Query(action,RuntimeFields(m),()=>cancelled));
        }
        string id=Field(m,"id"),value=Field(m,"value");
        if(op=="pilotClear"){selected.Clear();tools.Forget();files.Clear();return null;}
        if(op=="pilotFileSample")return await speech.DemoAsync(true);
        if(op=="pilotDemo")return await speech.DemoAsync();
        if(op=="pilotDo" && highlight!=null){highlight.Close();highlight=null;}
        if(op=="pilotPreference"){Profile.Save(data,RuntimeFields(m));return true;}
        if(op=="pilotImport"){
            if(!IsActive)throw new InvalidOperationException("Return to LocalPilot to copy the previous profile.");
            return new {count=Profile.Import(Path.Combine(Profile.Project,"desktop","studio-data"),data)};
        }
        if(op=="pilotInfo")return new {older=Directory.Exists(Path.Combine(Profile.Project,"desktop","studio-data"))&&!data.EndsWith(@"\studio-data",StringComparison.OrdinalIgnoreCase),appearance=Profile.Appearance(data),preference=Profile.Read(data),online=chat.HasKey,local=chat.Ready&&core.Available,voice=speech.Ready,device=speech.HasDevice,shortcut=hasTalkKey,talkLabel,mini=mini,canUndo=files.CanUndo};
        if(op=="pilotFloat"){Float(Flag(m,"on"));return mini;}
        if(op=="pilotKey"){chat.SetKey(value);return chat.HasKey;}

#if STUDIO_TEST
        if(op=="pilotTestClip"){
            if(id!="question"&&id!="open-en"&&id!="routines"&&id!="calculator")throw new InvalidOperationException("Unknown test sample");
            return await speech.TestClipAsync(@"D:\LocalPilot\reports\pilot\speech\"+id+".wav",Field(m,"language"));
        }
#endif
        if(op=="pilotPlan")return await Task.Run(()=>core.Query("plan",new Map{{"value",PilotChat.Plain(value,1200)}},()=>cancelled));
        if(op=="pilotQuick"){
            bool worked=false;
            try{var said=await Task.Run(()=>hands.Query("quick",new Map{{"value",id},{"how",value}}));worked=true;return said;}
            finally{Log("Device setting","Pilot",worked,1);}
        }
        if(op=="pilotApp"||op=="pilotTask"){
            bool start=op=="pilotTask"||Flag(m,"approved");
            if(start&&!Flag(m,"approved"))throw new InvalidOperationException("Review and confirm before continuing.");
            if(start&&!IsActive)throw new InvalidOperationException("Return to LocalPilot to confirm this action.");
            var task=new Map{{"value",PilotChat.Plain(value,1200)},{"approved",op=="pilotApp"?(object)start:m.ContainsKey("step")?m["step"]:null}};
            if(m.ContainsKey("history"))task["history"]=m["history"];
            // The core brings each app forward. Windows asks the active app to permit that.
            if(start)AllowSetForegroundWindow(-1);
            bool ok=false;
            try{
                var outcome=await Task.Run(()=>(op=="pilotApp"?hands:core).Query(op=="pilotApp"?"open":"task",task,()=>cancelled));
                ok=op=="pilotApp"||Field(outcome,"state")!="stuck";return outcome;
            }finally{if(start)Log(op=="pilotApp"?"Open on PC":"Task in your apps","Pilot",ok,1);}
        }
        if(op=="pilotFilePlan"){
            string mode=Field(m,"mode");
            return await Task.Run<object>(()=>files.Preview(id,mode,value));
        }
        if(op=="pilotFileApply"){
            if(!Flag(m,"approved")||String.IsNullOrWhiteSpace(id))throw new InvalidOperationException("Review the file plan before continuing.");
#if !ORGANIZER_FLOW
            if(!IsActive)throw new InvalidOperationException("Return to LocalPilot and confirm the preview.");
#endif
            return await Task.Run<object>(delegate{
                if(cancelled)throw new OperationCanceledException();
                bool ok=false;
                try{var r=files.Apply(id,()=>cancelled);ok=true;return r;}
                finally{Log("File task","LocalPilot",ok,1);}
            });
        }
        if(op=="pilotChat"){
            string provider=Field(m,"provider");
            if(provider!="local" && (provider!="gemini" || !Flag(m,"send")))throw new InvalidOperationException("Choose a provider and confirm the request.");
            if(provider=="local"){
                object gen;
                chatGeneration=m.TryGetValue("generation",out gen)&&gen is int?(int)gen:0;
                var args=RuntimeFields(m);
                args["documentTask"]=Flag(m,"documentTask");
                args["value"]=PilotChat.Plain(value,Flag(m,"documentTask")?50542:50000);
                args["contextApproved"]=Profile.Approved(Profile.Read(data),args);
                args["context"]=PilotChat.Plain(Field(m,"context"),5000);
                args["spoken"]=Flag(m,"spoken")&&voice.Enabled;
                replyActive=true;narrating=(bool)args["spoken"];
                if(Flag(m,"spoken"))ShowVoice(bar.T("Replying","Jawab aa raha hai","جواب جاری ہے"),lastHeard);
                Map result;
                try{
                    if(narrating)voice.BeginStream();
                    result=await Task.Run(()=>core.Query("chat",args,()=>cancelled));
                    if(narrating&&!cancelled)voice.FlushStream();
                }catch{if(narrating)voice.Stop();throw;}
                finally{
                    replyActive=narrating=false;
                    if(micArmed&&turns.Continuous)ShowVoice(Listening(),lastHeard);
                }
                string text=PilotChat.Accept(Field(result,"text"));
                if(Flag(result,"incomplete"))return new {text,incomplete=true};
                if(Flag(result,"needsTask"))return new {text,needsTask=true};
                return text;
            }
            replyActive=true;
            try{
                var response=await chat.AskAsync(value,"gemini","",false);
                if(cancelled)throw new OperationCanceledException();
                return response;
            }finally{replyActive=false;}
        }
        if(op=="pilotMark"){
            var pos=await Task.Run(()=>selected.Highlight(id));
            if(!cancelled)Mark(pos);
            return null;
        }
        bool affects=op=="pilotBatch"||op=="pilotOpen"||op=="pilotDo"||op=="pilotDraft";
        bool fromBar=false;
        if(affects&&Field(m,"token")!=""){
            fromBar=bar.Approval!=null&&bar.Approval.Consume(Field(m,"token"),op,id,value);
            bar.Bind(null);
            if(!fromBar)throw new InvalidOperationException("This approval has expired. Review the current action.");
        }
        if(affects && !IsActive && !fromBar)throw new InvalidOperationException("Return to LocalPilot to confirm this action.");
        if(affects && !Flag(m,"approved"))throw new InvalidOperationException("Review and confirm before continuing.");
        return await Task.Run<object>(delegate{
            if(cancelled)throw new OperationCanceledException();
            switch(op){
                case "pilotWindows":return selected.List();
                case "pilotInspect":return selected.Inspect(id);
                case "pilotFiles":return tools.Files(id,value);
            }
            if(!affects)throw new InvalidOperationException("Unknown action.");
            string category=op=="pilotDo"?"Window control":op=="pilotDraft"?"Save draft":
                id=="google"||id=="youtube"?"Web search":id=="reveal"?"Show in folder":"Open on PC";
            bool ok=false;
            try{
                object result;
                if(cancelled)throw new OperationCanceledException();
                if(op=="pilotBatch"){
                    var ids=id.Split(',');
                    if(ids.Length<2||ids.Length>4)throw new InvalidOperationException("Choose two to four apps or folders.");
                    foreach(string item in ids){
                        if(item=="reveal"||item=="google"||item=="youtube")throw new InvalidOperationException("Review web searches separately.");
                        tools.Resolve(item,"");
                    }
                    int count=0;
                    foreach(string item in ids){
                        if(cancelled)throw new OperationCanceledException();
                        try{
                            tools.Open(item,"");
                            count++;
                            int completed=count;Dispatcher.InvokeAsync(()=>Event("batchStep",completed));
                            for(int i=0;i<9&&!cancelled&&count<ids.Length;i++)System.Threading.Thread.Sleep(80);
                        }catch(Exception){throw new InvalidOperationException(count+" launch requests completed. Check the open apps before retrying.");}
                    }
                    result=new {completed=count};
                }else if(op=="pilotDo")result=selected.Run(id,value);
                else if(op=="pilotDraft")result=tools.Draft(value);
                else result=tools.Open(id,value);
                ok=true;return result;
            }finally{Log(category,"Pilot",ok,1);}
        });
    }
    async Task PilotMessage(int seq,string op,Map m){
        busy=true;cancelled=false;
        try{
            if(op!="pilotInfo"&&op!="pilotFloat"&&op!="pilotClear")voice.Stop();
            if(op=="pilotBatch"||op=="pilotChat"||op=="pilotModelTest"){Arm(false);}
            var result=await PilotAction(op,m);
            if(cancelled && (op=="pilotFinish"||op=="pilotDemo"||op=="pilotChat"))throw new OperationCanceledException();
            Post(new {seq,ok=true,result});
        }catch(Exception ex){
            string msg=cancelled||ex is OperationCanceledException?"Stopped.":ex is InvalidOperationException?ex.Message:
                ex is UnauthorizedAccessException?"This account cannot access that item.":"This action could not finish. Check the app or device and try again.";
            Post(new {seq,ok=false,error=msg});
        }finally{if(op=="pilotBatch"||op=="pilotChat"||op=="pilotModelTest")Disarm();busy=false;if(closing)Close();}
    }
}
}
