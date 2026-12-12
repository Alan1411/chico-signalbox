// Remote-Desktop: „Mein PC“ und „Server-Desktop“ (web/seiten/rdp.js). Nur nach dem Entsperren. Der Desktop erscheint in der Seite,
// Maus und Tastatur gehen an den Rechner, wenn das Bild den Fokus hat (Klick ins Bild). Zwischenablage: nur Text.
use crate::app::{sperre, Kontext};
use crate::rdp::{anzeigen, Sitzung};
use crate::sprache::t;
use crate::terminal::Zust;
use crate::theme;
use crate::tresor;
use eframe::egui::{self, Align2, Ui, Vec2};
use serde_json::Value;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const ZIELE: [(&str, &str); 2] = [("pc", "Mein PC"), ("vps", "Server-Desktop")];

#[derive(Default)]
pub struct Zustand {
    status: Arc<Mutex<Option<Value>>>,
    status_zeit: Option<Instant>,
    sitzung: Option<Sitzung>,
    meldung: String,
    eingabe: Vec<(String, String)>,
    zwischenablage: String,
    zwischenablage_offen: bool,
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    tresor::gate(ui, k, "Remote-Desktop", "Der Remote-Desktop steuert deinen PC und den Server.", |ui, k| inhalt(ui, k, z));
}

fn inhalt(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    // Erreichbarkeit der Ziele alle 15 s abfragen (nur, solange keine Sitzung läuft)
    if z.sitzung.is_none() && z.status_zeit.is_none_or(|t| t.elapsed() > Duration::from_secs(15)) {
        z.status_zeit = Some(Instant::now());
        let slot = z.status.clone();
        k.aufruf(|a| a.get("/api/rdp/status"), move |j| *sperre(&slot) = Some(j));
    }
    if z.sitzung.is_none() { ui.ctx().request_repaint_after(Duration::from_secs(5)); }

    if let Some(s) = z.sitzung.as_mut() {
        // Text, den der Desktop in seine Zwischenablage gelegt hat, landet in der lokalen
        let ein = sperre(&s.schirm).zwischenablage_ein.take();
        if let Some(txt) = ein { ui.ctx().copy_text(txt); k.toast(t("Text vom Desktop in die Zwischenablage kopiert")); }
        let (zust, grund) = { let g = sperre(&s.zustand); (g.0, g.1.clone()) };
        #[cfg(debug_assertions)]
        {
            // nur zum Testen: KZ_APP_RDP_ANMELDUNG=benutzer:passwort füllt die Anmeldung selbst aus
            let felder = sperre(&s.schirm).erforderlich.clone();
            if let (Some(felder), Ok(a)) = (felder, std::env::var("KZ_APP_RDP_ANMELDUNG")) {
                let (u, p) = a.split_once(':').unwrap_or((a.as_str(), ""));
                let werte: Vec<(String, String)> = felder.iter().map(|f| (f.clone(), if f == "username" { u.to_string() } else if f == "password" { p.to_string() } else { String::new() })).collect();
                s.anmelden(&werte);
                sperre(&s.schirm).erforderlich = None;
            }
        }
        let erforderlich = sperre(&s.schirm).erforderlich.clone();
        let mut trennen = false;
        ui.horizontal_wrapped(|ui| {
            ui.label(theme::fetter(t(&s.name)));
            let (text, f) = match zust { Zust::Offen => ("Verbunden", theme::p().ok), Zust::Verbindet => ("Verbindet …", theme::p().warn), Zust::Getrennt => ("Getrennt", theme::p().danger) };
            theme::abzeichen(ui, text, f);
            if !grund.is_empty() { ui.label(theme::gedaempft(&grund)); }
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if theme::knopf(ui, if zust == Zust::Getrennt { "Zurück" } else { "Trennen" }).clicked() { trennen = true; }
                if zust == Zust::Offen && theme::knopf(ui, "Strg+Alt+Entf").clicked() { s.strg_alt_entf(); s.fokus_holen = true; }
                if zust == Zust::Offen && theme::knopf(ui, "Zwischenablage").clicked() { z.zwischenablage_offen = !z.zwischenablage_offen; }
            });
        });
        if z.zwischenablage_offen && zust == Zust::Offen {
            ui.horizontal(|ui| {
                ui.add(egui::TextEdit::multiline(&mut z.zwischenablage).desired_rows(2).desired_width(420.0).hint_text(t("Text für die Zwischenablage des Desktops")));
                if theme::knopf(ui, "An Desktop senden").clicked() && !z.zwischenablage.is_empty() { s.zwischenablage_senden(&z.zwischenablage.clone()); k.toast(t("Text an den Desktop gesendet")); }
            });
        }
        ui.label(theme::klein(t("Klick ins Bild gibt Maus und Tastatur an den Desktop. Strg+V sendet deine Zwischenablage als Text. Zum Verlassen außerhalb des Bildes klicken.")));
        anzeigen(ui, s, 4.0);
        if let Some(felder) = erforderlich { anmelde_fenster(ui.ctx(), s, felder, &mut z.eingabe, &mut trennen); }
        if trennen {
            if let Some(s) = z.sitzung.take() { z.meldung = t(&format!("Getrennt: {}", sperre(&s.zustand).1)); }
            z.eingabe.clear();
        }
        return;
    }

    ui.label(theme::gedaempft(t("Rechner auswählen und mit dem dortigen Benutzerkonto anmelden.")));
    if !z.meldung.is_empty() { ui.label(theme::klein(&z.meldung)); }
    let status = sperre(&z.status).clone();
    let mut verbinden: Option<(&str, &str)> = None;
    #[cfg(debug_assertions)]
    if let Ok(id) = std::env::var("KZ_APP_RDP_ZIEL") {
        // nur zum Testen: verbindet sich selbst, sobald das Ziel bereit ist
        let bereit = status.as_ref().is_some_and(|s| s.get("guacd").and_then(Value::as_bool) == Some(true) && s.get(id.as_str()).and_then(Value::as_bool) == Some(true));
        if bereit { verbinden = ZIELE.iter().find(|(i, _)| *i == id).copied(); }
    }
    ui.add_space(6.0);
    ui.columns(2, |sp| {
        for (i, (id, name)) in ZIELE.iter().enumerate() {
            let bereit = status.as_ref().is_some_and(|s| s.get("guacd").and_then(Value::as_bool) == Some(true) && s.get(*id).and_then(Value::as_bool) == Some(true));
            let hinweis = match &status {
                None => "Status wird geprüft …",
                Some(s) if s.get("guacd").and_then(Value::as_bool) != Some(true) => "guacd läuft nicht",
                Some(s) if s.get(*id).and_then(Value::as_bool) == Some(true) => "Erreichbar",
                _ => if *id == "pc" { "PC aus oder RDP/PC-Brücke nicht an" } else { "Server-Desktop aus oder xrdp nicht an" },
            };
            theme::karte(&mut sp[i], name, |_| {}, |ui| {
                theme::abzeichen(ui, if bereit { "Bereit" } else { "Nicht verbunden" }, if bereit { theme::p().ok } else { theme::p().text3 });
                ui.label(theme::klein(t(hinweis)));
                ui.add_space(4.0);
                if ui.add_enabled(bereit, egui::Button::new(egui::RichText::new(t("Verbinden")).family(theme::fett()).color(theme::p().on_accent)).fill(theme::p().accent)).clicked() { verbinden = Some((id, name)); }
            });
        }
    });
    if let Some((id, name)) = verbinden {
        let platz = ui.available_size();
        z.meldung.clear();
        z.sitzung = Some(Sitzung::starten(&k.api, &k.ctx, id, name, (platz.x.max(800.0) as u32, (platz.y - 40.0).max(500.0) as u32)));
    }
}

fn anmelde_fenster(ctx: &egui::Context, s: &mut Sitzung, felder: Vec<String>, eingabe: &mut Vec<(String, String)>, trennen: &mut bool) {
    const BEKANNT: [(&str, &str); 3] = [("username", "Benutzername"), ("password", "Passwort"), ("domain", "Domäne (bei Bedarf)")];
    if felder.iter().any(|f| !BEKANNT.iter().any(|(n, _)| n == f)) { *trennen = true; return; }
    for f in &felder { if !eingabe.iter().any(|(n, _)| n == f) { eingabe.push((f.clone(), String::new())); } }
    let mut senden = false;
    egui::Window::new(t(&format!("Anmelden bei {}", s.name))).collapsible(false).resizable(false).anchor(Align2::CENTER_CENTER, Vec2::ZERO).default_width(380.0).show(ctx, |ui| {
        ui.label(theme::klein(t("Benutzerkonto dieses Rechners. Die Eingaben werden nicht gespeichert.")));
        for (name, wert) in eingabe.iter_mut() {
            ui.label(theme::klein(t(BEKANNT.iter().find(|(n, _)| n == name).map(|(_, l)| *l).unwrap_or(""))));
            let r = ui.add(egui::TextEdit::singleline(wert).password(name == "password").desired_width(f32::INFINITY));
            if r.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)) { senden = true; }
        }
        ui.add_space(6.0);
        ui.horizontal(|ui| {
            if theme::primaer(ui, "Anmelden").clicked() { senden = true; }
            if theme::knopf(ui, "Abbrechen").clicked() { *trennen = true; }
        });
    });
    if senden {
        let felder: Vec<(String, String)> = std::mem::take(eingabe).into_iter().filter(|(n, w)| n != "domain" || !w.is_empty() || true).collect();
        s.anmelden(&felder);
        sperre(&s.schirm).erforderlich = None;
        s.fokus_holen = true;
    }
}
