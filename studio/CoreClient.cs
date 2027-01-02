// Private line-delimited RPC. The renderer never receives a pipe name, port or server key.
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace LocalPilotStudio {
internal sealed class WorkerJob : IDisposable {
    // All jobs here are x64. The limit flag is at offset 16 in JOBOBJECT_BASIC_LIMIT_INFORMATION.
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern SafeFileHandle CreateJobObject(IntPtr attrs,string name);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool SetInformationJobObject(SafeFileHandle job,int kind,byte[] data,int size);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool AssignProcessToJobObject(SafeFileHandle job,IntPtr process);
    readonly SafeFileHandle handle;
    internal WorkerJob(){
        handle=CreateJobObject(IntPtr.Zero,null);
        var limits=new byte[144];
        // Ends the worker with the app. Programs that a task opens for the user may leave the job.
        BitConverter.GetBytes(0x2800).CopyTo(limits,16);
        if(IntPtr.Size!=8||handle.IsInvalid||!SetInformationJobObject(handle,9,limits,limits.Length)){
            handle.Dispose();throw new InvalidOperationException("Unable to protect the local worker.");
        }
    }
    internal void Add(Process child){
        if(AssignProcessToJobObject(handle,child.Handle))return;
        try{if(!child.HasExited)child.Kill();}catch(Exception){}
        throw new InvalidOperationException("The local worker could not join its job.");
    }
    public void Dispose(){handle.Dispose();}
}
internal sealed class CoreClient:IDisposable {
    [DllImport("kernel32.dll")]
    static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe,out uint id);
    readonly string exe;
    readonly bool voiceChannel;
    readonly Action<string,object> notify;
    readonly object requests=new object(),writes=new object();
    static readonly Encoding Utf8=new UTF8Encoding(false,true);
    NamedPipeServerStream commands,events;
    StreamReader reader;
    StreamWriter writer;
    WorkerJob job;
    Process child;
    int seq,active;
    bool disposed,stopped;

    internal CoreClient(string directory,Action<string,object> notify,bool voiceChannel=false){
        this.voiceChannel=voiceChannel;
        exe=Path.Combine(directory,"localpilot-core.exe");this.notify=notify;
    }
    internal bool Available{get{return File.Exists(exe);}}
    internal int ProcessId{get{return child==null?0:child.Id;}}
    static NamedPipeServerStream Pipe(string suffix,PipeDirection direction){
        var security=new PipeSecurity();
        using(var identity=WindowsIdentity.GetCurrent()){
            security.SetAccessRuleProtection(true,false);
            security.SetOwner(identity.User);
            security.AddAccessRule(new PipeAccessRule(identity.User,PipeAccessRights.FullControl,AccessControlType.Allow));
        }
        return new NamedPipeServerStream("LocalPilot."+suffix,direction,1,PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous,65536,65536,security);
    }
    void Accept(NamedPipeServerStream pipe,IAsyncResult wait){
        if(!wait.AsyncWaitHandle.WaitOne(5000))throw new IOException("Model connection timed out.");
        pipe.EndWaitForConnection(wait);
        uint id;
        if(!GetNamedPipeClientProcessId(pipe.SafePipeHandle,out id)||id!=(uint)child.Id||child.HasExited)
            throw new IOException("Unexpected local client.");
        wait.AsyncWaitHandle.Close();
    }
    void Connect(){
        if(child!=null&&!child.HasExited&&commands.IsConnected&&events.IsConnected)return;
        Disconnect();
        if(!Available||(File.GetAttributes(exe)&FileAttributes.ReparsePoint)!=0)
            throw new InvalidOperationException("The LocalPilot core is missing. Rebuild the app.");
        string id=Guid.NewGuid().ToString("N");
        commands=Pipe(id+".commands",PipeDirection.Out);
        events=Pipe(id+".events",PipeDirection.In);
        var a=commands.BeginWaitForConnection(null,null);
        var b=events.BeginWaitForConnection(null,null);
        job=new WorkerJob();
        child=Process.Start(new ProcessStartInfo(exe,voiceChannel?id+" voice":id){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Path.GetDirectoryName(exe)});
        job.Add(child);
        if(voiceChannel)try{child.PriorityClass=ProcessPriorityClass.AboveNormal;}catch(System.ComponentModel.Win32Exception){}
        Accept(commands,a);Accept(events,b);
        reader=new StreamReader(events,Utf8,false,4096,true);
        writer=new StreamWriter(commands,Utf8,4096,true){AutoFlush=true,NewLine="\n"};
    }
    void Disconnect(){
        lock(writes){
            if(job!=null)job.Dispose();
            if(child!=null){try{child.WaitForExit(1500);}catch(Exception){}child.Dispose();}
            if(commands!=null)commands.Dispose();
            if(events!=null)events.Dispose();
            job=null;child=null;commands=events=null;reader=null;writer=null;
        }
    }
    // Yield to any request already made by the owner. On battery the Rust
    // side declines startup priming. A warmup failure is retried on demand.
    internal void Prime(){
        if(!Monitor.TryEnter(requests))return;
        try{
            if(!disposed&&seq==0)Query("prime",new Map());
        }catch(OperationCanceledException){}
        catch(InvalidOperationException){}
        finally{Monitor.Exit(requests);}
    }
    internal void Cancel(){
        lock(writes){
            if(active==0)return;
            stopped=true;
            if(writer!=null)try{writer.WriteLine("{\"op\":\"cancel\",\"seq\":"+active+"}");}catch(IOException){}
        }
    }
    internal Map Query(string op,Map args,Func<bool> cancelled=null){
        lock(requests){
            if(disposed)throw new OperationCanceledException();
            var json=new JavaScriptSerializer{MaxJsonLength=524288,RecursionLimit=20};
            int n=++seq;
            lock(writes){active=n;stopped=false;}
            try{
                Connect();
                args["seq"]=n;args["op"]=op;
                string request=json.Serialize(args);
                if(Utf8.GetByteCount(request)>524286)throw new InvalidOperationException("Model request too large.");
                lock(writes){
                    if(stopped||(cancelled!=null&&cancelled()))throw new OperationCanceledException();
                    writer.WriteLine(request);
                }
                using(var timer=new Timer(delegate{
                    lock(writes){if(active==n&&job!=null)job.Dispose();}
                },null,voiceChannel?30000:op=="test"||op=="chat"||op=="task"?1800000:320000,Timeout.Infinite)){
                    while(true){
                        var line=reader.ReadLine();
                        if(line==null||line.Length>524288)throw new IOException();
                        var frame=json.Deserialize<Map>(line);
                        if(frame==null||!frame.ContainsKey("seq")||!Object.Equals(n,frame["seq"]))throw new IOException();
                        if(frame.ContainsKey("event")){
                            if(notify!=null&&!stopped)notify((string)frame["event"],frame["info"]);
                            continue;
                        }
                        lock(writes){
                            if(stopped||(cancelled!=null&&cancelled()))throw new OperationCanceledException();
                            if(!Object.Equals(frame["ok"],true))throw new InvalidOperationException(frame["error"] as string);
                            active=0;
                        }
                        return (Map)frame["result"];
                    }
                }
            }catch(OperationCanceledException){throw;}
            catch(InvalidOperationException){throw;}
            catch(Exception){
                Disconnect();
                throw new InvalidOperationException("The local model connection closed. Try again to restart it.");
            }finally{lock(writes){active=0;}}
        }
    }
    public void Dispose(){
        Cancel();
        lock(requests){disposed=true;Disconnect();}
    }
}
}
