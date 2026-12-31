// Small local action vocabulary. No generated program names, shell input, file paths or URLs.
using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Diagnostics;
using System.Collections.Generic;

namespace LocalPilotStudio {
internal sealed class PilotTools {
    readonly Dictionary<string,string> picks=new Dictionary<string,string>();
    readonly string drafts;
#if PILOT_TOOLS_TEST
    readonly Func<string,string> fixture;
#endif
    DateTime expires;
    internal PilotTools(string dir){drafts=dir;}
#if PILOT_TOOLS_TEST
    internal PilotTools(string dir,Func<string,string> root):this(dir){fixture=root;}
#endif
    static void Need(bool ok,string why){if(!ok)throw new InvalidOperationException(why);}
    string Folder(string id){
#if PILOT_TOOLS_TEST
        if(fixture!=null)return fixture(id);
#endif
        switch(id){
            case "downloads":return Profile.Downloads();
            case "desktop":return Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            case "documents":return Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
            case "pictures":return Environment.GetFolderPath(Environment.SpecialFolder.MyPictures);
            case "videos":return Environment.GetFolderPath(Environment.SpecialFolder.MyVideos);
            case "music":return Environment.GetFolderPath(Environment.SpecialFolder.MyMusic);
            case "drafts":return drafts;
            default:throw new InvalidOperationException("Choose a supported folder.");
        }
    }
    static string Existing(string path){
        Need(!String.IsNullOrEmpty(path) && path.Length>3 && path[1]==':' &&
            new DriveInfo(path.Substring(0,1)).DriveType==DriveType.Fixed,
            "This folder is outside the local drives.");
        var d=new DirectoryInfo(path);
        Need(d.Exists,"This folder is unavailable on this PC.");
        for(var n=d;n!=null;n=n.Parent)
            Need((n.Attributes&FileAttributes.ReparsePoint)==0,"Choose a local folder without links.");
        return d.FullName;
    }
    static bool Plain(FileInfo f){
        return f.Exists && (f.Attributes&(FileAttributes.Hidden|FileAttributes.System|FileAttributes.ReparsePoint|FileAttributes.Offline|FileAttributes.Directory))==0 &&
            !f.Name.Any(c=>Char.IsControl(c)||(c>=0x202a&&c<=0x202e)||(c>=0x2066&&c<=0x2069)) && f.FullName.Length<255;
    }
    internal object Files(string id,string query){
        Need(query!=null && query.Length<=100,"Use a shorter file name.");
        picks.Clear();
        var dir=new DirectoryInfo(Existing(Folder(id)));
        var list=new List<FileInfo>();
        int seen=0;
        // A spoken name can be in Urdu or Hindi while the file name is Latin. If nothing matches
        // literally, the page compares the sounds of the newest names and shows at most twelve.
        bool spoken=query.Any(c=>c>=0x600&&Char.IsLetter(c));
        var others=new List<FileInfo>();
        foreach(var file in dir.EnumerateFiles("*",SearchOption.TopDirectoryOnly)){
            if(++seen>5000)break;
            try{
                if(!Plain(file))continue;
                if(file.Name.IndexOf(query.Trim(),StringComparison.OrdinalIgnoreCase)>=0)list.Add(file);
                else if(spoken)others.Add(file);
            }catch(IOException){}catch(UnauthorizedAccessException){}
        }
        spoken=spoken&&list.Count==0;
        if(spoken)list=others;
        var rows=new List<object>();
        foreach(var f in list.OrderByDescending(p=>p.LastWriteTimeUtc).Take(spoken?400:12)){
            var token=Guid.NewGuid().ToString("N");
            picks[token]=f.FullName;
            rows.Add(new {id=token,name=f.Name,modified=f.LastWriteTime.ToString("yyyy-MM-dd HH:mm"),bytes=f.Length});
        }
        expires=DateTime.UtcNow.AddMinutes(2);
        return new {folder=dir.FullName,items=rows,total=list.Count,limited=seen>5000,spoken};
    }
    internal void Forget(){picks.Clear();}
    internal string Chosen(string id){
        string path;
        if(!picks.TryGetValue(id??"",out path)||DateTime.UtcNow>expires)throw new InvalidOperationException("Refresh the file list first.");
        var f=new FileInfo(path);
        Existing(f.DirectoryName);
        Need(Plain(f),"That file is no longer available.");
        return path;
    }
    static string Program(string sub){
        foreach(var p in new[]{Environment.SpecialFolder.ProgramFiles,Environment.SpecialFolder.ProgramFilesX86}){
            var root=Environment.GetFolderPath(p);
            if(String.IsNullOrEmpty(root))continue;
            var file=Path.Combine(root,sub);
            if(File.Exists(file))return file;
        }
        throw new InvalidOperationException("That app is not installed in the standard location.");
    }
    static string SystemProgram(string exe){return Path.Combine(Environment.SystemDirectory,exe);}
    internal ProcessStartInfo Resolve(string id,string input){
        string exe=null,args="";
        bool shell=false;
        switch(id){
            case "calculator":exe=SystemProgram("calc.exe");break;
            case "paint":exe=SystemProgram("mspaint.exe");break;
            case "notepad":exe=SystemProgram("notepad.exe");break;
            case "explorer":exe=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe");break;
            case "chrome":exe=Program(@"Google\Chrome\Application\chrome.exe");args="--new-window about:blank";break;
            case "edge":exe=Program(@"Microsoft\Edge\Application\msedge.exe");args="--new-window about:blank";break;
            case "writer":exe=Program(@"LibreOffice\program\swriter.exe");break;
            case "spreadsheet":exe=Program(@"LibreOffice\program\scalc.exe");break;
            case "impress":exe=Program(@"LibreOffice\program\simpress.exe");break;
            case "word":exe=Program(@"Microsoft Office\root\Office16\WINWORD.EXE");args="/w";break;
            case "excel":exe=Program(@"Microsoft Office\root\Office16\EXCEL.EXE");args="/x";break;
            case "powerpoint":exe=Program(@"Microsoft Office\root\Office16\POWERPNT.EXE");break;
            case "settings":exe="ms-settings:";shell=true;break;
            case "sound":exe="ms-settings:sound";shell=true;break;
            case "display":exe="ms-settings:display";shell=true;break;
            case "downloads":case "documents":case "desktop":case "pictures":case "music":case "videos":case "drafts":
                exe=Existing(Folder(id));shell=true;break;
            case "reveal":
                exe=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe");
                args="/select,\""+Chosen(input)+"\"";break;
            case "google": case "youtube":
                Need(!String.IsNullOrWhiteSpace(input) && input.Length<=240 && !input.Any(Char.IsControl),"Use a short search phrase.");
                exe=(id=="google"?"https://www.google.com/search?q=":"https://www.youtube.com/results?search_query=")+Uri.EscapeDataString(input);
                shell=true;break;
            default: throw new InvalidOperationException("Choose an available local action.");
        }
        if(!shell)Need(File.Exists(exe),"This Windows app is not available here.");
        return new ProcessStartInfo(exe,args){UseShellExecute=shell,WorkingDirectory=Environment.SystemDirectory};
    }
    internal string Draft(string text){
        Need(!String.IsNullOrWhiteSpace(text) && text.Length<=2600 && !text.Any(c=>Char.IsControl(c)&&c!='\t'&&c!='\r'&&c!='\n'),"Choose a short text reply to save.");
        Existing(Path.GetDirectoryName(drafts));
        Directory.CreateDirectory(drafts);
        var home=Existing(drafts);
        var file=Path.Combine(home,"Draft-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N").Substring(0,6)+".txt");
        using(var stream=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None))
        using(var w=new StreamWriter(stream,new UTF8Encoding(false)))w.Write(text);
        return file;
    }
    internal object Open(string id,string input){
        var p=Resolve(id,input);
        using(var launched=Process.Start(p)){
            if(!p.UseShellExecute)Need(launched!=null,"Windows could not start the app.");
        }
        return new {opened=true};
    }
}
}
