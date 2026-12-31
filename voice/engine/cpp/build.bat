@echo off
rem Build the C++ engine on Windows with the Visual Studio 2022 C++ tools (MSVC) and Ninja.
rem Output: cpp\build\tts_m14.exe (and m22_g2p_dump.exe). Needs git (CMake downloads ggml v0.29.0).
rem Extra CMake options can be passed through, e.g.  build.bat -DTTS_AVX2=ON -DTTS_AVX_VNNI=ON
rem eSpeak NG (GPL-3) is copied next to the program from the pip package espeakng-loader 0.2.4 (the build the model was
rem trained with): pip install espeakng-loader==0.2.4, or set ESPEAK_DIR to a folder holding espeak-ng.dll and espeak-ng-data.
setlocal
cd /d "%~dp0"
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSWHERE%" (echo Visual Studio 2022 or its Build Tools are needed & exit /b 1)
for /f "usebackq tokens=*" %%i in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VS=%%i"
if not defined VS (echo The "Desktop development with C++" workload is needed & exit /b 1)
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release %* || exit /b 1
cmake --build build --config Release -j 8 || exit /b 1
if not defined ESPEAK_DIR for /f "usebackq tokens=*" %%i in (`python -c "import espeakng_loader, os; print(os.path.dirname(espeakng_loader.__file__))" 2^>nul`) do set "ESPEAK_DIR=%%i"
if not exist "%ESPEAK_DIR%\espeak-ng.dll" (
  echo.
  echo Built, but eSpeak NG was not found: pip install espeakng-loader==0.2.4 and run build.bat again,
  echo or copy espeak-ng.dll and espeak-ng-data into cpp\build yourself. Without it only hi, sd, mni, gu and mr work.
  exit /b 0
)
copy /y "%ESPEAK_DIR%\espeak-ng.dll" build\ >nul || exit /b 1
robocopy "%ESPEAK_DIR%\espeak-ng-data" build\espeak-ng-data /e /nfl /ndl /njh /njs /np >nul
if errorlevel 8 exit /b 1
echo.
echo Built: %~dp0build\tts_m14.exe  (eSpeak NG from %ESPEAK_DIR%)
exit /b 0
