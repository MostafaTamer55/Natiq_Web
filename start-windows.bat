@echo off
chcp 65001 >nul
cd /d "%~dp0"
REM ناطق: بيشغّل سيرفر صغير على http://localhost:8000 ويفتح الموقع في المتصفح.
where py >nul 2>nul && (set PY=py -3) || (set PY=python)
%PY% --version >nul 2>nul
if errorlevel 1 (
  echo Python mesh mawgood - hafta7 el saf7a direct. law el camera mesh shaghala, nazzel Python aw ista5dem Edge/Chrome.
  start "" "%~dp0index.html"
  exit /b
)
start "" http://localhost:8000/index.html
echo Natiq is running on http://localhost:8000  -  close this window to stop.
%PY% -m http.server 8000 --bind 127.0.0.1
