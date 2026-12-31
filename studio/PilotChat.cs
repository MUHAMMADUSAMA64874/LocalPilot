// LocalPilot text-only answers. The host displays these as text and never executes them.
using System;
using System.Collections;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace LocalPilotStudio {
internal sealed class PilotChat : IDisposable {
    sealed class ChatError : InvalidOperationException { internal ChatError(string message):base(message){} }
    const string Endpoint="https://generativelanguage.googleapis.com/v1beta/interactions";
    const string Model="gemini-helium";
    const int MaxReplyBytes=262144;
    static readonly Encoding Utf8=new UTF8Encoding(false,true);
    static readonly byte[] Purpose=Encoding.UTF8.GetBytes("LocalPilot.Studio.Gemini.v1");
    readonly string directory,keyFile,worker,model,temp;
    readonly object gate=new object();
    CancellationTokenSource active;
    bool disposed;

    internal PilotChat(string project,string data){
        directory=Path.GetFullPath(data);
        if(!directory.StartsWith(Path.GetFullPath(project).TrimEnd('\\')+"\\",StringComparison.OrdinalIgnoreCase))
            throw new ChatError("Use the LocalPilot settings folder.");
        keyFile=Path.Combine(directory,"gemini.dpapi");
#if PILOT_CHAT_TEST
        worker=Path.Combine(project,@"runtime\qwen-cpu\llama-completion.exe");
#else
        worker=Path.Combine(project,@"runtime\llama-b13368\llama-server.exe");
#endif
        model=Path.Combine(project,@"models\qwen35\Qwen3.5-4B-Q4_K_M.gguf");
        temp=Path.Combine(project,"tmp");
    }
    static void CheckPath(string path){
        for(var d=new DirectoryInfo(Path.GetDirectoryName(path));d!=null;d=d.Parent)
            if(d.Exists && (d.Attributes&FileAttributes.ReparsePoint)!=0)
                throw new IOException("Linked folder.");
        if(File.Exists(path) && (File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)
            throw new IOException("Linked file.");
    }
    internal bool Ready {get{
        try{
            CheckPath(model);CheckPath(worker);
            return File.Exists(worker) && new FileInfo(model).Length==3032091584L;
        }catch(Exception){return false;}
    }}
    internal bool HasKey {get{
        try{
            CheckPath(keyFile);
            var f=new FileInfo(keyFile);
            return f.Exists && f.Length>0 && f.Length<=4096;
        }catch(Exception){return false;}
    }}
    static bool ValidKey(string key){
        if(key==null || key.Length<16 || key.Length>256)return false;
        foreach(char c in key)if(c<'!'||c>'~'||c==',')return false;
        return true;
    }
    internal void SetKey(string key){
        if(key==null || (key.Length!=0 && !ValidKey(key)))
            throw new ChatError("Enter an API key from Google AI Studio without spaces.");
        lock(gate){
            if(disposed||active!=null)throw new ChatError("Finish the current reply first.");
            string stage=keyFile+"."+Guid.NewGuid().ToString("N")+".tmp";
            byte[] clear=null;
            try{
                CheckPath(keyFile);
                if(key.Length==0){if(File.Exists(keyFile))File.Delete(keyFile);return;}
                Directory.CreateDirectory(directory);
                CheckPath(keyFile);
                clear=Utf8.GetBytes(key);
                byte[] cipher=ProtectedData.Protect(clear,Purpose,DataProtectionScope.CurrentUser);
                using(var file=new FileStream(stage,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                    file.Write(cipher,0,cipher.Length);
                if(File.Exists(keyFile))File.Replace(stage,keyFile,null);
                else File.Move(stage,keyFile);
            }catch(Exception){
                throw new ChatError("Could not update the Gemini key for this Windows account.");
            }finally{
                if(clear!=null)Array.Clear(clear,0,clear.Length);
                try{if(File.Exists(stage))File.Delete(stage);}catch(Exception){}
            }
        }
    }
    string ReadKey(){
        if(!HasKey)throw new ChatError("Add your Google AI Studio key or choose Local.");
        byte[] clear=null;
        try{
            clear=ProtectedData.Unprotect(File.ReadAllBytes(keyFile),Purpose,DataProtectionScope.CurrentUser);
            string key=Utf8.GetString(clear);
            if(!ValidKey(key))throw new InvalidDataException();
            return key;
        }catch(Exception){throw new ChatError("Re-enter the Gemini key for this Windows account.");}
        finally{if(clear!=null)Array.Clear(clear,0,clear.Length);}
    }

    static bool Markers(string s){
        return s.Contains("<|")||s.Contains("|>")||
               s.IndexOf("<think",StringComparison.OrdinalIgnoreCase)>=0 ||
               s.IndexOf("</think",StringComparison.OrdinalIgnoreCase)>=0;
    }
    internal static string Plain(string s,int limit=1200){
        s=(s??"").Replace("\r\n","\n").Trim();
        if(s.Length>limit || Markers(s))throw new ChatError("Use up to "+limit+" characters of plain text.");
        foreach(char c in s)
            if((char.IsControl(c)&&c!='\n'&&c!='\t') || (c>=0x202a&&c<=0x202e) || (c>=0x2066&&c<=0x2069))
                throw new ChatError("Remove special control characters and try again.");
        try{Utf8.GetByteCount(s);}catch(EncoderFallbackException){throw new ChatError("Please retype the last character.");}
        return s;
    }
    static string Instructions(string input,bool voice=false,bool local=false){
        string lang="Match the user's language, including Roman Urdu or Hinglish.";
        foreach(char c in input){
            if(c>=0x0600 && c<=0x06ff && char.IsLetter(c)){
                lang="Reply in Urdu script, with numbers in words and simple punctuation. Keep it under 150 characters.";break;
            }
            if(c>=0x0900 && c<=0x097f && char.IsLetter(c)){lang="Reply in Hindi using Devanagari.";break;}
        }
        if(voice)lang="This is a spoken question. Reply in short, natural Urdu script. Use words for numbers and simple punctuation. Keep under 150 characters.";
        if(local && System.Text.RegularExpressions.Regex.IsMatch(input,@"(?:فائل|فولڈر|फ़?ाइल|फोल्डर|files?\b|folders?\b)",System.Text.RegularExpressions.RegexOptions.IgnoreCase)
           && System.Text.RegularExpressions.Regex.IsMatch(input,@"(?:طریقہ|ترتیب|سنبھال|منظم|तरीका|कैसे|व्यवस्थित|organiz|organis|sort|tariq|tarek|kaise|kaisy|arrange)",System.Text.RegularExpressions.RegexOptions.IgnoreCase)){
            return "Give practical file organization advice based only on these LocalPilot features. "+
                "Choose Organize files, select the folder, group by file type or month, review the proposed moves, then confirm. Only the last batch supports Undo. "+
                "For example, use separate folders for photos and documents. Do not claim you performed the task. Give one short tip. "+
                "For Urdu, use this phrasing as a guide: تصاویر اور دستاویزات الگ فولڈروں میں رکھیں۔ فہرست دیکھ کر تصدیق کریں۔ "+lang;
        }
        return "Give a useful, direct answer in one or two short sentences. Plain text only. "+
               "For translation or writing return just the requested text in the requested language. "+
               "You only reply with text. Never claim to have seen the screen, used apps or performed actions. "+lang;
    }
    internal static string Accept(string text){
        text=(text??"").Trim().Replace("\r\n","\n");
        if(text.Length==0||text.Length>110000||Markers(text)||text.Contains("[end of text]"))
            throw new ChatError("No complete reply was available. Try a shorter question.");
        foreach(char c in text)
            if((char.IsControl(c)&&c!='\n'&&c!='\t')||(c>=0x202a&&c<=0x202e)||(c>=0x2066&&c<=0x2069))
                throw new ChatError("The reply contained unsupported formatting.");
        return text;
    }
    static string LocalText(string raw){
        const string End="[end of text]";
        string full=raw.TrimEnd();
        if(!full.EndsWith(End,StringComparison.Ordinal))
            throw new ChatError("The answer reached its limit. Ask for a shorter reply.");
        return Accept(full.Substring(0,full.Length-End.Length));
    }
    internal Task<string> AskAsync(string input,string provider,string context,bool voice=false){
        if(provider!="local"&&provider!="gemini")throw new ChatError("Choose Local or Gemini.");
        string prompt=Plain(input);
        if(prompt.Length==0)throw new ChatError("Enter a question first.");
        bool remote=provider=="gemini";
        string recent=remote?"":Plain(context);
        lock(gate){
            if(disposed||active!=null)throw new ChatError("Finish the current reply first.");
            var source=new CancellationTokenSource();
            active=source;
            return Task.Run(delegate{
                string error=remote?"Gemini did not respond. Check your connection or choose Local.":"Local Qwen could not reply. Check the local model and try again.";
                using(var ttl=new CancellationTokenSource(remote?25000:90000))
                using(var combined=CancellationTokenSource.CreateLinkedTokenSource(source.Token,ttl.Token)){
                    try{
                        combined.Token.ThrowIfCancellationRequested();
                        string answer=remote?Cloud(prompt,combined.Token):Local(prompt,recent,combined.Token,voice);
                        combined.Token.ThrowIfCancellationRequested();
                        return answer;
                    }catch(Exception ex){
                        if(source.IsCancellationRequested)throw new ChatError("Reply stopped.");
                        if(ttl.IsCancellationRequested)throw new ChatError("The reply took too long. Try a shorter question.");
                        if(ex is ChatError)throw;
                        throw new ChatError(error);
                    }finally{
                        lock(gate){active=null;source.Dispose();}
                    }
                }
            });
        }
    }
    internal void Cancel(){lock(gate){if(active!=null)active.Cancel();}}
    public void Dispose(){lock(gate){disposed=true;if(active!=null)active.Cancel();}}

#if PILOT_CHAT_TEST
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe,out uint id);

    static NamedPipeServerStream PromptPipe(string name){
        // -f accepts a Windows pipe. Only this user's worker may read the question.
        var access=new PipeSecurity();
        access.SetAccessRuleProtection(true,false);
        using(var user=WindowsIdentity.GetCurrent())
            access.AddAccessRule(new PipeAccessRule(user.User,PipeAccessRights.FullControl,
                System.Security.AccessControl.AccessControlType.Allow));
        return new NamedPipeServerStream(name,PipeDirection.Out,1,PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous,1024,32768,access);
    }
    static void Kill(Process child){try{if(!child.HasExited)child.Kill();}catch(Exception){}}
    string Local(string input,string recent,CancellationToken token,bool voice){
        if(!Ready)throw new ChatError("Local Qwen is unavailable. Copy the runtime and models folders again.");
        var msg=(recent.Length==0?"":"Previous conversation for context:\n"+recent+"\n\nNew request:\n")+input;
        string prompt="<|im_start|>system\n"+Instructions(input,voice,true)+"<|im_end|>\n<|im_start|>user\n"+
            msg+"<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n";
        string pipeName="lpchat-"+Guid.NewGuid().ToString("N");
        var start=new ProcessStartInfo(worker){
            WorkingDirectory=Path.GetDirectoryName(worker),UseShellExecute=false,CreateNoWindow=true,
            RedirectStandardInput=true,RedirectStandardError=true,RedirectStandardOutput=true,
            StandardOutputEncoding=Utf8,
            Arguments="--offline -m \""+model+"\" -ngl 0 -dev none -nkvo --no-op-offload -fa off --fit off "+
                "-c 4096 -t 5 -tb 5 -n 180 -no-cnv --no-context-shift --no-escape --no-warmup "+
                "--no-display-prompt --simple-io --color off --log-colors off --temp 0 --seed 1103 -f "+@"\\.\pipe\"+pipeName
        };
        string windows=Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        start.EnvironmentVariables.Clear();
        start.EnvironmentVariables["SystemRoot"]=windows;
        start.EnvironmentVariables["WINDIR"]=windows;
        start.EnvironmentVariables["Path"]=start.WorkingDirectory+";"+Environment.SystemDirectory;
        start.EnvironmentVariables["TEMP"]=start.EnvironmentVariables["TMP"]=start.EnvironmentVariables["LLAMA_CACHE"]=temp;
        start.EnvironmentVariables["CUDA_VISIBLE_DEVICES"]="-1";
        using(var server=PromptPipe(pipeName))
        using(var p=new Process{StartInfo=start}){
            token.ThrowIfCancellationRequested();
            var connection=server.WaitForConnectionAsync(token);
            p.Start();
            try{
#if PILOT_CHAT_TEST
                TestWorker=p.Id;
#endif
                using(token.Register(()=>Kill(p))){
                    p.StandardInput.Close();
                    var output=p.StandardOutput.ReadToEndAsync();
                    var discard=p.StandardError.BaseStream.CopyToAsync(Stream.Null);
                    var wait=Stopwatch.StartNew();
                    while(!connection.Wait(50)){
                        token.ThrowIfCancellationRequested();
                        if(p.HasExited || wait.ElapsedMilliseconds>7000)throw new IOException();
                    }
                    uint peer;
                    if(!GetNamedPipeClientProcessId(server.SafePipeHandle,out peer) || peer!=(uint)p.Id)
                        throw new IOException();
                    token.ThrowIfCancellationRequested();
                    byte[] data=Utf8.GetBytes(prompt);
                    try{server.Write(data,0,data.Length);}
                    finally{Array.Clear(data,0,data.Length);server.Dispose();}
                    while(!p.WaitForExit(80))token.ThrowIfCancellationRequested();
                    token.ThrowIfCancellationRequested();
                    if(p.ExitCode!=0 || !output.Wait(1000) || !discard.Wait(1000))throw new IOException();
                    return LocalText(output.Result);
                }
            }finally{
                Kill(p);
                try{p.WaitForExit(1500);}catch(Exception){}
            }
        }
    }

#else
    // Only the opt-in v0.7 parity test links the original process-per-turn client.
    string Local(string input,string recent,CancellationToken token,bool voice){
        throw new ChatError("Local questions must use the resident core.");
    }
#endif
    // Stateless Gemini Interactions API. Only the current, explicitly submitted text is sent.
    static JavaScriptSerializer Json(){
        return new JavaScriptSerializer{MaxJsonLength=MaxReplyBytes,RecursionLimit=24};
    }
    static string GeminiText(string payload){
        var result=Json().DeserializeObject(payload) as Map;
        object status,steps;
        if(result==null||!result.TryGetValue("status",out status)||(status as string)!="completed"||
           !result.TryGetValue("steps",out steps)||!(steps is IList))
            throw new ChatError("Gemini did not return a completed answer.");
        var output=new StringBuilder();
        foreach(object obj in (IList)steps){
            object type,content;
            var step=obj as Map;
            if(step==null||!step.TryGetValue("type",out type)||(type as string)!="model_output")continue;
            if(!step.TryGetValue("content",out content)||!(content is IList))continue;
            foreach(object item in (IList)content){
                var part=item as Map;
                object text;
                if(part!=null&&part.TryGetValue("type",out type)&&(type as string)=="text"&&
                   part.TryGetValue("text",out text)&&text is string)
                    output.Append((string)text);
            }
        }
        return Accept(output.ToString());
    }
    string Cloud(string input,CancellationToken token){
        var request=(HttpWebRequest)WebRequest.Create(Endpoint);
        request.Method="POST";
        request.AllowAutoRedirect=false;
        request.Timeout=23000;request.ReadWriteTimeout=14000;
        request.KeepAlive=false;
        request.ContentType="application/json; charset=utf-8";
        request.Accept="application/json";
        request.Headers["Api-Revision"]="2026-05-20";
        request.Headers["x-goog-api-key"]=ReadKey();
        byte[] data=Utf8.GetBytes(Json().Serialize(new {
            model=Model,input=input,system_instruction=Instructions(input),store=false,
            generation_config=new {max_output_tokens=512,thinking_level="minimal"}
        }));
        request.ContentLength=data.Length;
        using(token.Register(request.Abort)){
            try{
                token.ThrowIfCancellationRequested();
#if PILOT_CHAT_TEST
                // A unit test never opens the network, even if a fake transport was omitted.
                if(TestReply==null)throw new IOException();
                return GeminiText(TestReply(request,Utf8.GetString(data),token));
#else
                using(var body=request.GetRequestStream())body.Write(data,0,data.Length);
                using(var response=(HttpWebResponse)request.GetResponse()){
                    if(response.StatusCode!=HttpStatusCode.OK || response.ContentLength>MaxReplyBytes)
                        throw new IOException();
                    using(var stream=response.GetResponseStream())
                    using(var raw=new MemoryStream()){
                        var block=new byte[8192];int n;
                        while((n=stream.Read(block,0,block.Length))>0){
                            token.ThrowIfCancellationRequested();
                            if(raw.Length+n>MaxReplyBytes)throw new IOException();
                            raw.Write(block,0,n);
                        }
                        return GeminiText(Utf8.GetString(raw.ToArray()));
                    }
                }
#endif
            }catch(WebException ex){
                using(var response=ex.Response as HttpWebResponse){
                    int status=response==null?0:(int)response.StatusCode;
                    if(status==400||status==401||status==403)
                        throw new ChatError("Gemini rejected this request. Check your Google AI Studio key and access.");
                    if(status==429)throw new ChatError("Gemini has reached a usage limit. Try Local or wait before retrying.");
                    throw new IOException();
                }
            }finally{Array.Clear(data,0,data.Length);}
        }
    }
#if PILOT_CHAT_TEST
    internal volatile int TestWorker;
    internal Func<HttpWebRequest,string,CancellationToken,string> TestReply;
    internal static string TestLocalText(string text){return LocalText(text);}
#endif
}
}
