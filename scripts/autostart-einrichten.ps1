# PC-Brücke beim Hochfahren starten, auch ohne Anmeldung (damit der VPS sieht, dass der PC an ist,
# und der RDP-Tunnel steht, bevor jemand angemeldet ist). Selbst starten, als Administrator:
#   powershell -ExecutionPolicy Bypass -File scripts\autostart-einrichten.ps1
# Windows fragt nach dem Windows-Passwort (nötig für „unabhängig von der Benutzeranmeldung“).
# Entfernen: Unregister-ScheduledTask -TaskName 'Kommandozentrale Bruecke' -Confirm:$false
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot
$node = (Get-Command node -ErrorAction Stop).Source
$benutzer = "$env:USERDOMAIN\$env:USERNAME"
$cred = Get-Credential -UserName $benutzer -Message 'Windows-Passwort, damit die Brücke ohne Anmeldung starten darf'

$aktion = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"`"$node`" scripts\bruecke.js >> cache\bruecke.log 2>&1`"" -WorkingDirectory $repo
$ausloeser = New-ScheduledTaskTrigger -AtStartup
$ausloeser.Delay = 'PT30S' # Netzwerk erst hochkommen lassen
$einstellungen = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'Kommandozentrale Bruecke' -Action $aktion -Trigger $ausloeser -Settings $einstellungen `
  -User $benutzer -Password $cred.GetNetworkCredential().Password -RunLevel Limited -Force | Out-Null
Write-Host "Fertig. Die Brücke startet ab jetzt beim Hochfahren (30 s Verzögerung). start.bat startet sie nicht doppelt."
