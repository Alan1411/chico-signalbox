@echo off
rem Kommandozentrale beenden: Server und Zwischenablage-Waechter
powershell -NoProfile -Command "$p = (Get-NetTCPConnection -LocalPort 4321 -State Listen -ErrorAction SilentlyContinue).OwningProcess | Select-Object -First 1; if ($p -and (Get-Process -Id $p).ProcessName -eq 'node') { taskkill /PID $p /T /F | Out-Null; 'Server beendet.' } else { 'Server lief nicht.' }; $skript = Join-Path '%~dp0' 'scripts\zwischenablage.ps1'; Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like ('*-File*' + $skript + '*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; 'Waechter beendet.' }"
ping -n 3 127.0.0.1 >nul
