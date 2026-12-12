@echo off
rem Chico Signalbox starten.
rem Mit .env (KZ_SERVER + KZ_SCHLUESSEL): PC-Bruecke + Zwischenablage-Waechter, Browser auf den VPS.
rem Ohne .env: lokaler Server wie frueher (Notloesung).
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js fehlt. Bitte installieren: https://nodejs.org & pause & exit /b 1)
if not exist cache mkdir cache

set KZ_SERVER=
if exist .env for /f "usebackq tokens=1,* delims==" %%a in (".env") do if "%%a"=="KZ_SERVER" set KZ_SERVER=%%b
set KZ_PORT=4321
if exist .env for /f "usebackq tokens=1,* delims==" %%a in (".env") do if "%%a"=="KZ_PORT" set KZ_PORT=%%b
if defined KZ_SERVER (set SKRIPT=scripts\bruecke.js& set LOG=bruecke) else (set SKRIPT=server\index.js& set LOG=server)

rem Antwortet auf Port %KZ_PORT% das Richtige? 0 = ja, 1 = nichts laeuft, 2 = etwas anderes belegt den Port
set PRUEFEN=powershell -NoProfile -Command "$b = '%KZ_SERVER%' -ne ''; try { $r = Invoke-RestMethod http://127.0.0.1:%KZ_PORT%/status -TimeoutSec 2 } catch { $r = $null }; if ($b -and $r.bruecke -eq $true) { exit 0 }; try { Invoke-RestMethod http://127.0.0.1:%KZ_PORT%/api/daten/einstellungen -TimeoutSec 2 | Out-Null; if ($b) { exit 2 } else { exit 0 } } catch { if (Get-NetTCPConnection -LocalPort %KZ_PORT% -State Listen -ErrorAction SilentlyContinue) { exit 2 } else { exit 1 } }"

%PRUEFEN%
if errorlevel 2 (echo Port %KZ_PORT% ist belegt, vermutlich laeuft noch der alte lokale Server. Bitte erst stop.bat starten. & pause & exit /b 1)
if errorlevel 1 powershell -NoProfile -Command "Start-Process node -ArgumentList '\"%~dp0%SKRIPT%\"' -WorkingDirectory '%~dp0' -WindowStyle Hidden -RedirectStandardOutput '%~dp0cache\%LOG%.log' -RedirectStandardError '%~dp0cache\%LOG%-fehler.log'"

rem Zwischenablage-Waechter (laeuft nur einmal, auch bei mehrfachem Start)
powershell -NoProfile -Command "Start-Process powershell -ArgumentList '-NoProfile','-STA','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File','\"%~dp0scripts\zwischenablage.ps1\"','-Port','%KZ_PORT%' -WindowStyle Hidden"

rem warten, bis die Bruecke/der Server antwortet, dann den Browser oeffnen
for /l %%i in (1,1,30) do (
  %PRUEFEN%
  if not errorlevel 1 goto bereit
  ping -n 2 127.0.0.1 >nul
)
echo Start fehlgeschlagen. Details in cache\%LOG%-fehler.log & pause & exit /b 1
:bereit
if not defined KZ_OHNE_BROWSER if defined KZ_SERVER (start "" %KZ_SERVER%) else (start "" http://localhost:%KZ_PORT%)
