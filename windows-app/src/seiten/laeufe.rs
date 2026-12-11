// Läufe: was Codex, Antigravity und Claude gerade auf PC und VPS machen (web/seiten/laeufe.js). Aktualisiert sich alle 15 Sekunden.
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
    pause: bool,
}

fn dauer(s: f64) -> String {
    let s = s as i64;
    t(&format!("{} Std. {} Min. {} Sek.", s / 3600, s % 3600 / 60, s % 60))
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    let faellig = z.zuletzt.is_none_or(|t| t.elapsed() > Duration::from_secs(15));
    if faellig && !z.pause && !z.laedt.swap(true, Ordering::Relaxed) {
        z.zuletzt = Some(Instant::now());
        let (slot, fehler, laedt) = (z.daten.clone(), z.fehler.clone(), z.laedt.clone());
        let api = k.api.clone();
        std::thread::spawn({
            let ctx = k.ctx.clone();
            move || {
                match api.get("/api/laeufe") {
                    Ok(d) => { *sperre(&slot) = Some(d); *sperre(&fehler) = None; }
                    Err(e) => *sperre(&fehler) = Some(e.to_string()),
                }
                laedt.store(false, Ordering::Relaxed);
                ctx.request_repaint();
            }
        });
    }
    if !z.pause { ui.ctx().request_repaint_after(Duration::from_secs(5)); }

    ui.horizontal(|ui| {
        ui.label(theme::gedaempft(t("Codex, Antigravity und Claude auf PC und VPS.")));
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            if theme::knopf(ui, if z.pause { "Automatisch aktualisieren" } else { "Aktualisierung pausieren" }).clicked() { z.pause = !z.pause; }
        });
    });
    if let Some(f) = sperre(&z.fehler).as_ref() { theme::fehlerbox(ui, &format!("Läufe konnten nicht geladen werden: {f}. Angezeigte Daten sind möglicherweise veraltet.")); }
    let daten = sperre(&z.daten).clone();
    let Some(d) = daten else { ui.label(theme::klein(t("Läufe werden geladen …"))); return };
    ui.add_space(6.0);
    for q in d.get("quellen").and_then(Value::as_array).into_iter().flatten() {
        let veraltet = q.get("veraltet").and_then(Value::as_bool) == Some(true);
        theme::karte_roh(ui, &format!("{}: {}", txt(q, "quelle"), t(if veraltet { "Daten fehlen oder sind veraltet" } else { "Aktuell" })), |_| {}, |ui| {
            ui.label(theme::klein(t(&format!("Stand: {}", datum_zeit(&txt(q, "stand"))))));
            for h in q.get("hinweise").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) { ui.label(theme::klein(h)); }
        });
        ui.add_space(6.0);
    }
    let laeufe = d.get("laeufe").and_then(Value::as_array).cloned().unwrap_or_default();
    if laeufe.is_empty() { theme::leer(ui, "Keine Läufe erfasst. Neue PC-Daten kommen nach dem Neustart der PC-Brücke."); }
    for l in &laeufe {
        let fehler = l.get("fehler").filter(|f| f.is_object());
        let art = match txt(l, "art").as_str() { "prozess" => "Prozess", "auftrag" => "Auftrag", _ => "Log" };
        theme::karte_roh(ui, &format!("{}  ·  {} · {}", txt(l, "name"), txt(l, "quelle"), t(art)), |ui| {
            let veraltet = l.get("veraltet").and_then(Value::as_bool) == Some(true);
            let st = txt(l, "status");
            let text = if veraltet { t(&format!("Veraltet · zuletzt {st}")) } else { st };
            ui.label(RichText::new(text).color(if fehler.is_some() { theme::p().danger } else { theme::p().text }));
        }, |ui| {
            let pid = l.get("pid").and_then(Value::as_i64).filter(|p| *p > 0).map(|p| t(&format!(" · PID {p}"))).unwrap_or_default();
            ui.label(theme::klein(format!("{}{pid}", t(&format!("Start: {} · Laufzeit: {}", datum_zeit(&txt(l, "start")), dauer(l.get("laufzeit").and_then(Value::as_f64).unwrap_or(0.0)))))));
            for f in ["datei", "kommando", "hinweis"] {
                let t = txt(l, f);
                if !t.is_empty() { ui.label(RichText::new(t).family(if f == "hinweis" { egui::FontFamily::Proportional } else { theme::mono() }).size(12.5)); }
            }
            if let Some(f) = fehler { ui.label(RichText::new(format!("{}: {}", txt(f, "kategorie"), txt(f, "zeile"))).color(theme::p().danger)); }
            let zeilen: Vec<&str> = l.get("zeilen").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).collect();
            if !zeilen.is_empty() {
                egui::CollapsingHeader::new(t(&format!("Letzte Logzeilen ({})", zeilen.len()))).id_salt(format!("{}{}", txt(l, "quelle"), txt(l, "id"))).show(ui, |ui| {
                    ui.add(egui::Label::new(RichText::new(zeilen.join("\n")).family(theme::mono()).size(12.0)).wrap());
                });
            }
        });
        ui.add_space(6.0);
    }
    ui.label(theme::klein(t("Prozessende bestätigt keinen erfolgreichen Abschluss. Logs zeigen nur erkannte Diagnosen; übrige Inhalte bleiben lokal.")));
}
