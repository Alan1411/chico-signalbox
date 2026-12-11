# Remote-Desktop einrichten. Selbst starten (einmal), am PC in PowerShell:
#   powershell -ExecutionPolicy Bypass -File scripts\rdp-einrichten.ps1
# 1. Auf dem VPS (fragt nach deinem sudo-Passwort): guacd + eingeschränkter Tunnel-Schlüssel (scripts/vps-rdp-einrichten.sh)
# 2. Am PC: KZ_RDP_TUNNEL und KZ_RDP_SCHLUESSEL in die .env, damit die PC-Brücke den Tunnel aufbaut
param([string]$Vps = (Get-Content (Join-Path $PSScriptRoot '..\config.json') -Raw | ConvertFrom-Json).vps)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot
$schluessel = "$HOME\.ssh\kz_rdp_tunnel"
if (-not (Test-Path "$schluessel.pub")) { ssh-keygen -q -t ed25519 -N '""' -C 'kz-rdp-tunnel PC' -f $schluessel }
$pub = (Get-Content "$schluessel.pub" -Raw).Trim()

Write-Host '1/2  VPS einrichten (sudo-Passwort eingeben) ...'
ssh -t $Vps "sudo bash ~/kommandozentrale/scripts/vps-rdp-einrichten.sh '$pub'"
if ($LASTEXITCODE -ne 0) { throw 'Einrichtung auf dem VPS fehlgeschlagen' }

Write-Host '2/2  .env am PC ergänzen ...'
$env = Join-Path $repo '.env'
$zeilen = if (Test-Path $env) { [IO.File]::ReadAllLines($env) | Where-Object { $_ -notmatch '^KZ_RDP_(TUNNEL|SCHLUESSEL)=' } } else { @() }
$zeilen += "KZ_RDP_TUNNEL=$Vps", "KZ_RDP_SCHLUESSEL=$schluessel"
[IO.File]::WriteAllLines($env, $zeilen, [Text.UTF8Encoding]::new($false))
Write-Host 'Fertig. Jetzt RDP am PC einschalten (Einstellungen > System > Remotedesktop) und die Brücke neu starten (stop.bat, dann start.bat).'
