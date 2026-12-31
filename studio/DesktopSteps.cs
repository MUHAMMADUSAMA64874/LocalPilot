// Local desktop replay. All actions are bound to the approved window and semantic control.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows;
using System.Windows.Automation;

namespace LocalPilotStudio {
public sealed class DesktopStep {
    public string app {get;set;}
    public string identity {get;set;}
    public string title {get;set;}
    public string label {get;set;}
    public string kind {get;set;}
    public string value {get;set;}
    public int x {get;set;}
    public int y {get;set;}
    public int width {get;set;}
    public int height {get;set;}
    public int delay {get;set;}
    public string guard {get;set;}
}
internal static class DesktopSteps {
    const string Changed="The selected window or control changed. Open it at its recorded size and check the step.";
    const string Stopped="Playback stopped because the foreground window or user input changed.";
    const string Invalid="This desktop step is invalid or unsupported.";
    const RegexOptions Opt=RegexOptions.IgnoreCase|RegexOptions.CultureInvariant;
    static readonly Regex BlockApp=new Regex(@"localpilot|codex|cmd$|powershell|pwsh|terminal|conhost|explorer|regedit|taskmgr|processhacker|procexp|mmc$|control$|settings|rundll|wscript|cscript|mshta|devenv|^code$|winlogon|logonui|consent|remote|mstsc|teamviewer|anydesk|putty|ssh|vpn|keepass|bitwarden|1password|vault|password|dashlane|lastpass|outlook|thunderbird|^olk$|teams|slack|whatsapp|telegram|discord|signal|wechat|messenger|zoom|chat|window[s]?security|defender|credential|admin|install|setup|shell|taskhost|applicationframehost",Opt);
    static readonly Regex Sensitive=new Regex(@"password|passcode|passwd|secret|credential|sign[ -]?(?:in|out|up)|log[ -]?(?:in|out|on)|bank|payment|purchase|checkout|transaction|billing|transfer|finance|invoice|recipient|beneficiary|encrypt|wallet|cvv|debit|credit|security|account|authenticat|api.?key|access.?key|token|private|recovery|identity|captcha|card.?number|signature|consent|user.?name|address|e.?mail|phone|passport|social.?security|national.?id|delete|erase|uninstall|remove|overwrite|replace|send|submit|publish|upload|download|install|execute|command|shell|terminal|\bscript|registry|admin|permission|system.?setting|remote|connect|shutdown|restart|format.?disk|disable|enable|confirm|approve|authorize|export|print|invite|subscribe|accept|protected view|incognito|inprivate|macro|developer|gmail|outlook|whatsapp|telegram|messenger|chatgpt|slack|discord|(?:^|[^a-z])(?:pay|pin|otp|mfa|2fa|ssn|buy|run|sms|apply|ok|yes|order|mail|chat|save)(?:$|[^a-z])",Opt);
    static readonly Regex Private=new Regex(@"@|://|[a-z]:\\|(?:\d[ .-]?){9,}|[a-z0-9+/=_-]{40,}|[\u0000-\u001f\u007f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]",Opt);
    static readonly Regex SafeAction=new Regex(@"\A(?:Home|Insert|View|Layout|Review|References|Design|Data|Formulas|Page Layout|Table Design|Draw|Styles?|Paragraph|Font|Font size|Format cells|Bold|Italic|Underline|Align (?:Left|Right)|Center|Wrap Text|General|Number|Date|Currency|Format|Increase Font Size|Decrease Font Size|Borders|Fill Color|Font Color|Sort|Sort ascending|Sort descending|Filter|Search|Find|Find next|Find previous|Previous|Next|Next page|Previous page|First page|Last page|Preview|Show preview|Details|Show details|Calculate|Recalculate|Sum|Totals|Today|Overview|Summary|List|Grid|Table|Tasks?|Projects?|Notes?|Reports?|Items?|Results?|Chart|Statistics|Daily|Weekly|Monthly|Day|Week|Month|Expand|Collapse|Zoom in|Zoom out|[1-9]\d?%?|Sheet ?\d+)\z",Opt);
    static readonly Regex Fields=new Regex(@"\A(?:Task|Project|Notes?|Description|Comment|Category|Quantity|Item|Title|Label|Reference|Product|Units?|Search|Filter|Tags?|Department|Subject|Count|Hours?|Summary|Remarks|Details|Field ?[1-9]\d?|Find|Find what)\z",Opt);
    static readonly Regex Browser=new Regex(@"\A(?:chrome|msedge|brave|firefox|opera|vivaldi|chromium|iexplore|waterfox|librewolf|floorp|browser)\z",Opt);
    static readonly Regex Digest=new Regex(@"\A[0-9A-F]{64}\z");
    static readonly Regex GuardSyntax=new Regex(@"\Av1:(?:edit|cell|word|view|action|page):[0-9A-F]{64}\z");
    static readonly Regex Keys=new Regex(@"\A(?:Enter|Tab|Down|Up|Left|Right|Escape|Backspace)\z");
    static bool Is(string x,string y){return String.Equals(x,y,StringComparison.OrdinalIgnoreCase);}
    static bool Writer(string app,string title){return Is(app,"WINWORD") || ((Is(app,"soffice") || Is(app,"swriter")) && title.EndsWith("LibreOffice Writer",StringComparison.OrdinalIgnoreCase));}
    static bool Sheet(string app,string title){return Is(app,"EXCEL") || ((Is(app,"soffice") || Is(app,"scalc")) && title.EndsWith("LibreOffice Calc",StringComparison.OrdinalIgnoreCase));}
    static bool Safe(string value,int max){
        return !String.IsNullOrWhiteSpace(value) && value.Length<=max && value==value.Trim() &&
            !Private.IsMatch(value) && !Sensitive.IsMatch(value);
    }
    static bool SafeApp(string app){return Safe(app,72) && !BlockApp.IsMatch(app) && Regex.IsMatch(app,@"\A[\p{L}\p{N} _.-]+\z");}
    static bool AllowedText(string text){
        return Safe(text,240) && Regex.IsMatch(text,@"\A[\p{L}\p{N}\p{M}][\p{L}\p{N}\p{M} .,'’()?!/،۔؟_-]*\z") && !text.Contains("//") && !text.Contains("../");
    }
    static void Need(bool ok,string why){if(!ok)throw new InvalidOperationException(why);}
    static string Hash(string value){
        using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(value))).Replace("-","");
    }
    static int Wheel(string value){
        int delta;
        Need(Int32.TryParse(value,NumberStyles.AllowLeadingSign,CultureInfo.InvariantCulture,out delta) && delta>=-8 && delta<=8 && delta!=0,Invalid);
        return delta;
    }
    internal static void Validate(DesktopStep s){
        Need(s!=null && SafeApp(s.app) && Safe(s.title,180) && Safe(s.label,80) && Digest.IsMatch(s.identity??"") &&
             GuardSyntax.IsMatch(s.guard??"") && s.width>=40 && s.height>=40 && s.width<=32768 && s.height<=32768 &&
             s.x>=0 && s.y>=0 && s.x<s.width && s.y<s.height && s.delay>=0 && s.delay<=30000,Invalid);
        string role=s.guard.Split(':')[1];
        Need(role!="edit" || Fields.IsMatch(s.label),Invalid);
        Need((role!="cell" || Sheet(s.app,s.title)) && (role!="word" || Writer(s.app,s.title)),Invalid);
        switch(s.kind){
            case "click":case "double":case "right":
                Need(String.IsNullOrEmpty(s.value),Invalid);break;
            case "scroll":Wheel(s.value);break;
            case "text":
                Need((role=="word" || role=="cell" || role=="edit") && AllowedText(s.value),
                     "Use one short line of ordinary text in a supported field, Word document or Excel cell.");break;
            case "key":
                Need(Keys.IsMatch(s.value??"") && (role=="word" || role=="cell" || role=="edit" || role=="page" || role=="view"),Invalid);
                if(s.value=="Enter")Need(role=="cell" || role=="word","Enter is limited to Office document content.");
                if(s.value=="Backspace")Need(role=="edit" && !Browser.IsMatch(s.app),"Backspace requires a local text field.");
                break;
            default:Need(false,Invalid);break;
        }
    }
#if STUDIO_TEST
    internal static DesktopStep Sample(string app){
        return new DesktopStep{app=app,identity=new string('B',64),title="Daily report",label="Task",kind="click",value="",
            x=180,y=90,width=800,height=600,delay=0,guard="v1:edit:"+new string('A',64)};
    }
#endif

    static int Self {get {using(var p=Process.GetCurrentProcess())return p.Id;}}
    static SecurityIdentifier Owner {get {using(var user=WindowsIdentity.GetCurrent())return user.User;}}
    [StructLayout(LayoutKind.Sequential)] struct Box {public int left,top,right,bottom;}
    [StructLayout(LayoutKind.Sequential)] struct Last {public uint size,time;}
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out Box box);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h,ref XY point);
    [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr h,ref XY point);
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Last info);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] static extern uint SendInput(uint size,Input[] events,int bytes);
    [StructLayout(LayoutKind.Explicit,Size=40)] struct Input {
        [FieldOffset(0)] public uint type;
        [FieldOffset(8)] public int x;
        [FieldOffset(12)] public int y;
        [FieldOffset(16)] public int data;
        [FieldOffset(20)] public uint flags;
        [FieldOffset(8)] public ushort key;
        [FieldOffset(10)] public ushort scan;
        [FieldOffset(12)] public uint keyflags;
    }
    [StructLayout(LayoutKind.Sequential)] struct XY {public int x,y;}
    delegate bool Enumerate(IntPtr h,IntPtr ignored);
    [DllImport("user32.dll")] static extern bool EnumWindows(Enumerate callback,IntPtr unused);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,uint flags);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,uint command);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(XY point);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder text,int size);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder name,int size);
    [DllImport("user32.dll",EntryPoint="GetWindowLongW")] static extern int GetWindowLong(IntPtr h,int index);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h,int attribute,out int value,int size);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern uint GetDriveType(string root);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint rights,bool inherit,int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h,int flags,StringBuilder path,ref int size);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr h,out long born,out long exit,out long kernel,out long user);
    [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr h,uint rights,out IntPtr token);
    [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr token,int info,out int value,int size,out int written);

    static int Pid(IntPtr h){int n;GetWindowThreadProcessId(h,out n);return n;}
    sealed class Target {
        internal IntPtr hwnd;
        internal int pid;
        internal long born;
        internal string identity,title,app;
    }
    static Target Identify(IntPtr h){

        if(h==IntPtr.Zero || GetAncestor(h,2)!=h || GetWindow(h,4)!=IntPtr.Zero ||
           !IsWindowVisible(h) || !IsWindowEnabled(h) || IsIconic(h))return null;
        int cloaked;
        if(DwmGetWindowAttribute(h,14,out cloaked,4)!=0 || cloaked!=0)return null;
        var tmp=new StringBuilder(300);
        if(GetClassName(h,tmp,tmp.Capacity)<=0)return null;
        string cls=tmp.ToString();
        if(cls.StartsWith("#",StringComparison.Ordinal) || Sensitive.IsMatch(cls) || BlockApp.IsMatch(cls))return null;
        int pid=Pid(h);
        if(pid<=0 || pid==Self)return null;
        string path;
        long born,exit,kernel,user;
        var p=OpenProcess(0x1000,false,pid);
        if(p==IntPtr.Zero)return null;
        try{
            int size=4096;
            var exe=new StringBuilder(size);
            if(!QueryFullProcessImageName(p,0,exe,ref size) || !GetProcessTimes(p,out born,out exit,out kernel,out user))return null;
            path=exe.ToString();
            if(!Regex.IsMatch(path,@"\A[A-Za-z]:\\") || GetDriveType(path.Substring(0,3))!=3)return null;
            IntPtr token;
            if(!OpenProcessToken(p,8,out token))return null;
            try{
                int elevated,written;
                if(!GetTokenInformation(token,20,out elevated,4,out written) || elevated!=0)return null;
                using(var owner=new WindowsIdentity(token))if(Owner==null || Owner!=owner.User)return null;
            }finally{CloseHandle(token);}
        }finally{CloseHandle(p);}
        string app=Path.GetFileNameWithoutExtension(path);
        if(!SafeApp(app))return null;
        tmp.Clear();
        if(GetWindowText(h,tmp,tmp.Capacity)<=0)return null;
        string title=tmp.ToString().Trim();
        if(!Safe(title,180))return null;
        string family=cls.StartsWith("HwndWrapper[")?"WPF":cls.StartsWith("WindowsForms10.")?"WinForms":cls;
        return new Target{hwnd=h,pid=pid,born=born,title=title,app=app,
            identity=Hash(path.ToUpperInvariant()+"\0"+family)};
    }

    sealed class Hit {internal DesktopStep step;internal AutomationElement element;}
    static bool IsSame(Target a,Target b){
        return b!=null && a.hwnd==b.hwnd && a.pid==b.pid && a.born==b.born && a.identity==b.identity && a.title==b.title;
    }
    static bool Protected(AutomationElement e){
        if(e.Current.IsPassword)return true;
        int hwnd=e.Current.NativeWindowHandle;
        return e.Current.ControlType==ControlType.Edit && hwnd!=0 && (GetWindowLong(new IntPtr(hwnd),-16)&32)!=0;
    }
    static bool ActionType(ControlType type){
        return type==ControlType.Button || type==ControlType.MenuItem || type==ControlType.SplitButton ||
               type==ControlType.Hyperlink || type==ControlType.TabItem || type==ControlType.RadioButton ||
               type==ControlType.CheckBox || type==ControlType.ListItem || type==ControlType.TreeItem;
    }
    static Hit Observe(Target t,XY point,string kind,string value,int delay){
        Box bounds;
        XY client=point;
        Need(GetForegroundWindow()==t.hwnd && GetAncestor(WindowFromPoint(point),2)==t.hwnd,Changed);
        Need(GetClientRect(t.hwnd,out bounds),Changed);
        Need(ScreenToClient(t.hwnd,ref client) && client.x>=0 && client.y>=0 && client.x<bounds.right && client.y<bounds.bottom,Changed);
        var p=new Point(point.x,point.y);
        var e=AutomationElement.FromPoint(p);
        Need(e!=null,Changed);
        bool root=false,document=false,browser=Browser.IsMatch(t.app),word=Writer(t.app,t.title),excel=Sheet(t.app,t.title);
        var chain=new StringBuilder();
        string role=null,label=null;
        AutomationElement selected=null;
        var watch=Stopwatch.StartNew();
        for(int i=0;e!=null && i<28;i++,e=TreeWalker.RawViewWalker.GetParent(e)){
            var c=e.Current;
            Need(watch.ElapsedMilliseconds<3000 && c.ProcessId==t.pid && !Protected(e),Changed);
            string cls=c.ClassName??"",id=c.AutomationId??"";
            Need(!Sensitive.IsMatch(cls) && !Sensitive.IsMatch(id) && id.Length<256 && cls.Length<256,Changed);
            var type=c.ControlType;
            Need(type!=ControlType.TitleBar && type!=ControlType.MenuBar && type!=ControlType.ToolTip,Changed);
            if(c.NativeWindowHandle==t.hwnd.ToInt32()){root=true;break;}
            if(type==ControlType.Document)document=true;
            string stable=Regex.IsMatch(id,@"\A\d+\z")?"":id;
            chain.Append(type.Id).Append('|').Append(cls).Append('|').Append(stable).Append('\n');
            if(type==ControlType.Group || type==ControlType.ToolBar || type==ControlType.Menu){
                Need(!Sensitive.IsMatch(c.Name??""),Changed);
            }
            if(role!=null)continue;
            Need(c.IsEnabled && !c.IsOffscreen,Changed);
            object pattern;
            if(excel && e.TryGetCurrentPattern(GridItemPattern.Pattern,out pattern)){
                var grid=((GridItemPattern)pattern).Current;
                Need(grid.Row>=0 && grid.Column>=0,Changed);
                label="Cell R"+(grid.Row+1)+" C"+(grid.Column+1);role="cell";
            }else if(excel && type==ControlType.DataItem && Regex.IsMatch(id,@"\A[A-Z]{1,3}[1-9]\d{0,6}\z")){
                role="cell";label="Cell "+id;
            }else if(type==ControlType.Edit){
                string n=(c.Name??"").Trim().TrimEnd(':').Trim();
                Need(Fields.IsMatch(n) && Safe(n,80),Changed);
                role="edit";label=n;
            }else if(ActionType(type)){
                string n=(c.Name??"").Trim().Replace("&","").Trim();
                Need(Safe(n,80) && SafeAction.IsMatch(n),Changed);
                role="action";label=n;
            }else if(type==ControlType.Document){
                role=word?"word":"page";
                label=word?(Is(t.app,"WINWORD")?"Word document":"Writer document"):browser?"Web page":"Document";
                // Never turn an unidentified web surface into a click or editable control.
                Need(!browser || kind=="scroll",Changed);
            }else if((type==ControlType.List || type==ControlType.DataGrid || type==ControlType.Tree ||
                type==ControlType.Pane || type==ControlType.Table) && kind=="scroll"){
                role="view";label="Scroll area";
            }
            if(role!=null){
                Need(c.BoundingRectangle.Contains(p),Changed);
                selected=e;
            }
        }
        Need(root && role!=null && selected!=null && (!browser || document),Changed);
        Need(IsSame(t,Identify(t.hwnd)) && GetForegroundWindow()==t.hwnd,Changed);
        var step=new DesktopStep{app=t.app,identity=t.identity,title=t.title,label=label,kind=kind,value=value??"",
            x=client.x,y=client.y,width=bounds.right,height=bounds.bottom,delay=delay,
            guard="v1:"+role+":"+Hash(chain.ToString()+label)};
        Validate(step);
        return new Hit{element=selected,step=step};
    }
    [ThreadStatic] internal static bool SelfSkipped;
    internal static DesktopStep Capture(int screenX,int screenY,string kind,string value,int delay){
        SelfSkipped=false;
        try{
            var point=new XY{x=screenX,y=screenY};
            var h=GetAncestor(WindowFromPoint(point),2);
            if(h==IntPtr.Zero)return null;
            if(Pid(h)==Self){SelfSkipped=true;return null;}
            for(int i=0;GetForegroundWindow()!=h && i<6;i++)Thread.Sleep(10);
            if(GetForegroundWindow()!=h)return null;
            var t=Identify(h);
            if(t==null)return null;
            return Observe(t,point,kind,value,delay).step;
        }catch(Exception){return null;}
    }
    static bool Matches(DesktopStep a,DesktopStep b){
        return a.app==b.app && a.identity==b.identity && a.title==b.title && a.guard==b.guard && a.label==b.label &&
            a.width==b.width && a.height==b.height && a.x==b.x && a.y==b.y;
    }
    static Target Resolve(DesktopStep s){
        var matches=new List<Target>();
        bool success=EnumWindows(delegate(IntPtr h,IntPtr unused){
            try{
                // Only inspect windows with the recorded title.
                var name=new StringBuilder(300);
                if(GetWindowText(h,name,name.Capacity)>0 && name.ToString().Trim()==s.title){
                    var t=Identify(h);
                    if(t!=null && t.identity==s.identity && t.app==s.app)matches.Add(t);
                }
            }catch(Exception){}
            return true;
        },IntPtr.Zero);
        Need(success && matches.Count==1,"Open exactly one matching window, with the same document and title.");
        return matches[0];
    }
    static void Editing(Hit hit){
        var s=hit.step;
        var e=hit.element;
        var focus=AutomationElement.FocusedElement;
        Need(focus!=null && Automation.Compare(focus,e) && e.Current.HasKeyboardFocus && !Protected(e),
            "The expected editing control is not focused.");
        object pattern;
        bool cell=s.guard.StartsWith("v1:cell:"),word=s.guard.StartsWith("v1:word:");
        if(s.kind=="text"){
            if(word){
                Need(e.TryGetCurrentPattern(TextPattern.Pattern,out pattern),Changed);
                var ranges=((TextPattern)pattern).GetSelection();
                Need(ranges.Length==1 && ranges[0].CompareEndpoints(System.Windows.Automation.Text.TextPatternRangeEndpoint.Start,
                    ranges[0],System.Windows.Automation.Text.TextPatternRangeEndpoint.End)==0,"Place the caret in the document without selecting text.");
            }else{
                Need(e.TryGetCurrentPattern(ValuePattern.Pattern,out pattern),Changed);
                var field=((ValuePattern)pattern).Current;
                Need(!field.IsReadOnly && field.Value=="","Only an empty, writable field or cell can take this text.");
            }
        }else if(s.value=="Backspace"){
            Need(e.TryGetCurrentPattern(ValuePattern.Pattern,out pattern) && !((ValuePattern)pattern).Current.IsReadOnly &&
                !String.IsNullOrEmpty(((ValuePattern)pattern).Current.Value),Changed);
        }else if(s.value=="Enter")Need(word || cell,Invalid);
    }

    static int Absolute(int x,int start,int length){
        long n=(long)x-start;
        Need(length>0 && length<=65535 && n>=0 && n<length,Changed);
        return (int)(((2*n+1)*32768L)/length);
    }
    static ushort Key(string key){
        switch(key){
            case "Enter":return 13;
            case "Tab":return 9;
            case "Escape":return 27;
            case "Backspace":return 8;
            case "Left":return 37;
            case "Up":return 38;
            case "Right":return 39;
            case "Down":return 40;
            default:throw new InvalidOperationException(Invalid);
        }
    }
    static Input[] Events(DesktopStep s,int x,int y){
        var result=new List<Input>();
        if(s.kind=="text"){
            foreach(char c in s.value){
                result.Add(new Input{type=1,keyflags=4,scan=c});
                result.Add(new Input{type=1,keyflags=6,scan=c});
            }
        }else if(s.kind=="key"){
            ushort key=Key(s.value);
            uint flags=key>=37?1u:0u;
            result.Add(new Input{type=1,key=key,keyflags=flags});
            result.Add(new Input{type=1,key=key,keyflags=flags|2u});
        }else{
            result.Add(new Input{x=x,y=y,flags=0xC001});
            if(s.kind=="scroll")result.Add(new Input{flags=0x0800,data=Wheel(s.value)*120});
            else for(int i=0;i<(s.kind=="double"?2:1);i++){
                result.Add(new Input{flags=s.kind=="right"?8u:2u});
                result.Add(new Input{flags=s.kind=="right"?16u:4u});
            }
        }
        return result.ToArray();
    }
    [ThreadStatic] static IntPtr previous;
    [ThreadStatic] static int previousPid;
    [ThreadStatic] static uint previousInput;
    internal static void Reset(){previous=IntPtr.Zero;previousPid=0;previousInput=0;}
    static uint InputTime(){
        var info=new Last{size=8};
        Need(GetLastInputInfo(ref info),Stopped);
        return info.time;
    }
    static void Check(Func<bool> cancelled,IntPtr foreground,uint input){
        if(cancelled!=null && cancelled())throw new OperationCanceledException("Playback cancelled.");
        Need(foreground!=IntPtr.Zero && GetForegroundWindow()==foreground && InputTime()==input,Stopped);
        foreach(int k in new[]{1,2,4,5,6,16,17,18,27,91,92})Need(GetAsyncKeyState(k)>=0,Stopped);
    }
    static XY Position(Target t,DesktopStep s){
        Box b;
        var p=new XY{x=s.x,y=s.y};
        Need(GetClientRect(t.hwnd,out b) && b.right==s.width && b.bottom==s.height && ClientToScreen(t.hwnd,ref p),Changed);
        return p;
    }
    // A null foreground briefly occurs during Windows activation. No other app is allowed.
    static bool TransferAllowed(IntPtr origin,IntPtr target,IntPtr active,long gap){
        return origin!=IntPtr.Zero && target!=IntPtr.Zero && gap<120 &&
               (active==target || active==IntPtr.Zero || (active==origin && gap<0));
    }
    internal static void Run(DesktopStep s,Func<bool> cancelled){
        Validate(s);
        if(cancelled!=null && cancelled())throw new OperationCanceledException("Playback cancelled.");
        IntPtr origin=GetForegroundWindow();
        uint stamp=InputTime();
        if(previous!=IntPtr.Zero)Need(origin==previous && previousPid==Pid(origin) && stamp==previousInput,Stopped);
        var timer=Stopwatch.StartNew();
        int interrupted=0;
        using(var watch=new System.Threading.Timer(delegate(object unused){
            if(GetForegroundWindow()!=origin)Interlocked.Exchange(ref interrupted,1);
        },null,0,20)){
            do{
                Check(cancelled,origin,stamp);
                int left=s.delay-(int)timer.ElapsedMilliseconds;
                if(left<=0)break;
                Thread.Sleep(Math.Min(left,20));
            }while(true);
            var target=Resolve(s);
            Position(target,s);
            Check(cancelled,origin,stamp);
            Need(Volatile.Read(ref interrupted)==0 && (origin==target.hwnd || Pid(origin)==Self || origin==previous),Stopped);
            watch.Change(Timeout.Infinite,Timeout.Infinite);
            if(origin!=target.hwnd){
                Need(IsSame(target,Identify(target.hwnd)),Changed);
                Check(cancelled,origin,stamp);
                SetForegroundWindow(target.hwnd);
                var gap=new Stopwatch();
                for(int i=0;i<40;i++){
                    if(cancelled!=null && cancelled())throw new OperationCanceledException("Playback cancelled.");
                    Need(InputTime()==stamp,Stopped);
                    var active=GetForegroundWindow();
                    Need(TransferAllowed(origin,target.hwnd,active,gap.IsRunning?gap.ElapsedMilliseconds:-1),Stopped);
                    if(active==target.hwnd)break;
                    if(active==IntPtr.Zero){
                        if(!gap.IsRunning)gap.Start();
                    }else{
                        if(i==12 && Pid(origin)==Self){
                            Need(IsSame(target,Identify(target.hwnd)),Changed);
                            Check(cancelled,origin,stamp);
                            AutomationElement.FromHandle(target.hwnd).SetFocus();
                        }
                    }
                    Thread.Sleep(10);
                }
            }
            Check(cancelled,target.hwnd,stamp);
            Dispatch(target,s,stamp,cancelled);
        }
    }
    static void Dispatch(Target t,DesktopStep s,uint stamp,Func<bool> cancelled){
        int lost=0;
        using(var watch=new System.Threading.Timer(delegate(object unused){
            if(GetForegroundWindow()!=t.hwnd)Interlocked.Exchange(ref lost,1);
        },null,0,15)){
            XY p=Position(t,s);
            Hit hit;
            try{
                hit=Observe(t,p,s.kind,s.value,s.delay);
                Need(Matches(s,hit.step),Changed);
                if(s.kind=="text" || s.kind=="key")Editing(hit);
            }catch(Exception){throw new InvalidOperationException(Changed);}
            int ax=Absolute(p.x,GetSystemMetrics(76),GetSystemMetrics(78));
            int ay=Absolute(p.y,GetSystemMetrics(77),GetSystemMetrics(79));
            var events=Events(s,ax,ay);
            Need(IsSame(t,Resolve(s)),Changed);
            var now=Position(t,s);
            Need(now.x==p.x && now.y==p.y && GetAncestor(WindowFromPoint(now),2)==t.hwnd,Changed);
            try{
                var e=hit.element;
                Need(e.Current.IsEnabled && !e.Current.IsOffscreen && !Protected(e) &&
                    e.Current.BoundingRectangle.Contains(new Point(p.x,p.y)),Changed);
                if(s.kind=="text" || s.kind=="key")Editing(hit);
            }catch(Exception){throw new InvalidOperationException(Changed);}
            Check(cancelled,t.hwnd,stamp);
            Need(Volatile.Read(ref lost)==0 && IntPtr.Size==8 && Pid(t.hwnd)==t.pid,Stopped);
            uint n=SendInput((uint)events.Length,events,Marshal.SizeOf(typeof(Input)));
            Need(n==events.Length,"Windows did not accept every input. Check the app before retrying.");
            previous=t.hwnd;previousPid=t.pid;previousInput=InputTime();
        }
    }
}
}
