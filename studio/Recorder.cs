// LocalPilot Studio – explicit, single-window semantic recorder. C# 5, .NET Framework 4.8.
// No keyboard/mouse hooks, screenshots or coordinates on disk. Keep routine JSON in the
// host's protected local store. Only the picker returns ephemeral window titles.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

namespace LocalPilotStudio {
public sealed class Recorder {
    const int MaxSteps=80, MaxText=500;
    const int ESC=27, LEFT=1;
    [StructLayout(LayoutKind.Sequential)] struct Point { public int x,y; }
    delegate bool EnumProc(IntPtr handle, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc fn,IntPtr data);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h,int cmd);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
#if RECORDER_TEST
    // The fixture can model a foreground change without focusing another user's window.
    internal static Func<IntPtr> TestFocus;
#endif
    static IntPtr Foreground() {
#if RECORDER_TEST
        if(TestFocus!=null)return TestFocus();
#endif
        return GetForegroundWindow();
    }
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,uint flag);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder b,int n);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder b,int n);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h,int key,out int val,int len);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint rights,bool inherit,int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h,int flags,StringBuilder path,ref int len);
    static readonly int Self=Process.GetCurrentProcess().Id;
    static readonly Regex BlockProcess=new Regex(@"(?:^|[._ -])(?:cmd|conhost|powershell.*|pwsh|terminal|windowsterminal|explorer|systemsettings|regedit|mshta|mmc|mstsc|taskmgr|credential.*|consent|logonui|winlogon|securityhealth.*|windowsdefender|wscript|cscript|rundll32|applicationframehost|chrome|msedge.*|firefox|opera|brave|vivaldi|iexplore|browser|safari|arc|thorium|proton.*|outlook|olk|thunderbird|teams|slack|whatsapp|telegram|discord|signal|wechat|zoom|putty|anydesk|teamviewer|keepass.*|bitwarden|1password|dashlane|lastpass|password.*|vpn|code|devenv|notepad|winword|excel|powerpnt|control|cmdhost|taskhostw|shell.*|searchhost|startmenu.*|windowssecurity|localpilot)(?:$|[._ -])",RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex Sensitive=new Regex(@"password|passcode|passwd|secret|credential|sign\s*(in|out|up)|log\s*(in|out|on)|two.factor|bank|payment|purchase|checkout|transaction|billing|transfer|\border\b|recipient|beneficiary|wire\s*fund|encrypt|wallet|cvv|debit|credit|security|account|authenticat|api.?key|access.?key|bearer|token|private.?key|recovery|identity|captcha|card.?number|signature|policy|agreement|consent|one.time|user.?name|address|e.?mail|phone|social.security|passport|national.?id|delete|erase|uninstall|remove|overwrite|replace|send|submit|save|publish|upload|download|install|execute|command|shell|terminal|\bscript|registry|administrator|admin.?rights|permission|system.?setting|remote|connect|shutdown|restart|format.?disk|disable|enable|confirm|approve|authorize|export|print|invite|subscribe|agree|accept|\b(?:pay|pin|otp|mfa|2fa|ssn|buy|run|sms|code|apply|ok|yes)\b",RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex SafeClick=new Regex(@"^(?:Preview|Calculate|Filter|Show preview|Show details|Expand|Collapse|Refresh|Recalculate|Sort|Sort ascending|Sort descending|Find|Find next|Find previous|Next page|Previous page|View|Zoom in|Zoom out|Add row|Add line|Add item|New row|Insert row|Totals|Sum)$",RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex PrivateValue=new Regex(@"(?:\d[ \-]?){9,}|[^\s@]+@[^\s@]+|://|[a-zA-Z]:\\|-----BEGIN |(?:[A-Za-z0-9+/=_-]){32,}",RegexOptions.CultureInvariant);
    static JavaScriptSerializer Json(){return new JavaScriptSerializer {MaxJsonLength=200000,RecursionLimit=10};}
    static void Need(bool condition,string why){if(!condition)throw new InvalidOperationException(why);}
    static bool Key(int code){return GetAsyncKeyState(code)<0;}
    static int Pid(IntPtr h){int id; GetWindowThreadProcessId(h,out id); return id;}
    static string Title(IntPtr h){var buf=new StringBuilder(256);GetWindowText(h,buf,buf.Capacity);return buf.ToString().Trim();}
    static string Class(IntPtr h){var buf=new StringBuilder(256);GetClassName(h,buf,buf.Capacity);return buf.ToString();}
    static string Hash(string value){using(var h=SHA256.Create()) return BitConverter.ToString(h.ComputeHash(Encoding.UTF8.GetBytes(value))).Replace("-","");}
    static string PathFor(int id) {
        IntPtr h=OpenProcess(0x1000,false,id);
        if(h==IntPtr.Zero)return "";
        try {int len=4096;var buffer=new StringBuilder(len);return QueryFullProcessImageName(h,0,buffer,ref len)?buffer.ToString():"";}
        finally {CloseHandle(h);}
    }
    sealed class Target {
        public IntPtr h;
        public int pid;
        public string app,identity;
        public bool sample;
    }
    public sealed class Step {
        public string kind {get;set;}
        public string label {get;set;}
        public string value {get;set;}
        public string key {get;set;}
    }
    public sealed class Routine {
        public int version {get;set;}
        public string app {get;set;}
        public string target {get;set;}
        public List<Step> steps {get;set;}
    }

    static bool WorkLog(string path) {
#if RECORDER_TEST
        if(String.Equals(Path.GetFileNameWithoutExtension(path),"RecorderTestFixture",StringComparison.OrdinalIgnoreCase))return true;
#endif
        return String.Equals(path,Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"LocalPilot.WorkLog.exe"),StringComparison.OrdinalIgnoreCase);
    }
    static bool Basic(IntPtr h) {
        if(h==IntPtr.Zero || !IsWindowVisible(h) || !IsWindowEnabled(h) || GetAncestor(h,2)!=h)return false;
        int cloaked;
        return DwmGetWindowAttribute(h,14,out cloaked,4)==0 && cloaked==0;
    }
    static Target Identify(IntPtr h) {
        int pid=Pid(h);
        if(pid<=0 || pid==Self || !Basic(h))return null;
        string path=PathFor(pid);
        if(String.IsNullOrEmpty(path) || path.StartsWith(@"\\",StringComparison.Ordinal))return null;
        string app=Path.GetFileNameWithoutExtension(path);
        bool sample=WorkLog(path);
        string cls=Class(h);
        // Only native local forms. Never select shell dialogs, browser surfaces or editors.
        if(!sample && (BlockProcess.IsMatch(app) || Sensitive.IsMatch(app) ||
            !(cls.StartsWith("WindowsForms10.Window.",StringComparison.Ordinal) ||
              cls.StartsWith("HwndWrapper[",StringComparison.Ordinal) ||
              cls.StartsWith("TForm",StringComparison.Ordinal) || cls.StartsWith("Tfrm",StringComparison.Ordinal))))return null;
        string title=Title(h);
        if(String.IsNullOrWhiteSpace(title) || Sensitive.IsMatch(title))return null;
        // WPF and WinForms append per-session IDs to their root class names.
        string family=cls.StartsWith("HwndWrapper[")?"WPF":cls.StartsWith("WindowsForms10.")?"WinForms":cls;
        return new Target {h=h,pid=pid,app=app,identity=Hash(path.ToUpperInvariant()+"\0"+family),sample=sample};
    }
    static List<Target> Candidates() {
        var list=new List<Target>();
        bool ok=EnumWindows(delegate(IntPtr h,IntPtr unused){
            try {Target t=Identify(h); if(t!=null) list.Add(t);}catch(Exception){}
            return true;
        },IntPtr.Zero);
        Need(ok,"Could not read available app windows.");
        return list;
    }
    static bool Live(Target t) {
        Target now=Identify(t.h);
        return now!=null && now.pid==t.pid && now.identity==t.identity;
    }
    static void Activate(Target t) {
        Need(Live(t),"Selected window changed. Choose it again.");
        if(IsIconic(t.h))ShowWindowAsync(t.h,9);
        if(Foreground()!=t.h) SetForegroundWindow(t.h);
        for(int i=0;i<24 && Foreground()!=t.h;i++) {
            // UIA can transfer focus from the approving host. Never take it back from a different app.
            if(i==8 && Pid(Foreground())==Self && Live(t)) {
                try {AutomationElement.FromHandle(t.h).SetFocus();}catch(Exception){}
            }
            Thread.Sleep(30);
        }
        Need(Foreground()==t.h && Live(t) && !IsIconic(t.h),"Cannot focus the selected app. Open its window and try again.");
    }

    readonly object gate=new object();
    Dictionary<string,Target> available=new Dictionary<string,Target>();
    Target selected;
    volatile bool active,stopping,cancelled,playing,paused;
    volatile string error="";
    volatile int skipped,count;
    bool includeText;
    Thread worker;
    readonly List<Step> steps=new List<Step>();
    Step pending;
    AutomationElement pendingEdit;
    Step pressed;
    AutomationElement pressedElement;

    public string Windows() {
        lock(gate) {
            Need(!active && !playing,"Finish the current session first.");
            available.Clear(); var list=new List<object>();
            foreach(var t in Candidates()) {
                string id=Guid.NewGuid().ToString("N");
                available[id]=t;list.Add(new {id=id,app=t.app,title=Title(t.h)});
            }
            return Json().Serialize(list);
        }
    }
    public string Status() {
        var t=selected;
        return Json().Serialize(new {active=active,count=count,app=t==null?"":t.app,error=error,skipped=skipped,paused=paused});
    }
    public void Start(string id,bool text) {
        lock(gate) {
            Need(!playing && !active && (worker==null || !worker.IsAlive),"Recording already in progress.");
            Target t;
            Need(available.TryGetValue(id??"",out t),"Pick an available window first.");
            Activate(t);
            selected=t; includeText=text; stopping=cancelled=paused=false;
            error=""; count=skipped=0; steps.Clear(); pending=pressed=null; pendingEdit=pressedElement=null;
            active=true;
            worker=new Thread(Observe){IsBackground=true,Name="LocalPilot selected app recorder"};
            worker.SetApartmentState(ApartmentState.MTA); worker.Start();
        }
    }
    static string Kind(ControlType kind) {
        if(kind==ControlType.Button)return "click";
        if(kind==ControlType.CheckBox)return "check";
        if(kind==ControlType.RadioButton)return "select";
        if(kind==ControlType.Edit)return "text";
        return "";
    }
    static bool Allowed(Target t,string kind,string label) {
        if(String.IsNullOrWhiteSpace(label)||label.Length>72||label.Trim()!=label || Sensitive.IsMatch(label))return false;
        foreach(char c in label)if(Char.IsControl(c))return false;
        if(t.sample) {
            if(kind=="click")return label=="Preview" || label=="New entry";
            if(kind=="text")return label=="Task" || label=="Project" || label=="Notes";
            if(kind=="check")return label=="Completed";
#if RECORDER_TEST
            if(kind=="select")return label=="Standard";
#endif
            return false;
        }
        if(kind=="click")return SafeClick.IsMatch(label);
        if(kind=="text")return Regex.IsMatch(label,@"^(?:Task|Project|Notes?|Description|Comment|Category|Quantity|Item|Title|Label|Reference|Product|Units?|Details|Name|City|Color|Size|Search|Filter|Date|Hours?|Count|Amount|Price|Tags?|Subject|Department|Company|Location|Summary|Time|Status|Remarks|Title|Field \d+)\s*:?$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        return (kind=="check"||kind=="select") && Regex.IsMatch(label,@"^(?:Completed|Standard|Detailed|Include totals|Show details|Summary|Sort ascending|Sort descending|Daily|Weekly|Monthly|Draft|Compact|Show totals|Show preview|In progress|Open items|All items|Horizontal|Vertical|Landscape|Portrait|Yes please|Priority|Low|Normal|High)$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
    }
    static bool OrdinaryText(string value) {
        if(String.IsNullOrWhiteSpace(value) || value.Length>MaxText || PrivateValue.IsMatch(value) ||
           Sensitive.IsMatch(value) || Regex.IsMatch(value,@"^\s*[=+@]"))return false;
        foreach(char c in value)if((Char.IsControl(c) && c!='\r' && c!='\n') || (c>=0x202a&&c<=0x202e) || (c>=0x2066&&c<=0x2069))return false;
        return true;
    }
    static Step Describe(Target t,AutomationElement el) {
        if(el==null)return null;
        var p=el.Current;
        if(p.ProcessId!=t.pid || !p.IsEnabled || p.IsOffscreen || p.IsPassword)return null;
        string kind=Kind(p.ControlType);
        if(kind.Length==0)return null;
        string name=(p.Name??"").Trim().TrimEnd(':').TrimEnd();
        string id=p.AutomationId??"";
        if(Sensitive.IsMatch(id) || Sensitive.IsMatch(p.ClassName??"") || !Allowed(t,kind,name))return null;
        // WinForms may place the instance's numeric HWND in AutomationId. Require a unique
        // accessible label and role instead of storing volatile handles or a screen position.
        if(Regex.IsMatch(id,@"^[0-9]+$"))id="";
        return new Step {kind=kind,label=name,key=Hash(kind+"\0"+name+"\0"+id),value=""};
    }
    static T Pattern<T>(AutomationElement el,AutomationPattern pattern) where T:class {
        object item;
        Need(el.TryGetCurrentPattern(pattern,out item) && item is T,"This control cannot be automated safely.");
        return (T)item;
    }
    static ValuePattern Editable(AutomationElement el) {
        Need(!el.Current.IsPassword,"Protected field refused.");
        ValuePattern value=Pattern<ValuePattern>(el,ValuePattern.Pattern);
        Need(!value.Current.IsReadOnly,"Read-only field refused.");
        return value;
    }
    static ToggleState Toggle(AutomationElement el) {
        var state=Pattern<TogglePattern>(el,TogglePattern.Pattern).Current.ToggleState;
        Need(state!=ToggleState.Indeterminate,"Tri-state controls are not supported.");return state;
    }
    static bool Radio(AutomationElement el){return Pattern<SelectionItemPattern>(el,SelectionItemPattern.Pattern).Current.IsSelected;}
    static bool Same(Step a,Step b){return a!=null && b!=null && a.key==b.key && a.label==b.label && a.kind==b.kind;}
    static bool Inside(Target t,Point p) {return Foreground()==t.h && GetAncestor(WindowFromPoint(p),2)==t.h;}
    static AutomationElement Hit(Target t, Point p) {
        if(!Inside(t,p))return null;
        var el=AutomationElement.FromPoint(new System.Windows.Point(p.x,p.y));
        if(el==null || el.Current.ProcessId!=t.pid)return null;
        if(el.Current.ControlType==ControlType.Text || el.Current.ControlType==ControlType.Image)
            el=TreeWalker.ControlViewWalker.GetParent(el);
        if(el==null || el.Current.ProcessId!=t.pid || !el.Current.BoundingRectangle.Contains(p.x,p.y))return null;
        return el;
    }
    void Add(Step s) {
        if(steps.Count>=MaxSteps){error="Step limit reached. Review before saving.";stopping=true;skipped++;return;}
        steps.Add(s);count=steps.Count;
    }
    void FinishField() {
        Step s=pending;var el=pendingEdit; pending=null;pendingEdit=null;
        if(s==null)return;
        try {
            if(!includeText || !Live(selected) || !Same(s,Describe(selected,el))){skipped++;return;}
            string value=Editable(el).Current.Value;
            if(value.Length==0)return;
            if(!OrdinaryText(value)){skipped++;return;}
            s.value=value;Add(s);
        } catch(Exception){skipped++;}
    }
    void Begin(Point p) {
        pressed=null;pressedElement=null;
        try {
            if(!Live(selected)||!Inside(selected,p))return;
            var el=Hit(selected,p);
            var s=Describe(selected,el);
            if(pending!=null && Same(pending,s) && Automation.Compare(pendingEdit,el))return;
            FinishField();
            if(s==null){skipped++;return;}
            if(s.kind=="text") {
                if(!includeText || Editable(el).Current.Value.Length!=0){skipped++;return;}
            } else if(s.kind=="click")Pattern<InvokePattern>(el,InvokePattern.Pattern);
            else if(s.kind=="check")Toggle(el);
            else Radio(el);
            pressed=s; pressedElement=el;
        }catch(Exception){skipped++;}
    }
    void End(Point p) {
        var s=pressed;var el=pressedElement; pressed=null; pressedElement=null;
        if(s==null)return;
        try {
            if(!Live(selected) || !Inside(selected,p) || !Same(s,Describe(selected,el)) ||
               !el.Current.BoundingRectangle.Contains(p.x,p.y)){skipped++;return;}
            if(s.kind=="text"){pending=s;pendingEdit=el;return;}
            if(s.kind=="check")s.value=Toggle(el)==ToggleState.On?"true":"false";
            if(s.kind=="select" && !Radio(el)){skipped++;return;}
            Add(s);
        } catch(Exception){skipped++;}
    }
#if RECORDER_TEST
    internal void TestBegin(int x,int y){Begin(new Point{x=x,y=y});}
    internal void TestEnd(int x,int y){End(new Point{x=x,y=y});}
#endif
#if STUDIO_FLOW
    // Only the isolated test build substitutes a synthetic pointer. Focus, window hit tests,
    // timing, UI Automation, encryption and replay remain native.
    internal volatile bool FlowDown;
    internal volatile int FlowEdges;
    internal string FlowLabel;
    internal int FlowX, FlowY;
    bool TestPosition(out Point p){p=new Point{x=FlowX,y=FlowY};return true;}
#endif
    void Observe() {
        var timer=Stopwatch.StartNew();
#if !RECORDER_TEST
        bool held=false;bool waitRelease=Key(LEFT);
#endif
        try {
            while(!stopping && !cancelled) {
                if(Key(ESC)){cancelled=true;error="Recording cancelled with Esc.";break;}
                if(timer.Elapsed.TotalMinutes>=15){error="Recording stopped at 15 minutes.";break;}
                if(!IsWindowVisible(selected.h) || Pid(selected.h)!=selected.pid) {
                    error="Selected window closed. Recording stopped.";break;
                }
                bool wasPaused=paused;
                var fg=Foreground();
                paused=fg!=selected.h;
                if(paused) {
                    pressed=null;pressedElement=null;
#if !RECORDER_TEST
                    held=false;waitRelease=true;
#endif
                    if(!wasPaused && pending!=null) {
                        if(Pid(fg)==Self)FinishField();
                        else {pending=null;pendingEdit=null;skipped++;}
                    }
                } else {
#if !RECORDER_TEST
#if STUDIO_FLOW
                    bool down=FlowDown;
#else
                    bool down=Key(LEFT);
#endif
                    if(waitRelease){waitRelease=down;}
                    else if(down!=held) {
                        held=down;
                        Point p;
#if STUDIO_FLOW
                        if(TestPosition(out p)){
                            if(down) {
                                Begin(p);FlowLabel=pressed==null?"(no selected control)":pressed.label;
                            }else End(p);
                            FlowEdges++;
                        }
#else
                        if(GetCursorPos(out p)){if(down) Begin(p); else End(p);}
#endif
                        else {pressed=null;pressedElement=null;skipped++;}
                    }
#endif
                }
                Thread.Sleep(10);
            }
            if(!cancelled)FinishField();
        } catch(Exception){error="Window unavailable. Recording stopped.";}
        finally {
            if(cancelled){steps.Clear(); count=0;}
            pending=pressed=null;pendingEdit=pressedElement=null;
            active=paused=false;
        }
    }
    void StopRecording(bool discard) {
        if(discard)cancelled=true;
        stopping=true;
        if(worker!=null)Need(worker.Join(3500),"Control is unavailable. Wait for the app to respond.");
        worker=null;
        if(discard){steps.Clear();count=0;}
    }
    public string Finish() {
        lock(gate) {
            Need(!playing && worker!=null,"No recording in progress.");
            StopRecording(false);
            Need(!cancelled && steps.Count>0,"No supported steps recorded. Try clicking a labeled field or Preview.");
            var result=new Routine {version=1, app=selected.app,target=selected.identity,steps=steps};
            string encoded=Json().Serialize(result); steps.Clear();
            return encoded;
        }
    }
    public void Cancel() {
        cancelled=true;
        lock(gate){if(worker!=null)StopRecording(true);}
    }

    static AutomationElement Resolve(Target t,Step step) {
        var root=AutomationElement.FromHandle(t.h);
        var role=step.kind=="text"?ControlType.Edit:step.kind=="check"?ControlType.CheckBox:
                 step.kind=="select"?ControlType.RadioButton:ControlType.Button;
        // Use provider-side conditions. Never ask the entire app for field values.
        var query=new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty,role),
                                   new PropertyCondition(AutomationElement.ProcessIdProperty,t.pid),
                                   new PropertyCondition(AutomationElement.IsPasswordProperty,false));
        var list=root.FindAll(TreeScope.Descendants,query);
        Need(list.Count>0 && list.Count<=256,"Control missing or window too complex.");
        AutomationElement match=null;
        foreach(AutomationElement el in list) {
            Step candidate=Describe(t,el);
            if(!Same(step,candidate))continue;
            Need(match==null,"Ambiguous control. No action taken.");match=el;
        }
        Need(match!=null,"Control unavailable: "+step.label);
        return match;
    }
    static void CheckReset(Target t,List<Step> steps) {
        Need(t.sample,"Reset is restricted to the practice form.");
        var controls=AutomationElement.FromHandle(t.h).FindAll(TreeScope.Descendants,
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Edit));
        int found=0;
        foreach(AutomationElement e in controls) {
            Step field=Describe(t,e); if(field==null)continue;
            var current=Editable(e).Current.Value;
            Need(current.Length==0 || steps.Exists(delegate(Step s){return Same(field,s) && s.value==current;}),
                 "New entry would clear different text. Save or clear it yourself first.");
            found++;
        }
        Need(found==3,"The practice form changed. Reset blocked.");
    }
    void ProgressGuard(Target t,Func<bool> stop,Stopwatch watch) {
        if(cancelled||Key(ESC)||(stop!=null&&stop()))throw new OperationCanceledException("Replay stopped.");
        Need(watch.Elapsed.TotalSeconds<120,"Replay expired. No action retried.");
        Need(Foreground()==t.h && Live(t) && !IsIconic(t.h),"Target window changed or lost focus. Replay stopped.");
    }
    static void VerifyRoutine(Target t,Routine routine) {
        foreach(Step s in routine.steps) {
            Need(s!=null && Allowed(t,s.kind,s.label) && s.key!=null && Regex.IsMatch(s.key,@"\A[A-F0-9]{64}\z"),
                 "Unsupported action. Record this routine again.");
            Need(s.kind=="text"? OrdinaryText(s.value):s.kind=="check"?s.value=="true"||s.value=="false":s.value=="",
                 "Unsupported control value.");
        }
    }
    void Replay(Routine routine,Func<bool> stop,Action<int> stepStarted) {
        var matches=Candidates().FindAll(delegate(Target item){return item.app==routine.app && item.identity==routine.target;});
        Need(matches.Count==1,"Open exactly one matching app window before running this routine.");
        var t=matches[0];
        VerifyRoutine(t,routine);
        if(cancelled || Key(ESC) || (stop!=null&&stop()))throw new OperationCanceledException();
        Activate(t);
        var watch=Stopwatch.StartNew();
        int interrupted=0;
        Func<bool> requested=stop;
        stop=delegate{return Volatile.Read(ref interrupted)!=0 || (requested!=null&&requested());};
        // Latch even brief Esc presses or focus changes between slow UIA calls.
        using(var latch=new System.Threading.Timer(delegate(object unused){
            if(Key(ESC)||Foreground()!=t.h)Interlocked.Exchange(ref interrupted,1);
        },null,0,20))
        for(int i=0;i<routine.steps.Count;i++) {
            Step s=routine.steps[i];
            ProgressGuard(t,stop,watch);
            if(stepStarted!=null)stepStarted(i);
            var el=Resolve(t,s);
            ProgressGuard(t,stop,watch);
            if(s.kind=="text") {
                var entry=Editable(el);
                string before=entry.Current.Value;
                Need(before.Length==0 || before==s.value,"An entry already has different text. Nothing was overwritten.");
                if(before.Length==0){ProgressGuard(t,stop,watch); entry.SetValue(s.value);}
            } else if(s.kind=="check") {
                if((Toggle(el)==ToggleState.On)!=(s.value=="true")) {
                    var checkbox=Pattern<TogglePattern>(el,TogglePattern.Pattern);
                    ProgressGuard(t,stop,watch); checkbox.Toggle();
                }
            } else if(s.kind=="select") {
                if(!Radio(el)) {
                    var radio=Pattern<SelectionItemPattern>(el,SelectionItemPattern.Pattern);
                    ProgressGuard(t,stop,watch); radio.Select();
                }
            } else {
                if(s.label=="New entry")CheckReset(t,routine.steps);
                var button=Pattern<InvokePattern>(el,InvokePattern.Pattern);
                ProgressGuard(t,stop,watch);button.Invoke();
            }
            // An action is dispatched at most once. Verify mutable state without re-sending.
            Thread.Sleep(150);
            ProgressGuard(t,stop,watch);
            if(s.kind=="text")Need(Editable(el).Current.Value==s.value,"Entry did not verify. No retry.");
            if(s.kind=="check")Need((Toggle(el)==ToggleState.On)==(s.value=="true"),"Checkbox did not verify. No retry.");
            if(s.kind=="select")Need(Radio(el),"Selection did not verify. No retry.");
            if(s.kind=="click" && s.label=="New entry")CheckReset(t,new List<Step>());
            if(s.kind=="click" && t.sample && s.label=="Preview" && t.app=="LocalPilot.WorkLog") {
                var status=AutomationElement.FromHandle(t.h).FindAll(TreeScope.Descendants,
                    new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Text),
                        new PropertyCondition(AutomationElement.NameProperty,"Preview ready. Nothing has been saved."),
                        new PropertyCondition(AutomationElement.ProcessIdProperty,t.pid)));
                Need(status.Count==1 && !status[0].Current.IsOffscreen,
                     "Work Log could not verify its preview. Check the Task field.");
            }
            ProgressGuard(t,stop,watch);
        }
    }
    public void Play(string serializedRoutine,Func<bool> stop,Action<int> stepStarted) {
        lock(gate) {
            Need(!active && !playing && worker==null,"Stop recording before replay.");
            playing=true;cancelled=false;
        }
        try {
            Need(!String.IsNullOrWhiteSpace(serializedRoutine) && serializedRoutine.Length<=200000,"Invalid routine.");
            Routine r;
            try {r=Json().Deserialize<Routine>(serializedRoutine);}catch(Exception){throw new InvalidOperationException("Invalid routine.");}
            Need(r!=null && r.version==1 && !String.IsNullOrWhiteSpace(r.app) && r.target!=null &&
                 r.steps!=null && r.steps.Count>0 && r.steps.Count<=MaxSteps,"Invalid routine.");
            Replay(r,stop,stepStarted);
        } catch(ElementNotAvailableException){throw new InvalidOperationException("Control unavailable. No retry.");}
          catch(COMException){throw new InvalidOperationException("Action not verified. No retry.");}
        finally {playing=false;}
    }
}
}
