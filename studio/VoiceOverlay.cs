using System;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Runtime.InteropServices;
using System.Windows.Threading;
namespace LocalPilotStudio {
internal sealed class VoiceApproval {
    internal readonly string Id,Caption,Action,Items;
    readonly DateTime until;
    bool granted,used;
    // The native overlay resolves its own ordered labels from the actual launch IDs.
    // Never authorize an unrelated title supplied by the WebView.
    static string LaunchName(string id){
        switch(id){
            case "downloads":return "Downloads";
            case "documents":return "Documents";
            case "desktop":return "Desktop";
            case "pictures":return "Pictures";
            case "music":return "Music";
            case "videos":return "Videos";
            case "drafts":return "Saved drafts";
            case "calculator":return "Calculator";
            case "explorer":return "File Explorer";
            case "paint":return "Paint";
            case "notepad":return "Notepad";
            case "chrome":return "Google Chrome";
            case "edge":return "Microsoft Edge";
            case "settings":return "Settings";
            case "display":return "Display settings";
            case "sound":return "Sound settings";
            case "spreadsheet":return "LibreOffice Calc";
            case "writer":return "LibreOffice Writer";
            case "impress":return "LibreOffice Impress";
            case "word":return "Word";
            case "excel":return "Excel";
            case "powerpoint":return "PowerPoint";
            default:throw new InvalidOperationException("Review the action in LocalPilot.");
        }
    }
    internal VoiceApproval(string id,string caption,string action,string items){
        Guid token;
        if(!Guid.TryParse(id,out token)||String.IsNullOrEmpty(caption)||caption.Length>1300||
            (action!="pilotOpen"&&action!="pilotBatch"))throw new InvalidOperationException("Review the action in LocalPilot.");
        var ids=(items??"").Split(',');
        if(ids.Length>4||(action=="pilotOpen")!=(ids.Length==1))
            throw new InvalidOperationException("Review the action in LocalPilot.");
        string expected=ids.Length==1
            ?LaunchName(ids[0])+"\n"+(ids[0]=="edge"||ids[0]=="chrome"?"Start the browser with a blank tab.":"Open on this PC.")
            :"Open in order\n"+String.Join("\n",ids.Select((item,i)=>(i+1).ToString(System.Globalization.CultureInfo.InvariantCulture)+". "+LaunchName(item)));
        if(!String.Equals(caption,expected,StringComparison.Ordinal))
            throw new InvalidOperationException("The preview does not match the requested action.");
        Id=id;Caption=expected;Action=action;Items=items;until=DateTime.UtcNow.AddMinutes(2);
    }
    internal bool Valid {get{return !used&&DateTime.UtcNow<until;}}
    internal void Grant(){if(Valid)granted=true;}
    internal bool Consume(string id,string action,string items,string value){
        bool allowed=Valid&&granted&&id==Id&&action==Action&&items==Items&&value=="";
        used=true;return allowed;
    }
}
// Always on top without taking keyboard focus from the user's working window.
internal sealed class VoiceOverlay : Window {
    [DllImport("user32.dll")]static extern IntPtr GetWindowLongPtr(IntPtr hwnd,int index);
    [DllImport("user32.dll")]static extern IntPtr SetWindowLongPtr(IntPtr hwnd,int index,IntPtr value);
    readonly TextBlock status=new TextBlock{FontWeight=FontWeights.SemiBold,FontSize=13},
        transcript=new TextBlock{FontSize=13,TextTrimming=TextTrimming.CharacterEllipsis},
        plan=new TextBlock{TextWrapping=TextWrapping.Wrap,FontSize=14,Margin=new Thickness(0,4,0,8)};
    readonly Button review=new Button(),approve=new Button(),stop=new Button();
    readonly StackPanel details=new StackPanel();
    readonly Border frame=new Border();
    readonly TextBlock dot=new TextBlock{FontSize=21,VerticalAlignment=VerticalAlignment.Center,Margin=new Thickness(0,0,10,0)};
    readonly Action cancel;readonly Action<string> confirm;
    readonly DispatcherTimer timer=new DispatcherTimer{Interval=TimeSpan.FromMilliseconds(300)};
    internal VoiceApproval Approval;
    internal Func<bool> Keep;
    DateTime hide;
    string locale="en";
    internal string T(string en,string roman,string ur){return locale=="ur"?ur:locale=="roman"?roman:en;}
    // The same colours as the main window.
    static Brush Tone(byte r,byte g,byte b){var brush=new SolidColorBrush(Color.FromRgb(r,g,b));brush.Freeze();return brush;}
    internal void Theme(string language,bool dark){
        locale=language;
        FlowDirection=language=="ur"?FlowDirection.RightToLeft:FlowDirection.LeftToRight;
        frame.Background=dark?Tone(27,35,55):Tone(255,255,255);
        frame.BorderBrush=dark?Tone(117,130,157):Tone(131,145,170);
        Foreground=dark?Tone(233,237,248):Tone(23,32,58);
        status.Foreground=dark?Tone(245,184,51):Tone(41,69,176);
        stop.Content=T("Stop","Roko","روکیں");review.Content=T("Review","Dekhein","دیکھیں");approve.Content=T("Approve","Manzoor","منظور");
    }
    internal VoiceOverlay(Action cancel,Action<string> confirm){
        this.cancel=cancel;this.confirm=confirm;
        Width=420;Height=64;WindowStyle=WindowStyle.None;ResizeMode=ResizeMode.NoResize;
        ShowInTaskbar=false;ShowActivated=false;Topmost=true;Focusable=false;
        AllowsTransparency=true;Background=Brushes.Transparent;
        var dock=new DockPanel{Height=54};
        foreach(var button in new[]{stop,review,approve}){
            button.Focusable=false;button.IsTabStop=false;button.Height=32;button.Padding=new Thickness(10,1,10,1);
            button.Margin=new Thickness(4,0,0,0);button.VerticalAlignment=VerticalAlignment.Center;
            button.Background=Tone(233,238,250);button.BorderThickness=new Thickness(0);button.Foreground=Tone(23,32,58);
        }
        stop.Background=Tone(251,232,235);stop.Foreground=Tone(163,36,58);
        DockPanel.SetDock(stop,Dock.Right);dock.Children.Add(stop);
        DockPanel.SetDock(review,Dock.Right);dock.Children.Add(review);review.Visibility=Visibility.Collapsed;
        dock.Children.Add(dot);
        var lines=new StackPanel{VerticalAlignment=VerticalAlignment.Center};lines.Children.Add(status);lines.Children.Add(transcript);dock.Children.Add(lines);
        details.Children.Add(plan);details.Children.Add(approve);details.Visibility=Visibility.Collapsed;
        var body=new StackPanel();body.Children.Add(dock);body.Children.Add(details);
        frame.Child=body;frame.CornerRadius=new CornerRadius(14);frame.BorderThickness=new Thickness(1);frame.Padding=new Thickness(12,4,12,8);Content=frame;
        Theme("en",false);
        SourceInitialized+=delegate{
            var h=new WindowInteropHelper(this).Handle;
            SetWindowLongPtr(h,-20,new IntPtr(GetWindowLongPtr(h,-20).ToInt64()|0x08000000L|0x80L));
            if((GetWindowLongPtr(h,-20).ToInt64()&0x08000000L)==0)throw new InvalidOperationException("Cannot show microphone status.");
            HwndSource.FromHwnd(h).AddHook(delegate(IntPtr w,int msg,IntPtr a,IntPtr b,ref bool handled){
                if(msg==0x21){handled=true;return new IntPtr(3);}return IntPtr.Zero;
            });
        };
        stop.Click+=delegate{this.cancel();};
        review.Click+=delegate{Expand(details.Visibility!=Visibility.Visible);};
        approve.Click+=delegate{
            var current=Approval;
            if(current==null||!current.Valid||details.Visibility!=Visibility.Visible||current.Caption!=plan.Text)return;
            current.Grant();approve.IsEnabled=false;this.confirm(current.Id);
        };
        timer.Tick+=delegate{
            if(Approval!=null&&!Approval.Valid)Bind(null);
            if(Approval==null&&DateTime.UtcNow>hide&&(Keep==null||!Keep()))Dismiss();
        };
        Closed+=delegate{timer.Stop();};
    }
    void Position(){
        var work=SystemParameters.WorkArea;
        Left=work.Left+(work.Width-Width)/2;Top=work.Bottom-Height-24;
    }
    void Expand(bool show){
        details.Visibility=show?Visibility.Visible:Visibility.Collapsed;
        Height=show?214:64;Position();
    }
    internal void Bind(VoiceApproval item){
        Approval=item;plan.Text=item==null?"":item.Caption;
        review.Visibility=item==null?Visibility.Collapsed:Visibility.Visible;approve.IsEnabled=true;
        Expand(false);
    }
    internal void Present(string step,string text,bool recording){
        status.Text=step;transcript.Text=text??"";dot.Text=recording?"●":"◈";
        dot.Foreground=recording?Brushes.Crimson:Brushes.DodgerBlue;
        hide=DateTime.UtcNow.AddSeconds(3);Position();
        if(!IsVisible)Show();timer.Start();
    }
    internal void Dismiss(){Bind(null);timer.Stop();if(IsVisible)Hide();}
}
}
