// File organization is a two-step operation. Each preview is bound to the
// exact files and folders it describes. No arbitrary source or output paths.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

namespace LocalPilotStudio {
internal sealed class FileOrganizer {
    const int Limit=100;
    const string Stale="The files or folders have changed. Nothing was overwritten. Review a fresh preview.";
    const string Blocked="Choose a local, accessible folder without links or protected locations.";
    const string Corrupt="Could not read the protected undo record. It has been preserved.";
    static readonly byte[] Purpose=Encoding.UTF8.GetBytes("LocalPilot.Organizer.v1");
    static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);
    readonly JavaScriptSerializer json=new JavaScriptSerializer { MaxJsonLength=1024*1024,RecursionLimit=12 };
    readonly string journal;
    readonly Dictionary<string,string> roots=new Dictionary<string,string>(StringComparer.Ordinal);
    readonly object gate=new object();
    Plan pending;

    sealed class Problem:InvalidOperationException { internal Problem(string s):base(s){} }
    sealed class Item { public string name,group,stamp;public long revision; }
    sealed class Group { public string name,stamp;public bool created; }
    sealed class Batch {
        public string token,folder,root,identity,mode;
        public List<Item> files=new List<Item>();
        public List<Group> dirs=new List<Group>();
    }
    sealed class Plan {
        public string id,previous;
        public Batch work;
        public bool undo;
        public Stopwatch age=Stopwatch.StartNew();
    }
    static void Need(bool ok,string why){if(!ok)throw new Problem(why);}
    static bool PlainFolder(string path){
        if(String.IsNullOrEmpty(path)||!Regex.IsMatch(path,@"\A[A-Za-z]:\\"))return false;
        if(Path.GetPathRoot(path)==path||path.IndexOf(':',2)>=0)return false;
        if(new DriveInfo(Path.GetPathRoot(path)).DriveType!=DriveType.Fixed)return false;
        for(var d=new DirectoryInfo(path);d!=null;d=d.Parent)
            if(d.Exists && (d.Attributes&FileAttributes.ReparsePoint)!=0)return false;
        return true;
    }
    static string Normalize(string path){
        Need(!String.IsNullOrWhiteSpace(path)&&Regex.IsMatch(path,@"\A[A-Za-z]:\\"),Blocked);
        path=Path.GetFullPath(path).TrimEnd('\\');
        Need(path.Length>3&&PlainFolder(path),Blocked);
        return path;
    }
    static string StatePath(string data){
        try{
            string dir=Normalize(data);
            Need(dir.StartsWith(Profile.Project+@"\",StringComparison.OrdinalIgnoreCase),Blocked);
            Directory.CreateDirectory(dir);
            Need(PlainFolder(dir),Blocked);
            return Path.Combine(dir,"organizer.dpapi");
        }catch(Exception){throw new Problem(Blocked);}
    }
#if STUDIO_TEST || ORGANIZER_TEST || ORGANIZER_FLOW
    internal FileOrganizer(string data):this(data,Path.Combine(data,"organizer-fixture")){}
    internal FileOrganizer(string data,string testRoot){
        string scope=Normalize(testRoot);
        Need(scope.StartsWith(Profile.Project+@"\target\",StringComparison.OrdinalIgnoreCase),Blocked);
        Need(Normalize(data).StartsWith(Profile.Project+@"\target\",StringComparison.OrdinalIgnoreCase),Blocked);
        journal=StatePath(data);
        foreach(string key in new[]{"desktop","documents","downloads","demo"}){
            roots[key]=Normalize(Path.Combine(scope,key));
            Directory.CreateDirectory(roots[key]);
        }
    }
    internal void ExpireForTest(){lock(gate){pending=null;}}
#else
    internal FileOrganizer(string data){
        journal=StatePath(data);
        roots["desktop"]=Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        roots["documents"]=Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        roots["downloads"]=Profile.Downloads();
        roots["demo"]=Path.Combine(Profile.Project,@"desktop\organizer-demo");
    }
#endif
    static string Display(string key){
        switch(key){
            case "desktop":return "Desktop";
            case "documents":return "Documents";
            case "downloads":return "Downloads";
            case "demo":return "Practice folder";
            default:throw new Problem(Blocked);
        }
    }
    string Root(string key,bool seed){
        string path;
        if(key==null||!roots.TryGetValue(key,out path))throw new Problem(Blocked);
        path=Normalize(path);
        if(seed && key=="demo"){
            Directory.CreateDirectory(path);
            Need(PlainFolder(path),Blocked);
            Seed(path);
        }
        Need(Directory.Exists(path)&&PlainFolder(path),Blocked);
        return path;
    }
    static void Seed(string path){
        // An existing practice folder is left alone, even if only the marker remains.
        if(Directory.EnumerateFileSystemEntries(path).Any())return;
        var examples=new Dictionary<string,byte[]>{
            {"Project notes.txt",Utf8.GetBytes("Practice files for LocalPilot.\r\n")},
            {"Reading list.md",Utf8.GetBytes("# Reading list\r\n- Weekly review\r\n")},
            {"Meeting notes.rtf",Utf8.GetBytes(@"{\rtf1\ansi Example meeting notes.}")},
            {"Items.csv",Utf8.GetBytes("Item,Quantity\r\nPaper,2\r\nFolders,4\r\n")},
            {"Supplies.csv",Utf8.GetBytes("Item,Count\r\nMarkers,3\r\n")},
            {"Green swatch.bmp",new byte[]{66,77,58,0,0,0,0,0,0,0,54,0,0,0,40,0,0,0,1,0,0,0,1,0,0,0,1,0,24,0,0,0,0,0,4,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,80,100,10,0}},
            {"Practice report.pdf",SamplePdf()},
            {".localpilot-samples-v1",new byte[0]}
        };
        foreach(var pair in examples)
            using(var f=new FileStream(Path.Combine(path,pair.Key),FileMode.CreateNew,FileAccess.Write,FileShare.None))
                f.Write(pair.Value,0,pair.Value.Length);
    }
    static byte[] SamplePdf(){
        string stream="BT /F1 20 Tf 60 700 Td (LocalPilot practice report) Tj ET";
        string[] parts={"<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+stream.Length+" >>\nstream\n"+stream+"\nendstream"};
        string pdf="%PDF-1.4\n",xref="xref\n0 6\n0000000000 65535 f \n";
        for(int i=0;i<parts.Length;i++){
            xref+=pdf.Length.ToString("D10",CultureInfo.InvariantCulture)+" 00000 n \n";
            pdf+=(i+1)+" 0 obj\n"+parts[i]+"\nendobj\n";
        }
        return Encoding.ASCII.GetBytes(pdf+xref+"trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n"+pdf.Length+"\n%%EOF\n");
    }
    static bool Leaf(string s){
        if(String.IsNullOrWhiteSpace(s)||s.Length>230||s!=s.Trim()||s.StartsWith(".")||
           s.StartsWith("~")||s.EndsWith(".")||s.IndexOfAny(Path.GetInvalidFileNameChars())>=0)return false;
        if(s.Any(c=>Char.IsControl(c)||(c>='\u202a'&&c<='\u202e')||(c>='\u2066'&&c<='\u2069')))return false;
        return !Regex.IsMatch(s.Split('.')[0].TrimEnd(),@"\A(?:CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³]|CONIN\$|CONOUT\$)\z",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
    }
    static string Category(string file){
        string ext=Path.GetExtension(file).ToLowerInvariant();
        switch(ext){
            case ".pdf":return "PDFs";
            case ".png":case ".jpg":case ".jpeg":case ".gif":case ".tif":case ".tiff":case ".webp":case ".heic":case ".bmp":case ".avif":return "Images";
            case ".doc":case ".docx":case ".odt":case ".rtf":case ".txt":case ".md":return "Documents";
            case ".xls":case ".xlsx":case ".ods":case ".csv":case ".tsv":return "Spreadsheets";
            case ".ppt":case ".pptx":case ".odp":return "Presentations";
            case ".mkv":case ".mp4":case ".webm":case ".mov":case ".avi":case ".wmv":case ".m4v":return "Videos";
            case ".mp3":case ".wav":case ".m4a":case ".ogg":case ".flac":case ".aac":return "Audio";
            case ".zip":case ".rar":case ".7z":case ".gz":case ".tar":case ".bz2":case ".xz":return "Archives";
            default:return null;
        }
    }
    static string Filter(string mode){
        switch(mode){
            case "type":case "month":case "summary":case "mkdir":return null;
            case "pdf":return "PDFs";
            case "images":return "Images";
            case "documents":return "Documents";
            case "spreadsheets":return "Spreadsheets";
            case "videos":return "Videos";
            case "audio":return "Audio";
            case "archives":return "Archives";
            default:throw new Problem("Choose a file category, month, summary or new folder.");
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    struct Info {
        internal uint attributes,createdLo,createdHi,accessLo,accessHi,writeLo,writeHi,volume,sizeHi,sizeLo,links,indexHi,indexLo;
    }
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern SafeFileHandle CreateFileW(string name,uint rights,uint share,IntPtr acl,uint mode,uint flags,IntPtr template);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetFileInformationByHandle(SafeFileHandle file,out Info info);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern bool CreateDirectoryW(string name,IntPtr security);
    [StructLayout(LayoutKind.Sequential)]
    struct Basic { internal long created,accessed,written,changed;internal uint attributes; }
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetFileInformationByHandleEx(SafeFileHandle handle,int kind,out Basic info,uint length);
    static long Revision(SafeFileHandle handle){
        Basic info;
        if(!GetFileInformationByHandleEx(handle,0,out info,40)||info.changed<=0)throw new Problem(Stale);
        return info.changed;
    }
    static void VerifyFile(Item item,string path,bool refresh){
        using(var handle=Open(path,false,false)){
            Need(Stamp(handle,false)==item.stamp,Stale);
            long revision=Revision(handle);
            if(refresh)item.revision=revision;else Need(item.revision==revision,Stale);
        }
    }
    static bool Absent(string path){
        try{File.GetAttributes(path);return false;}
        catch(FileNotFoundException){return true;}
        catch(DirectoryNotFoundException){return true;}
    }
    static SafeFileHandle Open(string path,bool folder,bool changing){
        return CreateFileW(path,0x80u+(changing?0x10000u:0u),changing?1u:7u,IntPtr.Zero,3,
            0x00200000u+(folder?0x02000000u:0u),IntPtr.Zero);
    }
    static string Stamp(SafeFileHandle handle,bool folder){
        Info n;
        if(handle.IsInvalid||!GetFileInformationByHandle(handle,out n))throw new Problem(Stale);
        var attrs=(FileAttributes)n.attributes;
        FileAttributes blocked=FileAttributes.ReparsePoint|FileAttributes.System|FileAttributes.Hidden|FileAttributes.Offline;
        if(!folder)blocked|=FileAttributes.ReadOnly|FileAttributes.Temporary|FileAttributes.Encrypted;
        Need((attrs&blocked)==0&&((attrs&FileAttributes.Directory)!=0)==folder&&
            (folder||n.links==1)&&(n.indexLo|n.indexHi)!=0,Stale);
        string id=String.Format(CultureInfo.InvariantCulture,"{0:x8}{1:x8}{2:x8}{3:x8}{4:x8}",n.volume,n.indexHi,n.indexLo,n.createdHi,n.createdLo);
        if(folder)return id;
        // NTFS name tunneling can replace the creation timestamp on rename.
        // The volume and full file index stay attached to the source handle.
        return id.Substring(0,24)+String.Format(CultureInfo.InvariantCulture,"{0:x8}{1:x8}{2:x8}{3:x8}{4:x8}",n.writeHi,n.writeLo,n.sizeHi,n.sizeLo,n.attributes);
    }
    static string Stamp(string path,bool folder){
        using(var h=Open(path,folder,false))return Stamp(h,folder);
    }
    // Rename using the exact source handle checked here. ReplaceIfExists is
    // always false, so a last-moment destination conflict cannot be overwritten.
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool SetFileInformationByHandle(SafeFileHandle handle,int kind,IntPtr info,uint length);
    static void Move(Batch b,Item file,bool reverse){
        string group=Path.Combine(b.root,file.group);
        string from=Path.Combine(reverse?group:b.root,file.name);
        string to=Path.Combine(reverse?b.root:group,file.name);
        Need(PlainFolder(b.root)&&Stamp(b.root,true)==b.identity&&Stamp(group,true)==b.dirs.Single(g=>g.name==file.group).stamp,Stale);
        Need(Absent(to),Stale);
        using(var handle=Open(from,false,true)){
            Need(Stamp(handle,false)==file.stamp && (file.revision==0||Revision(handle)==file.revision),Stale);
            byte[] name=Encoding.Unicode.GetBytes(to);
            int offset=2*IntPtr.Size;
            int size=offset+4+name.Length+2;
            IntPtr info=Marshal.AllocHGlobal(size);
            try{
                Marshal.WriteIntPtr(info,IntPtr.Zero);
                Marshal.WriteIntPtr(info,IntPtr.Size,IntPtr.Zero);
                Marshal.WriteInt32(info,offset,name.Length);
                Marshal.Copy(name,0,IntPtr.Add(info,offset+4),name.Length);
                Marshal.WriteInt16(info,size-2,0);
                Need(SetFileInformationByHandle(handle,3,info,(uint)size),Stale);
                file.revision=0; // Refresh after closing the rename handle.
            }finally{Marshal.FreeHGlobal(info);}
        }
    }
    static bool ValidNewName(string name){
        return Leaf(name)&&name.Length<=56&&Regex.IsMatch(name,@"\A[\p{L}\p{M}\p{Nd} _-]+\z");
    }
    static string NewId(){return Guid.NewGuid().ToString("N");}
    Batch Load(){
        byte[] clear=null;
        try{
            Need(PlainFolder(Path.GetDirectoryName(journal)),Corrupt);
            if(Absent(journal))return null;
            var f=new FileInfo(journal);
            Need((f.Attributes&FileAttributes.ReparsePoint)==0&&f.Length>0&&f.Length<1024*1024,Corrupt);
            clear=ProtectedData.Unprotect(File.ReadAllBytes(journal),Purpose,DataProtectionScope.CurrentUser);
            var b=json.Deserialize<Batch>(Utf8.GetString(clear));
            Need(b!=null&&b.token!=null&&b.token.Length==32&&roots.ContainsKey(b.folder)&&
                b.mode!="summary"&&b.dirs!=null&&b.dirs.Count>0&&b.dirs.Count<=Limit&&b.files!=null&&b.files.Count<=Limit,Corrupt);
            Filter(b.mode);
            Need(b.dirs.All(d=>ValidNewName(d.name)&&!String.IsNullOrEmpty(d.stamp))&&
                 b.files.All(x=>Leaf(x.name)&&Category(x.name)!=null&&b.dirs.Any(d=>d.name==x.group)&&!String.IsNullOrEmpty(x.stamp)),Corrupt);
            Need(b.mode=="mkdir"?b.dirs.Count==1&&b.files.Count==0&&b.dirs[0].created:b.files.Count>0,Corrupt);
            return b;
        }catch(Exception){throw new Problem(Corrupt);}
        finally{if(clear!=null)Array.Clear(clear,0,clear.Length);}
    }
    void Commit(Batch b){
        Need(PlainFolder(Path.GetDirectoryName(journal)),Corrupt);
        if(File.Exists(journal))Need((File.GetAttributes(journal)&FileAttributes.ReparsePoint)==0,Corrupt);
        if(b==null){File.Delete(journal);return;}
        byte[] clear=Utf8.GetBytes(json.Serialize(b)),cipher;
        try{cipher=ProtectedData.Protect(clear,Purpose,DataProtectionScope.CurrentUser);}
        finally{Array.Clear(clear,0,clear.Length);}
        Need(cipher.Length<1024*1024,"Undo record too large. Choose fewer files.");
        string temp=journal+"."+NewId()+".tmp";
        bool made=false;
        try{
            using(var stream=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None,8192,FileOptions.WriteThrough)){
                made=true;stream.Write(cipher,0,cipher.Length);stream.Flush(true);
            }
            if(File.Exists(journal))File.Replace(temp,journal,null);else File.Move(temp,journal);
            made=false;
        }finally{if(made)File.Delete(temp);}
    }
    T Access<T>(Func<T> fn){
        try{
            using(var sync=new Mutex(false,@"Local\LocalPilot_Organizer_v1")){
                bool held;
                try{held=sync.WaitOne(3000);}catch(AbandonedMutexException){held=true;}
                Need(held,"Another window is organizing files. Try again in a moment.");
                try{return fn();}finally{sync.ReleaseMutex();}
            }
        }catch(Problem){throw;}
        catch(OperationCanceledException){throw new Problem("File operation stopped.");}
        catch(Exception){throw new Problem("Could not access the folder or undo record. Check permissions and close any files in use.");}
    }
    internal bool CanUndo {get{try{return Access(()=>Load()!=null);}catch(Exception){return false;}}}
    internal void Clear(){lock(gate){pending=null;}}

    static void Collect(Batch b,string filter,out int total,out int skipped,out Dictionary<string,int> counts){
        total=skipped=0;
        counts=new Dictionary<string,int>();
        var names=Directory.EnumerateFileSystemEntries(b.root).Take(5001).ToList();
        Need(names.Count<=5000,"This folder contains over 5,000 items. Choose a smaller folder.");
        foreach(string source in names.OrderBy(s=>s,StringComparer.OrdinalIgnoreCase)){
            string name=Path.GetFileName(source);
            if(name==".localpilot-samples-v1")continue;
            try{
                string kind=Category(name);
                if(!Leaf(name)||kind==null||(filter!=null&&kind!=filter)){skipped++;continue;}
                string stamp;long revision;
                using(var handle=Open(source,false,false)){
                    stamp=Stamp(handle,false);revision=Revision(handle);
                }
                if(b.mode=="month")kind=File.GetLastWriteTime(source).ToString("yyyy-MM",CultureInfo.InvariantCulture);
                if(b.mode!="summary"){
                    if(b.files.Count>=Limit){skipped++;continue;}
                    string dir=Path.Combine(b.root,kind);
                    string dest=Path.Combine(dir,name);
                    if(dest.Length>=248){skipped++;continue;}
                    Group group=b.dirs.FirstOrDefault(d=>d.name==kind);
                    if(group==null){
                        bool create=Absent(dir);
                        group=new Group{name=kind,created=create,stamp=create?null:Stamp(dir,true)};
                    }
                    if(!group.created&&!Absent(dest)){skipped++;continue;}
                    if(!b.dirs.Contains(group))b.dirs.Add(group);
                    b.files.Add(new Item{name=name,group=kind,stamp=stamp,revision=revision});
                }
                if(!counts.ContainsKey(kind))counts[kind]=0;
                counts[kind]++;total++;
            }catch(Problem){skipped++;}
            catch(UnauthorizedAccessException){skipped++;}
            catch(IOException){skipped++;}
            catch(ArgumentException){skipped++;}
        }
    }
    void Check(Batch b,bool undo){
        Need(Root(b.folder,false)==b.root&&Stamp(b.root,true)==b.identity,Stale);
        foreach(var d in b.dirs){
            string dir=Path.Combine(b.root,d.name);
            if(!undo&&d.created)Need(Absent(dir),Stale);
            else Need(Stamp(dir,true)==d.stamp,Stale);
            if(undo&&b.mode=="mkdir")Need(!Directory.EnumerateFileSystemEntries(dir).Any(),"This folder is no longer empty. Its contents were preserved.");
        }
        foreach(var x in b.files){
            string original=Path.Combine(b.root,x.name),organized=Path.Combine(b.root,x.group,x.name);
            VerifyFile(x,undo?organized:original,false);
            Need(Absent(undo?original:organized),Stale);
        }
    }
    internal object Preview(string folder,string mode,string value){
        Clear();
        return Access<object>(()=>{
            Batch previous=Load();
            bool undo=mode=="undo";
            int total=0,skipped=0;
            Batch b;
            var counts=new Dictionary<string,int>();
            if(undo){
                Need(previous!=null,"No saved file organization to undo.");
                b=previous;Check(b,true);
                total=b.mode=="mkdir"?1:b.files.Count;
                counts[Display(b.folder)]=total;
            }else{
                string filter=Filter(mode);
                if(mode=="mkdir")Need(ValidNewName(value),"Enter a new folder name up to 56 characters using letters, digits, spaces, hyphens or underscores.");
                string path=Root(folder,true);
                b=new Batch{token=NewId(),folder=folder,root=path,identity=Stamp(path,true),mode=mode};
                if(mode=="mkdir"){
                    string dest=Path.Combine(path,value);
                    Need(dest.Length<248&&Absent(dest),"That name is already used or the path is too long.");
                    b.dirs.Add(new Group{name=value,created=true});
                    total=1;counts[value]=1;
                }else Collect(b,filter,out total,out skipped,out counts);
            }
            var label=Display(b.folder);
            var moves=b.files.Select(x=>new { name=x.name,to=undo?label:x.group }).ToList();
            if(b.mode=="mkdir")moves.Add(new { name=b.dirs[0].name,to=label });
            string token="";
            if(total>0&&mode!="summary"){
                token=NewId();
                lock(gate){pending=new Plan{id=token,previous=previous==null?null:previous.token,work=b,undo=undo};}
            }
            return new {id=token,folder=label,mode=mode,total=total,skipped=skipped,moves=moves.ToArray(),
                groups=counts.Select(p=>new {name=p.Key,count=p.Value}).ToArray(),canUndo=previous!=null,
                limit=Limit,undoMode=undo?b.mode:"",folderId=b.folder};
        });
    }
    static void Stop(Func<bool> cancelled){
        if(cancelled!=null&&cancelled())throw new OperationCanceledException();
    }
    static void RemoveIfEmpty(Batch b,Group d){
        if(!d.created||d.stamp==null)return;
        string path=Path.Combine(b.root,d.name);
        Need(PlainFolder(b.root)&&Stamp(b.root,true)==b.identity&&Stamp(path,true)==d.stamp,Stale);
        if(!Directory.EnumerateFileSystemEntries(path).Any())Directory.Delete(path,false);
    }
    internal object Apply(string id,Func<bool> cancelled){
        Plan p;
        lock(gate){p=pending;pending=null;}
        Need(p!=null && !String.IsNullOrEmpty(id) && p.id==id,"This preview is no longer available. Preview again.");
        return Access<object>(()=>{
            Need(p.age.Elapsed<TimeSpan.FromMinutes(2),"Preview expired. Review the files again.");
            var b=p.work;
            var previous=Load();
            Need((previous==null?null:previous.token)==p.previous,Stale);
            Stop(cancelled);
            Check(b,p.undo);
            var done=new List<Item>();
            try{
                if(!p.undo)foreach(var d in b.dirs.Where(x=>x.created)){
                    Stop(cancelled);
                    string dest=Path.Combine(b.root,d.name);
                    Need(PlainFolder(b.root)&&Stamp(b.root,true)==b.identity&&CreateDirectoryW(dest,IntPtr.Zero),Stale);
                    d.stamp=Stamp(dest,true);
                }
                foreach(var x in b.files){
                    Stop(cancelled);
                    Move(b,x,p.undo);
                    done.Add(x);
                    VerifyFile(x,Path.Combine(p.undo?b.root:Path.Combine(b.root,x.group),x.name),true);
                }
                Stop(cancelled);
                if(p.undo&&b.mode=="mkdir"){
                    // Only remove the exact empty folder created by this batch.
                    Check(b,true);
                    Commit(null);
                    try{Directory.Delete(Path.Combine(b.root,b.dirs[0].name),false);}
                    catch(Exception){Commit(previous);throw;}
                }else{
                    if(!p.undo)Check(b,true);
                    Commit(p.undo?null:b);
                }
            }catch(Exception){
                bool complete=true;
                for(int i=done.Count-1;i>=0;i--){
                    try{
                        var x=done[i];Move(b,x,!p.undo);
                        VerifyFile(x,Path.Combine(p.undo?Path.Combine(b.root,x.group):b.root,x.name),true);
                    }catch(Exception){complete=false;}
                }
                if(p.undo&&done.Count!=0&&complete)try{Commit(b);}catch(Exception){complete=false;}
                if(!p.undo)foreach(var d in b.dirs)try{RemoveIfEmpty(b,d);}catch(Exception){complete=false;}
                Need(complete,"Some changes could not be reversed. Check both folders before continuing.");
                throw;
            }
            if(p.undo&&b.mode!="mkdir")
                foreach(var d in b.dirs)try{RemoveIfEmpty(b,d);}catch(Exception){/* Preserve occupied folders. */}
            return new {completed=b.mode=="mkdir"?1:done.Count,canUndo=!p.undo,folder=Display(b.folder)};
        });
    }
}
}
