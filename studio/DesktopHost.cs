using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Windows;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace LocalPilotStudio{
internal sealed partial class Studio{
    readonly DesktopRecorder desktop=new DesktopRecorder();
    readonly DesktopLibrary pcLibrary;
    List<DesktopStep> captured;
    bool across,compactRecording,originalTop;
    Rect restore;
    WindowState originalState;
    double minW,minH;

    // The main window itself becomes the recording strip. No second app or popup.
    void RecordingView(bool show){
        if(show==compactRecording)return;
        if(show){
            originalState=WindowState;
            if(originalState!=WindowState.Normal)WindowState=WindowState.Normal;
            restore=new Rect(Left,Top,Width,Height);
            minW=MinWidth;minH=MinHeight;originalTop=Topmost;
            var area=SystemParameters.WorkArea;
            MinWidth=344;MinHeight=126;
            Width=Math.Min(area.Width-20,466);Height=145;
            Top=area.Bottom-Height-12;Left=area.Right-Width-12;Topmost=true;
            Title=StudioTitle+"   ·   Recording";
        }else{
            WindowState=WindowState.Normal;
            Topmost=originalTop;
            MinWidth=minW;MinHeight=minH;
            Left=restore.Left;Top=restore.Top;Width=restore.Width;Height=restore.Height;
            WindowState=originalState;Title=StudioTitle;
        }
        compactRecording=show;
    }
    object Combined(){
        var baseState=(Map)Decode(Json().Serialize(library.State()));
        var saved=new List<object>();
        var stars=new List<object>((object[])baseState["stars"]);
        foreach(var row in pcLibrary.Rows()){
            saved.Add(row);
            var dict=(Map)Decode(Json().Serialize(row));
            if(Flag(dict,"favorite"))stars.Add(Field(dict,"id"));
        }
        saved.AddRange(((object[])baseState["saved"]).Where(x=>Field((Map)x,"app")!="LocalPilot.WorkLog"));
        return new {saved,stars,history=baseState["history"]};
    }
    static object Summarize(List<DesktopStep> steps){
        return new {desktop=true,steps=steps.Select((s,i)=>new {index=i,s.app,s.kind,s.label,s.value,s.x,s.y,s.delay}).ToArray()};
    }
    static int Number(Map m,string field){
        object v;if(!m.TryGetValue(field,out v)||!(v is int))throw new InvalidOperationException("Invalid step number.");
        return (int)v;
    }
    // Rebuild only from the original targets held by this process. The web layer
    // cannot supply an executable, window handle, selector or click coordinates.
    object SavePC(Map m,string id,string name){
        var source=id.Length==0?captured:pcLibrary.Read(id).steps;
        object items;object[] rows;
        if(source==null||!m.TryGetValue("edits",out items)||(rows=items as object[])==null||rows.Length<1||rows.Length>200)
            throw new InvalidOperationException("Keep between 1 and 200 steps.");
        var final=new List<DesktopStep>();
        int last=-1;
        foreach(var raw in rows){
            Map row=raw as Map;
            if(row==null)throw new InvalidOperationException("Check the steps.");
            int index=Number(row,"index");
            if(index<0||index>=source.Count||index<last)throw new InvalidOperationException("The recording changed. Review it again.");
            var s=Json().Deserialize<DesktopStep>(Json().Serialize(source[index]));
            string kind=Field(row,"kind");
            if(kind=="text"||kind=="key"){
                if(s.kind!="click"&&s.kind!="double"&&s.kind!="text"&&s.kind!="key")
                    throw new InvalidOperationException("Select a text field first.");
                if(final.Count==0 || final[final.Count-1].identity!=s.identity || final[final.Count-1].guard!=s.guard || final[final.Count-1].x!=s.x || final[final.Count-1].y!=s.y)
                    throw new InvalidOperationException("Keep text and keys directly after their matching field.");
                s.kind=kind;s.value=Field(row,"value");
            }else if(index==last||kind!=s.kind)throw new InvalidOperationException("Review the recorded clicks again.");
            s.delay=Number(row,"delay");DesktopSteps.Validate(s);final.Add(s);last=index;
        }
        string saved=pcLibrary.Save(id,name,final);
        captured=null;return saved;
    }
    object PlayPC(string id){
        var r=pcLibrary.Read(id);
        int attempted=0;bool ok=false;
        DesktopSteps.Reset();
        try{
            bool acquired;
            using(var mutex=new Mutex(false,@"Local\LocalPilot_Notepad_Phase1",out acquired)){
                if(!acquired)throw new InvalidOperationException("Another desktop task is running.");
                foreach(var s in r.steps){
                    if(cancelled)throw new OperationCanceledException("Stopped.");
                    int current=attempted++;
                    Dispatcher.InvokeAsync(()=>Event("step",current));
                    try{DesktopSteps.Run(s,()=>cancelled);}
                    catch(OperationCanceledException){throw new OperationCanceledException("Stopped at step "+attempted+".");}
                    catch(InvalidOperationException ex){throw new InvalidOperationException("Step "+attempted+" · "+s.app+" — "+ex.Message);}
                }
            }
            ok=true;return null;
        }finally{DesktopSteps.Reset();Log(r.name,"Desktop",ok,attempted);}
    }
    object DesktopRequest(string op,Map m,string id,string name){
        switch(op){
            case "start":captured=null;desktop.Start();return null;
            case "pcPause":desktop.Pause(Flag(m,"on"));return desktop.Status();
            case "finish":{
                captured=desktop.Stop(false);
                var status=(Map)Decode(Json().Serialize(desktop.Status()));
                return new {routine=Summarize(captured),skipped=status["skipped"],warning=Field(status,"error")};
            }
            case "discard":desktop.Stop(true);captured=null;return null;
            case "pcSave":return SavePC(m,id,name);
            case "star":pcLibrary.Favorite(id);return null;
            case "details":return Summarize(pcLibrary.Read(id).steps);
            case "renamed":pcLibrary.Rename(id,name);return null;
            case "delete":pcLibrary.Delete(id);return null;
            case "play":return PlayPC(id);
            default:throw new InvalidOperationException("Unknown recording action.");
        }
    }
}
}
