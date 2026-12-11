# Aktuellen Commit auf den VPS hochladen (~/kommandozentrale) und den Dienst neu starten.
# data/, .env und cache/ auf dem VPS bleiben unberührt (sind nicht in Git).
#   powershell -ExecutionPolicy Bypass -File scripts\vps-hochladen.ps1
param([string]$Ziel = '', [string]$Schluessel = '')
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
$k = if (Test-Path config.json) { Get-Content config.json -Raw -Encoding utf8 | ConvertFrom-Json } else { $null }
if (-not $Ziel) { $Ziel = $k.vps }
if (-not $Schluessel) { $Schluessel = if ($k.vpsSchluessel) { $k.vpsSchluessel -replace '^~', $HOME } else { "$HOME\.ssh\id_ed25519" } }
if (-not $Ziel) { throw 'Kein Ziel: config.json -> vps (benutzer@server) oder -Ziel angeben' }
$tar = Join-Path $env:TEMP 'kz-hochladen.tar'
git archive --format=tar -o $tar HEAD
ssh -i $Schluessel $Ziel 'mkdir -p ~/kommandozentrale'
scp -i $Schluessel -q $tar "${Ziel}:/tmp/kz-hochladen.tar"
# Eigene Werte mitnehmen. Nicht, wenn diese config.json zu einer Installation auf diesem PC gehoert (modus gesetzt).
if ($k -and -not $k.modus) { scp -i $Schluessel -q config.json "${Ziel}:kommandozentrale/config.json" }
ssh -i $Schluessel $Ziel 'mkdir -p ~/kommandozentrale && tar -xf /tmp/kz-hochladen.tar -C ~/kommandozentrale && rm /tmp/kz-hochladen.tar && (systemctl --user restart kommandozentrale vps-claude 2>/dev/null || true) && echo "Hochgeladen: $(date)"'
Remove-Item $tar
