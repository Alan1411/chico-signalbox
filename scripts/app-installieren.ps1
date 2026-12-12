# Windows-App installieren (oder neu installieren): exe nach %LOCALAPPDATA%\ChicoSignalbox kopieren und
# Verknüpfungen auf dem Desktop und im Startmenü anlegen. Keine Admin-Rechte nötig. Danach hält sich die App selbst aktuell.
#   powershell -ExecutionPolicy Bypass -File scripts\app-installieren.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\app-installieren.ps1 -Exe D:\pfad\chico-signalbox.exe
# Auf einem anderen PC: den Ordner aus `appAblage` (config.json) öffnen und dort installieren.ps1 starten.
param([string]$Exe)
$ErrorActionPreference = 'Stop'
if (-not $Exe) {
    # neben diesem Skript oder die zuletzt veröffentlichte Kopie in `appAblage` (config.json)
    $kandidaten = @(Join-Path $PSScriptRoot 'chico-signalbox.exe')
    $konfig = Join-Path $PSScriptRoot '..\config.json'
    if (Test-Path $konfig) {
        $ablage = (Get-Content $konfig -Raw -Encoding UTF8 | ConvertFrom-Json).appAblage
        if ($ablage) { $kandidaten += Join-Path $ablage 'chico-signalbox.exe' }
    }
    foreach ($kandidat in $kandidaten) {
        if (Test-Path $kandidat) { $Exe = $kandidat; break }
    }
}
if (-not $Exe -or -not (Test-Path $Exe)) { throw 'Keine chico-signalbox.exe gefunden. Mit -Exe <Pfad> angeben.' }

$ziel = Join-Path $env:LOCALAPPDATA 'ChicoSignalbox'
New-Item -ItemType Directory -Force $ziel | Out-Null
$zielExe = Join-Path $ziel 'chico-signalbox.exe'
Get-Process -Name chico-signalbox -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $zielExe } | Stop-Process -Force
Start-Sleep -Milliseconds 400
Copy-Item $Exe $zielExe -Force

$shell = New-Object -ComObject WScript.Shell
foreach ($ordner in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
    $lnk = $shell.CreateShortcut((Join-Path $ordner 'Chico Signalbox (App).lnk'))
    $lnk.TargetPath = $zielExe
    $lnk.WorkingDirectory = $ziel
    $lnk.IconLocation = "$zielExe,0"
    $lnk.Description = 'Chico Signalbox (native Windows-App)'
    $lnk.Save()
}
Write-Host "Installiert: $zielExe"
Write-Host 'Verknuepfung "Chico Signalbox (App)" auf dem Desktop und im Startmenue.'
