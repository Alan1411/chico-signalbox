// 3D-Drucker (web/seiten/drucker.js): Stand über die PC-Brücke, Steuern nur entsperrt.
use super::server::Abruf;
use super::txt;
use crate::app::{sperre, Kontext};
use crate::sprache::t;
use crate::theme;
use crate::tresor;
use eframe::egui::{self, RichText, Ui};
use serde_json::{json, Value};

#[derive(Default)]
pub struct Zustand {
    stand: Abruf,
    sicher: Option<String>,
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    let stand = z.stand.holen(k, "/api/drucker", 10);
    if let Some(f) = sperre(&z.stand.fehler).as_ref() { theme::fehlerbox(ui, f); return; }
    let Some(d) = stand else { ui.label(theme::klein(t("Wird geladen …"))); return };
    let zustand = txt(&d, "zustand");
    let name = match zustand.as_str() {
        "printing" => "Druckt", "paused" => "Pausiert", "complete" => "Fertig", "cancelled" => "Abgebrochen",
        "error" => "Fehler", "standby" => "Bereit", sonst => sonst,
    };
    theme::karte(ui, name, |_| {}, |ui| {
        let datei = txt(&d, "datei");
        if !datei.is_empty() { ui.label(RichText::new(datei).family(theme::mono())); }
        let anteil = d["fortschritt"].as_f64().unwrap_or(0.0);
        ui.add(egui::ProgressBar::new((anteil / 100.0) as f32).text(format!("{anteil:.0} %")).fill(theme::p().accent));
        if let Some(rest) = d["rest"].as_u64() { ui.label(format!("{} {} h {} min", t("Rest etwa"), rest / 3600, rest / 60 % 60)); }
        for (titel, feld) in [("Düse", "duese"), ("Bett", "bett")] {
            let v: &Value = &d[feld];
            if v.is_object() {
                ui.label(format!("{} {:.0} / {:.0} °C", t(titel), v["ist"].as_f64().unwrap_or(0.0), v["soll"].as_f64().unwrap_or(0.0)));
            }
        }
    });
    if zustand != "printing" && zustand != "paused" { return; }
    ui.add_space(10.0);
    let (stand, sicher) = (z.stand.clone(), &mut z.sicher);
    tresor::gate(ui, k, "Drucker steuern", "Pause und Abbruch wirken sofort auf den Drucker.", |ui, k| {
        ui.horizontal(|ui| {
            let (text, aktion) = if zustand == "paused" { ("Weiter", "weiter") } else { ("Pause", "pause") };
            if theme::knopf(ui, text).clicked() { stand.senden(k, "/api/drucker", json!({ "aktion": aktion }), true); }
            if super::zweistufig(ui, sicher, "abbrechen", "Abbrechen", "Druck wirklich abbrechen") {
                stand.senden(k, "/api/drucker", json!({ "aktion": "abbrechen" }), true);
            }
        });
    });
}
