// Erklärfenster zur PC-Brücke: erscheint einmal nach der ersten Anmeldung an einem Server im Netz (nicht bei localhost).
// Es erzeugt den API-Schlüssel und richtet die Brücke selbst ein (scripts/bruecke-einrichten.js --auto). Die Brücke ist ein Node-Skript.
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

/// Aus den Einstellungen: das Fenster noch einmal zeigen.
pub static NOCHMAL: AtomicBool = AtomicBool::new(false);

fn passt(ordner: &Path) -> bool {
    ordner.join("scripts/bruecke-einrichten.js").is_file()
}

/// Den Kommandozentrale-Ordner an den üblichen Stellen suchen (neben der exe, im Benutzerordner).
fn ordner_suchen() -> Option<PathBuf> {
    if let Some(p) = std::env::current_exe().ok().and_then(|e| e.ancestors().skip(1).find(|p| passt(p)).map(Path::to_path_buf)) {
        return Some(p);
    }
    let heim = PathBuf::from(std::env::var_os("USERPROFILE")?);
    ["Kommandozentrale", "Documents/Kommandozentrale", "Documents/GitHub/Kommandozentrale", "Downloads/Kommandozentrale", "Downloads/Kommandozentrale-main", "Downloads/Kommandozentrale-main/Kommandozentrale-main"]
        .iter().map(|r| heim.join(r)).find(|p| passt(p))
}

fn node(argumente: &[&str]) -> std::process::Command {
    let mut c = std::process::Command::new("node");
    c.args(argumente);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000); // ohne Konsolenfenster
    c
}

/// Schreibt .env, richtet auf Wunsch den Autostart ein und startet die Brücke. Der Schlüssel geht per Umgebung, nie als Argument.
fn einrichten(ordner: &Path, server: &str, schluessel: &str, autostart: bool) -> Result<(), String> {
    let version = node(&["--version"]).output().ok().map(|a| String::from_utf8_lossy(&a.stdout).into_owned()).unwrap_or_default();
    if version.trim().trim_start_matches('v').split('.').next().and_then(|v| v.parse::<u32>().ok()).unwrap_or(0) < 22 {
        return Err(t("Node.js 22 oder neuer fehlt. Installieren und noch einmal klicken.").into());
    }
    // Ausgabe in eine Datei: eine Pipe hielte die gestartete Brücke offen.
    let log = std::env::temp_dir().join("kz-bruecke-einrichten.log");
    let datei = std::fs::File::create(&log).map_err(|e| e.to_string())?;
    let fehler = datei.try_clone().map_err(|e| e.to_string())?;
    let sprache = crate::sprache::aktuell();
    let status = node(&["scripts/bruecke-einrichten.js", "--auto", "--sprache", sprache])
        .current_dir(ordner)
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

pub struct Dialog {
    pub offen: bool,
    schluessel: Arc<Mutex<Option<String>>>,
    laeuft: Arc<AtomicBool>,
    passwort: String,
    code: String,
    ordner: Option<PathBuf>,
    autostart: bool,
    ergebnis: Arc<Mutex<Option<Result<(), String>>>>,
}

impl Dialog {
    pub fn neu(adresse: &str) -> Self {
        Self { offen: !ist_lokal(adresse) && !crate::speicher::bruecke_gefragt(), schluessel: Default::default(), laeuft: Default::default(), passwort: String::new(), code: String::new(), ordner: ordner_suchen(), autostart: true, ergebnis: Default::default() }
    }

    pub fn zeige(&mut self, ctx: &egui::Context, api: &Api, toasts: &Toasts, tresor: &Arc<Tresor>, abgemeldet: &Arc<AtomicBool>) {
        if NOCHMAL.swap(false, Ordering::Relaxed) { self.offen = true; }
        if !self.offen { return; }
        let ergebnis = sperre(&self.ergebnis).clone();
        let laeuft = self.laeuft.load(Ordering::Relaxed);
        let (ordner, autostart) = (&mut self.ordner, &mut self.autostart);
        let (mut start, mut waehlen) = (false, false);
        let schluessel = sperre(&self.schluessel).clone();
        let (mut erzeugen, mut entsperren, mut spaeter, mut nie, mut fertig) = (false, false, false, false, false);
        let (passwort, code) = (&mut self.passwort, &mut self.code);
        let basis = api.basis.to_string();
        egui::Window::new(t("PC-Brücke einrichten?")).collapsible(false).resizable(false).anchor(Align2::CENTER_CENTER, Vec2::ZERO).show(ctx, |ui| {
            ui.set_max_width(520.0);
            ui.label(RichText::new(t("Was ist eine Brücke?")).strong());
            ui.add_space(2.0);
            ui.label(t("Dein Server läuft im Internet und kann nicht selbst auf deinen Windows-PC zugreifen. Die Brücke ist ein kleines Programm auf deinem PC, das sich mit dem Server verbindet."));
            ui.add_space(4.0);
            ui.label(t("Sie macht drei Dinge:"));
            for z in ["Sie meldet deine Token-Zahlen (Claude, Codex …) an den Server.", "Sie nimmt die Zwischenablage auf.", "Sie führt Aufträge am PC aus, z. B. Ordner oder VS Code öffnen."] {
                ui.label(format!("•  {}", t(z)));
            }
            ui.add_space(4.0);
            ui.label(theme::gedaempft(t("Ohne Brücke gehen Tokens, Zwischenablage und „Am PC öffnen“ nicht. Alles andere läuft auch ohne.")));
            ui.label(theme::klein(t("Du brauchst dafür Node.js 22 und den Kommandozentrale-Ordner auf diesem PC.")));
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
                    theme::hinweisbox(ui, "Fertig: Die Brücke läuft. Der Browser öffnet sich gleich.");
                    fertig = theme::primaer(ui, "Fertig").clicked();
                }
                Some(s) => {
                    match ordner.as_ref() {
                        Some(o) => ui.label(format!("{} {}", t("Ordner:"), o.display())),
                        None => ui.label(t("Wähle den Kommandozentrale-Ordner (den von GitHub heruntergeladenen).")),
                    };
                    ui.checkbox(autostart, t("Brücke beim Anmelden automatisch starten"));
                    if let Some(Err(e)) = &ergebnis { theme::hinweisbox(ui, e); }
                    ui.add_space(6.0);
                    ui.horizontal(|ui| {
                        if ordner.is_some() {
                            start = ui.add_enabled(!laeuft, egui::Button::new(t("Jetzt einrichten"))).clicked();
                        }
                        waehlen = theme::knopf(ui, "Ordner wählen").clicked();
                        spaeter = theme::knopf(ui, "Später").clicked();
                    });
                    if laeuft { ui.label(theme::gedaempft(t("Richte ein …"))); }
                    ui.add_space(4.0);
                    ui.collapsing(t("Von Hand"), |ui| {
                        let env = format!("KZ_SERVER={basis}\nKZ_SCHLUESSEL={s}\n");
                        ui.label(t("Im Kommandozentrale-Ordner als Datei .env speichern (ohne .txt), dann start.bat doppelklicken."));
                        ui.label(RichText::new(&env).family(theme::mono()));
                        if theme::knopf(ui, "Kopieren").clicked() { ui.ctx().copy_text(env.clone()); }
                    });
                }
            }
        });
        if waehlen {
            if let Some(p) = rfd::FileDialog::new().set_title(t("Kommandozentrale-Ordner wählen")).pick_folder() {
                if passt(&p) { self.ordner = Some(p); *sperre(&self.ergebnis) = None; }
                else { *sperre(&self.ergebnis) = Some(Err(t("In diesem Ordner liegt keine Kommandozentrale.").into())); }
            }
        }
        if let (true, Some(ordner), Some(s)) = (start, self.ordner.clone(), schluessel.clone()) {
            self.laeuft.store(true, Ordering::Relaxed);
            *sperre(&self.ergebnis) = None;
            let (server, autostart, slot, laeuft) = (api.basis.to_string(), self.autostart, self.ergebnis.clone(), self.laeuft.clone());
            hintergrund(ctx, move || {
                *sperre(&slot) = Some(einrichten(&ordner, &server, &s, autostart));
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
    use super::ist_lokal;
    /// Von Hand: cargo test einrichten -- --ignored, mit KZ_TEST_ORDNER (Kopie mit Attrappe statt start.bat), KZ_TEST_SERVER, KZ_TEST_KEY.
    #[test]
    #[ignore]
    fn einrichten_gegen_testordner() {
        let w = |n: &str| std::env::var(n).unwrap();
        let ordner = std::path::PathBuf::from(w("KZ_TEST_ORDNER"));
        super::einrichten(&ordner, &w("KZ_TEST_SERVER"), &w("KZ_TEST_KEY"), false).unwrap();
        assert!(std::fs::read_to_string(ordner.join(".env")).unwrap().contains(&w("KZ_TEST_KEY")));
        assert!(super::einrichten(&ordner, &w("KZ_TEST_SERVER"), "falsch", false).is_err());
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
