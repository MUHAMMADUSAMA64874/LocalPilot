// PC-wide routines live in a separate per-user encrypted snapshot. The public
// listing deliberately excludes titles, steps, selectors and recorded text.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace LocalPilotStudio {
public sealed class DesktopRoutine {
    public string id {get;set;}
    public string name {get;set;}
    public List<DesktopStep> steps {get;set;}
    public bool favorite {get;set;}
    public string updated {get;set;}
}

internal sealed class DesktopLibrary {
    const int MaxBytes=32*1024*1024;
    static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);
    static readonly byte[] Purpose=Utf8.GetBytes("LocalPilot.Studio.DesktopRoutines.v1");
    readonly string directory,path;
    readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=MaxBytes,RecursionLimit=20};
    sealed class LibraryError : InvalidOperationException {
        internal LibraryError(string message):base(message){}
    }
    sealed class Snapshot {
        public int version {get;set;}
        public List<DesktopRoutine> saved {get;set;}
    }

    internal DesktopLibrary(string data){
        try{
            if(String.IsNullOrWhiteSpace(data)||data.StartsWith(@"\\")||!Path.IsPathRooted(data))
                throw new IOException();
            directory=Path.GetFullPath(data).TrimEnd('\\');
            if(directory.Length<4 || directory.IndexOf(':',2)>=0)throw new IOException();
            path=Path.Combine(directory,"desktop-routines.dpapi");
            CheckPath();
            Directory.CreateDirectory(directory);
            CheckPath();
        }catch(Exception){throw new LibraryError("Use a local, writable LocalPilot data folder.");}
    }
    void CheckPath(){
        for(var d=new DirectoryInfo(directory);d!=null;d=d.Parent)
            if(d.Exists && (d.Attributes&FileAttributes.ReparsePoint)!=0)throw new IOException();
        if(Directory.Exists(path)||(File.Exists(path)&&(File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0))
            throw new IOException();
    }
    static string Clean(string name){
        const string message="Enter a one-line routine name of up to 80 characters.";
        if(String.IsNullOrWhiteSpace(name)||name.Any(c=>Char.IsControl(c)||(c>='\u202a'&&c<='\u202e')||
            (c>='\u2066'&&c<='\u2069')||c=='\u2028'||c=='\u2029'))throw new LibraryError(message);
        string value;
        try{value=name.Trim().Normalize(NormalizationForm.FormC);}
        catch(ArgumentException){throw new LibraryError(message);}
        if(value.Length<1||value.Length>80)throw new LibraryError(message);
        return value;
    }
    static bool ValidId(string id){
        Guid parsed;
        return id!=null&&id.Length==35&&id.StartsWith("pc-",StringComparison.Ordinal)&&
               Guid.TryParseExact(id.Substring(3),"N",out parsed)&&id=="pc-"+parsed.ToString("N");
    }
    static void Validate(List<DesktopStep> steps){
        if(steps==null||steps.Count<1||steps.Count>200)
            throw new LibraryError("Record between 1 and 200 supported steps.");
        try{
            foreach(var step in steps){
                if(step==null||String.IsNullOrWhiteSpace(step.app))throw new InvalidDataException();
                DesktopSteps.Validate(step);
            }
        }catch(Exception){throw new LibraryError("A desktop step is invalid. Review the recording and try again.");}
    }
    Snapshot Load(){
        if(!File.Exists(path))return new Snapshot{version=1,saved=new List<DesktopRoutine>()};
        byte[] clear=null;
        try{
            long length=new FileInfo(path).Length;
            if(length<=0||length>MaxBytes)throw new InvalidDataException();
            clear=ProtectedData.Unprotect(File.ReadAllBytes(path),Purpose,DataProtectionScope.CurrentUser);
            var state=json.Deserialize<Snapshot>(Utf8.GetString(clear));
            if(state==null||state.version!=1||state.saved==null)throw new InvalidDataException();
            var ids=new HashSet<string>(StringComparer.Ordinal);
            var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach(var row in state.saved){
                DateTimeOffset updated;
                if(row==null||!ValidId(row.id)||!ids.Add(row.id)||Clean(row.name)!=row.name||!names.Add(row.name)||
                    !DateTimeOffset.TryParseExact(row.updated,"o",CultureInfo.InvariantCulture,DateTimeStyles.None,out updated))
                    throw new InvalidDataException();
                Validate(row.steps);
            }
            return state;
        }catch(Exception){
            throw new LibraryError("Could not read your desktop routines. The existing file has been preserved.");
        }finally{if(clear!=null)Array.Clear(clear,0,clear.Length);}
    }
    void Commit(Snapshot state){
        byte[] clear=Utf8.GetBytes(json.Serialize(state));
        byte[] cipher;
        try{cipher=ProtectedData.Protect(clear,Purpose,DataProtectionScope.CurrentUser);}
        finally{Array.Clear(clear,0,clear.Length);}
        if(cipher.Length>MaxBytes)throw new LibraryError("Desktop routine storage is full.");
        string temp=Path.Combine(directory,"pc-"+Guid.NewGuid().ToString("N")+".tmp");
        bool created=false;
        try{
            using(var file=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None,16384,FileOptions.WriteThrough)){
                created=true;
                file.Write(cipher,0,cipher.Length);
                file.Flush(true);
            }
            CheckPath();
            if(File.Exists(path))File.Replace(temp,path,null);else File.Move(temp,path);
            created=false;
        }finally{if(created)File.Delete(temp);}
    }

    // Always reload after acquiring the mutex, including edits from another window.
    T Access<T>(bool write,Func<Snapshot,T> action){
        try{
            using(var mutex=new Mutex(false,@"Local\LocalPilot_Studio_DesktopRoutines_v1")){
                bool held;
                try{held=mutex.WaitOne(3000);}catch(AbandonedMutexException){held=true;}
                if(!held)throw new LibraryError("Another window is updating your desktop routines.");
                try{
                    CheckPath();
                    var state=Load();
                    var result=action(state);
                    if(write)Commit(state);
                    return result;
                }finally{mutex.ReleaseMutex();}
            }
        }catch(LibraryError){throw;}
        catch(Exception){throw new LibraryError("Could not access desktop routines. Check the data folder and try again.");}
    }
    static DesktopRoutine Find(Snapshot state,string id){
        var row=ValidId(id)?state.saved.FirstOrDefault(r=>r.id==id):null;
        if(row==null)throw new LibraryError("Desktop routine no longer available.");
        return row;
    }
    static string Unique(Snapshot state,string id,string name){
        string clean=Clean(name);
        if(state.saved.Any(r=>r.id!=id&&String.Equals(r.name,clean,StringComparison.OrdinalIgnoreCase)))
            throw new LibraryError("A desktop routine with this name already exists.");
        return clean;
    }
    static void Touch(Snapshot state,DesktopRoutine row){
        row.updated=DateTimeOffset.Now.ToString("o",CultureInfo.InvariantCulture);
        state.saved.Remove(row);
        state.saved.Insert(0,row);
    }
    static string AppName(DesktopStep step){
        string stem=step.app.Trim();
        if(stem.EndsWith(".exe",StringComparison.OrdinalIgnoreCase))stem=stem.Substring(0,stem.Length-4);
        switch(stem.ToUpperInvariant()){
            case "EXCEL":return "Excel";
            case "WINWORD":case "WORD":return "Word";
            case "POWERPNT":return "PowerPoint";
            case "CHROME":return "Chrome";
            case "MSEDGE":return "Edge";
            case "EXPLORER":return "File Explorer";
            case "LOCALPILOT.WORKLOG":return "Work Log";
            case "NOTEPAD":return "Notepad";
            case "CALCULATORAPP":return "Calculator";
            default:return stem.Length>0&&stem.Length<=64&&stem.IndexOfAny(Path.GetInvalidFileNameChars())<0?stem:"Desktop";
        }
    }
    static string Apps(DesktopRoutine row){
        var labels=row.steps.Select(AppName).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        return String.Join(" + ",labels.Take(3))+(labels.Count>3?" + "+(labels.Count-3)+" more":"");
    }
    internal object[] Rows(){
        return Access(false,s=>s.saved.Select(r=>(object)new {
            r.id,r.name,app=Apps(r),count=r.steps.Count,r.favorite,r.updated,desktop=true
        }).ToArray());
    }
    internal DesktopRoutine Read(string id){return Access(false,s=>Find(s,id));}
    internal string Save(string id,string name,List<DesktopStep> steps){
        return Access(true,s=>{
            var row=String.IsNullOrEmpty(id)?new DesktopRoutine{id="pc-"+Guid.NewGuid().ToString("N")}:Find(s,id);
            row.name=Unique(s,row.id,name);
            Validate(steps);
            row.steps=steps;
            Touch(s,row);
            return row.id;
        });
    }
    internal void Rename(string id,string name){
        Access(true,s=>{var row=Find(s,id);row.name=Unique(s,id,name);Touch(s,row);return true;});
    }
    internal void Favorite(string id){
        Access(true,s=>{var row=Find(s,id);row.favorite=!row.favorite;Touch(s,row);return true;});
    }
    internal void Delete(string id){
        Access(true,s=>s.saved.Remove(Find(s,id)));
    }
}
}
