# Zwischenablage-Wächter der Kommandozentrale.
# Läuft unsichtbar im Hintergrund (gestartet von start.bat), meldet jede Änderung der Windows-Zwischenablage
# an den lokalen Server (http://localhost:4321). Der Server entscheidet, was gespeichert wird
# (Pause, ausgeschlossene Apps, Passwörter/Tokens werden verworfen).
# Nicht gemeldet wird, was Passwort-Manager als „nicht überwachen“ markieren.
param([int]$Port = 4321)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

# Nur ein Wächter gleichzeitig
$mutex = New-Object System.Threading.Mutex($false, 'Local\KommandozentraleZwischenablage')
if (-not $mutex.WaitOne(0)) { exit 0 }

Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public class KzClipWatch : Form {
    [DllImport("user32.dll")] static extern bool AddClipboardFormatListener(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetClipboardOwner();
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    public event EventHandler Geaendert;
    public KzClipWatch() { ShowInTaskbar = false; FormBorderStyle = FormBorderStyle.None; Opacity = 0; }
    protected override void SetVisibleCore(bool value) { if (!IsHandleCreated) CreateHandle(); base.SetVisibleCore(false); }
    protected override void OnHandleCreated(EventArgs e) { AddClipboardFormatListener(Handle); base.OnHandleCreated(e); }
    protected override void WndProc(ref Message m) {
        if (m.Msg == 0x031D && Geaendert != null) Geaendert(this, EventArgs.Empty); // WM_CLIPBOARDUPDATE
        base.WndProc(ref m);
    }
    // Programm, das die Zwischenablage gefüllt hat (sonst das Vordergrundfenster)
    public static string QuellApp() {
        IntPtr h = GetClipboardOwner();
        if (h == IntPtr.Zero) h = GetForegroundWindow();
        uint pid;
        GetWindowThreadProcessId(h, out pid);
        try { return System.Diagnostics.Process.GetProcessById((int)pid).ProcessName + ".exe"; } catch { return null; }
    }
}
'@

function Senden($daten) {
    try {
        $json = $daten | ConvertTo-Json -Compress
        $bytes = [Text.Encoding]::UTF8.GetBytes($json)
        Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/zwischenablage" -Method Post -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec 10 | Out-Null
    } catch { } # Server aus → nichts tun
}

function Verarbeiten {
    $daten = $null
    for ($i = 0; $i -lt 5 -and -not $daten; $i++) {
        try { $daten = [System.Windows.Forms.Clipboard]::GetDataObject() } catch { Start-Sleep -Milliseconds 60 }
    }
    if (-not $daten) { return }
    $formate = $daten.GetFormats()
    # Passwort-Manager & Co. markieren sensible Inhalte so – nie speichern
    if ($formate -contains 'ExcludeClipboardContentFromMonitorProcessing' -or $formate -contains 'Clipboard Viewer Ignore') { return }
    if ($formate -contains 'CanIncludeInClipboardHistory') {
        try { $s = $daten.GetData('CanIncludeInClipboardHistory'); if ($s -is [IO.MemoryStream] -and $s.Length -ge 4 -and $s.ToArray()[0] -eq 0) { return } } catch { }
    }
    $app = [KzClipWatch]::QuellApp()
    if ($daten.GetDataPresent([System.Windows.Forms.DataFormats]::UnicodeText)) {
        $text = [string]$daten.GetData([System.Windows.Forms.DataFormats]::UnicodeText)
        if ($text.Trim().Length -gt 0 -and $text.Length -le 200000) { Senden @{ text = $text; app = $app } }
    } elseif ($daten.GetDataPresent([System.Windows.Forms.DataFormats]::Bitmap)) {
        try {
            $bild = [System.Windows.Forms.Clipboard]::GetImage()
            if ($bild) {
                $ms = New-Object IO.MemoryStream
                $bild.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
                $bild.Dispose()
                if ($ms.Length -le 15MB) { Senden @{ bild = [Convert]::ToBase64String($ms.ToArray()); app = $app } }
            }
        } catch { }
    }
}

$fenster = New-Object KzClipWatch
# kurz warten: manche Programme schreiben mehrmals hintereinander in die Zwischenablage
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 250
$timer.Add_Tick({ $timer.Stop(); try { Verarbeiten } catch { } })
$fenster.Add_Geaendert({ $timer.Stop(); $timer.Start() })
[System.Windows.Forms.Application]::Run($fenster)
