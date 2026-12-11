// Wächter: erkannte Angriffe (web/seiten/waechter.js, Erkennung in server/waechter.js). Lädt alle 15 Sekunden neu, sperrt nichts.
use super::txt;
use crate::app::{sperre, Kontext};
use crate::format::datum_zeit;
use crate::sprache::t;
use crate::theme;
use eframe::egui::{self, RichText, Ui};
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Default)]
pub struct Zustand {
    daten: Arc<Mutex<Option<Value>>>,
    fehler: Arc<Mutex<Option<String>>>,
    laedt: Arc<AtomicBool>,
    zuletzt: Option<Instant>,
    /// zweiter Klick zum Bestätigen steht aus
    sicher: Option<String>,
    /// nach dem Zurücksetzen sofort neu laden
    neu_laden: Arc<AtomicBool>,
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    if z.neu_laden.swap(false, Ordering::Relaxed) { z.zuletzt = None; }
    let faellig = z.zuletzt.is_none_or(|t| t.elapsed() > Duration::from_secs(15));
    if faellig && !z.laedt.swap(true, Ordering::Relaxed) {
        z.zuletzt = Some(Instant::now());
        let (slot, fehler, laedt) = (z.daten.clone(), z.fehler.clone(), z.laedt.clone());
        let api = k.api.clone();
        let ctx = k.ctx.clone();
        std::thread::spawn(move || {
            match api.get("/api/waechter") {
                Ok(d) => { *sperre(&slot) = Some(d); *sperre(&fehler) = None; }
                Err(e) => *sperre(&fehler) = Some(e.to_string()),
            }
            laedt.store(false, Ordering::Relaxed);
            ctx.request_repaint();
        });
    }
    ui.ctx().request_repaint_after(Duration::from_secs(5));

    ui.label(theme::gedaempft(t("Falsche Anmeldungen, Scanner, Scraping und Portscans. Neue Funde kommen aufs Handy und als Windows-Benachrichtigung, Portscans stehen nur in der Liste.")));
    if let Some(f) = sperre(&z.fehler).as_ref() { theme::fehlerbox(ui, &format!("Nicht geladen: {f}")); }
    let daten = sperre(&z.daten).clone();
    let Some(d) = daten else { ui.label(theme::klein(t("Wird geladen …"))); return };
    ui.add_space(6.0);
    if d.get("portscan").and_then(Value::as_bool) != Some(true) {
        theme::fehlerbox(ui, "Portscan-Erkennung liefert noch keine Daten (gleich nach dem Neustart normal).");
    }
    let eintraege = d.get("eintraege").and_then(Value::as_array).cloned().unwrap_or_default();
    if eintraege.is_empty() { theme::leer(ui, "Nichts Auffälliges erfasst."); }
    if !eintraege.is_empty() {
        if ui.horizontal(|ui| super::zweistufig(ui, &mut z.sicher, "waechter", "Zurücksetzen", "Wirklich alle Funde löschen")).inner {
            let neu = z.neu_laden.clone();
            k.aufruf(|api| api.post("/api/waechter/reset", &serde_json::json!({})), move |_| neu.store(true, Ordering::Relaxed));
            k.toast(t("Wächter wird zurückgesetzt"));
        }
        ui.add_space(6.0);
    }
    for e in &eintraege {
        let art = txt(e, "art");
        let name = d.get("arten").map(|a| txt(a, &art)).filter(|n| !n.is_empty()).unwrap_or_else(|| art.clone());
        let ernst = matches!(art.as_str(), "code" | "sperre" | "portscan" | "verzeichnis" | "scanner" | "sqli" | "xss" | "traversal" | "befehl");
        theme::karte_roh(ui, &t(&format!("{name}  ·  IP {}", txt(e, "ip"))), |ui| {
            ui.label(RichText::new(format!("{}×", txt(e, "n"))).color(if ernst { theme::p().danger } else { theme::p().text }));
        }, |ui| {
            let (von, bis) = (txt(e, "zeit"), txt(e, "zuletzt"));
            let zeit_text = if von == bis { datum_zeit(&von) } else { t(&format!("{} bis {}", datum_zeit(&von), datum_zeit(&bis))) };
            ui.label(theme::klein(zeit_text));
            ui.add(egui::Label::new(RichText::new(txt(e, "detail")).family(theme::mono()).size(12.5)).wrap());
        });
        ui.add_space(6.0);
    }
}
