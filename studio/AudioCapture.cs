// Shared-mode Windows audio capture. All COM objects stay on one MTA thread.
// No microphone is opened by constructing this class or inspecting its state.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

namespace LocalPilotStudio {
internal sealed class AudioCapture : IDisposable {
    const string PushToTalk = "Windows echo cancellation is unavailable. Use push-to-talk.";
    const string Unavailable = "Microphone unavailable. Check Windows microphone access and the selected input.";
    const string Interrupted = "Microphone input was interrupted. Please repeat the request.";

    internal interface IPackets : IDisposable {
        void Open(bool conversation);
        bool EchoCancelled { get; }
        WaitHandle Signal { get; }
        void Start();
        byte[] Read();
    }

    sealed class Run {
        internal readonly ManualResetEvent cancel = new ManualResetEvent(false);
        internal Thread worker;
        internal bool ready, echo, stopped;
        internal string error;
    }

    readonly object gate = new object();
    readonly Func<IPackets> create;
    Run current;
    bool disposed;

    internal AudioCapture() { create=()=>new Wasapi(); }
#if AUDIO_CAPTURE_TEST
    internal AudioCapture(Func<IPackets> create) { this.create=create; }
#endif

    internal bool EchoCancelled {
        get { lock(gate) return current!=null && current.ready && !current.stopped && current.echo; }
    }

    // Call from the host's background setup task. On success, the stream is running.
    // The callback owns each packet and must enqueue it promptly without blocking.
    internal void Start(Action<byte[]> onPcm, Action<string> onError, bool conversation) {
        if(onPcm==null)throw new ArgumentNullException("onPcm");
        if(onError==null)throw new ArgumentNullException("onError");
        lock(gate) {
            if(disposed)throw new ObjectDisposedException("AudioCapture");
            if(current!=null)throw new InvalidOperationException("The microphone is already in use.");
            var run=new Run();
            run.worker=new Thread(()=>Pump(run,onPcm,onError,conversation)){ IsBackground=true, Name="LocalPilot WASAPI" };
            run.worker.SetApartmentState(ApartmentState.MTA);
            current=run;
            try { run.worker.Start(); }
            catch { current=null;run.cancel.Dispose();throw; }
            var timer=Stopwatch.StartNew();
            while(!run.ready && run.error==null && !run.stopped) {
                if(timer.ElapsedMilliseconds>=5000) {
                    run.stopped=true;run.cancel.Set();
                    throw new InvalidOperationException(Unavailable);
                }
                Monitor.Wait(gate,100);
            }
            if(run.error!=null)throw new InvalidOperationException(run.error);
            if(run.stopped)throw new OperationCanceledException();
        }
    }

    void Pump(Run run, Action<byte[]> onPcm, Action<string> onError, bool conversation) {
        string failure=null;
        try {
            using(var source=create()) {
                if(run.cancel.WaitOne(0))return;
                source.Open(conversation);
                if(conversation && !source.EchoCancelled)throw new EchoException();
                if(run.cancel.WaitOne(0))return;
                source.Start();
                if(conversation && !source.EchoCancelled)throw new EchoException();
                lock(gate) {
                    if(run.stopped)return;
                    run.echo=conversation;run.ready=true;Monitor.PulseAll(gate);
                }
                var handles=new WaitHandle[] {run.cancel,source.Signal};
                while(WaitHandle.WaitAny(handles,500)!=0) {
                    // A timeout also probes for device removal on silent endpoints.
                    if(conversation && !source.EchoCancelled)throw new EchoException();
                    while(!run.cancel.WaitOne(0)) {
                        byte[] packet=source.Read();
                        if(packet==null)break;
                        if(run.cancel.WaitOne(0)) { Array.Clear(packet,0,packet.Length);break; }
                        if(conversation && !source.EchoCancelled) {
                            Array.Clear(packet,0,packet.Length);
                            throw new EchoException();
                        }
                        onPcm(packet);
                    }
                }
            }
        } catch(EchoException) { failure=PushToTalk; }
        catch(Exception) { failure=run.ready ? Interrupted : Unavailable; }
        finally {
            bool notify;
            lock(gate) {
                notify=run.ready && !run.stopped && failure!=null;
                if(!run.ready && !run.stopped)run.error=failure ?? Unavailable;
                run.echo=false;
                if(current==run)current=null;
                run.cancel.Dispose();
                Monitor.PulseAll(gate);
            }
            if(notify)try { onError(failure); } catch(Exception) { /* A closing host may already be gone. */ }
        }
    }

    internal void Stop() {
        Thread worker;
        lock(gate) {
            if(current==null)return;
            current.stopped=true;current.echo=false;current.cancel.Set();
            worker=current.worker;Monitor.PulseAll(gate);
        }
        // Never wait on the callback's own thread or freeze the UI on a stalled driver.
        if(worker!=Thread.CurrentThread)worker.Join(120);
    }
    public void Dispose() { lock(gate)disposed=true;Stop(); }

    internal static byte[] CopyPacket(IntPtr buffer, uint frames, bool silent) {
        if(frames==0 || frames>16000 || (!silent && buffer==IntPtr.Zero))
            throw new InvalidOperationException(Interrupted);
        byte[] bytes=new byte[checked((int)frames*2)];
        if(!silent)Marshal.Copy(buffer,bytes,0,bytes.Length);
        return bytes;
    }
    sealed class EchoException : Exception {}

    sealed class Wasapi : IPackets {
        const int SharedMode=0, Speech=9, Communications=3, Capture=1, DefaultRole=0, CommunicationRole=2;
        const uint ConvertPcm=0x80000000, Quality=0x08000000, EventCallback=0x00040000, NoPersist=0x00080000;
        const uint Silent=2, Discontinuity=1;
        const int NoInterface=unchecked((int)0x80004002);
        static readonly Guid AecEffect=new Guid("6F64ADBE-8211-11E2-8C70-2C27D7F001FA");
        readonly AutoResetEvent packets=new AutoResetEvent(false);
        IDevices devices;
        IDevice device;
        IClient client;
        ICapture reader;
        IEffects effects;
        IEchoControl control;
        bool started,received;

        static void Check(int hr) { if(hr<0)Marshal.ThrowExceptionForHR(hr); }
        static void Release(object obj) {
            if(obj!=null && Marshal.IsComObject(obj))try { Marshal.ReleaseComObject(obj); } catch(COMException) {}
        }
        public WaitHandle Signal { get { return packets; } }

        public void Open(bool conversation) {
            devices=(IDevices)new DeviceEnumerator();
            Check(devices.GetDefaultAudioEndpoint(Capture,conversation?CommunicationRole:DefaultRole,out device));
            Guid iid=typeof(IClient).GUID;
            object value;
            Check(device.Activate(ref iid,23,IntPtr.Zero,out value));
            client=(IClient)value;
            var properties=new Properties { size=(uint)Marshal.SizeOf(typeof(Properties)), category=conversation?Communications:Speech };
            Check(client.SetClientProperties(ref properties));
            var format=new WaveFormat { tag=1, channels=1, sampleRate=16000, bytesPerSecond=32000, blockAlign=2, bits=16 };
            Check(client.Initialize(SharedMode,ConvertPcm|Quality|EventCallback|NoPersist,0,0,ref format,IntPtr.Zero));
            Check(client.SetEventHandle(packets.SafeWaitHandle.DangerousGetHandle()));
            iid=typeof(ICapture).GUID;
            Check(client.GetService(ref iid,out value));
            reader=(ICapture)value;
            if(conversation)ConfigureEchoCancellation();
        }

        void ConfigureEchoCancellation() {
            Guid iid=typeof(IEffects).GUID;
            object value;
            if(client.GetService(ref iid,out value)<0 || value==null)throw new EchoException();
            effects=(IEffects)value;
            iid=typeof(IEchoControl).GUID;
            int hr=client.GetService(ref iid,out value);
            // Some active AEC effects manage their own reference. An unavailable
            // control is acceptable only when the effects manager confirms AEC.
            if(hr>=0 && value!=null) {
                control=(IEchoControl)value;
                if(control.SetEchoCancellationRenderEndpoint(null)<0)throw new EchoException();
            } else if(hr!=NoInterface)throw new EchoException();
            Effect state;
            if(!FindEcho(out state))throw new EchoException();
            if(state.state!=1 && (state.canSet==0 || effects.SetAudioEffectState(AecEffect,1)<0))
                throw new EchoException();
        }

        bool FindEcho(out Effect found) {
            found=new Effect();
            if(effects==null)return false;
            IntPtr list=IntPtr.Zero;
            try {
                uint count;
                if(effects.GetAudioEffects(out list,out count)<0 || list==IntPtr.Zero || count>1024)return false;
                int stride=Marshal.SizeOf(typeof(Effect));
                for(int i=0;i<count;i++) {
                    var effect=(Effect)Marshal.PtrToStructure(IntPtr.Add(list,i*stride),typeof(Effect));
                    if(effect.id==AecEffect) { found=effect;return true; }
                }
                return false;
            } finally { if(list!=IntPtr.Zero)Marshal.FreeCoTaskMem(list); }
        }
        public bool EchoCancelled {
            get { Effect current;return FindEcho(out current) && current.state==1; }
        }
        public void Start() { Check(client.Start());started=true; }
        public byte[] Read() {
            uint size;
            Check(reader.GetNextPacketSize(out size));
            if(size==0)return null;
            IntPtr buffer;
            uint frames,flags;
            int hr=reader.GetBuffer(out buffer,out frames,out flags,IntPtr.Zero,IntPtr.Zero);
            Check(hr);
            if(frames==0)return null;
            try {
                // Do not let lost packets silently remove part of a command.
                if(received && (flags&Discontinuity)!=0)throw new InvalidOperationException(Interrupted);
                received=true;
                return CopyPacket(buffer,frames,(flags&Silent)!=0);
            } finally { Check(reader.ReleaseBuffer(frames)); }
        }
        public void Dispose() {
            try { if(started && client!=null)client.Stop(); }
            finally {
                Release(control);Release(effects);Release(reader);Release(client);Release(device);Release(devices);
                packets.Dispose();
            }
        }
    }

    [StructLayout(LayoutKind.Sequential,Pack=2)]
    struct WaveFormat {
        internal ushort tag,channels;
        internal uint sampleRate,bytesPerSecond;
        internal ushort blockAlign,bits,extra;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Properties { internal uint size; internal int offload,category,options; }
    [StructLayout(LayoutKind.Sequential)]
    struct Effect { internal Guid id; internal int canSet,state; }

    // win32 mmdeviceapi.h and audioclient.h. Preserve inherited vtable slots.
    [ComImport,Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class DeviceEnumerator {}
    [ComImport,Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDevices {
        [PreserveSig]int EnumAudioEndpoints(int flow,uint mask,out IntPtr list);
        [PreserveSig]int GetDefaultAudioEndpoint(int flow,int role,out IDevice endpoint);
    }
    [ComImport,Guid("D666063F-1587-4E43-81F1-B948E807363F"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDevice {
        [PreserveSig]int Activate(ref Guid iid,uint context,IntPtr args,[MarshalAs(UnmanagedType.IUnknown)]out object obj);
    }
    [ComImport,Guid("726778CD-F60A-4EDA-82DE-E47610CD78AA"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IClient {
        [PreserveSig]int Initialize(int mode,uint flags,long duration,long period,ref WaveFormat format,IntPtr session);
        [PreserveSig]int GetBufferSize(out uint size);
        [PreserveSig]int GetStreamLatency(out long time);
        [PreserveSig]int GetCurrentPadding(out uint frames);
        [PreserveSig]int IsFormatSupported(int mode,IntPtr format,out IntPtr closest);
        [PreserveSig]int GetMixFormat(out IntPtr format);
        [PreserveSig]int GetDevicePeriod(out long normal,out long minimum);
        [PreserveSig]int Start();
        [PreserveSig]int Stop();
        [PreserveSig]int Reset();
        [PreserveSig]int SetEventHandle(IntPtr handle);
        [PreserveSig]int GetService(ref Guid iid,[MarshalAs(UnmanagedType.IUnknown)]out object value);
        [PreserveSig]int IsOffloadCapable(int category,out int capable);
        [PreserveSig]int SetClientProperties(ref Properties properties);
    }
    [ComImport,Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ICapture {
        [PreserveSig]int GetBuffer(out IntPtr data,out uint frames,out uint flags,IntPtr pos,IntPtr qpc);
        [PreserveSig]int ReleaseBuffer(uint frames);
        [PreserveSig]int GetNextPacketSize(out uint frames);
    }
    [ComImport,Guid("4460B3AE-4B44-4527-8676-7548A8ACD260"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IEffects {
        [PreserveSig]int RegisterAudioEffectsChangedNotificationCallback(IntPtr callback);
        [PreserveSig]int UnregisterAudioEffectsChangedNotificationCallback(IntPtr callback);
        [PreserveSig]int GetAudioEffects(out IntPtr effects,out uint count);
        [PreserveSig]int SetAudioEffectState(Guid id,int state);
    }
    [ComImport,Guid("F4AE25B5-AAA3-437D-B6B3-DBBE2D0E9549"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IEchoControl {
        [PreserveSig]int SetEchoCancellationRenderEndpoint([MarshalAs(UnmanagedType.LPWStr)]string reference);
    }
}
}
