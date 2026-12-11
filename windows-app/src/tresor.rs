// „Entsperren“ wie in der Web-App (server/tresor.js): Terminal, Remote-Desktop, Anmeldedaten, Zugang und Sicherungen
// verlangen Login-Passwort + frischen 2FA-Code. Anders als im Browser gilt es in der App dauerhaft: einmal entsperren
// (oder gleich beim Anmelden), danach nie wieder, bis man „Sperren“ klickt oder dieses Gerät abmeldet.
// Der Server entscheidet; die App fragt nur den Stand ab (alle 15 s) und zeigt solange ein Formular.
use crate::api::Api;
use crate::app::Kontext;
use crate::sprache::t;
use crate::theme;
use eframe::egui::{self, Key, RichText, Ui};
use serde_json::json;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;

pub struct Tresor {
    /// false = lokaler Betrieb ohne Login: es gibt nichts zu entsperren
    pub verfuegbar: AtomicBool,
    pub entsperrt: AtomicBool,
    /// entsperrt ohne Leerlauf-Frist (nur App-Sitzungen)
    pub dauerhaft: AtomicBool,
    pub leerlauf_min: AtomicU32,
}
impl Default for Tresor {
    fn default() -> Self {
        Tresor { verfuegbar: AtomicBool::new(true), entsperrt: AtomicBool::new(false), dauerhaft: AtomicBool::new(false), leerlauf_min: AtomicU32::new(15) }
    }
}
impl Tresor {
    pub fn offen(&self) -> bool {
        !self.verfuegbar.load(Ordering::Relaxed) || self.entsperrt.load(Ordering::Relaxed)
    }
}

#[derive(Default)]
pub struct Eingabe {
    pub passwort: String,
    pub code: String,
}

pub fn abfragen(api: &Api, t: &Tresor) {
    if let Ok(j) = api.get("/api/entsperren/status") {
        t.verfuegbar.store(j.get("verfuegbar").and_then(|v| v.as_bool()).unwrap_or(true), Ordering::Relaxed);
        t.entsperrt.store(j.get("entsperrt").and_then(|v| v.as_bool()).unwrap_or(false), Ordering::Relaxed);
        t.dauerhaft.store(j.get("dauerhaft").and_then(|v| v.as_bool()).unwrap_or(false), Ordering::Relaxed);
        if let Some(m) = j.get("leerlaufMin").and_then(|v| v.as_u64()) {
            t.leerlauf_min.store(m as u32, Ordering::Relaxed);
        }
    }
}

pub fn ueberwachen(api: Api, t: Arc<Tresor>, ctx: egui::Context) {
    std::thread::spawn(move || loop {
        abfragen(&api, &t);
        ctx.request_repaint();
        std::thread::sleep(Duration::from_secs(15));
    });
}

pub fn jetzt_sperren(k: &Kontext) {
    let t = k.tresor.clone();
    k.aufruf(|a| a.post("/api/sperren", &json!({})), move |_| { t.entsperrt.store(false, Ordering::Relaxed); t.dauerhaft.store(false, Ordering::Relaxed); });
}

/// Zeigt `inhalt`, wenn entsperrt ist, sonst das Formular.
pub fn gate(ui: &mut Ui, k: &mut Kontext, titel: &str, hinweis: &str, inhalt: impl FnOnce(&mut Ui, &mut Kontext)) {
    if k.tresor.offen() {
        inhalt(ui, k);
        return;
    }
    let pal = theme::p();
    ui.add_space(12.0);
    ui.vertical_centered(|ui| {
        egui::Frame::new().fill(pal.card).stroke(egui::Stroke::new(1.0, pal.border)).corner_radius(4).inner_margin(egui::Margin::same(20)).show(ui, |ui| {
            ui.set_width(420.0_f32.min(ui.available_width()));
            ui.label(RichText::new(t(&format!("{titel}: entsperren"))).family(theme::fett()).size(17.0));
            ui.add_space(4.0);
            ui.label(theme::gedaempft(t(&format!("{hinweis} Zur Sicherheit brauchst du dafür einmal dein Login-Passwort und einen frischen 2FA-Code. In der App bleibt es danach dauerhaft entsperrt, bis du unten auf „jetzt sperren“ klickst oder dieses Gerät abmeldest."))));
            ui.add_space(10.0);
            let pw = ui.add(egui::TextEdit::singleline(&mut k.gate.passwort).password(true).hint_text(t("Login-Passwort")).desired_width(f32::INFINITY));
            let code = ui.add(egui::TextEdit::singleline(&mut k.gate.code).hint_text(t("2FA-Code (6 Ziffern)")).desired_width(f32::INFINITY).char_limit(8));
            let enter = (pw.lost_focus() || code.lost_focus()) && ui.input(|i| i.key_pressed(Key::Enter));
            ui.add_space(6.0);
            if (theme::primaer(ui, "Entsperren").clicked() || enter) && !k.gate.passwort.is_empty() && !k.gate.code.trim().is_empty() {
                let body = json!({ "passwort": std::mem::take(&mut k.gate.passwort), "code": std::mem::take(&mut k.gate.code).trim(), "dauerhaft": true });
                let t = k.tresor.clone();
                let ctx = k.ctx.clone();
                k.aufruf(move |a| a.post("/api/entsperren", &body), move |antwort| {
                    t.entsperrt.store(true, Ordering::Relaxed);
                    t.dauerhaft.store(antwort.get("dauerhaft").and_then(|v| v.as_bool()).unwrap_or(false), Ordering::Relaxed);
                    ctx.request_repaint();
                });
            }
        });
    });
}

/// Der Hinweis unten in der Zugzielzeile, solange entsperrt ist.
pub fn offen_anzeige(t: &Tresor) -> bool {
    t.verfuegbar.load(Ordering::Relaxed) && t.entsperrt.load(Ordering::Relaxed)
}
