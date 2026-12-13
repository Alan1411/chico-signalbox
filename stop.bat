@echo off
rem Chico Signalbox beenden: Server und Zwischenablage-Waechter
set KZ_PORT=4321
if exist config.json for /f %%p in ('powershell -NoProfile -Command "(Get-Content config.json -Raw | ConvertFrom-Json).port"') do set KZ_PORT=%%p
if exist .env for /f "usebackq tokens=1,* delims==" %%a in (".env") do if "%%a"=="KZ_PORT" set KZ_PORT=%%b
powershell -NoProfile -Command "$p = (Get-NetTCPConnection -LocalPort %KZ_PORT% -State Listen -ErrorAction SilentlyContinue).OwningProcess | Select-Object -First 1; if ($p -and (Get-Process -Id $p).ProcessName -eq 'node') { taskkill /PID $p /T /F | Out-Null; 'Server beendet.' } else { 'Server lief nicht.' }; $skript = Join-Path '%~dp0' 'scripts\zwischenablage.ps1'; Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like ('*-File*' + $skript + '*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; 'Waechter beendet.' }"
ping -n 3 127.0.0.1 >nul
