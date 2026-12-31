# Builds dist\LocalPilot-windows-x64.zip on 64-bit Windows with Rust and Visual Studio C++ Build Tools.
# The release workflow runs the same script. Downloads are pinned by SHA-256.
$ErrorActionPreference='Stop'
$root=$PSScriptRoot
Set-Location -LiteralPath $root
$number=[regex]::Match([IO.File]::ReadAllText("$root\studio\Profile.cs"),'Number="([0-9.]+)"').Groups[1].Value
$out="$root\dist\LocalPilot"
$tmp="$root\dist\parts"
if(Test-Path -LiteralPath "$root\dist"){Remove-Item -LiteralPath "$root\dist" -Recurse -Force}
New-Item -ItemType Directory -Path $out,$tmp,"$out\UrduVoice","$out\runtime\whisper-v1.9.6","$out\runtime\sherpa-onnx-2.0.4\Scripts","$out\models\silero-vad-6.3","$out\licenses" | Out-Null
function Get-Part([string]$Url,[string]$Sha,[string]$To){
    & curl.exe --fail --location --silent --show-error --retry 5 --retry-all-errors -o $To $Url
    if($LASTEXITCODE){throw "Download failed: $Url"}
    if((Get-FileHash -LiteralPath $To).Hash -ne $Sha){throw "Wrong content: $Url"}
}
function Invoke-Tool([string]$Name,[scriptblock]$Command){
    Write-Host "== $Name"
    & $Command
    if($LASTEXITCODE){throw "$Name failed"}
}

# Rust: the local model and speech service, and the engine that works with Calculator and Notepad.
$env:RUSTFLAGS='-C target-feature=+crt-static'
Invoke-Tool 'Core tests' {cargo test --release --locked -p localpilot-core}
Invoke-Tool 'Core' {cargo build --release --locked -p localpilot-core}
Copy-Item -LiteralPath target\release\localpilot-core.exe -Destination $out
Invoke-Tool 'Engine' {rustc --cfg resident_core --crate-name localpilot_engine --crate-type cdylib --edition 2021 -O -C strip=symbols -C target-feature=+crt-static src\studio.rs -o "$tmp\LocalPilotEngine.dll"}
Copy-Item -LiteralPath "$tmp\LocalPilotEngine.dll" -Destination $out

# C#: the window. The compiler is part of Windows.
$framework="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$csc="$framework\csc.exe"
$base=@('/nologo','/langversion:5','/platform:x64','/codepage:65001','/optimize+')
$refs=@('System.Core','System','System.Xaml','System.Web.Extensions','System.Security','System.Drawing') | ForEach-Object {"/r:$_.dll"}
$refs+='PresentationFramework','PresentationCore','WindowsBase','UIAutomationClient','UIAutomationTypes' | ForEach-Object {"/r:$framework\WPF\$_.dll"}
foreach($dll in 'Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.Wpf.dll'){$refs+="/r:$root\vendor\webview2\$dll"}
Copy-Item -Path "$root\vendor\webview2\*.dll" -Destination $out
$assets=@('/resource:studio\web\fonts\NotoNastaliqUrdu.ttf,Noto.ttf','/resource:studio\calculator.wav,calculator.wav','/resource:studio\organize.wav,organize.wav')
foreach($file in Get-ChildItem -Path studio\web -File | Where-Object {$_.Name -ne 'landscape.svg'}){$assets+="/resource:studio\web\$($file.Name),$($file.Name)"}
$sources=Get-ChildItem -Path studio\*.cs | ForEach-Object {$_.FullName}
Invoke-Tool 'Window' {& $csc @base /target:winexe /win32icon:studio\pilot.ico @refs "/out:$out\LocalPilot.exe" @assets /define:RESIDENT_CORE @sources}
Invoke-Tool 'Voice turn tests' {& $csc @base /r:System.Web.Extensions.dll "/out:$tmp\VoiceLogic.exe" studio\VoiceTurns.cs studio\test\VoiceLogic.cs; if(!$LASTEXITCODE){& "$tmp\VoiceLogic.exe"}}
Invoke-Tool 'Trial program' {& $csc @base /r:System.Web.Extensions.dll "/out:$root\dist\Smoke.exe" studio\CoreClient.cs studio\test\Smoke.cs}

# Speech parts.
Expand-Archive -LiteralPath vendor\urdu-voice.zip -DestinationPath "$out\UrduVoice"
Get-Part 'https://huggingface.co/RL10x/tiny-voca-indic-30m/resolve/87dac47b8a2c3a3f51cdea0c3fbbd5e7a737a311/models/tts_indic_30m_q8_0.gguf' '87A9B43251A04E85CD731D8E8C9E91E6C0E6A323CAC409B96A83B614507019A9' "$out\UrduVoice\tts_indic_30m_q8_0.gguf"
Copy-Item -LiteralPath vendor\whisper-cli.exe -Destination "$out\runtime\whisper-v1.9.6"
Copy-Item -LiteralPath vendor\silero_vad.onnx -Destination "$out\models\silero-vad-6.3"
Get-Part 'https://files.pythonhosted.org/packages/17/1c/c257f40d17c228c627961f7d65fbb2aa4397c7393cb6779b99eeb32f9947/sherpa_onnx_core-2.0.4-py3-none-win_amd64.whl' 'C4AE7A06BEDC35B52F1278C2DBDDD5D33758AE0573A11357BCF87577C8502574' "$tmp\sherpa.zip"
Expand-Archive -LiteralPath "$tmp\sherpa.zip" -DestinationPath "$tmp\sherpa"
foreach($dll in 'onnxruntime.dll','sherpa-onnx-c-api.dll'){Copy-Item -LiteralPath "$tmp\sherpa\sherpa_onnx\lib\$dll" -Destination "$out\runtime\sherpa-onnx-2.0.4\Scripts"}

# The Microsoft C++ runtime, for PCs that do not have it. The installer adds it to the model runtime too.
$vs=& "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products '*' -property installationPath
$redist=Get-ChildItem -Path "$vs\VC\Redist\MSVC\*\x64\Microsoft.VC*.CRT" -Directory | Sort-Object FullName | Select-Object -Last 1
if(!$redist){throw 'The Microsoft C++ redistributable files were not found.'}
$runtime=@('msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll' | ForEach-Object {Join-Path $redist.FullName $_})
$runtime+=(Get-ChildItem -Path "$($redist.Parent.FullName)\Microsoft.VC*.OpenMP\vcomp140.dll" | Select-Object -Last 1).FullName
foreach($folder in 'UrduVoice','runtime\whisper-v1.9.6'){Copy-Item -LiteralPath $runtime -Destination "$out\$folder"}

Copy-Item -Path LICENSE,docs\licenses\*,docs\THIRD_PARTY.md -Destination "$out\licenses"
Set-Content -LiteralPath "$out\version.txt" -Value $number -Encoding ASCII
Compress-Archive -Path "$out\*" -DestinationPath "$root\dist\LocalPilot-windows-x64.zip"
Get-Item -LiteralPath "$root\dist\LocalPilot-windows-x64.zip" | ForEach-Object {'{0} {1:N0} MB' -f $_.Name,($_.Length/1MB)}
