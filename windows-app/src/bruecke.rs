// Erklärfenster zur PC-Brücke: erscheint einmal nach der ersten Anmeldung an einem Server im Netz (nicht bei localhost).
// Es erzeugt den API-Schlüssel und zeigt die fertige .env zum Kopieren. Die Brücke selbst ist ein Node-Skript (scripts/bruecke.js).
use crate::api::Api;
use crate::app::{behandeln, hintergrund, sperre, Toasts};
use crate::sprache::t;
use crate::theme;
use crate::tresor::Tresor;
use eframe::egui::{self, Align2, RichText, Vec2};
use serde_json::json;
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

pub struct Dialog {
    pub offen: bool,
    schluessel: Arc<Mutex<Option<String>>>,
    laeuft: Arc<AtomicBool>,
    passwort: String,
    code: String,
}

impl Dialog {
    pub fn neu(adresse: &str) -> Self {
        Self { offen: !ist_lokal(adresse) && !crate::speicher::bruecke_gefragt(), schluessel: Default::default(), laeuft: Default::default(), passwort: String::new(), code: String::new() }
    }

    pub fn zeige(&mut self, ctx: &egui::Context, api: &Api, toasts: &Toasts, tresor: &Arc<Tresor>, abgemeldet: &Arc<AtomicBool>) {
        if !self.offen { return; }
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
                Some(s) => {
                    let env = format!("KZ_SERVER={basis}\nKZ_SCHLUESSEL={s}\n");
                    theme::hinweisbox(ui, "Der Schlüssel wird nur jetzt angezeigt.");
                    ui.label(RichText::new(&env).family(theme::mono()));
                    ui.add_space(4.0);
                    ui.label(format!("1. {}", t("Kopieren.")));
                    ui.label(format!("2. {}", t("Im Kommandozentrale-Ordner als Datei .env speichern (ohne .txt).")));
                    ui.label(format!("3. {}", t("start.bat doppelklicken. Für Autostart: node scripts\\bruecke-einrichten.js")));
                    ui.add_space(6.0);
                    ui.horizontal(|ui| {
                        if theme::primaer(ui, "Kopieren").clicked() { ui.ctx().copy_text(env.clone()); }
                        fertig = theme::knopf(ui, "Fertig").clicked();
                    });
                }
            }
        });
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
        if spaeter || nie || fertig { self.offen = false; *sperre(&self.schluessel) = None; }
    }
}

#[cfg(test)]
mod tests {
    use super::ist_lokal;
    #[test]
    fn lokale_adressen() {
        assert!(ist_lokal("http://localhost:4322"));
        assert!(ist_lokal("http://127.0.0.1:4321"));
        assert!(!ist_lokal("https://kz.example.com"));
        assert!(ist_lokal("http://[::1]:4321"));
        assert!(!ist_lokal("http://localhost.evil.example"));
    }
}
