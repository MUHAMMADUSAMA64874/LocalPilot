# Build from the pinned, already-compiled local engine. Never fetch sources.
[CmdletBinding()]
param([switch]$Resident)
$ErrorActionPreference='Stop'
$root=$PSScriptRoot
$source=Join-Path (Split-Path -Parent $root) 'indic'
$suffix=if($Resident){'-v09'}else{''}
$build=Join-Path $root ("build"+$suffix)
$package=Join-Path $root ("package"+$suffix)
$licenses=Join-Path $package 'licenses'
$gpl=Join-Path $env:ProgramFiles 'Git\mingw64\share\licenses\xz\COPYING.GPLv3'
foreach($dir in $root,$build,$package,$licenses) {
    if(Test-Path -LiteralPath $dir){
        if((Get-Item -LiteralPath $dir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw "Unexpected link: $dir"}
    }else{[void][IO.Directory]::CreateDirectory($dir)}
}
if(Get-ChildItem -LiteralPath $package -Recurse -Force -Attributes ReparsePoint){throw "No package links allowed"}
$pins=@{
    'cpp\src\main.cpp'='BD8FA83C7E4ADEAFA9A0E30B459D08BCA8EBC12BF08AEFA6E2644A1F4B5D121C'
    'cpp\src\m22_frontend.h'='C9BCB6D08FC26A20C82DF93D831F7B3BE0080C6C4BF1760BE1B6333AB880338F'
    'cpp\src\tts.h'='AA5033CB9FEC7CB0709B771F38B7B6CD67E73190035146059E3ED7C2724AA13D'
    'cpp\src\espeak.h'='CF44FE7265F3DFFF15E57ECAC2E5053EF1FEC17CE39BC9E3E3515D4A0165AF88'
    'cpp\build\_deps\ggml-build\src\ggml-base.lib'='3CA36EC36C2CAD7C10F3D45B4C501343E0AFE37B07EE186955EE369B94EDD115'
    'cpp\build\_deps\ggml-build\src\ggml-cpu.lib'='A3EF694CCC8F97EE3203DC50FBD6A92A18B6E4685E63D33126F13521157A1839'
    'cpp\build\_deps\ggml-build\src\ggml.lib'='21204BDD11685707EE838CB545396E149492166CEA1087DB80E9E39DC7A7D22F'
    'models\tts_indic_30m_q8_0.gguf'='87A9B43251A04E85CD731D8E8C9E91E6C0E6A323CAC409B96A83B614507019A9'
    'cpp\build\espeak-ng.dll'='646D387ACBC7AC2AA45E3625AA00A6835AE5D446FF8B0748298C3900B4DDE258'
    'cpp\build\m22_frontend.lib'='0DE548D43D4F80E0EB03F09A62A47C3BB17A576ED54E7E57720FEF18FEA437C6'
    'cpp\build\tts_engine.lib'='62DD3C3DED1AB64F749B9A8EA8B137BC9DD3131AABD452660B03937F5AD70232'
    'NOTICE'='4C072A2780DEFA0088F72EF8A21A5053539B40486D1F75ACFA49C2603CB02AA0'
    'LICENSE'='CFC7749B96F63BD31C3C42B5C471BF756814053E847C10F3EB003417BC523D30'
    'ggml-0.29.0\LICENSE'='94F29BBED6A22C35B992C5C6EBF0E7C92F13B836B90F36F461C9CF2F0F1D010D'
}
foreach($item in $pins.Keys) {
    if((Get-FileHash -LiteralPath (Join-Path $source $item)).Hash -ne $pins[$item]){throw "Source hash mismatch: $item"}
}
if((Get-FileHash -LiteralPath $gpl).Hash -ne '3972DC9744F6499F0F9B2DBF76696F2AE7AD8AF9B23DDE66D6AF86C9DFB36986'){throw 'GPL text mismatch'}
# Keep the reviewed speak_text and wav_bytes routines verbatim. No file writer,
# HTTP, batch handling or CLI flags are brought into the native worker.
$cli=[IO.File]::ReadAllText((Join-Path $source 'cpp\src\main.cpp'))
$start=$cli.IndexOf('const float PEAK =', [StringComparison]::Ordinal)
$stop=$cli.IndexOf('#ifdef _WIN32', $start, [StringComparison]::Ordinal)
$part=$cli.Substring($start,$stop-$start)
if(!$part.Contains('std::string wav_bytes') -or $part.Contains('write_file') -or $part.Contains('httplib')){throw 'Incorrect fragment'}
[IO.File]::WriteAllText((Join-Path $build 'speech.inc'),$part,[Text.UTF8Encoding]::new($false))
if($Resident){& (Join-Path $root 'Compile.cmd') resident}else{& (Join-Path $root 'Compile.cmd')}
if($LASTEXITCODE -ne 0){throw 'C++ worker build failed'}
$depends=@{
    'models\tts_indic_30m_q8_0.gguf'='tts_indic_30m_q8_0.gguf'
    'cpp\build\espeak-ng.dll'='espeak-ng.dll'
    'LICENSE'='licenses\TinyVoca-LICENSE.txt'
    'NOTICE'='licenses\TinyVoca-NOTICE.txt'
    'ggml-0.29.0\LICENSE'='licenses\ggml-LICENSE.txt'
}
foreach($item in $depends.Keys){
    $dest=Join-Path $package $depends[$item]
    Copy-Item -LiteralPath (Join-Path $source $item) -Destination $dest -Force
    if((Get-FileHash -LiteralPath $dest).Hash -ne $pins[$item]){throw "Copy failed: $item"}
}
Copy-Item -LiteralPath $gpl -Destination (Join-Path $licenses 'eSpeak-GPL-3.0.txt') -Force
Copy-Item -LiteralPath (Join-Path $root 'CREDITS.md') -Destination $package -Force
$record=Join-Path $source 'pinned-espeak\espeakng_loader-0.2.4.dist-info\RECORD'
$rows=Import-Csv -LiteralPath $record -Header path,digest,size | Where-Object {$_.path.StartsWith('espeakng_loader/espeak-ng-data/')}
if($rows.Count -ne 364){throw 'Unexpected eSpeak data count'}
foreach($row in $rows){
    $rel=$row.path.Substring('espeakng_loader/'.Length)
    if ($rel.Contains('..') -or $rel.Contains(':') -or $rel.Contains('\')){throw 'Invalid eSpeak path'}
    $src=Join-Path (Join-Path $source 'cpp\build') $rel
    $dest=Join-Path $package $rel
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))
    Copy-Item -LiteralPath $src -Destination $dest -Force
    $h=[Security.Cryptography.SHA256]::Create()
    try{$hash=[Convert]::ToBase64String($h.ComputeHash([IO.File]::ReadAllBytes($dest))).TrimEnd('=').Replace('+','-').Replace('/','_')}
    finally{$h.Dispose()}
    if('sha256='+$hash -ne $row.digest){throw "Unexpected eSpeak resource: $rel"}
}
$files=@(Get-ChildItem -LiteralPath $package -Recurse -Force -File)
if($files.Count -ne 372){throw "Unexpected files in package ($($files.Count))"}
$files | Sort-Object FullName | ForEach-Object {
    $digest=(Get-FileHash -LiteralPath $_.FullName).Hash
    "$digest  $($_.FullName.Substring($package.Length+1))"
} | Set-Content -LiteralPath (Join-Path $build 'package-sha256.txt') -Encoding UTF8
"PASS $($files.Count) files, $(($files|Measure-Object Length -Sum).Sum) bytes"
Get-FileHash -LiteralPath (Join-Path $package 'LocalPilot.Voice.exe') | Format-List
