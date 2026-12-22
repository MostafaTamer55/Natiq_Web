@echo off
chcp 65001 >nul
cd /d "%~dp0"
REM Natiq + VoiceTut: bey-shaghal server el sot (Ahmed) we by-fta7 el site 3ala http://127.0.0.1:5005/app.html
set PYEXE=
if defined NATIQ_VENV if exist "%NATIQ_VENV%\Scripts\python.exe" set "PYEXE=%NATIQ_VENV%\Scripts\python.exe"
if not defined PYEXE if exist "%~dp0..\Natiq\.venv\Scripts\python.exe" set "PYEXE=%~dp0..\Natiq\.venv\Scripts\python.exe"
if not defined PYEXE if exist "M:\AI\innov\Hand Sign Project\natiq-repo\Natiq\.venv\Scripts\python.exe" set "PYEXE=M:\AI\innov\Hand Sign Project\natiq-repo\Natiq\.venv\Scripts\python.exe"
if not defined PYEXE (
  echo Mesh la2y el venv bta3 Natiq. 7ot el masar: set NATIQ_VENV=C:\...\natiq-repo\Natiq\.venv  we shaghal el file tany.
  pause
  exit /b 1
)
echo Python: %PYEXE%
echo Loading VoiceTut (about a minute)...
"%PYEXE%" "%~dp0tools\voicetut_server.py"
pause
