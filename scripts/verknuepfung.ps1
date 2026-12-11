# Erzeugt das Icon (web\icon.ico) und die Desktop-Verknüpfung „Kommandozentrale“ → start.bat
# Optional: -Autostart legt zusätzlich eine Verknüpfung im Autostart-Ordner an (nur nach Rückfrage).
param([switch]$Autostart)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$repo = Split-Path -Parent $PSScriptRoot
$ico = Join-Path $repo 'web\icon.ico'

function Bild([int]$g) {
    $b = New-Object Drawing.Bitmap $g, $g
    $gr = [Drawing.Graphics]::FromImage($b)
    $gr.SmoothingMode = 'AntiAlias'
    $s = $g / 64.0
    $pfad = New-Object Drawing.Drawing2D.GraphicsPath
    $r = 14 * $s
    $pfad.AddArc(0, 0, 2 * $r, 2 * $r, 180, 90); $pfad.AddArc($g - 2 * $r - 1, 0, 2 * $r, 2 * $r, 270, 90)
    $pfad.AddArc($g - 2 * $r - 1, $g - 2 * $r - 1, 2 * $r, 2 * $r, 0, 90); $pfad.AddArc(0, $g - 2 * $r - 1, 2 * $r, 2 * $r, 90, 90)
    $gr.FillPath((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(15, 23, 42))), $pfad)
    $stift = New-Object Drawing.Pen ([Drawing.Color]::FromArgb(129, 140, 248)), ([Math]::Max(1.5, 4.5 * $s))
    $stift.LineJoin = 'Round'; $stift.StartCap = 'Round'; $stift.EndCap = 'Round'
    $p = { param($x, $y) New-Object Drawing.PointF ($x * $s), ($y * $s) }
    $gr.DrawPolygon($stift, [Drawing.PointF[]]@((& $p 32 10), (& $p 13 20.5), (& $p 13 43.5), (& $p 32 54), (& $p 51 43.5), (& $p 51 20.5)))
    $gr.DrawLines($stift, [Drawing.PointF[]]@((& $p 13 20.5), (& $p 32 32), (& $p 51 20.5)))
    $gr.DrawLine($stift, (& $p 32 32), (& $p 32 54))
    $gr.FillEllipse((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(224, 122, 95))), 27.5 * $s, 27.5 * $s, 9 * $s, 9 * $s)
    $gr.Dispose()
    $ms = New-Object IO.MemoryStream
    $b.Save($ms, [Drawing.Imaging.ImageFormat]::Png); $b.Dispose()
    return , $ms.ToArray()
}

# ICO-Datei mit PNG-Bildern in 16, 32, 48, 256 px
$groessen = 16, 32, 48, 256
$bilder = $groessen | ForEach-Object { , (Bild $_) }
$out = New-Object IO.MemoryStream
$w = New-Object IO.BinaryWriter $out
$w.Write([UInt16]0); $w.Write([UInt16]1); $w.Write([UInt16]$groessen.Count)
$offset = 6 + 16 * $groessen.Count
for ($i = 0; $i -lt $groessen.Count; $i++) {
    $g = $groessen[$i]; $d = $bilder[$i]
    $w.Write([byte]($(if ($g -ge 256) { 0 } else { $g }))); $w.Write([byte]($(if ($g -ge 256) { 0 } else { $g })))
    $w.Write([byte]0); $w.Write([byte]0); $w.Write([UInt16]1); $w.Write([UInt16]32)
    $w.Write([UInt32]$d.Length); $w.Write([UInt32]$offset); $offset += $d.Length
}
foreach ($d in $bilder) { $w.Write([byte[]]$d) }
$w.Flush()
[IO.File]::WriteAllBytes($ico, $out.ToArray())
Write-Output "Icon: $ico"

function Verknuepfung($ziel) {
    $sh = New-Object -ComObject WScript.Shell
    $l = $sh.CreateShortcut($ziel)
    $l.TargetPath = Join-Path $repo 'start.bat'
    $l.WorkingDirectory = $repo
    $l.IconLocation = "$ico,0"
    $l.WindowStyle = 7 # minimiert, das Konsolenfenster blitzt nur kurz in der Taskleiste
    $l.Description = 'Kommandozentrale starten (Server, Zwischenablage-Wächter, Browser)'
    $l.Save()
    Write-Output "Verknüpfung: $ziel"
}
Verknuepfung (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Kommandozentrale.lnk')
if ($Autostart) { Verknuepfung (Join-Path ([Environment]::GetFolderPath('Startup')) 'Kommandozentrale.lnk') }
