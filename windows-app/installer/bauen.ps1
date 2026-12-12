# Baut Kommandozentrale-Setup-<Version>.exe aus der fertigen Release-Exe.
#   powershell -ExecutionPolicy Bypass -File windows-app\installer\bauen.ps1 [-Exe <pfad>] [-Ziel <ordner>]
# Braucht Inno Setup 6 (https://jrsoftware.org/isinfo.php).
param([string]$Exe, [string]$Ziel = (Join-Path $PSScriptRoot 'aus'))
$ErrorActionPreference = 'Stop'
$app = Split-Path $PSScriptRoot
$version = (Select-String -Path "$app\Cargo.toml" -Pattern '^version = "(.+)"' | Select-Object -First 1).Matches.Groups[1].Value
if (-not $Exe) {
    $target = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { "$app\target" }
    $Exe = "$target\release\kommandozentrale.exe"
}
if (-not (Test-Path $Exe)) { throw "Keine Exe unter $Exe (erst cargo build --release)" }
$iscc = "D:\Programme\Inno Setup 6\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe" |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw 'Inno Setup 6 fehlt' }
& $iscc /Qp "/DVersion=$version" "/DExe=$((Resolve-Path $Exe).Path)" "/O$Ziel" "$PSScriptRoot\kommandozentrale.iss"
if ($LASTEXITCODE -ne 0) { throw 'Setup konnte nicht gebaut werden' }
Write-Host "Fertig: $Ziel\Kommandozentrale-Setup-$version.exe"
