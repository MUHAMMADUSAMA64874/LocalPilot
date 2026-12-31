// One explicitly started, finite capture. No persistent recorder, speech files or network service.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace LocalPilotStudio {
internal sealed class SpeechInput : IDisposable {
    const int Rate=16000, Frame=3200, Count=150, MaxBytes=Frame*Count;
    const int Header=44, PadStart=4800, PadEnd=12000;
    const string NoSpeech="No clear speech detected. Try speaking closer to the microphone.";
    const string Unavailable="Local transcription is unavailable. Check the Whisper files.";
    const string DeviceError="Microphone unavailable. Check the Windows input device and microphone permissions.";
    readonly object gate=new object();
    readonly string exe,model;
    Capture mic;
    Timer deadline;
    int epoch;
    bool transcribing;
    volatile bool disposed;
    Process worker;

    internal SpeechInput(string project) {
        exe=Path.Combine(project,@"runtime\whisper-v1.9.6\whisper-cli.exe");
        model=Path.Combine(project,@"models\whisper\ggml-small.bin");
    }
    internal bool Ready {
        get {
            try{return !disposed && File.Exists(exe) && new FileInfo(model).Length==487601967;}
            catch(Exception){return false;}
        }
    }
    internal bool HasDevice { get {try{return !disposed && waveInGetNumDevs()>0;}catch(Exception){return false;}} }
    internal bool Recording {get{lock(gate)return mic!=null;}}
    internal bool ShouldFinish {get{lock(gate)return mic!=null && mic.Done();}}

    [StructLayout(LayoutKind.Sequential,Pack=2)]
    struct Format {
        public ushort tag,channels;
        public uint rate,bytes;
        public ushort align,bits,extra;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct WaveHeader {
        public IntPtr buffer;
        public uint size,recorded;
        public UIntPtr user;
        public uint flags,loops;
        public IntPtr next;
        public UIntPtr reserved;
    }
    static readonly int HeaderSize=Marshal.SizeOf(typeof(WaveHeader));
    static readonly int FlagOffset=(int)Marshal.OffsetOf(typeof(WaveHeader),"flags");
    static readonly int LengthOffset=(int)Marshal.OffsetOf(typeof(WaveHeader),"recorded");
    [DllImport("winmm.dll")] static extern uint waveInGetNumDevs();
    [DllImport("winmm.dll")] static extern uint waveInOpen(out IntPtr handle,uint device,ref Format format,IntPtr callback,IntPtr instance,uint flags);
    [DllImport("winmm.dll")] static extern uint waveInPrepareHeader(IntPtr handle,IntPtr header,int bytes);
    [DllImport("winmm.dll")] static extern uint waveInAddBuffer(IntPtr handle,IntPtr header,int bytes);
    [DllImport("winmm.dll")] static extern uint waveInStart(IntPtr handle);
    [DllImport("winmm.dll")] static extern uint waveInReset(IntPtr handle);
    [DllImport("winmm.dll")] static extern uint waveInUnprepareHeader(IntPtr handle,IntPtr header,int bytes);
    [DllImport("winmm.dll")] static extern uint waveInClose(IntPtr handle);
    static void Wipe(byte[] value){if(value!=null)Array.Clear(value,0,value.Length);}

    // 100 ms windows. Require several voiced frames. Ignore DC, clicks and very fast noise.
    sealed class Activity {
        int voiced,quiet;
        internal bool Ended {get{return Clear && quiet>=11;}}
        internal bool Clear {get{return voiced>=3;}}
        internal void Add(byte[] data,int start,int bytes) {
            int n=bytes/2;
            if(n<Rate/25)return;
            long sum=0,power=0;
            int crossings=0,last=0,low=32767,high=-32768;
            for(int i=start;i<start+bytes;i+=2){
                int v=BitConverter.ToInt16(data,i);
                sum+=v;power+=v*v;
                if((last<0)!=(v<0))crossings++;
                last=v;low=Math.Min(low,v);high=Math.Max(high,v);
            }
            double mean=(double)sum/n;
            if(high-low>=540 && (double)power/n-mean*mean>110*110 && crossings<n*0.41){
                voiced++;quiet=0;
            }else quiet++;
        }
    }
    // Queue fixed buffers once. Even if the UI is blocked, no more than 15 s can be collected.
    // No managed callback runs on the native audio thread. Read only completed buffers.
    sealed class Capture {
        IntPtr device,headers;
        readonly byte[] audio=new byte[MaxBytes];
        GCHandle pin;
        readonly Activity activity=new Activity();
        int prepared,read,length;
        bool failed;
        IntPtr At(int i){return IntPtr.Add(headers,i*HeaderSize);}
        static void Check(uint result){if(result!=0)throw new InvalidOperationException(DeviceError);}
        internal void Open(){
            var format=new Format{tag=1,channels=1,rate=Rate,bytes=Rate*2,align=2,bits=16};
            IntPtr handle;
            Check(waveInOpen(out handle,uint.MaxValue,ref format,IntPtr.Zero,IntPtr.Zero,0));
            device=handle;
            pin=GCHandle.Alloc(audio,GCHandleType.Pinned);
            headers=Marshal.AllocHGlobal(Count*HeaderSize);
            for(int i=0;i<Count;i++){
                var h=At(i);
                Marshal.StructureToPtr(new WaveHeader{buffer=IntPtr.Add(pin.AddrOfPinnedObject(),i*Frame),size=Frame},h,false);
                Check(waveInPrepareHeader(device,h,HeaderSize));prepared++;
                Check(waveInAddBuffer(device,h,HeaderSize));
            }
            Check(waveInStart(device));
        }
        void Poll(){
            while(read<prepared && (Marshal.ReadInt32(At(read),FlagOffset)&1)!=0){
                int size=Marshal.ReadInt32(At(read),LengthOffset);
                if(size<0 || size>Frame || (size&1)!=0){failed=true;return;}
                int offset=Frame*read++;
                if(size>0){
                    activity.Add(audio,offset,size);
                    if(offset!=length)Buffer.BlockCopy(audio,offset,audio,length,size);
                    length+=size;
                }
            }
        }
        internal bool Done(){
            if(device==IntPtr.Zero)return true;
            Poll();return failed || read==Count || activity.Ended;
        }
        internal void Stop(){
            if(device==IntPtr.Zero)return;
            if(waveInReset(device)!=0)failed=true;
            Poll();
            for(int i=0;i<prepared;i++)if(waveInUnprepareHeader(device,At(i),HeaderSize)!=0)failed=true;
            // Never release pinned storage if a faulty driver is still using it.
            if(waveInClose(device)!=0){failed=true;return;}
            device=IntPtr.Zero;
            if(pin.IsAllocated)pin.Free();
            if(headers!=IntPtr.Zero){Marshal.FreeHGlobal(headers);headers=IntPtr.Zero;}
        }
        internal void Drop(){Stop();if(device==IntPtr.Zero)Wipe(audio);}
        internal byte[] Finish(){
            Stop();
            if(failed)throw new InvalidOperationException(DeviceError);
            return Wave(audio,0,length);
        }
    }
    void EnsureIdle(){
        if(!Ready)throw new InvalidOperationException(Unavailable);
        if(mic!=null || transcribing)throw new InvalidOperationException("Finish the current voice request first.");
    }
    internal void Start(){
        lock(gate){
            EnsureIdle();
            if(!HasDevice)throw new InvalidOperationException(DeviceError);
            var session=new Capture();
            try{
                session.Open();
                mic=session;
                deadline=new Timer(delegate(object state){lock(gate){if(mic==session)session.Stop();}},null,15000,Timeout.Infinite);
            }catch(Exception){
                mic=null;session.Drop();throw new InvalidOperationException(DeviceError);
            }
        }
    }
    Capture Detach(){
        if(deadline!=null){deadline.Dispose();deadline=null;}
        var captured=mic;mic=null;return captured;
    }
    internal Task<string> FinishAsync(string language){
        lock(gate){
            var captured=Detach();
            if(captured==null)throw new InvalidOperationException("Start voice input first.");
            try{return Queue(captured.Finish(),language);}
            finally{captured.Drop();}
        }
    }
    static byte[] Wave(byte[] pcm,int start,int size,bool approvedByVad=false){
        if(size<Frame*3 || size>MaxBytes || (size&1)!=0)throw new InvalidOperationException(NoSpeech);
        if(!approvedByVad){
            var activity=new Activity();
            for(int i=0;i<size;i+=Frame)activity.Add(pcm,start+i,Math.Min(Frame,size-i));
            if(!activity.Clear)throw new InvalidOperationException(NoSpeech);
        }
        int total=PadStart+size+PadEnd;
        var wav=new byte[Header+total];
        using(var writer=new BinaryWriter(new MemoryStream(wav),Encoding.ASCII)){
            writer.Write(0x46464952);writer.Write(total+36);
            writer.Write(0x45564157);writer.Write(0x20746d66);writer.Write(16);
            writer.Write((short)1);writer.Write((short)1);writer.Write(Rate);writer.Write(Rate*2);
            writer.Write((short)2);writer.Write((short)16);writer.Write(0x61746164);writer.Write(total);
        }
        Buffer.BlockCopy(pcm,start,wav,Header+PadStart,size);
        return wav;
    }
    // Clip at quiet frames only for Whisper's individual requests. The turn has no clock limit.
    internal static int Segment(byte[] pcm,int offset){
        int remaining=pcm.Length-offset;
        if(remaining<=MaxBytes)return remaining;
        int best=0;long min=long.MaxValue;
        for(int i=offset+Rate*18;i<=offset+Rate*26;i+=640){
            long total=0;
            for(int n=i-320;n<i+320;n+=2)total+=Math.Abs((int)BitConverter.ToInt16(pcm,n));
            if(total<min){min=total;best=i;}
        }
        return best-offset;
    }
    internal async Task<string> Transcribe(byte[] pcm,string language,Func<bool> aborted){
        var output=new StringBuilder();
        for(int pos=0;pos<pcm.Length;){
            int size=Segment(pcm,pos);
            Task<string> request;
            lock(gate){
                if(aborted())throw new OperationCanceledException();
                EnsureIdle();request=Queue(Wave(pcm,pos,size,true),language);
            }
            string text=await request.ConfigureAwait(false);
            if(aborted())throw new OperationCanceledException();
            if(output.Length!=0)output.Append(' ');
            output.Append(text);pos+=size;
        }
        if(output.Length==0)throw new InvalidOperationException(NoSpeech);
        return output.ToString();
    }
    Task<string> Queue(byte[] wav,string language){
        if(language!="ur" && language!="en" && language!="auto" && language!="hi"){
            Wipe(wav);throw new InvalidOperationException("Select a supported speech language.");
        }
        int id=++epoch;transcribing=true;
        return Task.Run(delegate{
            try{
                string result=Decode(wav,language,id);
                lock(gate){if(id!=epoch)throw new OperationCanceledException();}
                return result;
            }catch(Exception ex){
                lock(gate){if(id!=epoch)throw new OperationCanceledException();}
                if(ex is InvalidOperationException || ex is OperationCanceledException)throw;
                throw new InvalidOperationException("Transcription failed. Try a shorter instruction.");
            }finally{
                Wipe(wav);
                lock(gate){if(id==epoch)transcribing=false;}
            }
        });
    }
    static string Clean(string text){
        string line=String.Join(" ",text.Split((char[])null,StringSplitOptions.RemoveEmptyEntries));
        bool word=false;
        if(line.Length>360 || line.Contains("<|") || line.Contains("|>"))
            throw new InvalidOperationException("Please use a shorter, plain spoken instruction.");
        if(line.StartsWith("[") || line.StartsWith("("))throw new InvalidOperationException(NoSpeech);
        foreach(char c in line){
            if(char.IsControl(c) || c=='\u061c' || c=='\u200e' || c=='\u200f' ||
               (c>='\u202a' && c<='\u202e') || (c>='\u2066' && c<='\u2069') || c=='\ufffd')
                throw new InvalidOperationException(NoSpeech);
            word|=char.IsLetterOrDigit(c);
        }
        if(!word)throw new InvalidOperationException(NoSpeech);
        return line;
    }
    static void Kill(Process child){
        if(child!=null)try{if(!child.HasExited)child.Kill();}catch(Exception){}
    }
#if SPEECH_TEST
    internal int TestLimit=45000;
    internal bool TestBusy{get{lock(gate)return worker!=null;}}
    internal static bool TestEnd(byte[] pcm){
        var a=new Activity();
        for(int i=0;i<pcm.Length;i+=Frame)a.Add(pcm,i,Math.Min(Frame,pcm.Length-i));
        return a.Ended;
    }
    internal static string TestClean(string text){return Clean(text);}
    internal static byte[] TestWave(byte[] pcm){return Wave(pcm,0,pcm.Length);}
    internal static bool TestLayout {get{return Marshal.SizeOf(typeof(Format))==18 && HeaderSize==48 && FlagOffset==24 && LengthOffset==12;}}
#endif
    string Decode(byte[] wav,string language,int id){
        // Whisper 1.9.6 requires -otxt -of - for plain UTF-8 stdout when -f - reads WAV stdin.
        var start=new ProcessStartInfo(exe){
            UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(exe),CreateNoWindow=true,
            RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
            StandardOutputEncoding=new UTF8Encoding(false,true),
            Arguments="-ng -nt -np -nf -otxt -of - -l "+language+" -t 4 -m \""+model+"\" -f -"
        };
        start.EnvironmentVariables["OMP_NUM_THREADS"]="4";
        start.EnvironmentVariables["CUDA_VISIBLE_DEVICES"]="-1";
#if SPEECH_TEST
        int limit=TestLimit;
#else
        const int limit=45000;
#endif
        #if RESIDENT_CORE
        using(var job=new WorkerJob())
#endif
        using(var child=new Process{StartInfo=start}){
            lock(gate){
                if(id!=epoch || disposed)throw new OperationCanceledException();
                if(!Ready)throw new InvalidOperationException(Unavailable);
                if(!child.Start())throw new InvalidOperationException(Unavailable);
#if RESIDENT_CORE
                job.Add(child);
                try{child.PriorityClass=ProcessPriorityClass.AboveNormal;}catch(System.ComponentModel.Win32Exception){}
#endif
                worker=child;
            }
            int expired=0;
            using(var watchdog=new Timer(delegate(object state){
                lock(gate){
                    if(worker==child){Interlocked.Exchange(ref expired,1);Kill(child);}
                }
            },null,limit,Timeout.Infinite)){
                try{
                    var output=child.StandardOutput.ReadToEndAsync();
                    var errors=child.StandardError.BaseStream.CopyToAsync(Stream.Null);
                    using(var pipe=child.StandardInput.BaseStream)pipe.Write(wav,0,wav.Length);
                    if(!child.WaitForExit(limit) || !Task.WaitAll(new Task[]{output,errors},2500))
                        Interlocked.Exchange(ref expired,1);
                    if(Volatile.Read(ref expired)!=0 || child.ExitCode!=0)
                        throw new InvalidOperationException("Local transcription stopped. Try speaking again.");
                    return Clean(output.Result);
                }catch(Exception){
                    if(Volatile.Read(ref expired)!=0)throw new InvalidOperationException("Transcription timed out. Try a shorter instruction.");
                    throw;
                }finally{
                    lock(gate){if(worker==child)worker=null;}
                    Kill(child);
                }
            }
        }
    }
    internal void Cancel(){
        lock(gate){
            epoch++;transcribing=false;
            var captured=Detach();
            if(captured!=null)captured.Drop();
            Kill(worker);worker=null;
        }
    }
    public void Dispose(){lock(gate){disposed=true;Cancel();}}

    // The production demo is fixed at build time. The browser cannot specify a file or supply audio.
    internal Task<string> DemoAsync(bool organize=false){
        lock(gate){
            EnsureIdle();
            using(var src=typeof(SpeechInput).Assembly.GetManifestResourceStream(organize?"organize.wav":"calculator.wav"))
            using(var outp=new MemoryStream()){
                if(src==null||src.Length<=Header||src.Length>Header+MaxBytes)throw new InvalidOperationException("The sample is unavailable.");
                src.CopyTo(outp);
                var bytes=outp.ToArray();
                return Queue(Wave(bytes,Header,bytes.Length-Header),"ur");
            }
        }
    }
#if STUDIO_TEST || SPEECH_TEST
    // Only a test build can read a WAV from disk. Validate the exact 16 kHz PCM fixture format.
    internal Task<string> TestClipAsync(string path,string language){
        lock(gate){
            EnsureIdle();
            var f=new FileInfo(path);
            if(!f.Exists || f.Length<Header || f.Length>Header+MaxBytes)
                throw new InvalidOperationException("Invalid fixture size.");
            byte[] data=File.ReadAllBytes(path);
            try{
                if(Encoding.ASCII.GetString(data,0,4)!="RIFF" || BitConverter.ToInt32(data,4)!=data.Length-8 ||
                   Encoding.ASCII.GetString(data,8,8)!="WAVEfmt " || BitConverter.ToInt32(data,16)!=16 ||
                   BitConverter.ToInt16(data,20)!=1 || BitConverter.ToInt16(data,22)!=1 ||
                   BitConverter.ToInt32(data,24)!=Rate || BitConverter.ToInt32(data,28)!=Rate*2 ||
                   BitConverter.ToInt16(data,32)!=2 || BitConverter.ToInt16(data,34)!=16 ||
                   Encoding.ASCII.GetString(data,36,4)!="data" || BitConverter.ToInt32(data,40)!=data.Length-Header)
                    throw new InvalidOperationException("Use a 16 kHz mono PCM16 WAV fixture.");
                return Queue(Wave(data,Header,data.Length-Header),language);
            }finally{Wipe(data);}
        }
    }
#endif
}
}
