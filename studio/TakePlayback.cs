using System;
using System.IO;
using System.Media;
using System.Threading;
using System.Threading.Tasks;

namespace LocalPilotStudio {
// Plays only the selected session take. No WebView audio, model, TTS, or temp file.
internal sealed class TakePlayback : IDisposable {
    readonly object gate=new object();
    CancellationTokenSource active;
    SoundPlayer player;
    bool closed;
    internal bool Playing {get{lock(gate)return player!=null;}}
    internal bool Pending {get{lock(gate)return active!=null;}}

    internal static byte[] Wave(byte[] pcm){
        if(pcm==null||pcm.Length<6400||(pcm.Length&1)!=0)
            throw new InvalidDataException("Invalid session audio.");
        var bytes=new byte[checked(pcm.Length+44)];
        using(var writer=new BinaryWriter(new MemoryStream(bytes))){
            writer.Write(0x46464952);writer.Write(36+pcm.Length);writer.Write(0x45564157);
            writer.Write(0x20746D66);writer.Write(16);writer.Write((short)1);writer.Write((short)1);
            writer.Write(16000);writer.Write(32000);writer.Write((short)2);writer.Write((short)16);
            writer.Write(0x61746164);writer.Write(pcm.Length);writer.Write(pcm);
        }
        return bytes;
    }
    static byte[] Load(string data,int number){
        byte[] pcm=Profile.ReadSample(data,number);
        try{return Wave(pcm);}
        finally{Array.Clear(pcm,0,pcm.Length);}
    }
    void StopLocked(){
        if(active==null)return;
        var previous=active;active=null;
        if(player!=null){
#if !STUDIO_TEST
            try{player.Stop();}catch(Exception){}
#endif
            player=null;
        }
        previous.Cancel();
    }
    internal void Stop(){lock(gate)StopLocked();}
    internal async Task<bool> Play(string data,int number){
        CancellationTokenSource request;
        lock(gate){
            if(closed)throw new ObjectDisposedException("TakePlayback");
            StopLocked();active=request=new CancellationTokenSource();
        }
        byte[] wav=null;
        SoundPlayer sound=null;
        try{
            wav=await Task.Run(()=>Load(data,number),request.Token).ConfigureAwait(false);
            request.Token.ThrowIfCancellationRequested();
            using(var stream=new MemoryStream(wav,false)){
                sound=new SoundPlayer(stream);
                sound.Load();
                lock(gate){
                    if(active!=request)return false;
                    player=sound;
#if !STUDIO_TEST
                    player.Play();
#endif
                }
                // Mono 16 kHz signed PCM16 is 32 bytes per millisecond.
                await Task.Delay((wav.Length-44)/32+80,request.Token).ConfigureAwait(false);
                lock(gate)return active==request;
            }
        }catch(OperationCanceledException){return false;}
        catch(Exception){
            if(request.IsCancellationRequested)return false;
            throw new InvalidOperationException("Could not play this recording. Check your audio output or record the sentence again.");
        }finally{
            lock(gate){
                if(active==request){
                    if(player!=null){
#if !STUDIO_TEST
                        try{player.Stop();}catch(Exception){}
#endif
                    }
                    active=null;player=null;
                }
            }
            if(sound!=null)sound.Dispose();
            if(wav!=null)Array.Clear(wav,0,wav.Length);
            request.Dispose();
        }
    }
    public void Dispose(){lock(gate){closed=true;StopLocked();}}
}
}
