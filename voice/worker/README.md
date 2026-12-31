# Urdu voice program

LocalPilot.Voice.exe turns Urdu text into speech. It is a separate program with no window, network port or log. The compiled program is in [vendor/urdu-voice.zip](../../vendor/urdu-voice.zip) and the release build uses that copy.

- [Voice.cpp](Voice.cpp) reads text from stdin and writes a WAV to stdout.
- [../engine](../engine) is the Tiny Voca Indic engine it links, under Apache 2.0.
- [Build.ps1](Build.ps1) and [Compile.cmd](Compile.cmd) are the scripts that built it. They expect the engine, already compiled with ggml 0.29.0, in a folder named indic next to this one.
- eSpeak NG 1.52.0 is loaded at run time. See [CREDITS.md](CREDITS.md).

## Protocol

Start it with `--resident`. For each request send an unsigned 32-bit little-endian byte count, then that many bytes of UTF-8 text (1 to 1,000). The answer is one mono 24 kHz PCM16 WAV. Close stdin to stop the program.
