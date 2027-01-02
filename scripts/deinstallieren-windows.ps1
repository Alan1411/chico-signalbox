# Removes Chico Signalbox from Windows. Entfernt Chico Signalbox von Windows.
#   powershell -ExecutionPolicy Bypass -File deinstallieren-windows.ps1
# Installed with the setup file: starts its uninstaller. Otherwise: removes app, settings, login and PC bridge.
param([switch]$Ja) # -Ja: called by the app, which asked already (server data is kept)
$basis = Join-Path $env:LOCALAPPDATA 'ChicoSignalbox'
$roaming = Join-Path $env:APPDATA 'ChicoSignalbox'
$programme = Join-Path $env:LOCALAPPDATA 'Programs'

if ($Ja) { Start-Sleep -Seconds 3 } elseif ((Read-Host 'Remove Chico Signalbox? / Chico Signalbox entfernen? [y/j/N]') -notmatch '^[yj]') { 'Nothing removed. / Nichts entfernt.'; exit 0 }

$setup = Get-ChildItem "$programme\*\chico-signalbox.exe" -ErrorAction SilentlyContinue |
    ForEach-Object { Join-Path $_.DirectoryName 'unins000.exe' } | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($setup) { 'Starting the uninstaller. / Starte die Deinstallation.'; Start-Process $setup -Wait; exit 0 }

function Weg($pfad) { if (Test-Path -LiteralPath $pfad) { Remove-Item -LiteralPath $pfad -Recurse -Force; "removed: $pfad" } }
# nur, was auf unsere Ordner zeigt
function Unseres($text) { $text -and ($text -like "*$basis\*") }

Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and ((Unseres $_.CommandLine) -or (Unseres $_.ExecutablePath)) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1

$autostart = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
Weg (Join-Path $autostart 'Chico Signalbox.vbs')
Weg (Join-Path $autostart 'Chico-Signalbox-Bruecke.vbs')
$aufgabe = Get-ScheduledTask -TaskName 'Chico Signalbox Bruecke' -ErrorAction SilentlyContinue
if ($aufgabe -and ((Unseres $aufgabe.Actions.Arguments) -or (Unseres $aufgabe.Actions.WorkingDirectory))) {
    Unregister-ScheduledTask -TaskName 'Chico Signalbox Bruecke' -Confirm:$false
}
$shell = New-Object -ComObject WScript.Shell
foreach ($ordner in 'Desktop', 'Programs', 'Startup') {
    Get-ChildItem (Join-Path ([Environment]::GetFolderPath($ordner)) 'Chico Signalbox*.lnk') -ErrorAction SilentlyContinue |
        Where-Object { Unseres $shell.CreateShortcut($_.FullName).TargetPath } | ForEach-Object { Weg $_.FullName }
}

Weg (Join-Path $basis 'chico-signalbox.exe')
Weg (Join-Path $basis 'bruecke')
Weg (Join-Path $basis 'logs')
$befehl = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\signalbox.cmd'
if ((Test-Path $befehl) -and (Get-Content $befehl -Raw) -match 'chico-signalbox') { Weg $befehl }
Weg $roaming
if (Test-Path (Join-Path $basis 'server')) {
    'This PC also runs a Signalbox server with your projects. / Auf diesem PC liegt auch ein Server mit deinen Projekten.'
    if (-not $Ja -and (Read-Host 'Delete this data for good? / Diese Daten endgueltig loeschen? [y/j/N]') -match '^[yj]') { Weg $basis } else { "kept / behalten: $basis\server" }
} else { Weg $basis }
''
'Done. Also remove this PC in Signalbox: Settings, Access. / Fertig. Entferne den PC noch in Signalbox: Einstellungen, Zugang.'
'A downloaded exe elsewhere (e.g. Downloads): delete it by hand. / Eine heruntergeladene exe bitte selbst loeschen.'
