// Finite, explicitly started pointer recording. No keyboard hooks or input injection.
// Capture resolves approved targets off the hook thread. Nothing is written to disk.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;

namespace LocalPilotStudio {
internal sealed class DesktopRecorder : IDisposable {
    const int Limit=150, MaxQueue=64, Minutes=15;
    const int Left=0x201, LeftUp=0x202, Right=0x204, RightUp=0x205, Wheel=0x20a;
    readonly object lifecycle=new object();
    Session session;
    bool disposed;

    internal void Start(){
        lock(lifecycle){
            if(disposed)throw new ObjectDisposedException("DesktopRecorder");
            if(session!=null && !session.closed)throw new InvalidOperationException("Finish the previous recording first.");
            session=new Session();
            try{session.Begin();}
            catch{session.Close(true);throw;}
        }
    }
    internal object Status(){
        lock(lifecycle){
            if(session!=null)return session.Status();
            return new {active=false,count=0,app="",paused=false,error="",skipped=0};
        }
    }
    internal void Pause(bool on){
        lock(lifecycle){
            if(session==null || session.closed)throw new InvalidOperationException("No active recording.");
            session.Pause(on);
        }
    }
    internal List<DesktopStep> Stop(bool discard){
        lock(lifecycle){
            if(session==null || session.closed)return new List<DesktopStep>();
            return session.Close(discard);
        }
    }
    public void Dispose(){
        lock(lifecycle){disposed=true;Stop(true);}
    }
#if STUDIO_TEST || DESKTOP_RECORDER_TEST
    internal void TestAdd(DesktopStep step){lock(lifecycle){session.TestAdd(step);}}
#endif
#if DESKTOP_RECORDER_TEST
    internal void TestMouse(int msg,int x,int y,int delta,long ms,int flags){
        lock(lifecycle){session.Offer(msg,x,y,delta,ms,flags);}
    }
    internal void TestDrain(){session.TestDrain();}
    internal void TestLimit(){session.Expire();}
#endif
    struct Sample {
        internal int msg,x,y,delta,version;
        internal long ms;
    }
    sealed class Session {
        readonly object gate=new object();
        readonly List<DesktopStep> steps=new List<DesktopStep>(Limit);
        readonly Queue<Sample> queue=new Queue<Sample>(MaxQueue);
        readonly Stopwatch clock=Stopwatch.StartNew();
        Thread worker;
#if !STUDIO_TEST && !DESKTOP_RECORDER_TEST
        Thread input;
        bool started;
#endif
        internal bool closed;
        bool active=true,paused,processing;
        int finalCount;
        string finalApp="";
        int version,skipped;
        string error="";
        int distanceX=4,distanceY=4,doubleMs=500;
        int held,originX,originY,wheelDelta,wheelX,wheelY;
        bool dragged;
        long wheelTime=-1;
        // The worker alone owns pairing. Pause changes version and invalidates in-flight work.
        DesktopStep pending;
        Sample down,last;
        bool mayMerge,ignoreUp;
        long previous=-1;
        internal object Status(){
            lock(gate)return new {active=active,count=closed?finalCount:steps.Count,app=closed?finalApp:steps.Count==0?"":steps[steps.Count-1].app,
                paused=paused,error=error,skipped=skipped};
        }
        internal void Begin(){
            worker=new Thread(ReadQueue){IsBackground=true,Name="LocalPilot pointer targets"};
            worker.SetApartmentState(ApartmentState.MTA);
            worker.Start();
#if !STUDIO_TEST && !DESKTOP_RECORDER_TEST
            input=new Thread(Pump){IsBackground=true,Name="LocalPilot mouse session"};
            input.Start();
            lock(gate){
                while(!started && active && clock.ElapsedMilliseconds<3000)Monitor.Wait(gate,80);
                if(!started || !active)throw new InvalidOperationException("Mouse recording could not start. Try again.");
            }
#endif
        }
        internal void Pause(bool on){
            lock(gate){
                if(!active || paused==on)return;
                paused=on;version++;held=wheelDelta=0;
                queue.Clear();pending=null;mayMerge=ignoreUp=false;previous=-1;
            }
        }
        void Halt(string why){
            active=false;paused=false;
            if(why.Length!=0 && error.Length==0)error=why;
            Monitor.PulseAll(gate);
        }
        internal void Expire(){lock(gate){if(active)Halt("Recording stopped at 15 minutes. Review the captured steps.");}}
        internal List<DesktopStep> Close(bool discard){
            lock(gate){
                Halt("");
                if(discard){version++;queue.Clear();steps.Clear();pending=null;}
            }
            // The message pump has a short independent timer. A slow provider never owns the hook.
#if !STUDIO_TEST && !DESKTOP_RECORDER_TEST
            if(input!=null && input.IsAlive)input.Join(800);
#endif
            if(worker!=null && worker.IsAlive)worker.Join(discard?100:1600);
            lock(gate){
                if(!discard && (processing || queue.Count>0)){
                    skipped++;Halt("A control did not respond. Review the captured steps.");
                }
                closed=true;version++;queue.Clear();pending=null;
                var result=discard?new List<DesktopStep>():new List<DesktopStep>(steps);
                finalCount=result.Count;finalApp=finalCount>0?result[finalCount-1].app:"";
                steps.Clear();down=last=new Sample();held=originX=originY=wheelX=wheelY=wheelDelta=0;
                return result;
            }
        }
        static bool Near(int a,int b,int tolerance){return Math.Abs((long)a-b)<=tolerance;}
        internal void Offer(int msg,int x,int y,int delta,long ms,int flags){
            if((flags&3)!=0)return; // Skip injected mouse events.
            lock(gate){
                if(!active || paused || closed)return;
                if(ms>=Minutes*60000){Halt("Recording stopped at 15 minutes. Review the captured steps.");return;}
                if(msg==0x200){
                    // A motion event only invalidates a drag. It is never queued.
                    if(held!=0 && (!Near(x,originX,6)||!Near(y,originY,6)))dragged=true;
                    return;
                }
                if(msg==Left || msg==Right){
                    held=msg;originX=x;originY=y;dragged=false;wheelDelta=0;
                }else if(msg==LeftUp || msg==RightUp){
                    if(held!=msg-1)return;
                    held=0;
                    if(dragged||!Near(x,originX,6)||!Near(y,originY,6))msg=-1;
                }else if(msg==Wheel){
                    if(held!=0){dragged=true;return;}
                    if(wheelTime<0 || ms-wheelTime>450 || !Near(wheelX,x,6) || !Near(wheelY,y,6))wheelDelta=0;
                    wheelX=x;wheelY=y;wheelTime=ms;
                    wheelDelta+=delta;
                    delta=wheelDelta/120;wheelDelta%=120;
                    if(delta==0)return;
                    if(delta>8||delta< -8){skipped++;return;}
                }else return;
                if(queue.Count>=MaxQueue){
                    skipped++;queue.Clear();version++;Halt("The app was too slow to record every click. Review before saving.");return;
                }
                queue.Enqueue(new Sample{msg=msg,x=x,y=y,delta=delta,ms=ms,version=version});
                Monitor.PulseAll(gate);
            }
        }
        void ReadQueue(){
            try{
                while(true){
                    Sample sample;
                    lock(gate){
                        while(queue.Count==0 && active)Monitor.Wait(gate);
                        if(queue.Count==0 || closed)return;
                        sample=queue.Dequeue();processing=true;
                    }
                    try{ProcessOne(sample);}
                    finally{lock(gate){processing=false;Monitor.PulseAll(gate);}}
                }
            }catch(Exception){
                lock(gate){skipped++;Halt("Recording stopped. Check the captured steps.");}
            }
        }
        void ProcessOne(Sample s){
            int delay;
            string kind;
            lock(gate){
                if(s.version!=version || closed || paused)return;
                if(s.msg==LeftUp || s.msg==RightUp || s.msg<0){
                    DesktopStep complete=pending;pending=null;
                    if(ignoreUp){ignoreUp=false;mayMerge=false;return;}
                    if(s.msg<0 || complete==null || s.msg!=down.msg+1 || s.ms-down.ms>2500){
                        skipped++;mayMerge=false;return;
                    }
                    Append(complete,down);return;
                }
                pending=null;ignoreUp=false;
                // Never begin inspecting a new target after Stop or at a stale pointer position.
                if(!active || clock.ElapsedMilliseconds-s.ms>500){
                    if(s.msg==Wheel)skipped++;
                    mayMerge=false;return;
                }
                kind=s.msg==Wheel?"scroll":s.msg==Right?"right":"click";
                delay=previous<0?0:(int)Math.Max(0,Math.Min(30000,s.ms-previous));
            }
            DesktopStep resolved;
            bool own=false;
            try{
#if !STUDIO_TEST || DESKTOP_RECORDER_TEST
                string value=s.msg==Wheel?s.delta.ToString(CultureInfo.InvariantCulture):"";
#endif
#if DESKTOP_RECORDER_TEST
                resolved=DesktopTestTarget.Resolve(s.x,s.y,kind,value,delay);
                own=resolved==null && DesktopTestTarget.SelfSkipped;
#elif STUDIO_TEST
                resolved=null; // TestAdd is the only host fixture path.
#else
                resolved=DesktopSteps.Capture(s.x,s.y,kind,value,delay);
                own=resolved==null && DesktopSteps.SelfSkipped;
#endif
            }catch(Exception){resolved=null;}
            lock(gate){
                if(s.version!=version || closed || paused)return;
                if(s.msg==Wheel){
                    if(resolved==null){if(!own)skipped++;mayMerge=false;return;}
                    Append(resolved,s);
                }else{down=s;pending=resolved;ignoreUp=own;}
            }
        }
        void Append(DesktopStep step,Sample s){
            if(steps.Count>=Limit)return;
            if(mayMerge && steps.Count>0 && s.ms>=last.ms && Near(s.x,last.x,distanceX) && Near(s.y,last.y,distanceY)){
                var old=steps[steps.Count-1];
                if(old.identity==step.identity && old.guard==step.guard && old.app==step.app && old.title==step.title &&
                    old.width==step.width && old.height==step.height && Near(old.x,step.x,distanceX) && Near(old.y,step.y,distanceY)){
                    if(step.kind=="click" && old.kind=="click" && s.ms-last.ms<=doubleMs){
                        old.kind="double";previous=s.ms;mayMerge=false;return;
                    }
                    if(step.kind=="scroll" && old.kind=="scroll" && s.ms-last.ms<=240 &&
                       (last.delta>0)==(s.delta>0) && Math.Abs(last.delta+s.delta)<=8){
                        s.delta+=last.delta;
                        old.value=s.delta.ToString(CultureInfo.InvariantCulture);
                        previous=s.ms;last=s;return;
                    }
                }
            }
            steps.Add(step);previous=s.ms;last=s;mayMerge=true;
            if(steps.Count==Limit)Halt("Recording stopped at 150 steps. Review before saving.");
        }
#if STUDIO_TEST || DESKTOP_RECORDER_TEST
        internal void TestAdd(DesktopStep step){
            lock(gate){
                if(!active || paused)return;
                if(step==null){skipped++;return;}
                steps.Add(step);
                if(steps.Count>=Limit)Halt("Recording stopped at 150 steps. Review before saving.");
            }
        }
#if DESKTOP_RECORDER_TEST
        internal void TestDrain(){
            lock(gate){
                while(queue.Count>0 || processing)if(!Monitor.Wait(gate,2500))throw new Exception("Fixture did not drain.");
            }
        }
#endif
#else
        [StructLayout(LayoutKind.Sequential)]
        struct Message {
            internal IntPtr hwnd;
            internal uint msg;
            internal UIntPtr wp;
            internal IntPtr lp;
            internal uint time;
            internal int x,y;
            internal uint reserved;
        }
        [UnmanagedFunctionPointer(CallingConvention.Winapi)]
        delegate IntPtr MouseCallback(int code,IntPtr wp,IntPtr lp);
        [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SetWindowsHookEx(int type,MouseCallback callback,IntPtr module,uint thread);
        [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr handle);
        [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr handle,int code,IntPtr wp,IntPtr lp);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetMessage(out Message msg,IntPtr hwnd,uint min,uint max);
        [DllImport("user32.dll")] static extern UIntPtr SetTimer(IntPtr window,UIntPtr id,uint ms,IntPtr handler);
        [DllImport("user32.dll")] static extern bool KillTimer(IntPtr window,UIntPtr id);
        [DllImport("user32.dll")] static extern uint GetDoubleClickTime();
        [DllImport("user32.dll")] static extern int GetSystemMetrics(int metric);

        IntPtr Mouse(int code,IntPtr wp,IntPtr lp){
            try{
                if(code==0 && !Volatile.Read(ref paused) && Volatile.Read(ref active)){
                    int msg=(int)wp;
                    if(msg==Left || msg==Right || msg==LeftUp || msg==RightUp || msg==Wheel ||
                       (msg==0x200 && Volatile.Read(ref held)!=0)){
                        int flags=Marshal.ReadInt32(lp,12);
                        if((flags&3)==0){
                            int delta=msg==Wheel?Marshal.ReadInt32(lp,8)>>16:0;
                            Offer(msg,Marshal.ReadInt32(lp),Marshal.ReadInt32(lp,4),delta,clock.ElapsedMilliseconds,flags);
                        }
                    }
                }
            }catch(Exception){lock(gate)Halt("Mouse recording stopped unexpectedly.");}
            return CallNextHookEx(IntPtr.Zero,code,wp,lp);
        }
        void Pump(){
            MouseCallback callback=Mouse;
            IntPtr hook=IntPtr.Zero;
            UIntPtr timer=UIntPtr.Zero;
            try{
                doubleMs=(int)GetDoubleClickTime();
                distanceX=Math.Max(1,GetSystemMetrics(36)/2);
                distanceY=Math.Max(1,GetSystemMetrics(37)/2);
                timer=SetTimer(IntPtr.Zero,UIntPtr.Zero,120,IntPtr.Zero);
                if(timer==UIntPtr.Zero)return;
                lock(gate){if(!active || closed)return;}
                hook=SetWindowsHookEx(14,callback,GetModuleHandle(null),0); // WH_MOUSE_LL only.
                if(hook==IntPtr.Zero)return;
                lock(gate){started=true;Monitor.PulseAll(gate);}
                while(true){
                    lock(gate){if(!active)break;}
                    Message msg;
                    if(GetMessage(out msg,IntPtr.Zero,0,0)<=0)break;
                    if(clock.ElapsedMilliseconds>=Minutes*60000)Expire();
                }
            }catch(Exception){lock(gate)Halt("Mouse recording is unavailable.");}
            finally{
                if(hook!=IntPtr.Zero)UnhookWindowsHookEx(hook);
                if(timer!=UIntPtr.Zero)KillTimer(IntPtr.Zero,timer);
                GC.KeepAlive(callback);
                lock(gate){if(active)Halt("Mouse recording stopped. Review before saving.");}
            }
        }
#endif
    }
}
}
