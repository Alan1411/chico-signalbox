// Einrichten-Assistent vor der ersten Anmeldung: eigene Domain (Anleitung), anderer Rechner im Netz (Anleitung)
// oder „auf diesem PC“: dann packt die App die Server-Dateien aus, richtet sie mit setup.js ein, startet den Server
// und öffnet die Ersteinrichtung im Browser.
use crate::app::{hintergrund, sperre};
use crate::bruecke::{basisordner, befehl, node_besorgen, paket_auspacken, NODE_QUELLE};
use crate::sprache::t;
use crate::theme;
use eframe::egui::{self, RichText};
use serde_json::Value;
use std::io::Write;
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

const REPO: &str = "https://github.com/Alan1411/chico-signalbox";

#[derive(Clone, Copy, PartialEq, Default)]
pub enum Schritt {
    #[default]
    Zu,
    Wahl,
    Domain,
    Lokal,
    Netz,
    DieserPc,
}

#[derive(Default)]
pub struct Assistent {
    pub schritt: Schritt,
    autostart: bool,
    laeuft: bool,
    ergebnis: Arc<Mutex<Option<Result<String, String>>>>,
    adresse: Option<String>,
    fehler: Option<String>,
}

fn einrichtung_status(basis: &str) -> Option<Value> {
    ureq::get(&format!("{basis}/api/einrichtung/status")).timeout(Duration::from_secs(2)).call().ok()?.into_json().ok()
}

/// Server auf diesem PC installieren und starten. Ergebnis: seine Adresse. Vorhandene Daten bleiben.
fn installieren(basis: &Path, node_quelle: &str, autostart: bool) -> Result<String, String> {
    let fehler = |e: std::io::Error| e.to_string();
    let node = node_besorgen(basis, node_quelle)?;
    let ordner = basis.join("server");
    paket_auspacken(&ordner)?;
    std::fs::create_dir_all(ordner.join("cache")).map_err(fehler)?;

    let log = ordner.join("cache/einrichten.log");
    let datei = std::fs::File::create(&log).map_err(fehler)?;
    let mut setup = befehl(&node, &["setup.js", "--modus", "lokal", "--sprache", crate::sprache::aktuell()]);
    setup.current_dir(&ordner).stdin(Stdio::piped()).stdout(datei.try_clone().map_err(fehler)?).stderr(datei);
    sauber(&mut setup);
    let mut kind = setup.spawn().map_err(fehler)?;
    // Antworten auf die zwei Fragen von setup.js: Port (Vorschlag nehmen) und Autostart
    if let Some(mut ein) = kind.stdin.take() {
        ein.write_all(if autostart { b"\nj\n" } else { b"\nn\n" }).map_err(fehler)?;
    }
    if !kind.wait().map_err(fehler)?.success() {
        let ausgabe = std::fs::read_to_string(&log).unwrap_or_default();
        return Err(ausgabe.lines().rev().find(|z| !z.trim().is_empty()).unwrap_or("?").to_string());
    }
    let konfig: Value = std::fs::read_to_string(ordner.join("config.json")).ok().and_then(|s| serde_json::from_str(&s).ok()).ok_or("config.json")?;
    let adresse = format!("http://127.0.0.1:{}", konfig["port"].as_u64().unwrap_or(4321));

    if einrichtung_status(&adresse).is_none() {
        let datei = std::fs::File::create(ordner.join("cache/server.log")).map_err(fehler)?;
        let mut server = befehl(&node, &[]);
        server.arg(ordner.join("server").join("index.js")); // voller Pfad: daran erkennt der Deinstaller den Prozess
        server.current_dir(&ordner).stdin(Stdio::null()).stdout(datei.try_clone().map_err(fehler)?).stderr(datei);
        sauber(&mut server);
        server.spawn().map_err(fehler)?;
        if !(0..40).any(|_| { std::thread::sleep(Duration::from_millis(500)); einrichtung_status(&adresse).is_some() }) {
            return Err(format!("{} {}", t("Der Server startet nicht. Protokoll:"), ordner.join("cache/server.log").display()));
        }
    }
    Ok(adresse)
}

/// Nichts aus der Umgebung erben, was die config.json überstimmen würde.
/// Ist der Server auf diesem PC eingerichtet, aber aus, wird er still gestartet (die PC-Funktionen stecken dort im Server).
pub fn server_wecken(adresse: &str) {
    let ordner = crate::bruecke::basisordner().join("server");
    let Ok(konfig) = std::fs::read_to_string(ordner.join("config.json")) else { return };
    let port = serde_json::from_str::<Value>(&konfig).ok().and_then(|k| k["port"].as_u64()).unwrap_or(4321);
    if !crate::bruecke::ist_lokal(adresse) || !adresse.trim_end_matches('/').ends_with(&format!(":{port}")) { return; }
    let adresse = adresse.trim_end_matches('/').to_string();
    std::thread::spawn(move || {
        if einrichtung_status(&adresse).is_some() { return; }
        let node = match node_besorgen(&crate::bruecke::basisordner(), NODE_QUELLE) { Ok(n) => n, Err(e) => return crate::fehlerlog::notieren("FEHLER", &format!("Lokaler Server nicht gestartet: {e}")) };
        crate::fehlerlog::notieren("info", "Lokaler Server wird gestartet");
        let Ok(datei) = std::fs::File::create(ordner.join("cache/server.log")) else { return };
        let Ok(fehler) = datei.try_clone() else { return };
        let mut server = befehl(&node, &[]);
        server.arg(ordner.join("server").join("index.js")).current_dir(&ordner).stdin(Stdio::null()).stdout(datei).stderr(fehler);
        sauber(&mut server);
        let _ = server.spawn();
    });
}

fn sauber(c: &mut std::process::Command) {
    for name in ["KZ_PORT", "KZ_HOST", "KZ_LOGIN", "KZ_DATA", "KZ_CONFIG", "KZ_SERVER", "KZ_SCHLUESSEL"] {
        c.env_remove(name);
    }
}

fn im_browser(adresse: &str) {
    let noetig = einrichtung_status(adresse).is_some_and(|s| s["noetig"].as_bool() == Some(true));
    let seite = if noetig { format!("{adresse}/einrichtung.html") } else { adresse.to_string() };
    let _ = befehl(Path::new("explorer.exe"), &[&seite]).spawn();
}

/// Befehle zum Kopieren.
fn kasten(ui: &mut egui::Ui, befehle: &str) {
    ui.horizontal(|ui| {
        ui.label(RichText::new(befehle).family(theme::mono()));
    });
    if theme::knopf(ui, "Kopieren").clicked() { ui.ctx().copy_text(befehle.to_string()); }
    ui.add_space(4.0);
}

fn absatz(ui: &mut egui::Ui, text: &str) {
    ui.label(t(text));
    ui.add_space(2.0);
}

impl Assistent {
    /// Zeichnet den Assistenten. Gibt die Server-Adresse zurück, wenn sie ins Anmeldefeld gehört.
    pub fn zeige(&mut self, ui: &mut egui::Ui) -> Option<String> {
        if let Some(r) = sperre(&self.ergebnis).take() {
            self.laeuft = false;
            match r {
                Ok(adresse) => { self.adresse = Some(adresse.clone()); return Some(adresse); }
                Err(e) => self.fehler = Some(e),
            }
        }
        let mut weiter = None;
        match self.schritt {
            Schritt::Zu => {}
            Schritt::Wahl => {
                ui.label(RichText::new(t("Wie willst du die Chico Signalbox benutzen?")).strong());
                ui.add_space(6.0);
                if theme::primaer(ui, "Lokal (ohne Domain)").clicked() { weiter = Some(Schritt::Lokal); }
                absatz(ui, "Nur bei dir zu Hause. Kostet nichts.");
                ui.add_space(6.0);
                if theme::knopf(ui, "Mit eigener Domain").clicked() { weiter = Some(Schritt::Domain); }
                absatz(ui, "Auf einem Linux-Server, von überall erreichbar.");
            }
            Schritt::Domain => {
                ui.label(RichText::new(t("Anleitung: mit eigener Domain")).strong());
                ui.add_space(6.0);
                absatz(ui, "1. Du brauchst einen Linux-Server (Ubuntu) und eine Domain. Lege beim Domain-Anbieter einen A-Eintrag auf die IP des Servers an.");
                absatz(ui, "2. Melde dich auf dem Server an und installiere Node.js und Git:");
                kasten(ui, "sudo apt install -y git curl\ncurl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -\nsudo apt install -y nodejs");
                absatz(ui, "3. Lade die Chico Signalbox und starte die Einrichtung:");
                kasten(ui, &format!("git clone {REPO} chico-signalbox\ncd chico-signalbox\nnode setup.js --modus domain"));
                absatz(ui, "4. Öffne den Link, den das Skript am Ende zeigt, und lege Passwort und 2FA fest.");
                absatz(ui, "5. Gib danach hier in der App https://deine-domain als Server ein und melde dich an.");
            }
            Schritt::Lokal => {
                ui.label(RichText::new(t("Wo soll der Server laufen?")).strong());
                ui.add_space(6.0);
                if theme::primaer(ui, "Auf diesem PC").clicked() { weiter = Some(Schritt::DieserPc); }
                absatz(ui, "Die App installiert alles selbst.");
                ui.add_space(6.0);
                if theme::knopf(ui, "Auf einem anderen Rechner").clicked() { weiter = Some(Schritt::Netz); }
                absatz(ui, "Zum Beispiel ein Raspberry Pi oder Linux-PC in deinem Netz.");
            }
            Schritt::Netz => {
                ui.label(RichText::new(t("Anleitung: Server auf einem anderen Rechner")).strong());
                ui.add_space(6.0);
                absatz(ui, "1. Auf dem anderen Rechner (Linux) Node.js und Git installieren:");
                kasten(ui, "sudo apt install -y git curl openssh-server\ncurl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -\nsudo apt install -y nodejs");
                absatz(ui, "2. Chico Signalbox laden, einrichten (Autostart mit j bestätigen) und starten:");
                kasten(ui, &format!("git clone {REPO} chico-signalbox\ncd chico-signalbox\nnode setup.js --modus lokal"));
                absatz(ui, "3. Aus Sicherheitsgründen ist der Server nur auf seinem eigenen Rechner erreichbar. Öffne deshalb auf DIESEM PC PowerShell und baue einen Tunnel (Benutzer und IP anpassen, Fenster offen lassen):");
                kasten(ui, "ssh -L 4321:127.0.0.1:4321 benutzer@192.168.1.50");
                absatz(ui, "4. Öffne hier http://localhost:4321/einrichtung.html im Browser und lege dein Passwort fest.");
                absatz(ui, "5. Gib in der App http://localhost:4321 als Server ein und melde dich an.");
            }
            Schritt::DieserPc => {
                ui.label(RichText::new(t("Auf diesem PC installieren")).strong());
                ui.add_space(6.0);
                if let Some(adresse) = self.adresse.clone() {
                    absatz(ui, "Fertig. Lege im Browser Name und Passwort fest und melde dich dann hier an.");
                    if theme::knopf(ui, "Browser noch einmal öffnen").clicked() { im_browser(&adresse); }
                    if theme::primaer(ui, "Zur Anmeldung").clicked() { weiter = Some(Schritt::Zu); }
                } else {
                    absatz(ui, "Die App legt den Server in deinem Benutzerordner an, startet ihn und öffnet die Einrichtung im Browser. Fehlt Node.js, lädt sie es von nodejs.org (ca. 90 MB).");
                    ui.checkbox(&mut self.autostart, t("Server beim Anmelden automatisch starten"));
                    if let Some(e) = &self.fehler { theme::hinweisbox(ui, e); }
                    ui.add_space(6.0);
                    let klick = ui.add_enabled(!self.laeuft, egui::Button::new(t(if self.laeuft { "Installiere …" } else { "Installieren" }))).clicked();
                    if klick {
                        self.laeuft = true;
                        self.fehler = None;
                        let (autostart, slot, c) = (self.autostart, self.ergebnis.clone(), ui.ctx().clone());
                        hintergrund(ui.ctx(), move || {
                            let r = installieren(&basisordner(), NODE_QUELLE, autostart);
                            if let Ok(adresse) = &r { im_browser(adresse); }
                            *sperre(&slot) = Some(r);
                            c.request_repaint();
                        });
                    }
                }
            }
        }
        if self.schritt != Schritt::Zu && !self.laeuft {
            ui.add_space(8.0);
            let zurueck = match self.schritt { Schritt::Netz | Schritt::DieserPc => Schritt::Lokal, Schritt::Domain | Schritt::Lokal => Schritt::Wahl, _ => Schritt::Zu };
            let text = if zurueck == Schritt::Zu { "Ich habe schon einen Server" } else { "Zurück" };
            if theme::knopf(ui, text).clicked() { weiter = Some(zurueck); }
        }
        if let Some(s) = weiter {
            if s == Schritt::DieserPc { self.autostart = true; }
            self.schritt = s;
        }
        None
    }
}

#[cfg(test)]
mod tests {
    /// Von Hand: cargo test installieren -- --ignored, mit KZ_TEST_BASIS (leerer Ordner). Autostart bleibt aus.
    #[test]
    #[ignore]
    fn installieren_auf_diesem_pc() {
        let basis = std::path::PathBuf::from(std::env::var("KZ_TEST_BASIS").unwrap());
        let adresse = super::installieren(&basis, super::NODE_QUELLE, false).unwrap();
        assert_eq!(super::einrichtung_status(&adresse).unwrap()["noetig"], true);
        // zweiter Lauf: vorhandene Installation, gleiche Adresse
        assert_eq!(super::installieren(&basis, super::NODE_QUELLE, false).unwrap(), adresse);
        println!("ADRESSE {adresse}");
    }
}
