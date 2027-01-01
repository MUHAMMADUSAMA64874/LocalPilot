using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using Map=System.Collections.Generic.Dictionary<string,object>;
namespace LocalPilotStudio {
internal static class Profile {
    static readonly string[] CopyNames={"routines.dpapi","desktop-routines.dpapi","voice.setting","gemini.dpapi"};
    static readonly byte[] Purpose=Encoding.UTF8.GetBytes("LocalPilot.Runtime.v1");
    // The folder with runtime and models: next to the app in a shared copy, two levels up in a build.
    internal static readonly string Project=Find();
    static string Find(){
        string here=AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        for(string p=here;p!=null;p=Path.GetDirectoryName(p))
            if(File.Exists(Path.Combine(p,@"runtime\llama-b13368\llama-server.exe")))return p;
        return here;
    }
    // Say what to fix before the window opens. The speech and model programs need a plain path.
    internal static string Trouble(){
        if(!File.Exists(Path.Combine(Project,@"runtime\llama-b13368\llama-server.exe"))||!Directory.Exists(Path.Combine(Project,"models")))
            return "Some files are missing. Copy the whole LocalPilot folder again, with runtime and models.";
        if(System.Linq.Enumerable.Any(Project,c=>c>126)||Project.StartsWith(@"\\"))
            return @"Move the LocalPilot folder to a simple path on this PC, such as C:\LocalPilot.";
        try{
            string probe=Path.Combine(Project,"desktop","write-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(probe);Directory.Delete(probe);
        }catch(Exception){return @"LocalPilot cannot save in its folder. Move the folder to a place you can write to, such as C:\LocalPilot.";}
        return null;
    }
    [DllImport("shell32.dll")] static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid id,uint flags,IntPtr token,out IntPtr path);
    internal static string Downloads(){
        // The browser on the first PC saves here, whatever Windows calls the Downloads folder.
        if(Directory.Exists(@"D:\Downloads"))return @"D:\Downloads";
        IntPtr p;
        if(SHGetKnownFolderPath(new Guid("374DE290-123F-4565-9164-39C4925E467B"),0,IntPtr.Zero,out p)!=0)return "";
        try{return Marshal.PtrToStringUni(p);}finally{Marshal.FreeCoTaskMem(p);}
    }
    // The one place that names the release. The scripts and other sources read it.
    internal const string Number="0.10.0";
    internal const string Version="v"+Number;
    // The 40 prompts are identical. Keep one encrypted session for all patches.
    // Other settings and test fixtures remain version-specific.
    internal static string SessionRoot(string data){
        string here=Path.Combine(Project,"desktop","profiles",Version);
        return String.Equals(Path.GetFullPath(data).TrimEnd('\\'),here,StringComparison.OrdinalIgnoreCase)
            ?Path.Combine(Project,"desktop","profiles","v0.9.1"):data;
    }
    // A normal candidate has its own window, mutex, preferences and recordings.
    // Recognize exactly one directory below staging. Never use a caller-supplied
    // path as the profile root.
    internal static string BuildName(string root){
        string home=Path.GetFullPath(root).TrimEnd('\\');
        string name=Path.GetFileName(home);
        string prefix=Version+"-rc-";
        if(String.Equals(Path.GetDirectoryName(home),Path.Combine(Project,"staging"),StringComparison.OrdinalIgnoreCase)
            &&name.StartsWith(prefix,StringComparison.OrdinalIgnoreCase)
            &&System.Text.RegularExpressions.Regex.IsMatch(name.Substring(prefix.Length),@"\A[0-9a-fA-F]{12}\z"))
            return name.ToLowerInvariant();
        return Version;
    }
    internal static string UserData(string root){
        string home=Path.GetFullPath(root).TrimEnd('\\');
        if(String.Equals(home,Project,StringComparison.OrdinalIgnoreCase))return Path.Combine(home,"desktop","studio-data");
        string build=BuildName(home);
        string release=Path.Combine(Project,"staging",build);
        if(!String.Equals(home,release,StringComparison.OrdinalIgnoreCase))throw new InvalidOperationException("Start LocalPilot from its staging folder.");
        Check(home);
        string profile=Path.Combine(Project,"desktop","profiles",build);
        Check(profile);
        // Library creates the directory on first launch. Do not migrate earlier data.
        if(build!=Version)return profile;
        bool fresh=!Directory.Exists(profile);
        Directory.CreateDirectory(profile);
        if(fresh)Carry(Path.Combine(Project,"desktop","profiles"),profile);
        return profile;
    }
    // An update starts with the routines, activity and look of the newest earlier version.
    // The originals stay where they are and nothing that already exists is replaced.
    internal static int Carry(string profiles,string profile){
        int count=0;
        System.Version number;
        var earlier=Directory.GetDirectories(profiles,"v*").Where(d=>System.Version.TryParse(Path.GetFileName(d).Substring(1),out number)
            &&!String.Equals(d,profile,StringComparison.OrdinalIgnoreCase)).OrderByDescending(d=>System.Version.Parse(Path.GetFileName(d).Substring(1))).Take(4);
        foreach(string from in earlier.ToArray()){
            try{
                count+=Import(from,profile);
                string look=Path.Combine(from,"appearance.txt"),here=Path.Combine(profile,"appearance.txt");
                Check(look);
                if(File.Exists(look)&&new FileInfo(look).Length<32&&!File.Exists(here)){Atomic(here,File.ReadAllBytes(look),false);count++;}
            }catch(IOException){}catch(UnauthorizedAccessException){}
        }
        return count;
    }
    static void Check(string p){
        if(!Path.GetFullPath(p).StartsWith(Project+@"\",StringComparison.OrdinalIgnoreCase))throw new IOException("Profile path is outside LocalPilot.");
        for(string t=p;t!=null;t=Path.GetDirectoryName(t)){
            try{if((File.GetAttributes(t)&FileAttributes.ReparsePoint)!=0)throw new IOException("Linked profile item.");}
            catch(FileNotFoundException){}catch(DirectoryNotFoundException){}
        }
    }
    static void Atomic(string dest,byte[] bytes,bool replace){
        Check(dest);string temp=dest+"."+Guid.NewGuid().ToString("N")+".part";
        try{
            File.WriteAllBytes(temp,bytes);
            using(var sha=SHA256.Create()){
                var written=sha.ComputeHash(File.ReadAllBytes(temp));
                if(!System.Linq.Enumerable.SequenceEqual(written,sha.ComputeHash(bytes)))throw new IOException("Profile verification failed.");
            }
            if(replace&&File.Exists(dest))File.Replace(temp,dest,null);else File.Move(temp,dest);
        }finally{if(File.Exists(temp))File.Delete(temp);}
    }
    internal static int Import(string from,string to){
        Check(from);Check(to);
        if(String.Equals(Path.GetFullPath(from),Path.GetFullPath(to),StringComparison.OrdinalIgnoreCase))return 0;
        Directory.CreateDirectory(to);int count=0;
        foreach(string name in CopyNames){
            string src=Path.Combine(from,name),dst=Path.Combine(to,name);
            Check(src);Check(dst);
            if(!File.Exists(src)||File.Exists(dst))continue;
            if(new FileInfo(src).Length>16777216)throw new IOException("Profile item is too large.");
            Atomic(dst,File.ReadAllBytes(src),false);count++;
        }
        return count;
    }
    static string Get(Map m,string k){object v;return m!=null&&m.TryGetValue(k,out v)?v as string??"":"";}
    internal static bool Approved(Map stored,Map req){
        if(stored==null||Get(stored,"runtime")=="builtin")return false;
        foreach(string key in new[]{"runtime","model","url"})if(Get(stored,key)!=Get(req,key))return false;
        return true;
    }
    internal static void Save(string data,Map item){
        string id=Get(item,"runtime"),model=Get(item,"model"),url=Get(item,"url");
        if((id!="builtin"&&id!="atomic"&&id!="ollama"&&id!="custom")||model.Length>180||url.Length>256||
           (id!="builtin"&&String.IsNullOrWhiteSpace(model)))throw new InvalidOperationException("Select a listed local model.");
        if(id=="custom"){
            Uri u;
            if(!Uri.TryCreate(url,UriKind.Absolute,out u)||u.Scheme!="http"||!u.IsLoopback||u.UserInfo!=""||u.Query!=""||u.Fragment!="")
                throw new InvalidOperationException("Use a local server address.");
        }else url="";
        Directory.CreateDirectory(data);
        byte[] raw=Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(new {runtime=id,model,url}));
        Atomic(Path.Combine(data,"provider.dpapi"),ProtectedData.Protect(raw,Purpose,DataProtectionScope.CurrentUser),true);
    }
    internal static Map Appearance(string data,string lang=null,string theme=null){
        string path=Path.Combine(data,"appearance.txt");Check(path);
        bool chosen=true;
        if(lang==null){
            string[] pair=File.Exists(path)&&new FileInfo(path).Length<32?File.ReadAllText(path).Split('|'):new string[0];
            chosen=pair.Length==2;
            if(chosen){lang=pair[0];theme=pair[1];}
        }else{
            if((lang!="en"&&lang!="ur"&&lang!="roman")||(theme!="dark"&&theme!="light"))throw new InvalidOperationException("Invalid display settings.");
            Atomic(path,Encoding.ASCII.GetBytes(lang+"|"+theme),true);
        }
        return new Map{{"language",lang=="ur"||lang=="roman"?lang:"en"},{"theme",theme=="dark"?"dark":"light"},{"chosen",chosen}};
    }
    static string SamplePath(string data,int number){
        if(number<1||number>40)throw new InvalidOperationException("Choose a command from this session.");
        string p=Path.Combine(SessionRoot(data),"session-audio","v2","command-"+number.ToString("00",System.Globalization.CultureInfo.InvariantCulture)+".dpapi");
        Check(p);return p;
    }
    internal static int[] Samples(string data,bool delete=false){
        var done=new System.Collections.Generic.List<int>();
        for(int n=1;n<=40;n++){
            var path=SamplePath(data,n);
            if(!File.Exists(path))continue;
            if(delete)File.Delete(path);else done.Add(n);
        }
        return done.ToArray();
    }
    internal static void SaveSample(string data,int number,byte[] pcm){
        if(pcm.Length<6400||pcm.Length%2!=0)throw new InvalidOperationException("Hold the button while you speak.");
        string p=SamplePath(data,number);Directory.CreateDirectory(Path.GetDirectoryName(p));
        // 16 kHz signed mono PCM16 LE. The command index is authenticated as optional entropy.
        var purpose=Encoding.ASCII.GetBytes("LocalPilot.Session.1."+number);
        byte[] cipher=ProtectedData.Protect(pcm,purpose,DataProtectionScope.CurrentUser);
        Atomic(p,cipher,false);
    }
    internal static byte[] ReadSample(string data,int number){
        string path=SamplePath(data,number);
        return ProtectedData.Unprotect(File.ReadAllBytes(path),Encoding.ASCII.GetBytes("LocalPilot.Session.1."+number),DataProtectionScope.CurrentUser);
    }
    internal static void DeleteSample(string data,int number){File.Delete(SamplePath(data,number));}
    internal static Map Read(string data){
        try{
            string p=Path.Combine(data,"provider.dpapi");Check(p);
            if(!File.Exists(p)||new FileInfo(p).Length>8192)return null;
            byte[] raw=ProtectedData.Unprotect(File.ReadAllBytes(p),Purpose,DataProtectionScope.CurrentUser);
            return new JavaScriptSerializer().Deserialize<Map>(Encoding.UTF8.GetString(raw));
        }catch(Exception){return null;}
    }
}
}
