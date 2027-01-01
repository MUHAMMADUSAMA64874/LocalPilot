// Embedded, offline desktop shell. No IPC listener, external web content or generic input endpoint.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using Path = System.IO.Path;
using Map = System.Collections.Generic.Dictionary<string,object>;

[assembly: AssemblyTitle("LocalPilot")]
[assembly: AssemblyProduct("LocalPilot")]
[assembly: AssemblyDescription("Local Windows routines, command previews and Urdu speech")]
[assembly: AssemblyVersion(LocalPilotStudio.Profile.Number+".0")]
[assembly: AssemblyFileVersion(LocalPilotStudio.Profile.Number+".0")]

namespace LocalPilotStudio {
internal sealed partial class Studio : Window {
    [DllImport("LocalPilotEngine.dll",CallingConvention=CallingConvention.Cdecl,ExactSpelling=true,CharSet=CharSet.Unicode)]
    static extern int lp_plan(string input,int length,[Out] StringBuilder output,int capacity);
    [DllImport("LocalPilotEngine.dll",CallingConvention=CallingConvention.Cdecl,ExactSpelling=true,CharSet=CharSet.Unicode)]
    static extern int lp_run(string input,int length,[Out] StringBuilder output,int capacity);
    [DllImport("LocalPilotEngine.dll",CallingConvention=CallingConvention.Cdecl,ExactSpelling=true)]
    static extern void lp_cancel();
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    delegate int Infer(IntPtr prompt,IntPtr grammar,IntPtr output,int capacity);
    [DllImport("LocalPilotEngine.dll",CallingConvention=CallingConvention.Cdecl,ExactSpelling=true)]
    static extern void lp_set_inference(Infer callback);
    Infer inference;
    CoreClient core;
    static string ReadUtf8(IntPtr p,int max){
        int n=0;
        while(n<max&&Marshal.ReadByte(p,n)!=0)n++;
        if(n==max)throw new InvalidOperationException("Model input too long.");
        var bytes=new byte[n];Marshal.Copy(p,bytes,0,n);
        return new UTF8Encoding(false,true).GetString(bytes);
    }
    int Classify(IntPtr prompt,IntPtr grammar,IntPtr output,int capacity){
        try{
            if(cancelled)return -1;
            var result=core.Query("classify",new Map{{"prompt",ReadUtf8(prompt,12001)},{"grammar",ReadUtf8(grammar,4097)}},()=>cancelled);
            var bytes=Encoding.UTF8.GetBytes(Field(result,"text"));
            if(cancelled||bytes.Length==0||bytes.Length>capacity)return -1;
            Marshal.Copy(bytes,0,output,bytes.Length);
            return bytes.Length;
        }catch(Exception){return -1;}
    }
    volatile int chatGeneration;
    void ModelEvent(string name,object info){
        if(name=="token"){
            if(narrating&&!cancelled)voice.StreamToken(info as string);
            info=new {generation=chatGeneration,text=info};
        }
        if(name=="document"){Dispatcher.InvokeAsync(()=>Event("documentProgress",info));return;}
        if(name=="step"){Dispatcher.InvokeAsync(()=>{if(!cancelled&&!closing)Event("taskStep",info);});return;}
        if(name!="token"&&name!="progress")return;
        Dispatcher.InvokeAsync(()=>{if(!cancelled&&!closing)Event(name=="token"?"coreToken":"modelProgress",info);});
    }
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h,int id,uint mod,uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h,int id);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int cmd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h,int name,ref int value,int size);
    // The Windows title bar follows the chosen theme.
    void TitleBar(string theme){int dark=theme=="dark"?1:0;try{DwmSetWindowAttribute(handle,20,ref dark,4);}catch(DllNotFoundException){}catch(EntryPointNotFoundException){}}

    static readonly string Root=AppDomain.CurrentDomain.BaseDirectory;
    static readonly string StudioTitle="LocalPilot "+Profile.BuildName(Root);
    readonly WebView2 view=new WebView2();
    readonly Recorder recorder=new Recorder();
    readonly Library library;
    readonly Voice voice;
    readonly DispatcherTimer pulse=new DispatcherTimer{Interval=TimeSpan.FromMilliseconds(260)};
    readonly string data;
    string pending,commandApp;
    bool busy, recording, exiting, closing, firstNavigation=true;
    volatile bool cancelled;
    IntPtr handle;
    const int F8=0x54f8, Escape=0x541b;
    static JavaScriptSerializer Json(){return new JavaScriptSerializer{MaxJsonLength=3000000,RecursionLimit=32};}
    static object Decode(string value){return Json().DeserializeObject(value);}
    static string Field(Map m,string key){object v;return m.TryGetValue(key,out v)?v as string??"":"";}
    static bool Flag(Map m,string key){object v;return m.TryGetValue(key,out v)&&v is bool&&(bool)v;}
    static string Resource(string name){
        using(var s=Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using(var r=new StreamReader(s,Encoding.UTF8,true))return r.ReadToEnd();
    }
    static string Page(){
        string js=Resource("app.js");
        return Resource("index.html").Replace("/*STYLE*/",Resource("style.css")+"\n"+Resource("pilot.css")+"\n"+Resource("workspace.css")+"\n"+Resource("files.css")+"\n"+Resource("models.css")+"\n"+Resource("display.css")).Replace("/*SCRIPT*/",js).Replace("/*VOICE*/",Resource("voice.js")+"\n"+Resource("routes.js")+"\n"+Resource("desktop.js")+"\n"+Resource("file-routes.js")+"\n"+Resource("files.js")+"\n"+Resource("models.js")+"\n"+Resource("dictionary.js")+"\n"+Resource("locale.js")+"\n"+Resource("phonetic.js")+"\n"+"window.voiceCommands="+Resource("commands.json")+";\n"+Resource("session.js")+"\n"+Resource("pilot.js"));
    }

    [STAThread] static int Main(string[] args){
        if(args.Length!=0)return 2;
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        bool created;
#if STUDIO_TEST
        string key=@"Local\LocalPilot_Studio_test";
#else
        string key=@"Local\LocalPilot_Studio_"+Profile.BuildName(Root);
#endif
        using(var instance=new Mutex(true,key,out created)){
            if(!created){
                using(var mine=Process.GetCurrentProcess()){
                    foreach(var other in Process.GetProcessesByName(mine.ProcessName))using(other){
                        try{
                            if(other.Id==mine.Id || other.SessionId!=mine.SessionId ||
                               !String.Equals(other.MainModule.FileName,mine.MainModule.FileName,StringComparison.OrdinalIgnoreCase))continue;
                            IntPtr h=other.MainWindowHandle;
                            if(IsIconic(h))ShowWindow(h,9);
                            SetForegroundWindow(h);
                        }catch(Exception){}
                    }
                }
                return 0;
            }
            try{
#if !STUDIO_TEST
                string trouble=Profile.Trouble();
                if(trouble!=null)throw new InvalidOperationException(trouble);
#endif
                var app=new Application {ShutdownMode=ShutdownMode.OnMainWindowClose};
                return app.Run(new Studio());
            }catch(Exception e){
                Fail(e);return 1;
            }
        }
    }
    static void Fail(Exception e){
#if STUDIO_TEST
        File.WriteAllText(Path.Combine(Root,"test-error.txt"),e.ToString());
#else
        string why=e is WebView2RuntimeNotFoundException?"Install the free Microsoft Edge WebView2 Runtime from microsoft.com, then open LocalPilot again.":e.Message;
        MessageBox.Show("LocalPilot could not open.\n\n"+why,"LocalPilot",MessageBoxButton.OK,MessageBoxImage.Warning);
#endif
    }
    Studio(){
        Title=StudioTitle;
#if STUDIO_TEST
        data=Path.Combine(Root,"test-data",Guid.NewGuid().ToString("N"));
#else
        data=Profile.UserData(Root);
#endif
        library=new Library(data);pcLibrary=new DesktopLibrary(data);
        voice=new Voice(Path.Combine(Root,"UrduVoice"),data);
        InitPilot();
        var work=SystemParameters.WorkArea;
        Width=Math.Min(1140,work.Width-36);Height=Math.Min(808,work.Height-32);
        MinWidth=Math.Min(752,Width);MinHeight=Math.Min(560,Height);
        WindowStartupLocation=WindowStartupLocation.CenterScreen;
#if ORGANIZER_FLOW || MODELS_FLOW || VOICE_FLOW || FOCUS_FLOW
        ShowInTaskbar=false;ShowActivated=false;Opacity=0;
        WindowStartupLocation=WindowStartupLocation.Manual;Left=-22000;Top=-22000;
#endif
        // The page is drawn a moment later. Start with its own colour, so a dark window does not flash white.
        var paper=(string)Profile.Appearance(data)["theme"]=="dark"?Color.FromRgb(18,24,40):Color.FromRgb(243,245,250);
        Background=new SolidColorBrush(paper);
        view.DefaultBackgroundColor=System.Drawing.Color.FromArgb(paper.R,paper.G,paper.B);
        Content=view;
        SourceInitialized+=delegate{handle=new WindowInteropHelper(this).Handle;HwndSource.FromHwnd(handle).AddHook(Hotkey);PilotKeys();TitleBar((string)Profile.Appearance(data)["theme"]);};
        Loaded+=Init;
        pulse.Tick+=Tick;
        Closing+=delegate(object s,System.ComponentModel.CancelEventArgs e){
            if(busy){
                e.Cancel=true;closing=true;CancelWork();return;
            }
            exiting=true;
            takePlayback.Dispose();DisposePilot();voice.Dispose();desktop.Dispose();
            Disarm();
            if(recording&&!across)try{recorder.Cancel();}catch(Exception){}
            pending=null;
            try{lp_cancel();}catch(Exception){}
            view.Dispose();
        };
    }
    async void Init(object sender,RoutedEventArgs args){
        try{
            var options=new CoreWebView2EnvironmentOptions("--disable-gpu --disable-background-networking --disable-features=AutofillServerCommunication");
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(data,"view"),options);
            if(exiting)return;
            await view.EnsureCoreWebView2Async(env);
            var w=view.CoreWebView2;
            w.Settings.AreDevToolsEnabled=false;
            w.Settings.AreDefaultContextMenusEnabled=false;
            w.Settings.AreBrowserAcceleratorKeysEnabled=false;
            w.Settings.IsGeneralAutofillEnabled=false;
            w.Settings.IsPasswordAutosaveEnabled=false;
            w.Settings.AreHostObjectsAllowed=false;
            w.Settings.IsStatusBarEnabled=false;
            w.Settings.IsZoomControlEnabled=false;
            w.Settings.IsWebMessageEnabled=true;
            w.NewWindowRequested+=(s,e)=>e.Handled=true;
            w.DownloadStarting+=(s,e)=>e.Cancel=true;
            w.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
            w.NavigationStarting+=(s,e)=>{
                if(!firstNavigation||(e.Uri!="about:blank"&&!e.Uri.StartsWith("data:text/html",StringComparison.OrdinalIgnoreCase))){e.Cancel=true;return;}
                firstNavigation=false;
            };
            w.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
            w.WebResourceRequested+=(s,e)=>{
                if(e.Request.Uri=="https://localpilot.invalid/Noto.ttf"){e.Response=env.CreateWebResourceResponse(Assembly.GetExecutingAssembly().GetManifestResourceStream("Noto.ttf"),200,"OK","Content-Type: font/ttf\r\nAccess-Control-Allow-Origin: *");return;}
                if(e.Request.Uri!="about:blank"&&!e.Request.Uri.StartsWith("data:"))
                    e.Response=env.CreateWebResourceResponse(null,403,"Blocked","");
            };
            w.WebMessageReceived+=Message;
            w.ProcessFailed+=(s,e)=>{takePlayback.Stop();if(sampling!=0)CancelMic();if(e.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited){CancelWork();Close();}};
#if STUDIO_TEST
            w.NavigationCompleted+=Test;
#endif
            w.NavigateToString(Page());
#if !STUDIO_TEST || MODELS_FLOW
            StartLocalModel();
#endif
        }catch(Exception e){if(!exiting){Fail(e);Close();}}
    }
    void StartLocalModel(){var pref=Profile.Read(data);if(pref==null||Field(pref,"runtime")=="builtin")Task.Run(new Action(core.Prime));}
    void Post(object dataOut){
        if(!exiting&&view.CoreWebView2!=null)view.CoreWebView2.PostWebMessageAsJson(Json().Serialize(dataOut));
    }
    void Event(string type,object info){Post(new { @event=type,info=info });}
    void CancelWork(){
        takePlayback.Stop();
        cancelled=true;
        voice.Stop();
        core.Cancel();chat.Cancel();CancelMic();speech.Cancel();
        try{lp_cancel();}catch(Exception){}
    }
    void ToFront(){
        if(WindowState==WindowState.Minimized)WindowState=WindowState.Normal;
        Show();Activate();SetForegroundWindow(handle);
    }
    IntPtr Hotkey(IntPtr hwnd,int msg,IntPtr key,IntPtr lp,ref bool handled){
        if(msg==0x312 && key.ToInt32()==TalkKey){
            handled=true;
#if FOCUS_FLOW
            if(!BeginProbe())return IntPtr.Zero;
#endif
            if(!recording&&(!busy||replyActive)&&!closing&&sampling==0){Dispatcher.InvokeAsync(()=>Event("talkKey",null));}
            return IntPtr.Zero;
        }
        if(msg==0x312 && key.ToInt32()==Escape && micArmed){
            handled=true;CancelWork();Event("micAborted",null);return IntPtr.Zero;
        }
        if(msg==0x312&&(key.ToInt32()==Escape||key.ToInt32()==F8)){
            handled=true;
            if(recording&&!busy)RequestEnd(key.ToInt32()==Escape);
            else if(key.ToInt32()==Escape)CancelWork();
        }
        return IntPtr.Zero;
    }
    void QueueDiscard(){Dispatcher.BeginInvoke(new Action(()=>RequestEnd(true)));}
    void RequestEnd(bool discard){
        if(!recording||busy)return;
        ToFront();Event(discard?"discard":"finish",null);
    }
    void Arm(bool record){
        if(!micArmed&&!RegisterHotKey(handle,Escape,0x4000,27))
            throw new InvalidOperationException("Esc is in use. Close the conflicting tool and try again.");
        escapeForTask=true;
        if(record&&!RegisterHotKey(handle,F8,0x4000,119)){
            Disarm();throw new InvalidOperationException("F8 is in use. Release the shortcut before recording.");
        }
    }
    void Disarm(){
        pulse.Stop();
        UnregisterHotKey(handle,F8);escapeForTask=false;if(!micArmed)UnregisterHotKey(handle,Escape);
        RecordingView(false);
    }
    void Tick(object sender,EventArgs e){
        if(!recording||busy)return;
        Map s=(Map)Decode(across?Json().Serialize(desktop.Status()):recorder.Status());
        Event("status",s);
        if(!Flag(s,"active"))RequestEnd(false);
    }

    object Engine(string input,bool run){
        var buffer=new StringBuilder(4096);
        int result=run?lp_run(input,input.Length,buffer,4096):lp_plan(input,input.Length,buffer,4096);
        if(result<=0)throw new InvalidOperationException(buffer.ToString());
        return Decode(buffer.ToString());
    }
    void Log(string name,string app,bool ok,int n){
        try{library.Log(name,app,ok,n);}
        catch(Exception){Dispatcher.InvokeAsync(()=>Event("notice","The result could not be added to history. Do not retry automatically."));}
    }
    object Dispatch(string op,Map m){
        string id=Field(m,"id"),name=Field(m,"name");
        if(op=="start"){across=Flag(m,"desktop");pending=null;captured=null;}
        if(id.StartsWith("pc-",StringComparison.Ordinal)||op=="pcSave"||
           (across&&(op=="start"||op=="pcPause"||op=="finish"||op=="discard")))
            return DesktopRequest(op,m,id,name);
        switch(op){
            case "state":return Combined();
            case "star":library.Star(id);return null;
            case "windows":return Decode(recorder.Windows());
            case "details":return Decode(library.Read(id));
            case "renamed":library.Rename(id,name);return null;
            case "delete":library.Remove(id);return null;
            case "cleared":library.ClearHistory();return null;
            case "start":pending=null;recorder.Start(id,Flag(m,"text"));return null;
            case "finish":{
                pending=recorder.Finish();Map status=(Map)Decode(recorder.Status());
                return new {routine=Decode(pending),skipped=status["skipped"],warning=Field(status,"error")};
            }
            case "discard":pending=null;captured=null;if(recording)recorder.Cancel();return null;
            case "save":{
                if(pending==null)throw new InvalidOperationException("No pending recording.");
                var saved=library.Save(name,pending);pending=null;return saved;
            }
            case "play":{
                string raw=library.Read(id),label=library.Name(id);
                var r=Json().Deserialize<Recorder.Routine>(raw);
                int step=0;bool ok=false;
                try{
                    bool acquired;
                    using(var mutex=new Mutex(false,@"Local\LocalPilot_Notepad_Phase1",out acquired)){
                        if(!acquired)throw new InvalidOperationException("Another desktop task is running.");
                        if(r.app=="LocalPilot.WorkLog")throw new InvalidOperationException("This retired sample cannot be run.");
                        recorder.Play(raw,()=>cancelled,index=>{
                            step=index+1;
                            Dispatcher.InvokeAsync(()=>{

                                Event("step",index);
                            });
                        });
                    }
                    ok=true;return null;
                }finally{Log(label,r.app,ok,step);}
            }
            case "plan":{
                commandApp=null;
                if(cancelled)throw new OperationCanceledException("Preview cancelled.");
                var p=(Map)Engine(Field(m,"value"),false);
                commandApp=Field(p,"kind")=="note"?"Notepad":Flag(p,"note")?"Calculator to Notepad":"Calculator";
                return p;
            }
            case "run":{
                if(commandApp==null)throw new InvalidOperationException("Analyze a command first.");
                bool ok=false;
                try{var result=Engine(Field(m,"ticket"),true);ok=true;return result;}
                finally{Log("Desktop command",commandApp,ok,1);commandApp=null;}
            }
            default:throw new InvalidOperationException("Unknown desktop request.");
        }
    }
    void SpeakStatus(string operation,bool ok){
        // A missing or unavailable speaker can never change an action's result.
        try{voice.Status(operation,ok);}catch(Exception){}
    }
    async void Message(object sender,CoreWebView2WebMessageReceivedEventArgs e){
        if(exiting||e.Source!="about:blank")return;
        Map m;
        try{
            string text=e.WebMessageAsJson;
            if(text.Length>400000)return;
            m=Json().Deserialize<Map>(text);
        }catch(Exception){return;}
        if(m==null||!m.ContainsKey("seq")||!(m["seq"] is int))return;
        int seq=(int)m["seq"];string op=Field(m,"op");
#if FOCUS_FLOW
        if(!(op=="state"||op=="voiceState"||op=="voiceStop"||op=="pilotInfo"||op=="pilotClear"||op=="cancel"||
             op=="pilotMic"||op=="pilotFinish"||op=="barPlan"||op=="micStop")){
            Post(new {seq,ok=false,error="Outside the synthetic focus test."});return;
        }
#elif MODELS_FLOW
        bool own=(Field(m,"runtime")==""||Field(m,"runtime")=="builtin")&&Field(m,"url")=="";
        if(!own || !(op=="state"||op=="voiceState"||op=="voiceStop"||op=="pilotInfo"||op=="pilotClear"||op=="cancel"||
           op=="pilotModels"||op=="pilotModelTest"||op=="pilotModelUnload"||(op=="pilotChat"&&Field(m,"provider")=="local"))){
            Post(new {seq,ok=false,error="Outside offline model test."});return;
        }
#elif ORGANIZER_FLOW
        if(op!="state" && op!="voiceDemo" && op!="voiceState" && op!="voiceStop" && op!="cancel" && op!="pilotInfo" &&
            !(op=="pilotChat"&&Field(m,"provider")=="local") && op!="pilotClear" && op!="pilotFilePlan" && op!="pilotFileSample" && op!="pilotFileApply"){
            Post(new {seq,ok=false,error="Non-test action blocked: "+op});return;
        }
#endif
        if(op=="voiceStop"){voice.Stop();Post(new {seq,ok=true});return;}
        if(op=="voiceState"){Post(new {seq,ok=true,result=new {ready=voice.Ready,enabled=voice.Enabled}});return;}
        if(op=="chatStop"){
            if(replyActive){cancelled=true;core.Cancel();chat.Cancel();voice.Stop();}
            Post(new {seq,ok=true});return;
        }
        if(op=="cancel"){CancelWork();Post(new {seq,ok=true});return;}
        if(IsVoice(op)){await VoiceMessage(seq,op,m);return;}
        if(takePlayback.Pending&&op!="state"&&op!="pilotInfo")takePlayback.Stop();
        if(busy||(micArmed&&(!turns.Continuous||op=="start"||op=="play"))|| (recording&&op!="finish"&&op!="discard"&&op!="pcPause")){
            Post(new {seq,ok=false,error="A task is in progress."});return;
        }
        if(op.StartsWith("pilot",StringComparison.Ordinal)){await PilotMessage(seq,op,m);return;}
        if(op=="voiceDemo"||op=="voiceSet"){
            try {
                if(op=="voiceDemo"){
                    var duration=await voice.Preview(Field(m,"text"));
                    Post(new {seq,ok=true,result=new {duration}});
                }else{
                    voice.SetEnabled(Flag(m,"enabled"));
                    Post(new {seq,ok=true,result=new {ready=voice.Ready,enabled=voice.Enabled}});
                }
            }catch(Exception ex){
                Post(new {seq,ok=false,error=ex is InvalidOperationException?ex.Message:"The voice setting could not be saved."});
            }
            return;
        }
        if(op=="plan"||op=="run"||op=="play"||op=="start"||op=="discard"||op=="finish")voice.Stop();
        busy=true;cancelled=false;
        bool starting=op=="start",playing=op=="play",finishing=op=="finish"||op=="discard";
        try{
            if(starting||playing||op=="run"){
                if(!IsActive)throw new InvalidOperationException("Return to LocalPilot before starting.");
                if(op!="run")Arm(starting);
                if(playing && mini)Float(false);
            }
            var result=await Task.Run(()=>Dispatch(op,m));
            if(op=="plan" && cancelled){
                commandApp=null;lp_cancel();
                throw new OperationCanceledException("Preview cancelled.");
            }
            if(starting){
                recording=true;RecordingView(true);pulse.Start();
                if(cancelled)QueueDiscard();
            }
            Post(new {seq,ok=true,result});
            if(!cancelled && !closing)SpeakStatus(op=="pcSave"?"save":op,true);
        }catch(Exception ex){
            if(op=="plan")commandApp=null;
            if(starting){try{if(across)desktop.Stop(true);else recorder.Cancel();}catch(Exception){}recording=false;Disarm();}
            Post(new {seq,ok=false,error=ex.Message});
            if(!cancelled && !closing)SpeakStatus(op,false);
        }finally{
            if(finishing||playing){recording=false;Disarm();if(finishing){ToFront();across=false;}if(playing)Event("unfloat",null);}
            busy=false;
            if(closing)Close();
        }
    }
}
}
