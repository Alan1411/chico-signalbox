// „Deinstallieren“ in den Einstellungen: ruft die Skripte aus scripts/ auf (ohne deren Rückfrage) und danach
// beendet sich die App. Daten auf dem Server bleiben.
use std::process::Command;

/// Startet die Deinstallation. Ok: die App soll sich jetzt beenden.
#[cfg(windows)]
pub fn starten() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let fehler = |e: std::io::Error| e.to_string();
    // Mit der Setup-Datei installiert: deren Deinstallation (sie fragt auch nach den Daten)
    let setup = std::env::current_exe().map_err(fehler)?.with_file_name("unins000.exe");
    if setup.exists() {
        return Command::new(setup).spawn().map(drop).map_err(fehler);
    }
    let skript = std::env::temp_dir().join("chico-signalbox-deinstallieren.ps1");
    std::fs::write(&skript, include_str!("../../scripts/deinstallieren-windows.ps1")).map_err(fehler)?;
    const OHNE_FENSTER: u32 = 0x0800_0000;
    Command::new("powershell.exe").args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]).arg(&skript).arg("-Ja")
        .creation_flags(OHNE_FENSTER).spawn().map(drop).map_err(fehler)
}

#[cfg(not(windows))]
pub fn starten() -> Result<(), String> {
    let fehler = |e: std::io::Error| e.to_string();
    let skript = std::env::temp_dir().join("chico-signalbox-deinstallieren.sh");
    std::fs::write(&skript, include_str!("../../scripts/deinstallieren.sh")).map_err(fehler)?;
    let mut befehl = Command::new("bash");
    befehl.arg(&skript).arg("--ja");
    // macOS: auch das Bündel entfernen, aus dem die App gerade läuft (egal wo es liegt)
    if let Some(buendel) = std::env::current_exe().ok().and_then(|e| e.ancestors().find(|a| a.extension().is_some_and(|x| x == "app")).map(|a| a.to_path_buf())) {
        befehl.env("KZ_APP_BUNDLE", buendel);
    }
    befehl.spawn().map(drop).map_err(fehler)
}
