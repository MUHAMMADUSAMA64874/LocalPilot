# LocalPilot

Talk to your Windows PC in Urdu, Roman Urdu, Hindi or English. LocalPilot works in your apps, changes settings, finds and sorts files, does sums, repeats routines you recorded and answers questions. Speech, screen reading and answers run on your own PC. There is no account, key or subscription.

## Install

Open PowerShell and run:

```powershell
irm https://raw.githubusercontent.com/MUHAMMADUSAMA64874/LocalPilot/main/install.ps1 | iex
```

The same command updates LocalPilot and keeps your routines and settings. If the download stops, run it again and it continues.

| | Built-in model | With Ollama or Atomic Chat (`-NoModel`) |
|---|---|---|
| Disk, no NVIDIA card | about 4 GB | about 1 GB |
| Disk, NVIDIA card with 6 GB or more | about 5.3 GB | about 1 GB |

You need 64-bit Windows 10 (version 1903 or later) or Windows 11, a processor from about 2014 on (AVX2) and a microphone for voice. 16 GB of memory is comfortable, 8 GB can be slow. The answer model and the speech models leave memory after 15 minutes without use.

To use your own local model and skip the 2.8 GB download:

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/MUHAMMADUSAMA64874/LocalPilot/main/install.ps1))) -NoModel
```

To remove LocalPilot with its models, routines and settings, use `-Uninstall` in place of `-NoModel`.

## Try saying

At once, without the model:

- "Awaaz kam karo", "Brightness 70", "Dark mode on karo", "Bluetooth band kar do"
- "WhatsApp kholo", "Chrome aur Calculator kholo"
- "Agla gaana lagao", "Screenshot lo"
- "48 zarb 7 kitna hota hai?", "Downloads mein PDF files alag karo"

As a task, step by step in any app:

- "Notepad kholo aur us mein likho: kal 5 baje meeting"
- "YouTube par Atif Aslam ka gaana chalao"
- "Turn off transparency effects"

For a task LocalPilot shows what it understood and waits for Start. It then reads the names of the buttons and fields in the window on top, takes one step and looks again. The local model is asked only when they leave a choice. No screenshot is taken. A small window shows each step, and Esc stops the task in any app.

## What it will not do on its own

- It asks before a step that sends, posts, deletes, buys, installs or signs out.
- It stays out of terminals, password managers, sign-in pages, and bank and payment pages. Password fields are never read.
- It shows file changes before it makes them, and it can undo the last batch.
- Text on the screen counts as data. It cannot start or approve anything.

Your voice, questions, screen and files stay on the PC. The internet is used only for a website or search you ask for, or for Gemini if you turn it on with your own key.

Answers and steps can be wrong. The built-in model is small. Watch the first runs of a new task. Check anything about health, money, law or safety.

## How it is built

| Part | Language |
|---|---|
| Model and speech service, screen reading and tasks, desktop engine | Rust ([localpilot-core](localpilot-core), [src](src)) |
| Window, recorder, file organizer | C# and WebView2 ([studio](studio)) |
| Screens | HTML, CSS and JavaScript ([studio/web](studio/web)) |
| Urdu voice program | C++ ([voice](voice)) |

[build.ps1](build.ps1) makes the release zip. It needs Rust and the Visual Studio C++ Build Tools. Every push to `main` is tested, built, installed on a clean Windows machine and published as a release. A failed check stops the release.

To publish a new version number, change `Number` in [studio/Profile.cs](studio/Profile.cs).

## License

LocalPilot's own code is under the [MIT License](LICENSE). The parts made by others keep their own licences: see [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md) for models, libraries and licences. eSpeak NG, used for the Urdu voice, is under GPL 3. Its source is at [espeak-ng 1.52.0](https://github.com/espeak-ng/espeak-ng/tree/1.52.0) and the program that loads it is in [voice](voice).
