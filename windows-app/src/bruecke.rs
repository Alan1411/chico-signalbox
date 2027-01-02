// Erklärfenster zur PC-Brücke: erscheint einmal nach der ersten Anmeldung an einem Server im Netz (nicht bei localhost).
// Es erzeugt den API-Schlüssel und richtet die Brücke selbst ein (scripts/bruecke-einrichten.js --auto). Die Brücke ist ein Node-Skript; ihre Dateien stecken in der exe,
// fehlt Node.js, wird node.exe von nodejs.org geholt (Prüfsumme wird verglichen).
use crate::api::Api;
use crate::app::{behandeln, hintergrund, sperre, Toasts};
use crate::sprache::t;
use crate::theme;
use crate::tresor::Tresor;
use eframe::egui::{self, Align2, RichText, Vec2};
use serde_json::json;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

/// Läuft der Server auf diesem PC? Dann braucht es keine Brücke.
pub fn ist_lokal(adresse: &str) -> bool {
    let a = adresse.trim().to_lowercase();
    let rest = a.split_once("://").map_or(a.as_str(), |(_, r)| r);
    let host_port = rest.split('/').next().unwrap_or("");
    let host = if let Some(ende) = host_port.strip_prefix('[').and_then(|r| r.find(']')) { &host_port[..ende + 2] } else { host_port.split(':').next().unwrap_or("") };
    matches!(host, "localhost" | "127.0.0.1" | "[::1]")
}

pub fn installiert() -> bool {
    basisordner().join("bruecke/.env").exists()
}

/// Braucht dieser PC noch eine Brücke? (Server im Netz und noch keine eingerichtet)
pub fn fehlt(adresse: &str) -> bool {
    !ist_lokal(adresse) && !installiert()
}

/// Eingerichtete Brücke starten, falls sie nicht läuft (start.bat prüft das selbst). Ohne Fenster und ohne Browser.
pub fn wecken() {
    if installiert() {
        std::thread::spawn(wecken_jetzt);
    }
}

fn autostart_datei() -> PathBuf {
    PathBuf::from(std::env::var_os("APPDATA").unwrap_or_default()).join(r"Microsoft\Windows\Start Menu\Programs\Startup\Chico-Signalbox-Bruecke.vbs")
}

fn wecken_jetzt() {
    let basis = basisordner();
    let node = match node_besorgen(&basis, NODE_QUELLE) { Ok(n) => n, Err(e) => return crate::fehlerlog::notieren("FEHLER", &format!("PC-Brücke nicht gestartet: {e}")) };
    crate::fehlerlog::notieren("info", "PC-Brücke wird gestartet, falls sie nicht läuft");
    if !cfg!(windows) {
        let _ = befehl(&node, &["scripts/bruecke-einrichten.js", "--wecken"]).current_dir(basis.join("bruecke")).status();
        return;
    }
    // die Brücke soll bei jeder Windows-Anmeldung mitstarten
    if !autostart_datei().exists() {
        let _ = befehl(&node, &["scripts/bruecke-einrichten.js", "--nur-autostart"]).current_dir(basis.join("bruecke")).status();
    }
    let _ = befehl(Path::new("cmd.exe"), &["/c", ".\\start.bat"])
        .current_dir(basis.join("bruecke"))
        .env("PATH", suchpfad(&node))
        .env("KZ_OHNE_BROWSER", "1")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status();
}

/// start.bat ruft „node“ auf: sein Ordner muss im Suchpfad stehen.
fn suchpfad(node: &Path) -> std::ffi::OsString {
    let mut pfade = vec![node.parent().map(Path::to_path_buf).unwrap_or_default()];
    pfade.extend(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()));
    std::env::join_paths(pfade).unwrap_or_default()
}

/// Aus den Einstellungen: das Fenster noch einmal zeigen.
pub static NOCHMAL: AtomicBool = AtomicBool::new(false);

const PAKET: &[(&str, &[u8])] = include!(concat!(env!("OUT_DIR"), "/bruecke-paket.rs"));
pub const NODE_QUELLE: &str = "https://nodejs.org/dist/latest-v22.x";

pub fn basisordner() -> PathBuf {
    if cfg!(windows) { return PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join("ChicoSignalbox"); }
    PathBuf::from(std::env::var_os("HOME").unwrap_or_default()).join(".local/share/ChicoSignalbox")
}

/// Brücken-Dateien aus der exe schreiben. `.env`, `config.json`, `data` und `cache` daneben bleiben unberührt.
pub fn paket_auspacken(ordner: &Path) -> Result<(), String> {
    for (name, inhalt) in PAKET {
        let ziel = ordner.join(name);
        std::fs::create_dir_all(ziel.parent().unwrap_or(ordner)).and_then(|_| std::fs::write(&ziel, inhalt)).map_err(|e| format!("{name}: {e}"))?;
    }
    std::fs::write(ordner.join("VERSION"), crate::update::VERSION).map_err(|e| e.to_string())
}

/// Nach einem App-Update: schon eingerichtete Brücke und Server bekommen die neuen Dateien (wirkt beim nächsten Start).
pub fn paket_aktualisieren() {
    for ordner in ["bruecke", "server"].map(|n| basisordner().join(n)) {
        if std::fs::read_to_string(ordner.join("VERSION")).is_ok_and(|v| v != crate::update::VERSION) && paket_auspacken(&ordner).is_ok() {
            // Server bzw. Brücke laufen noch mit dem alten Code: beenden, server_wecken/wecken starten sie gleich neu
            let skript = if ordner.ends_with("server") { ordner.join("server").join("index.js") } else { ordner.join("scripts").join("bruecke.js") };
            prozess_beenden(&skript);
        }
    }
}

/// Node-Prozesse beenden, deren Befehlszeile genau dieses Skript nennt (voller Pfad).
fn prozess_beenden(skript: &Path) {
    if !cfg!(windows) {
        // der Dienst (systemd/launchd) startet die Brücke danach selbst mit dem neuen Code
        let _ = std::process::Command::new("pkill").arg("-f").arg(skript).status();
        return;
    }
    let pfad = skript.display().to_string().replace('\'', "''");
    let ps = format!("Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object {{ $_.CommandLine -and $_.CommandLine.Contains('{pfad}') }} | ForEach-Object {{ Stop-Process -Id $_.ProcessId -Force; Wait-Process -Id $_.ProcessId -Timeout 5 -ErrorAction SilentlyContinue }}");
    let _ = befehl(Path::new("powershell"), &["-NoProfile", "-NonInteractive", "-Command", &ps]).status();
}

/// Vorhandenes Node.js nehmen, sonst das selbst geladene, sonst laden.
pub fn node_besorgen(basis: &Path, quelle: &str) -> Result<PathBuf, String> {
    if !cfg!(windows) {
        // Programme mit Fenster haben unter macOS kein Homebrew im Suchpfad. Kein Download: Node kommt vom System.
        return ["node", "/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"].iter().find_map(|p| node_pfad(Path::new(p)))
            .ok_or_else(|| t("Node.js 22.5 oder neuer fehlt. Bitte installieren (nodejs.org) und erneut versuchen."));
    }
    let eigenes = basis.join("node/node.exe");
    if let Some(n) = node_pfad(Path::new("node")).or_else(|| node_pfad(&eigenes)) {
        return Ok(n);
    }
    node_laden(quelle, &eigenes)?;
    Ok(eigenes)
}

pub fn befehl(programm: &Path, argumente: &[&str]) -> std::process::Command {
    let mut c = std::process::Command::new(programm);
    c.args(argumente);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000); // ohne Konsolenfenster
    c
}

/// Vollständiger Pfad eines Node.js ab Version 22.5, sonst None.
fn node_pfad(programm: &Path) -> Option<PathBuf> {
    let a = befehl(programm, &["-p", "const [a, b] = process.versions.node.split('.').map(Number); (a * 100 + b) + '\\n' + process.execPath"]).output().ok()?;
    let text = String::from_utf8_lossy(&a.stdout);
    let mut zeilen = text.lines();
    (zeilen.next()?.trim().parse::<u32>().ok()? >= 2205).then(|| PathBuf::from(zeilen.next().unwrap_or_default().trim()))
}

/// node.exe laden und gegen SHASUMS256.txt prüfen.
fn node_laden(quelle: &str, ziel: &Path) -> Result<(), String> {
    use sha2::{Digest, Sha256};
    use std::io::Read;
    let fehler = |e: &dyn std::fmt::Display| format!("{} {e}", t("Node.js konnte nicht geladen werden:"));
    let holen = |name: &str| -> Result<Vec<u8>, String> {
        let mut bytes = Vec::new();
        ureq::get(&format!("{quelle}/{name}")).call().map_err(|e| fehler(&e))?.into_reader().take(300 * 1024 * 1024).read_to_end(&mut bytes).map_err(|e| fehler(&e))?;
        Ok(bytes)
    };
    let summen = String::from_utf8_lossy(&holen("SHASUMS256.txt")?).into_owned();
    let soll = summen.lines().find_map(|z| z.strip_suffix("  win-x64/node.exe")).ok_or_else(|| fehler(&"SHASUMS256.txt"))?;
    let exe = holen("win-x64/node.exe")?;
    let ist: String = Sha256::digest(&exe).iter().map(|b| format!("{b:02x}")).collect();
    if ist != soll.to_lowercase() {
        return Err(fehler(&t("Prüfsumme stimmt nicht.")));
    }
    let halb = ziel.with_extension("neu");
    std::fs::create_dir_all(ziel.parent().unwrap_or(ziel)).and_then(|_| std::fs::write(&halb, &exe)).and_then(|_| std::fs::rename(&halb, ziel)).map_err(|e| fehler(&e))
}

/// Brücke auspacken, `.env` schreiben, auf Wunsch Autostart einrichten und starten. Der Schlüssel geht per Umgebung, nie als Argument.
fn einrichten(basis: &Path, node_quelle: &str, server: &str, schluessel: &str, autostart: bool) -> Result<(), String> {
    let node = node_besorgen(basis, node_quelle)?;
    let ordner = basis.join("bruecke");
    paket_auspacken(&ordner)?;
    // Ausgabe in eine Datei: eine Pipe hielte die gestartete Brücke offen.
    let log = std::env::temp_dir().join("kz-bruecke-einrichten.log");
    let datei = std::fs::File::create(&log).map_err(|e| e.to_string())?;
    let fehler = datei.try_clone().map_err(|e| e.to_string())?;
    let status = befehl(&node, &["scripts/bruecke-einrichten.js", "--auto", "--sprache", crate::sprache::aktuell()])
        .current_dir(&ordner)
        .env("PATH", suchpfad(&node))
        .env("KZ_OHNE_BROWSER", "1")
        .env("KZ_SERVER", server)
        .env("KZ_SCHLUESSEL", schluessel)
        .env("KZ_AUTOSTART", if autostart { "1" } else { "0" })
        .stdin(std::process::Stdio::null())
        .stdout(datei)
        .stderr(fehler)
        .status()
        .map_err(|e| e.to_string())?;
    if status.success() {
        return Ok(());
    }
    let ausgabe = std::fs::read_to_string(&log).unwrap_or_default();
    Err(ausgabe.lines().rev().find(|z| !z.trim().is_empty()).unwrap_or("?").to_string())
}

/// „benutzer@server“, sonst nichts (landet als Argument bei ssh.exe und in der .env).
pub fn ssh_ziel_gueltig(z: &str) -> bool {
    let gut = |t: &str| !t.is_empty() && !t.starts_with('-') && t.chars().all(|c| c.is_ascii_alphanumeric() || "._-:".contains(c));
    z.split_once('@').is_some_and(|(b, h)| gut(b) && gut(h))
}

/// Zeilen der .env ersetzen oder anhängen, alles andere bleibt.
fn env_setzen(datei: &Path, paare: &[(&str, &str)]) -> std::io::Result<()> {
    let alt = std::fs::read_to_string(datei)?;
    let mut zeilen: Vec<String> = alt.lines().filter(|z| !paare.iter().any(|(k, _)| z.split_once('=').is_some_and(|(n, _)| n == *k))).map(str::to_string).collect();
    zeilen.extend(paare.iter().map(|(k, v)| format!("{k}={v}")));
    std::fs::write(datei, zeilen.join("\n") + "\n")
}

fn reg_wert(schluessel: &str, name: &str) -> String {
    let aus = befehl(Path::new("reg.exe"), &["query", schluessel, "/v", name]).output();
    aus.map(|o| String::from_utf8_lossy(&o.stdout).split_whitespace().last().unwrap_or("").to_string()).unwrap_or_default()
}

/// Diesen PC für „Mein PC“ vorbereiten: Remotedesktop einschalten (Windows fragt nach Administratorrechten),
/// Tunnel-Schlüssel erzeugen, der PC-Brücke das Ziel nennen und sie neu starten. Ergebnis: der öffentliche Schlüssel.
/// Die Windows-Firewall bleibt zu: der Tunnel verbindet sich nur mit 127.0.0.1.
pub fn rdp_einrichten(basis: &Path, ziel: &str) -> Result<String, String> {
    let fehler = |e: std::io::Error| e.to_string();
    if !ssh_ziel_gueltig(ziel) {
        return Err(crate::sprache::t("Das SSH-Ziel muss so aussehen: benutzer@server"));
    }
    let ordner = basis.join("bruecke");
    let env = ordner.join(".env");
    if !env.is_file() {
        return Err(crate::sprache::t("Richte zuerst die PC-Brücke ein."));
    }
    if reg_wert(r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion", "EditionID").starts_with("Core") {
        return Err(crate::sprache::t("Windows Home kann nicht per Remotedesktop gesteuert werden. Dafür braucht es Windows Pro."));
    }
    let an = || reg_wert(r"HKLM\SYSTEM\CurrentControlSet\Control\Terminal Server", "fDenyTSConnections") == "0x0";
    if !an() {
        let innen = "Set-ItemProperty -Path ''HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server'' -Name fDenyTSConnections -Value 0; Start-Service TermService";
        let aussen = format!("Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-Command','\"{innen}\"'");
        let _ = befehl(Path::new("powershell.exe"), &["-NoProfile", "-Command", &aussen]).status();
        if !an() {
            return Err(crate::sprache::t("Remotedesktop wurde nicht eingeschaltet (Administratorrechte abgelehnt?)."));
        }
    }
    let heim = std::env::var_os("USERPROFILE").map(PathBuf::from).ok_or("USERPROFILE fehlt")?;
    std::fs::create_dir_all(heim.join(".ssh")).map_err(fehler)?;
    let schluessel = heim.join(".ssh").join("kz_rdp_tunnel");
    let pfad = schluessel.to_string_lossy().into_owned();
    if !schluessel.is_file() {
        let s = befehl(Path::new("ssh-keygen.exe"), &["-q", "-t", "ed25519", "-N", "", "-C", "kz-rdp-tunnel PC", "-f", &pfad]).status().map_err(fehler)?;
        if !s.success() {
            return Err("ssh-keygen".into());
        }
    }
    let oeffentlich = std::fs::read_to_string(format!("{pfad}.pub")).map_err(fehler)?.trim().to_string();
    env_setzen(&env, &[("KZ_RDP_TUNNEL", ziel), ("KZ_RDP_SCHLUESSEL", &pfad)]).map_err(fehler)?;

    // Brücke neu starten, damit sie den Tunnel aufbaut
    let node = node_besorgen(basis, NODE_QUELLE)?;
    let suchpfad = suchpfad(&node);
    for skript in [".\\stop.bat", ".\\start.bat"] {
        befehl(Path::new("cmd.exe"), &["/c", skript])
            .current_dir(&ordner)
            .env("PATH", &suchpfad)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .map_err(fehler)?;
    }
    Ok(oeffentlich)
}

pub struct Dialog {
    pub offen: bool,
    schluessel: Arc<Mutex<Option<String>>>,
    laeuft: Arc<AtomicBool>,
    passwort: String,
    code: String,
    /// gleich beim nächsten Zeichnen einrichten, ohne Klick (Schlüssel kam mit der Anmeldung)
    sofort: bool,
    ergebnis: Arc<Mutex<Option<Result<(), String>>>>,
}

impl Dialog {
    pub fn neu(adresse: &str) -> Self {
        Self { offen: fehlt(adresse) && !crate::speicher::bruecke_gefragt(), schluessel: Default::default(), laeuft: Default::default(), passwort: String::new(), code: String::new(), sofort: false, ergebnis: Default::default() }
    }

    /// Ohne Nachfrage einrichten; das Fenster zeigt nur, was passiert.
    pub fn automatisch(&mut self, schluessel: String) {
        *sperre(&self.schluessel) = Some(schluessel);
        (self.offen, self.sofort) = (true, true);
    }

    pub fn zeige(&mut self, ctx: &egui::Context, api: &Api, toasts: &Toasts, tresor: &Arc<Tresor>, abgemeldet: &Arc<AtomicBool>) {
        if NOCHMAL.swap(false, Ordering::Relaxed) { self.offen = true; }
        if !self.offen { return; }
        let ergebnis = sperre(&self.ergebnis).clone();
        let laeuft = self.laeuft.load(Ordering::Relaxed);
        let mut start = std::mem::take(&mut self.sofort);
        let schluessel = sperre(&self.schluessel).clone();
        let (mut erzeugen, mut entsperren, mut spaeter, mut nie, mut fertig) = (false, false, false, false, false);
        let (passwort, code) = (&mut self.passwort, &mut self.code);
        let basis = api.basis.to_string();
        egui::Window::new(t("PC-Brücke einrichten?")).collapsible(false).resizable(false).anchor(Align2::CENTER_CENTER, Vec2::ZERO).show(ctx, |ui| {
            ui.set_max_width(520.0);
            ui.label(RichText::new(t("Was ist eine Brücke?")).strong());
            ui.add_space(2.0);
            let win = cfg!(windows);
            ui.label(t(if win { "Dein Server läuft im Internet und kann nicht selbst auf deinen Windows-PC zugreifen. Die Brücke ist ein kleines Programm auf deinem PC, das sich mit dem Server verbindet." } else { "Dein Server läuft im Internet und kann nicht selbst auf diesen Rechner zugreifen. Die Brücke ist ein kleines Programm hier, das sich mit dem Server verbindet." }));
            ui.add_space(4.0);
            let aufgaben: &[&str] = if win { &["Sie meldet deine Token-Zahlen (Claude, Codex …) an den Server.", "Sie nimmt die Zwischenablage auf.", "Sie führt Aufträge am PC aus, z. B. Ordner oder VS Code öffnen."] } else { &["Sie meldet deine Token-Zahlen (Claude, Codex …) an den Server."] };
            for z in aufgaben {
                ui.label(format!("•  {}", t(z)));
            }
            ui.add_space(4.0);
            ui.label(theme::gedaempft(t(if win { "Ohne Brücke gehen Tokens, Zwischenablage und „Am PC öffnen“ nicht. Alles andere läuft auch ohne." } else { "Ohne Brücke fehlen die Token-Zahlen von diesem Rechner. Alles andere läuft auch ohne." })));
            ui.label(theme::klein(t(if win { "Die App richtet alles selbst ein. Fehlt Node.js, lädt sie es von nodejs.org (ca. 90 MB)." } else { "Die App richtet alles selbst ein. Node.js 22.5 oder neuer muss installiert sein." })));
            ui.add_space(8.0);
            match &schluessel {
                None => {
                    let offen = tresor.offen();
                    if !offen {
                        ui.label(t("Für den Schlüssel einmal entsperren: Login-Passwort und ein frischer 2FA-Code."));
                        ui.add(egui::TextEdit::singleline(passwort).password(true).hint_text(t("Login-Passwort")).desired_width(f32::INFINITY));
                        ui.add(egui::TextEdit::singleline(code).hint_text(t("2FA-Code (6 Ziffern)")).desired_width(f32::INFINITY).char_limit(8));
                        ui.add_space(4.0);
                    }
                    ui.horizontal(|ui| {
                        if !offen {
                            entsperren = theme::primaer(ui, "Entsperren").clicked() && !passwort.is_empty() && !code.trim().is_empty();
                        } else if ui.add_enabled(!self.laeuft.load(Ordering::Relaxed), egui::Button::new(t("Schlüssel erzeugen"))).clicked() { erzeugen = true; }
                        spaeter = theme::knopf(ui, "Später").clicked();
                        nie = theme::knopf(ui, "Nicht mehr fragen").clicked();
                    });
                }
                Some(_) if matches!(ergebnis, Some(Ok(()))) => {
                    theme::hinweisbox(ui, "Fertig: Die Brücke läuft.");
                    fertig = theme::primaer(ui, "Fertig").clicked();
                }
                Some(s) => {
                    ui.label(theme::klein(t(if cfg!(windows) { "Sie startet bei jeder Windows-Anmeldung mit." } else { "Sie startet bei jeder Anmeldung mit." })));
                    if let Some(Err(e)) = &ergebnis { theme::hinweisbox(ui, e); }
                    ui.add_space(6.0);
                    ui.horizontal(|ui| {
                        start = ui.add_enabled(!laeuft, egui::Button::new(t("Jetzt einrichten"))).clicked();
                        spaeter = theme::knopf(ui, "Später").clicked();
                    });
                    if laeuft { ui.label(theme::gedaempft(t("Richte ein …"))); }
                    ui.add_space(4.0);
                    ui.collapsing(t("Von Hand"), |ui| {
                        let env = format!("KZ_SERVER={basis}\nKZ_SCHLUESSEL={s}\n");
                        ui.label(t(if cfg!(windows) { "Im Chico-Signalbox-Ordner als Datei .env speichern (ohne .txt), dann start.bat doppelklicken." } else { "Im Chico-Signalbox-Ordner als Datei .env speichern, dann „node scripts/bruecke.js“ starten." }));
                        ui.label(RichText::new(&env).family(theme::mono()));
                        if theme::knopf(ui, "Kopieren").clicked() { ui.ctx().copy_text(env.clone()); }
                    });
                }
            }
        });
        if let (true, Some(s)) = (start, schluessel.clone()) {
            self.laeuft.store(true, Ordering::Relaxed);
            *sperre(&self.ergebnis) = None;
            let (server, slot, laeuft) = (api.basis.to_string(), self.ergebnis.clone(), self.laeuft.clone());
            hintergrund(ctx, move || {
                *sperre(&slot) = Some(einrichten(&basisordner(), NODE_QUELLE, &server, &s, true));
                laeuft.store(false, Ordering::Relaxed);
            });
        }
        if entsperren {
            let body = json!({ "passwort": std::mem::take(&mut self.passwort), "code": std::mem::take(&mut self.code).trim(), "dauerhaft": true });
            let (api, toasts, tresor, abgemeldet) = (api.clone(), toasts.clone(), tresor.clone(), abgemeldet.clone());
            hintergrund(ctx, move || match api.post("/api/entsperren", &body) {
                Ok(j) => {
                    tresor.entsperrt.store(true, Ordering::Relaxed);
                    tresor.dauerhaft.store(j.get("dauerhaft").and_then(|v| v.as_bool()).unwrap_or(false), Ordering::Relaxed);
                }
                Err(e) => behandeln(e, &toasts, &tresor, &abgemeldet),
            });
        }
        if erzeugen {
            self.laeuft.store(true, Ordering::Relaxed);
            let (api, toasts, tresor, abgemeldet, slot, laeuft) = (api.clone(), toasts.clone(), tresor.clone(), abgemeldet.clone(), self.schluessel.clone(), self.laeuft.clone());
            hintergrund(ctx, move || {
                match api.post("/api/zugang/schluessel", &json!({ "name": "PC-Brücke" })) {
                    Ok(j) => *sperre(&slot) = j.get("schluessel").and_then(|v| v.as_str()).map(String::from),
                    Err(e) => behandeln(e, &toasts, &tresor, &abgemeldet),
                }
                laeuft.store(false, Ordering::Relaxed);
            });
        }
        if nie || fertig { crate::speicher::bruecke_gefragt_merken(); }
        if spaeter || nie || fertig { self.offen = false; *sperre(&self.schluessel) = None; *sperre(&self.ergebnis) = None; }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    #[ignore] // startet Node und PowerShell
    fn beendet_nur_den_server_aus_diesem_ordner() {
        use super::{befehl, prozess_beenden};
        use std::path::Path;
        let wurzel = std::env::temp_dir().join(format!("kz stop {}", std::process::id()));
        let start = |name: &str| {
            let ordner = wurzel.join(name);
            std::fs::create_dir_all(&ordner).unwrap();
            let skript = ordner.join("index.js");
            std::fs::write(&skript, "setTimeout(() => {}, 30000)").unwrap();
            let mut c = befehl(Path::new("node"), &[]);
            (c.arg(&skript).spawn().unwrap(), skript)
        };
        let (mut meiner, skript) = start("server");
        let (mut fremder, _) = start("anderer");
        std::thread::sleep(std::time::Duration::from_secs(1));
        prozess_beenden(&skript);
        assert!(meiner.try_wait().unwrap().is_some(), "Server läuft noch");
        assert!(fremder.try_wait().unwrap().is_none(), "fremder Prozess beendet");
        fremder.kill().unwrap();
        let _ = std::fs::remove_dir_all(wurzel);
    }

    use super::ist_lokal;
    /// Von Hand: cargo test einrichten -- --ignored, mit KZ_TEST_BASIS (leerer Ordner), KZ_START=0 (nichts starten), KZ_TEST_NODE (Adresse mit SHASUMS256.txt und win-x64/node.exe), KZ_TEST_SERVER, KZ_TEST_KEY.
    #[test]
    #[ignore]
    fn einrichten_gegen_testordner() {
        let w = |n: &str| std::env::var(n).unwrap();
        let basis = std::path::PathBuf::from(w("KZ_TEST_BASIS"));
        super::node_laden(&w("KZ_TEST_NODE"), &basis.join("node/node.exe")).unwrap();
        assert!(super::node_pfad(&basis.join("node/node.exe")).is_some());
        super::einrichten(&basis, &w("KZ_TEST_NODE"), &w("KZ_TEST_SERVER"), &w("KZ_TEST_KEY"), false).unwrap();
        assert!(std::fs::read_to_string(basis.join("bruecke/.env")).unwrap().contains(&w("KZ_TEST_KEY")));
        assert!(super::einrichten(&basis, &w("KZ_TEST_NODE"), &w("KZ_TEST_SERVER"), "falsch", false).is_err());
    }

    /// Von Hand: cargo test wecken -- --ignored, mit LOCALAPPDATA (leerer Ordner), KZ_TEST_SERVER und KZ_TEST_KEY. Installiert, beendet und weckt die Brücke.
    #[test]
    #[ignore]
    fn wecken_startet_die_gestoppte_bruecke() {
        let w = |n: &str| std::env::var(n).unwrap();
        let basis = super::basisordner();
        super::einrichten(&basis, super::NODE_QUELLE, &w("KZ_TEST_SERVER"), &w("KZ_TEST_KEY"), false).unwrap();
        let ordner = basis.join("bruecke");
        let port = std::fs::read_to_string(ordner.join(".env")).unwrap().lines().find_map(|z| z.strip_prefix("KZ_PORT=").map(str::to_string)).unwrap_or("4321".into());
        let laeuft = || ureq::get(&format!("http://127.0.0.1:{port}/status")).call().ok().and_then(|a| a.into_string().ok()).is_some_and(|s| s.contains("\"bruecke\":true"));
        let stoppen = || super::befehl(std::path::Path::new("cmd.exe"), &["/c", ".\\stop.bat"]).current_dir(&ordner).output().unwrap();
        assert!(laeuft(), "nach dem Einrichten");
        stoppen();
        assert!(!laeuft(), "nach stop.bat");
        super::wecken_jetzt();
        assert!(laeuft(), "nach dem Wecken");
        assert!(super::autostart_datei().exists(), "Autostart nachgelegt");
        stoppen();
    }

    #[test]
    fn ssh_ziel_und_env() {
        assert!(super::ssh_ziel_gueltig("chico@kz.example.com"));
        for falsch in ["server", "-oProxyCommand=x@h", "a@h x", "a@", "a@h;rm"] {
            assert!(!super::ssh_ziel_gueltig(falsch), "{falsch}");
        }
        let datei = std::env::temp_dir().join("kz-env-test");
        std::fs::write(&datei, "KZ_SERVER=x\nKZ_RDP_TUNNEL=alt\n").unwrap();
        super::env_setzen(&datei, &[("KZ_RDP_TUNNEL", "neu")]).unwrap();
        assert_eq!(std::fs::read_to_string(&datei).unwrap(), "KZ_SERVER=x\nKZ_RDP_TUNNEL=neu\n");
        let _ = std::fs::remove_file(datei);
    }

    #[test]
    fn lokale_adressen() {
        assert!(ist_lokal("http://localhost:4322"));
        assert!(ist_lokal("http://127.0.0.1:4321"));
        assert!(!ist_lokal("https://kz.example.com"));
        assert!(ist_lokal("http://[::1]:4321"));
        assert!(!ist_lokal("http://localhost.evil.example"));
    }
}
