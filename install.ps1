# LocalPilot for Windows. Run this in PowerShell to install or update:
#   irm https://raw.githubusercontent.com/MUHAMMADUSAMA64874/LocalPilot/main/install.ps1 | iex
#
# Options need this form:
#   & ([scriptblock]::Create((irm https://raw.githubusercontent.com/MUHAMMADUSAMA64874/LocalPilot/main/install.ps1))) -NoModel
#
# -NoModel    Leave out the 3 GB built-in model. Use Ollama, Atomic Chat or another local server instead.
# -Folder     Install somewhere else. The default is %LOCALAPPDATA%\LocalPilot.
# -Uninstall  Remove the app, its models, your routines and your settings.
param([switch]$NoModel,[switch]$Uninstall,[string]$Folder,[string]$Package,[switch]$NoStart)
& {
    $ErrorActionPreference='Stop'
    $ProgressPreference='SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol=[Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $repo='https://github.com/MUHAMMADUSAMA64874/LocalPilot'
    if(!$Folder){
        $Folder="$env:LOCALAPPDATA\LocalPilot"
        # The speech programs cannot open paths with letters outside English.
        if($Folder -match '[^\x20-\x7e]'){$Folder="$env:SystemDrive\LocalPilot"}
    }
    $Folder=[IO.Path]::GetFullPath($Folder)
    $links=@("$([Environment]::GetFolderPath('Programs'))\LocalPilot.lnk","$([Environment]::GetFolderPath('Desktop'))\LocalPilot.lnk")
    $inside=$Folder.TrimEnd('\')+'\'
    if(Get-Process | Where-Object {$_.Path -and $_.Path.StartsWith($inside,[StringComparison]::OrdinalIgnoreCase)}){throw 'Close LocalPilot, then run this command again.'}

    if($Uninstall){
        if(!(Test-Path -LiteralPath "$Folder\LocalPilot.exe")){throw "LocalPilot is not in $Folder"}
        Remove-Item -LiteralPath $Folder -Recurse -Force
        $links | Where-Object {Test-Path -LiteralPath $_} | Remove-Item
        Write-Host 'LocalPilot was removed.'
        return
    }

    if(![Environment]::Is64BitOperatingSystem -or [Environment]::OSVersion.Version.Build -lt 18362){throw 'LocalPilot needs 64-bit Windows 10 version 1903 or later.'}
    $cpu=Add-Type -Name Cpu -Namespace LocalPilot -PassThru -MemberDefinition '[DllImport("kernel32.dll")] public static extern bool IsProcessorFeaturePresent(uint feature);'
    if(!$cpu::IsProcessorFeaturePresent(40)){throw 'This processor is too old. LocalPilot needs AVX2 (most PCs from 2014 on).'}
    New-Item -ItemType Directory -Force -Path $Folder,"$Folder\tmp" | Out-Null

    function Get-Part([string]$Url,[string]$Sha,[string]$To,[string]$Label){
        if(Test-Path -LiteralPath $To){return}
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $To) | Out-Null
        Write-Host "Downloading $Label"
        # An interrupted download continues where it stopped the next time.
        $ready=$Sha -and (Test-Path -LiteralPath "$To.part") -and (Get-FileHash -LiteralPath "$To.part").Hash -eq $Sha
        if($ready){Move-Item -LiteralPath "$To.part" -Destination $To;return}
        & curl.exe --fail --location --retry 5 --retry-delay 2 --progress-bar --continue-at - -o "$To.part" $Url
        if($LASTEXITCODE){throw "The download stopped. Run the command again to continue. ($Label)"}
        if($Sha -and (Get-FileHash -LiteralPath "$To.part").Hash -ne $Sha){
            Remove-Item -LiteralPath "$To.part"
            throw "The file was damaged on the way. Run the command again. ($Label)"
        }
        Move-Item -LiteralPath "$To.part" -Destination $To
    }

    function Expand-Part([string]$Zip,[string]$To){
        New-Item -ItemType Directory -Force -Path $To | Out-Null
        & "$env:SystemRoot\System32\tar.exe" -xf $Zip -C $To
        if($LASTEXITCODE){throw "Could not unpack $Zip. Check the free space and run the command again."}
    }

    $app="$Folder\tmp\app.zip"
    if($Package){Copy-Item -LiteralPath $Package -Destination $app -Force}
    else{
        Remove-Item -Path "$app*" -Force -ErrorAction SilentlyContinue
        Get-Part "$repo/releases/latest/download/LocalPilot-windows-x64.zip" '' $app 'LocalPilot'
    }
    Expand-Part $app $Folder
    Remove-Item -LiteralPath $app

    # An NVIDIA card with 6 GB gets the fast runtime (1.4 GB). Every other PC gets the small one (70 MB).
    $llama="$Folder\runtime\llama-b13368"
    if(!(Test-Path -LiteralPath "$llama\llama-server.exe")){
        $base='https://github.com/ggml-org/llama.cpp/releases/download/b13368'
        $memory=0
        try{$memory=[int](& nvidia-smi.exe --query-gpu=memory.total --format=csv,noheader,nounits 2>$null | Select-Object -First 1)}catch{}
        $parts=@(if($memory -ge 5500 -and !$NoModel){@(
            @('llama-b13368-bin-win-cuda-12.4-x64.zip','3295675782A69300436556F588FC56C3BD09200C6C9A259ACA1114C0BCD56654'),
            @('cudart-llama-bin-win-cuda-12.4-x64.zip','8C79A9B226DE4B3CACFD1F83D24F962D0773BE79F1E7B75C6AF4DED7E32AE1D6'))}
            else{,@('llama-b13368-bin-win-cpu-x64.zip','6DDC1B22F4D41C191097CB1474E6CCC64D76F006C2B178CB04C61E64CDDC103F')})
        $stage="$Folder\tmp\llama"
        foreach($part in $parts){
            Get-Part "$base/$($part[0])" $part[1] "$Folder\tmp\$($part[0])" 'the model runtime'
            Expand-Part "$Folder\tmp\$($part[0])" $stage
            Remove-Item -LiteralPath "$Folder\tmp\$($part[0])"
        }
        # Keep only the server. The other tools are not used.
        Get-ChildItem -Path "$stage\*.exe","$stage\*-impl.dll","$stage\ggml-rpc.dll" | Where-Object {$_.Name -notlike 'llama-server*'} | Remove-Item
        Copy-Item -Path "$Folder\UrduVoice\msvcp140.dll","$Folder\UrduVoice\vcruntime140*.dll" -Destination $stage
        Move-Item -LiteralPath $stage -Destination $llama
    }

    $hub='https://huggingface.co'
    $indic="$hub/parismitaglobalsolutions/indicconformer-sherpa-onnx/resolve/9721eb71eea141fae0982cfcdb9dd2e3d4953c4a"
    $speech="$Folder\models\indic-asr-9721eb7"
    Get-Part "$indic/tokens.txt" 'EE60967630213F31951817AC8B402B92EC18CCE80718A24A49B388E56672DFB2' "$speech\tokens.txt" 'the speech word list'
    Get-Part "$indic/ur/model.int8.onnx" '0239F1C371A38F7623F29A8D7BAE79F91F16F58ABA45EA67103630DBB425CB07' "$speech\ur\model.int8.onnx" 'Urdu speech (190 MB)'
    Get-Part "$indic/hi/model.int8.onnx" '915C71E04DD7E5378A4057FDEBB252B3A587188E4E99DB6D7CE0909AD5AD05FA' "$speech\hi\model.int8.onnx" 'Hindi speech (190 MB)'
    Get-Part "$hub/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small.bin" '1BE3A9B2063867B937E64E2EC7483364A79917E157FA98C5D94B5C1FFFEA987B' "$Folder\models\whisper\ggml-small.bin" 'English and mixed speech (465 MB)'
    if(!$NoModel){
        Get-Part "$hub/ggml-org/Qwen3.5-4B-GGUF/resolve/8d43d974efc48399cb58957ad49c8b26bf5a109c/Qwen3.5-4B-Q4_K_M.gguf" '217002FA8008EF4FC6D548353A3AEBEF055A96E6FF8E0E2C0953EF8254A89C14' "$Folder\models\qwen35\Qwen3.5-4B-Q4_K_M.gguf" 'the answer model (2.8 GB)'
    }

    $shell=New-Object -ComObject WScript.Shell
    foreach($path in $links){
        $link=$shell.CreateShortcut($path)
        $link.TargetPath="$Folder\LocalPilot.exe"
        $link.WorkingDirectory=$Folder
        $link.Save()
    }
    Write-Host ''
    Write-Host "LocalPilot $(Get-Content -LiteralPath "$Folder\version.txt") is ready. Open it from the Start menu or the desktop." -ForegroundColor Green
    if($NoModel){Write-Host 'Open Models in the app and choose Ollama, Atomic Chat or another local server.'}
    if(!$NoStart){Start-Process -FilePath "$Folder\LocalPilot.exe"}
}
