# Windows-App installieren (oder neu installieren): exe nach %LOCALAPPDATA%\Kommandozentrale kopieren und
# Verknüpfungen auf dem Desktop und im Startmenü anlegen. Keine Admin-Rechte nötig. Danach hält sich die App selbst aktuell.
#   powershell -ExecutionPolicy Bypass -File scripts\app-installieren.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\app-installieren.ps1 -Exe D:\pfad\kommandozentrale.exe
# Auf einem anderen PC: den Ordner aus `appAblage` (config.json) öffnen und dort installieren.ps1 starten.
param([string]$Exe)
$ErrorActionPreference = 'Stop'
if (-not $Exe) {
    # neben diesem Skript oder die zuletzt veröffentlichte Kopie in `appAblage` (config.json)
    $kandidaten = @(Join-Path $PSScriptRoot 'kommandozentrale.exe')
    $konfig = Join-Path $PSScriptRoot '..\config.json'
    if (Test-Path $konfig) {
        $ablage = (Get-Content $konfig -Raw -Encoding UTF8 | ConvertFrom-Json).appAblage
        if ($ablage) { $kandidaten += Join-Path $ablage 'kommandozentrale.exe' }
    }
    foreach ($kandidat in $kandidaten) {
        if (Test-Path $kandidat) { $Exe = $kandidat; break }
    }
}
if (-not $Exe -or -not (Test-Path $Exe)) { throw 'Keine kommandozentrale.exe gefunden. Mit -Exe <Pfad> angeben.' }

$ziel = Join-Path $env:LOCALAPPDATA 'Kommandozentrale'
New-Item -ItemType Directory -Force $ziel | Out-Null
$zielExe = Join-Path $ziel 'kommandozentrale.exe'
Get-Process -Name kommandozentrale -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $zielExe } | Stop-Process -Force
Start-Sleep -Milliseconds 400
Copy-Item $Exe $zielExe -Force

$shell = New-Object -ComObject WScript.Shell
foreach ($ordner in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
    $lnk = $shell.CreateShortcut((Join-Path $ordner 'Kommandozentrale (App).lnk'))
    $lnk.TargetPath = $zielExe
    $lnk.WorkingDirectory = $ziel
    $lnk.IconLocation = "$zielExe,0"
    $lnk.Description = 'Kommandozentrale (native Windows-App)'
    $lnk.Save()
}
Write-Host "Installiert: $zielExe"
Write-Host 'Verknuepfung "Kommandozentrale (App)" auf dem Desktop und im Startmenue.'
