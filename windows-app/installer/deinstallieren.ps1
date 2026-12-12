# Läuft bei jeder Deinstallation: alles beenden und den Autostart entfernen. Mit -Daten auch die Daten löschen.
param([switch]$Daten)
$ErrorActionPreference = 'SilentlyContinue'
$roaming = Join-Path $env:APPDATA 'ChicoSignalbox'
$basis = Join-Path $env:LOCALAPPDATA 'ChicoSignalbox'

# eigene Prozesse beenden (App, Server, Brücke, Zwischenablage-Wächter), sonst sind die Ordner gesperrt
Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and (
    ($_.Name -in 'node.exe', 'powershell.exe' -and $_.CommandLine -like "*$basis\*") -or
    ($_.Name -eq 'chico-signalbox.exe' -and $_.ExecutablePath -like "$PSScriptRoot\*")) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
# ältere Versionen starteten node ohne vollen Pfad: dann über den Port, der in unseren eigenen Dateien steht
$ports = @((Get-Content "$basis\server\config.json" -Raw | ConvertFrom-Json).port)
$ports += Get-Content "$basis\bruecke\.env" | Where-Object { $_ -match '^KZ_PORT=(\d+)' } | ForEach-Object { $Matches[1] }
foreach ($port in $ports | Where-Object { $_ }) {
    Get-NetTCPConnection -LocalPort $port -State Listen | ForEach-Object { Get-Process -Id $_.OwningProcess } |
        Where-Object ProcessName -eq 'node' | Stop-Process -Force
}
Start-Sleep -Seconds 1

$start = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
Remove-Item (Join-Path $start 'Chico Signalbox.vbs'), (Join-Path $start 'Chico-Signalbox-Bruecke.vbs') -Force
Unregister-ScheduledTask -TaskName 'Chico Signalbox Bruecke' -Confirm:$false
if ($Daten) { Remove-Item $roaming, $basis -Recurse -Force }
