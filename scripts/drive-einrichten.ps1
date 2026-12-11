# Google Drive für den Dateimanager der Kommandozentrale verbinden. Selbst starten (einmal):
#   powershell -ExecutionPolicy Bypass -File scripts\drive-einrichten.ps1
# 1. rclone am PC öffnet den Browser: bei Google anmelden und den Zugriff auf Google Drive erlauben.
# 2. Der Zugang (Remote "gdrive") wird per SSH auf den VPS übertragen, dort nutzt ihn der Server.
# Mit eigener Google-client_id (Anleitung: https://rclone.org/drive/#making-your-own-client-id):
#   ... drive-einrichten.ps1 -ClientId <id> -ClientSecret <schluessel>
param([string]$Vps = (Get-Content (Join-Path $PSScriptRoot '..\config.json') -Raw | ConvertFrom-Json).vps, [string]$ClientId = '', [string]$ClientSecret = '')
$ErrorActionPreference = 'Stop'
$rclone = (Get-Command rclone -ErrorAction Stop).Source

Write-Host '1/3  Gleich öffnet sich der Browser: bei Google anmelden und rclone den Zugriff auf Google Drive erlauben.'
try { & $rclone config delete gdrive 2>$null } catch {} # alten Zugang entfernen (gibt es beim ersten Mal nicht)
$eigene = if ($ClientId) { @("client_id=$ClientId", "client_secret=$ClientSecret") } else { @() }
& $rclone config create gdrive drive scope=drive @eigene | Out-Null
$abschnitt = (& $rclone config show gdrive) -join "`n"
if ($abschnitt -notmatch 'token = \{') { throw 'Keine Google-Anmeldung gefunden. Bitte noch einmal starten.' }

Write-Host '2/3  Zugang auf den VPS übertragen (fragt evtl. nach deinem VPS-Passwort) ...'
("`n" + $abschnitt + "`n") | ssh $Vps 'umask 077; mkdir -p ~/.config/rclone; f=~/.config/rclone/rclone.conf; touch $f; ~/.local/bin/rclone config delete gdrive 2>/dev/null; cat >> $f; echo "Ordner auf dem Drive:"; ~/.local/bin/rclone lsd gdrive: | head -10'

Write-Host '3/3  Fertig. Der Dateimanager in der Kommandozentrale kann jetzt auf dein Google Drive zugreifen.'
