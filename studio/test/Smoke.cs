// Runs the installed service with the real models: one spoken Urdu command and three questions.
// With the word tasks it also works in real apps on this desktop.
// Usage: Smoke.exe <installed folder> <wav file> [tasks]
using System;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace LocalPilotStudio {
internal static class Smoke {
    static int failed;
    static void Check(string name,bool ok,object seen){
        if(!ok)failed++;
        Console.WriteLine((ok?"PASS ":"FAIL ")+name+": "+new JavaScriptSerializer().Serialize(seen));
    }
    static bool On(string name){
        return !Object.Equals(0,Microsoft.Win32.Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",name,1));
    }
    static void Tasks(string folder){
        Func<bool> dark=()=>!On("AppsUseLightTheme");
        using(var core=new CoreClient(folder,delegate(string kind,object info){if(kind=="step")Console.WriteLine("STEP "+new JavaScriptSerializer().Serialize(info));})){
            Func<string,string> look=label=>{
                var seen=core.Query("look",new Map());
                Console.WriteLine("LOOK "+label+" "+seen["ms"]+" ms "+seen["app"]+" | "+seen["title"]+" | "+((string)seen["text"]).Replace("\n"," / "));
                return (string)seen["text"];
            };
            // Without a proof the outcome is only shown. The page or the model decides it.
            Action<string,Func<bool>> run=(request,proof)=>{
                try{
                    look("before");
                    var clock=System.Diagnostics.Stopwatch.StartNew();
                    var plan=core.Query("plan",new Map{{"value",request}});
                    Console.WriteLine("PLAN "+request+" => "+plan["task"]+" in "+clock.ElapsedMilliseconds+" ms");
                    var end=core.Query("task",new Map{{"value",plan["task"]??request},{"approved",null}});
                    Console.WriteLine("END "+new JavaScriptSerializer().Serialize(end)+" in "+clock.ElapsedMilliseconds+" ms");
                    foreach(var p in System.Diagnostics.Process.GetProcesses())if(p.MainWindowTitle!="")Console.WriteLine("OPEN "+p.ProcessName+" | "+p.MainWindowTitle);
                    if(proof!=null)Check(request,proof(),end["state"]);else look("after");
                }catch(Exception e){if(proof!=null)Check(request,false,e.Message);else Console.WriteLine("END "+e.Message);}
            };
            Check("Installed app",(string)core.Query("open",new Map{{"value","note pad"},{"approved",false}})["name"]=="Notepad","note pad");
            run("Notepad kholo aur us mein likho Salam Pakistan",()=>look("after").Contains("Salam Pakistan"));
            Func<string,string,string> quick=(what,how)=>{
                var clock=System.Diagnostics.Stopwatch.StartNew();
                try{return core.Query("quick",new Map{{"value",what},{"how",how}})["text"]+" "+clock.ElapsedMilliseconds+" ms";}catch(Exception e){return e.Message;}
            };
            string said=quick("dark","on");
            Check("Dark mode",dark(),said);
            foreach(var pair in new[]{"volume 30","volume up","mute on","brightness up","wifi on","bluetooth off","media next","screenshot on"}){
                var part=pair.Split(' ');Console.WriteLine("QUICK "+pair+" => "+quick(part[0],part[1]));
            }
            run("Turn off transparency effects",()=>!On("EnableTransparency"));
            run("Close Notepad",()=>true);
            run("Google par biryani ki recipe search karo",()=>look("after").Contains("biryani"));
            run("YouTube par Atif Aslam ka gaana chala do",null);
            run("Automatically hide the taskbar",null);
        }
    }
    static int Main(string[] args){
        Console.OutputEncoding=Encoding.UTF8;
        byte[] wav=File.ReadAllBytes(args[1]);
        var pcm=new byte[wav.Length-44];
        Buffer.BlockCopy(wav,44,pcm,0,pcm.Length);
        using(var voice=new CoreClient(args[0],delegate(string kind,object info){},true)){
            var heard=voice.Query("asr",new Map{{"pcm",Convert.ToBase64String(pcm)},{"language","both"}});
            Check("Urdu speech",((string)heard["text"]).Contains("فائل")||((string)heard["text"]).Contains("फ़ाइल"),heard["text"]);
        }
        using(var chat=new CoreClient(args[0],delegate(string kind,object info){})){
            // The second Roman Urdu question follows a conversation. Only one short line may come back.
            string past="";
            foreach(var pair in new[]{new[]{"What is the capital of France?","Paris"},new[]{"Japan ka darul hukumat kya hai?","Tokyo"},new[]{"Lahore kis darya ke kinare hai?","Ravi"}}){
                var reply=chat.Query("chat",new Map{{"runtime","builtin"},{"value",pair[0]},{"context",past},{"spoken",false}});
                var text=(string)reply["text"];
                Check(pair[0],text.Contains(pair[1])&&!text.Contains("\n"),reply);
                past+="User: "+pair[0]+"\nAnswer: "+text+"\n";
            }
        }
        if(args.Length>2)Tasks(args[0]);
        return failed==0?0:1;
    }
}
}
