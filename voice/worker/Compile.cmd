@echo off
setlocal
set "VS=%ProgramFiles(x86)%\Microsoft Visual Studio\2022\BuildTools"
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul
if errorlevel 1 exit /b 1
cd /d "%~dp0"
set "SUFFIX="
if /I "%~1"=="resident" set "SUFFIX=-v09"
set "TEMP=%CD%\build%SUFFIX%"
set "TMP=%TEMP%"
set "SRC=..\indic\cpp\src"
set "LIBS=..\indic\cpp\build"
set "GGML=%LIBS%\_deps\ggml-build\src"
cl.exe /nologo /std:c++17 /utf-8 /EHsc /MD /W3 /O2 /Ob2 /DNDEBUG /I"%SRC%" /I"build%SUFFIX%" /Fo"build%SUFFIX%\Voice.obj" /Fe"package%SUFFIX%\LocalPilot.Voice.exe" Voice.cpp "%LIBS%\tts_engine.lib" "%LIBS%\m22_frontend.lib" "%GGML%\ggml.lib" "%GGML%\ggml-cpu.lib" "%GGML%\ggml-base.lib" advapi32.lib /link /MACHINE:X64 /INCREMENTAL:NO /SUBSYSTEM:CONSOLE /DYNAMICBASE /NXCOMPAT /OPT:REF /OPT:ICF /Brepro
if errorlevel 1 exit /b 1
dumpbin.exe /nologo /dependents "package%SUFFIX%\LocalPilot.Voice.exe"
exit /b %ERRORLEVEL%
