# Debug-Build der App gegen den lokalen Testserver (testserver.mjs) starten und die Seiten fotografieren.
#   powershell -File windows-app\dev\foto.ps1 -Seiten 1,2,p:kommandozentrale-2 -Ausgabe C:\Temp\foto
# Reine Zahlenlisten in Anführungszeichen übergeben (-Seiten '11,11'), sonst wird daraus ein Array und es entsteht nur ein Foto der Übersicht.
# Schreibt <Ausgabe>-1.png, <Ausgabe>-2.png, … und beendet sich. Nur Debug-Builds haben diesen Testmodus.
param([string]$Seiten = '1', [string]$Ausgabe = "$env:TEMP\kz-foto", [string]$Server = 'http://127.0.0.1:4399', [int]$Bauen = 1)
$env:Path = "$env:USERPROFILE\.cargo\bin;" + $env:Path
$app = Split-Path $PSScriptRoot
if ($Bauen) { Push-Location $app; cargo build 2>&1 | Select-String -Pattern '^error|error\[|Finished'; Pop-Location }
$ziel = (& cargo metadata --format-version 1 --no-deps --manifest-path "$app\Cargo.toml" | ConvertFrom-Json).target_directory
$env:KZ_APP_SERVER = $Server; $env:KZ_APP_TOKEN = 'apptoken-test'; $env:KZ_APP_FOTO = $Ausgabe; $env:KZ_APP_SEITEN = $Seiten
$p = Start-Process -FilePath "$ziel\debug\kommandozentrale.exe" -PassThru
if (-not $p.WaitForExit(240000)) { $p.Kill(); 'Zeitueberschreitung' } else { "fertig (Exitcode $($p.ExitCode)): $Ausgabe-*.png" }
