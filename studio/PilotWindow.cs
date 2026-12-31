// LocalPilot desktop tools. One inspected control per approval. No global input or activity log.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows;
using System.Windows.Automation;

namespace LocalPilotStudio {
internal sealed class PilotWindow {
    const string Expired="This selection expired. Inspect the window again.";
    const string Changed="The window or control changed. Review it again.";
    const string LostFocus="The selected window lost focus. Review it again.";
    const string Unsupported="This window is unavailable or does not support safe desktop controls.";
    const string Failed="Windows could not verify this action. Check the app before trying again.";
    const int MaxNodes=360, MaxChoices=64, MaxDepth=15;
    const RegexOptions Opt=RegexOptions.IgnoreCase|RegexOptions.CultureInvariant;
    static readonly Regex Blocked=new Regex(@"chrome|chromium|webview|browser|msedge|edgeweb|firefox|opera|brave|vivaldi|torbrowser|iexplore|safari|waterfox|librewolf|floorp|thunderbird|outlook|mail|messag|skype|teams|slack|whatsapp|telegram|signal|discord|zoom|wechat|mattermost|element-desktop|chat|messenger|codex|localpilot|terminal|shell|explorer|powershell|pwsh|regedit|regedt32|wscript|cscript|rundll32|mstsc|taskmgr|controlpanel|admin|windowssecurity|processhacker|processmonitor|procexp|sysinternals|devenv|visual studio|putty|vpn|remote|anydesk|teamviewer|keepass|bitwarden|1password|lastpass|dashlane|vault|passwort|notepad|winword|excel|powerpnt|(?:^|[._ -])(?:cmd|mmc|conhost|control|code|arc|olk|ssh|powershell|systemsettings|logonui|consent|taskhostw|applicationframehost)(?:$|[._ -])",Opt);
    static readonly Regex Sensitive=new Regex(@"password|passcode|passwd|secret|credential|sign[ -]?(?:in|out|up)|log[ -]?(?:in|out|on)|bank|payment|purchase|checkout|transaction|billing|transfer|finance|invoice|recipient|beneficiary|encrypt|wallet|cvv|debit|credit|security|account|authenticat|api.?key|access.?key|token|private|recovery|identity|captcha|card.?number|signature|consent|user.?name|address|e.?mail|phone|passport|social.?security|national.?id|delete|erase|uninstall|remove|overwrite|replace|send|submit|save|publish|upload|download|install|execute|command|shell|terminal|\bscript|registry|admin|permission|system.?setting|remote|connect|shutdown|restart|format.?disk|disable|enable|confirm|approve|authorize|export|print|invite|subscribe|accept|(?:^|[^a-z])(?:pay|pin|otp|mfa|2fa|ssn|buy|run|sms|code|apply|ok|yes|order)(?:$|[^a-z])",Opt);
    static readonly Regex Personal=new Regex(@"@|://|[a-z]:\\|(?:\d[ .-]?){8,}|[a-z0-9+/=_-]{32,}|[\u0000-\u001f\u007f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]",Opt);
    static readonly Regex Buttons=new Regex(@"\A(?:Preview|Show preview|Show details|View details|Calculate|Recalculate|Totals|Sum|Filter|Sort|Sort ascending|Sort descending|Find|Find next|Find previous|Next page|Previous page|First page|Last page|Zoom in|Zoom out|Fit to window|Expand|Collapse|Expand all|Collapse all|Today|Previous month|Next month)\z",Opt);
    static readonly Regex Choices=new Regex(@"\A(?:Overview|Summary|Details|Dashboard|General|Home|Data|Reports?|Preview|Tasks?|Projects?|Standard|Day|Week|Month|Daily|Weekly|Monthly|List|Grid|Table|Notes?|Filters?|Results?|Items?|Totals|Today|All|Calendar|Work|Schedule|Time|Charts?|Timeline|History|View|Description|Statistics|Categories|Planning|Inventory|Products?|Page [1-9]\d?)\z",Opt);
    static readonly Regex Fields=new Regex(@"\A(?:Task|Project|Notes?|Description|Comment|Category|Quantity|Item|Title|Label|Reference|Product|Units?|Search|Filter|Tags?|Department|Subject|Count|Hours?|Summary|Remarks|Details|Field ?[1-9]\d?)\z",Opt);
    static readonly Regex Ordinary=new Regex(@"\A[\p{L}\p{N}\p{M}][\p{L}\p{N}\p{M} .,،'’()?!؟۔_/-]*\z",Opt);
    static readonly int Self=Process.GetCurrentProcess().Id;
    static readonly SecurityIdentifier Owner=CurrentUser();
    static SecurityIdentifier CurrentUser(){using(var user=WindowsIdentity.GetCurrent())return user.User;}
    sealed class Denied:InvalidOperationException {internal Denied(string message):base(message){}}
    static void Require(bool ok,string message){if(!ok)throw new Denied(message);}
    static string Ticket(){return Guid.NewGuid().ToString("N");}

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
#if PILOT_WINDOW_TEST
    // This build can enumerate only the disposable fixture. Tests send no input to the desktop.
    internal static IntPtr Fixture,TestForeground;
    static IntPtr Foreground(){return TestForeground;}
#else
    static IntPtr Foreground(){return GetForegroundWindow();}
#endif
    static int Pid(IntPtr h){int n;GetWindowThreadProcessId(h,out n);return n;}
    sealed class Target {
        internal IntPtr hwnd;
        internal int pid;
        internal long born;
        internal string path,cls,title,name;
        internal bool sample;
        internal readonly Stopwatch age=Stopwatch.StartNew();
    }
    static Target Identify(IntPtr h){
#if PILOT_WINDOW_TEST
        if(h!=Fixture)return null;
#endif
        if(h==IntPtr.Zero || GetAncestor(h,2)!=h || GetWindow(h,4)!=IntPtr.Zero ||
           !IsWindowVisible(h) || !IsWindowEnabled(h) || IsIconic(h))return null;
        int cloaked;
        if(DwmGetWindowAttribute(h,14,out cloaked,4)!=0 || cloaked!=0)return null;
        var tmp=new StringBuilder(300);
        if(GetClassName(h,tmp,tmp.Capacity)<=0)return null;
        string cls=tmp.ToString();
        if(!cls.StartsWith("WindowsForms10.Window.",StringComparison.Ordinal) &&
           !cls.StartsWith("HwndWrapper[",StringComparison.Ordinal) &&
           !cls.StartsWith("TForm",StringComparison.Ordinal) && !cls.StartsWith("Tfrm",StringComparison.Ordinal))return null;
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
        bool sample=String.Equals(path,Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"LocalPilot.WorkLog.exe"),StringComparison.OrdinalIgnoreCase);
        if(!sample && (Blocked.IsMatch(app)||Sensitive.IsMatch(app)||Personal.IsMatch(app)||app.Length>65))return null;
        tmp.Clear();
        if(GetWindowText(h,tmp,tmp.Capacity)<=0)return null;
        string title=tmp.ToString().Trim();
        if(title.Length<1 || title.Length>115 || Sensitive.IsMatch(title)||Personal.IsMatch(title)||(!sample && Blocked.IsMatch(title)))return null;
        if(sample && title!="LocalPilot Work Log")return null;
        return new Target {hwnd=h,pid=pid,born=born,path=path,cls=cls,title=title,sample=sample,
            name=sample||title.Equals(app,StringComparison.OrdinalIgnoreCase)?title:app+" · "+title};
    }
    static void Live(Target t){
        var a=Identify(t.hwnd);
        Require(a!=null && t.pid==a.pid && t.born==a.born && t.cls==a.cls && t.path==a.path && t.title==a.title,Changed);
    }

    sealed class Choice {
        internal Target target;
        internal string label,kind,automation,cls,runtime,sourceLabel;
        internal Rect bounds;
        internal int role;
        internal string Key {get{return kind+"|"+label;}}
        internal readonly Stopwatch age=Stopwatch.StartNew();
    }
    sealed class Match {
        internal Choice item;
        internal AutomationElement element;
        internal object pattern;
    }
    static string Runtime(AutomationElement e){
        int[] ids=e.GetRuntimeId();
        Require(ids!=null && ids.Length>0 && ids.Length<=32,Changed);
        return String.Join(".",ids);
    }
    static void Offer(List<Match> found,Target t,AutomationElement e,Rect rect,string kind,string label,object pattern){
        found.Add(new Match{element=e,pattern=pattern,item=new Choice{target=t,label=label,kind=kind,
            bounds=rect,runtime=Runtime(e),role=e.Current.ControlType.Id,automation=e.Current.AutomationId,cls=e.Current.ClassName,
            sourceLabel=Label(e.Current.Name)}});
        Require(found.Count<=MaxChoices,"Too many controls. Choose a simpler window.");
    }
    static bool ProtectedEdit(AutomationElement e){
        int handle=e.Current.NativeWindowHandle;
        return e.Current.IsPassword || (handle!=0 && (GetWindowLong(new IntPtr(handle),-16)&0x20)!=0);
    }
    static string Label(string raw){return (raw??"").Trim().Replace("&","").TrimEnd(':').TrimEnd();}
    static bool Fits(Rect root,Rect box){
        return !box.IsEmpty && box.Width>=6 && box.Height>=6 && box.Width<=32000 && box.Height<=32000 &&
            Math.Abs(box.Left)<100000 && Math.Abs(box.Top)<100000 && root.Contains(box);
    }
    sealed class Scan {
        readonly Target target;
        readonly Rect rootBox;
        readonly List<Match> found=new List<Match>();
        readonly Stopwatch timer=Stopwatch.StartNew();
        int count;
        internal Scan(Target t,AutomationElement root){target=t;rootBox=root.Current.BoundingRectangle;}
        internal List<Match> Read(AutomationElement root){
            Visit(root,0);
            var seen=new Dictionary<string,int>(StringComparer.OrdinalIgnoreCase);
            foreach(var m in found){
                string key=m.item.Key;
                if(!seen.ContainsKey(key))seen[key]=0;
                seen[key]++;
            }
            return found.FindAll(m=>seen[m.item.Key]==1);
        }
        void Visit(AutomationElement parent,int depth){
            Require(depth<MaxDepth,"This form is too complex. Choose a smaller window.");
            var walker=TreeWalker.ControlViewWalker;
            for(var e=walker.GetFirstChild(parent);e!=null;e=walker.GetNextSibling(e)){
                Require(++count<=MaxNodes && timer.ElapsedMilliseconds<5000,"This form is too complex or slow. Choose another window.");
                var status=e.Current;
                if(status.ProcessId!=target.pid || status.IsOffscreen || !status.IsEnabled || status.IsPassword)continue;
                var role=status.ControlType;
                if(role==ControlType.Document || role==ControlType.Window || role==ControlType.Menu || role==ControlType.MenuBar ||
                   role==ControlType.TitleBar || role==ControlType.Text || role==ControlType.Image || role==ControlType.ToolTip ||
                   role==ControlType.Hyperlink || role==ControlType.ListItem || role==ControlType.DataItem || role==ControlType.TreeItem)continue;
                string cls=status.ClassName??"",id=status.AutomationId??"";
                if(id.Length>160 || cls.Length>240 || Sensitive.IsMatch(id) || Sensitive.IsMatch(cls) ||
                    Blocked.IsMatch(id) || Blocked.IsMatch(cls) || cls.IndexOf("Internet Explorer",StringComparison.OrdinalIgnoreCase)>=0)continue;
                bool edit=role==ControlType.Edit, button=role==ControlType.Button, select=role==ControlType.TabItem || role==ControlType.RadioButton;
                if(edit && ProtectedEdit(e))continue;
                var b=status.BoundingRectangle;
                if(!Fits(rootBox,b))continue;
                string name=Label(status.Name);
                if(name.Length>80 || Sensitive.IsMatch(name)||Personal.IsMatch(name)||Blocked.IsMatch(name))continue;
                object p;
                if(edit){
                    if(!Fields.IsMatch(name) || !e.TryGetCurrentPattern(ValuePattern.Pattern,out p))continue;
                    var field=((ValuePattern)p).Current;
                    // Use only an emptiness check. No field content is cached, logged or returned.
                    if(!field.IsReadOnly && field.Value=="")Offer(found,target,e,b,"fill",name,p);
                }else if(button){
                    if(Buttons.IsMatch(name) && e.TryGetCurrentPattern(InvokePattern.Pattern,out p))
                        Offer(found,target,e,b,"click",name,p);
                }else if(select){
                    if(Choices.IsMatch(name) && e.TryGetCurrentPattern(SelectionItemPattern.Pattern,out p) &&
                       !((SelectionItemPattern)p).Current.IsSelected)Offer(found,target,e,b,"select",name,p);
                    if(role==ControlType.TabItem && e.TryGetCurrentPattern(SelectionItemPattern.Pattern,out p) && ((SelectionItemPattern)p).Current.IsSelected)Visit(e,depth+1);
                }else{
                    bool collection=role==ControlType.List || role==ControlType.Tree || role==ControlType.DataGrid || role==ControlType.Table;
                    if((collection || role==ControlType.Pane) && e.TryGetCurrentPattern(ScrollPattern.Pattern,out p)){
                        var scroll=((ScrollPattern)p).Current;
                        string label=Choices.IsMatch(name)?name:role==ControlType.List?"List":role==ControlType.Tree?"Tree":collection?"Table":"Panel";
                        if(scroll.VerticallyScrollable && scroll.VerticalScrollPercent>=0){
                            if(scroll.VerticalScrollPercent<100)Offer(found,target,e,b,"scrollDown",label,p);
                            if(scroll.VerticalScrollPercent>0)Offer(found,target,e,b,"scrollUp",label,p);
                        }
                    }
                    if(!collection && (role==ControlType.Pane || role==ControlType.Group || role==ControlType.Tab ||
                        role==ControlType.ToolBar || role==ControlType.Custom || role==ControlType.SplitButton))Visit(e,depth+1);
                }
            }
        }
    }
    static List<Match> Discover(Target target){
        Live(target);
        var root=AutomationElement.FromHandle(target.hwnd);
        Require(root!=null && root.Current.ProcessId==target.pid && root.Current.NativeWindowHandle==target.hwnd.ToInt32(),Changed);
        var result=new Scan(target,root).Read(root);
        Live(target);
        return result;
    }
    static Match Resolve(Choice item){
        foreach(var m in Discover(item.target)){
            var a=m.item;
            if(item.Key==a.Key && item.sourceLabel==a.sourceLabel && item.role==a.role && item.runtime==a.runtime && item.automation==a.automation &&
               item.cls==a.cls && item.bounds==a.bounds)return m;
        }
        throw new Denied(Changed);
    }

    readonly object gate=new object();
    readonly Dictionary<string,Target> windows=new Dictionary<string,Target>();
    readonly Dictionary<string,Choice> actions=new Dictionary<string,Choice>();
    int version;
    internal void Clear(){lock(gate){version++;windows.Clear();actions.Clear();}}
    static object Guard(Func<object> operation){
        try{return operation();}
        catch(Denied){throw;}
        // Never forward a provider's message or window contents to the host.
        catch(Exception){throw new InvalidOperationException(Failed);}
    }
#if STUDIO_FLOW
    internal static IntPtr FlowForm;
#endif
    internal object List(){
        return Guard(delegate{
            int token;
            lock(gate){Clear();token=version;}
            var items=new List<object>();
            var map=new Dictionary<string,Target>();
            var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var ambiguous=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            Enumerate add=delegate(IntPtr h,IntPtr ignored){
                try{
                    Target t=Identify(h);
                    if(t!=null){
                        string id=Ticket();map[id]=t;
                        if(!names.Add(t.name))ambiguous.Add(t.name);
                    }
                }catch(Exception){}
                return map.Count<64;
            };
#if PILOT_WINDOW_TEST
            add(Fixture,IntPtr.Zero);
#elif STUDIO_FLOW
            add(FlowForm,IntPtr.Zero);
#else
            Require(EnumWindows(add,IntPtr.Zero) || map.Count==64,Unsupported);
#endif
            lock(gate){
                Require(version==token,Expired);
                foreach(var pair in map){
                    if(ambiguous.Contains(pair.Value.name))continue;
                    windows.Add(pair.Key,pair.Value);
                    items.Add(new {id=pair.Key,name=pair.Value.name});
                }
            }
            return items.ToArray();
        });
    }
    internal object Inspect(string id){
        return Guard(delegate{
            Target t;
            int token;
            lock(gate){
                actions.Clear();token=++version;
                Require(windows.TryGetValue(id??"",out t) && t.age.Elapsed.TotalMinutes<5,Expired);
            }
            var controls=new List<object>();
            var matches=Discover(t);
            lock(gate){
                Require(version==token,Expired);
                foreach(var found in matches){
                    string key=Ticket();var item=found.item;
                    actions[key]=item;
                    controls.Add(new {id=key,label=item.label,kind=item.kind});
                }
            }
            return new {name=t.name,controls=controls.ToArray()};
        });
    }
    Choice Lookup(string id){
        Choice chosen;
        Require(actions.TryGetValue(id??"",out chosen) && chosen.age.Elapsed.TotalSeconds<120,Expired);
        return chosen;
    }
    internal object Highlight(string id){
        return Guard(delegate{
            Choice chosen;
            lock(gate)chosen=Lookup(id);
            var b=Resolve(chosen).item.bounds;
            lock(gate)Require(Lookup(id)==chosen,Expired);
            return new {x=(int)Math.Floor(b.Left),y=(int)Math.Floor(b.Top),
                width=(int)Math.Ceiling(b.Right)-(int)Math.Floor(b.Left),height=(int)Math.Ceiling(b.Bottom)-(int)Math.Floor(b.Top)};
        });
    }
    void CheckTicket(Choice choice,int token){
        lock(gate)Require(token==version && choice.age.Elapsed.TotalSeconds<120,Expired);
    }
    void Focus(Choice choice,int token){
        var t=choice.target;
        CheckTicket(choice,token);
        Live(t);
        IntPtr focus=Foreground();
        if(focus==t.hwnd)return;
#if !PILOT_WINDOW_TEST
        Require(focus!=IntPtr.Zero && Pid(focus)==Self,LostFocus);
        CheckTicket(choice,token);
        SetForegroundWindow(t.hwnd);
        for(int i=0;i<20;i++){
            var active=Foreground();
            if(active==t.hwnd)break;
            // Windows can briefly report no foreground owner during activation. Wait without
            // touching either window. Any other actual window still stops this action immediately.
            if(active==IntPtr.Zero&&i<5){CheckTicket(choice,token);Thread.Sleep(30);continue;}
            Require(active==focus,LostFocus);
            CheckTicket(choice,token);
            if(i==6){Live(t);AutomationElement.FromHandle(t.hwnd).SetFocus();}
            Thread.Sleep(30);
        }
#endif
        Require(Foreground()==t.hwnd,LostFocus);
    }
    static void VerifyHit(Match m){
        // Hit testing never clicks. The actual action uses only the exact re-resolved UIA pattern.
        var item=m.item;
        var b=item.bounds;
        var xy=new XY{x=(int)(b.Left+b.Width/2),y=(int)(b.Top+b.Height/2)};
        Require(GetAncestor(WindowFromPoint(xy),2)==item.target.hwnd,"The selected control is covered. Move other windows and try again.");
        var top=AutomationElement.FromPoint(new Point(xy.x,xy.y));
        for(int n=0;n<=MaxDepth && top!=null && top.Current.ProcessId==item.target.pid;n++){
            if(Automation.Compare(top,m.element))return;
            if(top.Current.NativeWindowHandle==item.target.hwnd.ToInt32())break;
            top=TreeWalker.RawViewWalker.GetParent(top);
        }
        Require(false,Changed);
    }
    static void ValidateText(Choice item,string value){
        if(item.kind!="fill"){Require(String.IsNullOrEmpty(value),"Only a text field accepts a value.");return;}
        int limit=item.target.sample?(item.label=="Project"?96:item.label=="Task"?120:160):160;
        Require(!String.IsNullOrWhiteSpace(value) && value.Length<=limit && value.Trim()==value &&
            Ordinary.IsMatch(value) && !Personal.IsMatch(value) && !Sensitive.IsMatch(value) &&
            !value.Contains("//") && !value.Contains("../"),"Enter a short, non-sensitive line of ordinary text.");
    }
    internal object Run(string id,string value){
        return Guard(delegate{
            Choice choice;int token;
            lock(gate){
                choice=Lookup(id);
                actions.Clear();token=++version;
            }
            ValidateText(choice,value);
            // Stale actions are rejected even before bringing an app forward.
            Resolve(choice);
            Focus(choice,token);
            var t=choice.target;
            int lost=0;
            using(var watch=new System.Threading.Timer(delegate(object unused){
                if(Foreground()!=t.hwnd)Interlocked.Exchange(ref lost,1);
            },null,0,20)){
                var match=Resolve(choice);
                var el=match.element;
                VerifyHit(match);
                Require(el.Current.ProcessId==t.pid && el.Current.IsEnabled && !el.Current.IsOffscreen && !el.Current.IsPassword &&
                        el.Current.BoundingRectangle==choice.bounds && Runtime(el)==choice.runtime &&
                        el.Current.ControlType.Id==choice.role && el.Current.ClassName==choice.cls &&
                        el.Current.AutomationId==choice.automation && Label(el.Current.Name)==choice.sourceLabel,Changed);
                Live(t);
                double before=0;
                if(choice.kind=="fill"){
                    var field=((ValuePattern)match.pattern).Current;
                    Require(!ProtectedEdit(el) && !field.IsReadOnly && field.Value=="","Only empty text fields can be filled.");
                }else if(choice.kind=="select")Require(!((SelectionItemPattern)match.pattern).Current.IsSelected,Changed);
                else if(choice.kind=="scrollUp" || choice.kind=="scrollDown")
                    before=((ScrollPattern)match.pattern).Current.VerticalScrollPercent;
                CheckTicket(choice,token);
                Require(Volatile.Read(ref lost)==0 && Foreground()==t.hwnd,LostFocus);
                switch(choice.kind){
                    case "fill": ((ValuePattern)match.pattern).SetValue(value);break;
                    case "click": ((InvokePattern)match.pattern).Invoke();break;
                    case "select": ((SelectionItemPattern)match.pattern).Select();break;
                    case "scrollDown": case "scrollUp":
                        ((ScrollPattern)match.pattern).Scroll(ScrollAmount.NoAmount,
                            choice.kind=="scrollDown"?ScrollAmount.LargeIncrement:ScrollAmount.LargeDecrement);break;
                    default:Require(false,Changed);break;
                }
                // Never retry an invocation. Verify the mutable controls when a state is exposed.
                Thread.Sleep(125);
                if(choice.kind=="fill")Require(!ProtectedEdit(el) && ((ValuePattern)match.pattern).Current.Value==value,Failed);
                if(choice.kind=="select")Require(((SelectionItemPattern)match.pattern).Current.IsSelected,Failed);
                if(choice.kind=="scrollDown" || choice.kind=="scrollUp"){
                    double after=((ScrollPattern)match.pattern).Current.VerticalScrollPercent;
                    Require(after>=0 && (choice.kind=="scrollDown"?after>before:after<before),Failed);
                }
                Require(Volatile.Read(ref lost)==0 && Foreground()==t.hwnd && Pid(t.hwnd)==t.pid,Failed);
                return new {label=choice.label,kind=choice.kind};
            }
        });
    }
}
}
