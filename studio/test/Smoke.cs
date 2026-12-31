// Runs the installed service with the real models: one spoken Urdu command and two questions.
// Usage: Smoke.exe <installed folder> <wav file>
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
            foreach(var pair in new[]{new[]{"Japan ka darul hukumat kya hai?","Tokyo"},new[]{"What is the capital of France?","Paris"}}){
                var reply=chat.Query("chat",new Map{{"runtime","builtin"},{"value",pair[0]},{"context",""},{"spoken",false}});
                Check(pair[0],((string)reply["text"]).Contains(pair[1]),reply);
            }
        }
        return failed==0?0:1;
    }
}
}
