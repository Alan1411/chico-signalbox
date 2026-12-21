// Server: Ampel, Websites-Wächter, Kalender-Abo und MCP-Zugang (web/seiten/server.js, server/extras.js, server/mcp.js).
use super::txt;
use crate::app::{sperre, Kontext};
use crate::sprache::t;
use crate::theme;
use crate::tresor;
use chrono::{DateTime, Local, TimeZone};
use eframe::egui::{self, RichText, Ui};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Eine Server-Antwort, die sich die Seite merkt und alle paar Sekunden neu holt.
#[derive(Default, Clone)]
pub struct Abruf {
    pub daten: Arc<Mutex<Option<Value>>>,
    pub fehler: Arc<Mutex<Option<String>>>,
    laedt: Arc<AtomicBool>,
    zuletzt: Arc<Mutex<Option<Instant>>>,
}

impl Abruf {
    pub fn holen(&self, k: &Kontext, pfad: &'static str, sekunden: u64) -> Option<Value> {
        let faellig = sperre(&self.zuletzt).is_none_or(|t| t.elapsed() > Duration::from_secs(sekunden));
        if faellig && !self.laedt.swap(true, Ordering::Relaxed) {
            *sperre(&self.zuletzt) = Some(Instant::now());
            let (a, api, ctx) = (self.clone(), k.api.clone(), k.ctx.clone());
            std::thread::spawn(move || {
                match api.get(pfad) {
                    Ok(d) => { *sperre(&a.daten) = Some(d); *sperre(&a.fehler) = None; }
                    Err(e) => { *sperre(&a.daten) = None; *sperre(&a.fehler) = Some(e.to_string()); }
                }
                a.laedt.store(false, Ordering::Relaxed);
                ctx.request_repaint();
            });
        }
        k.ctx.request_repaint_after(Duration::from_secs(sekunden));
        sperre(&self.daten).clone()
    }
    /// Etwas ändern und die Antwort als neuen Stand übernehmen (`neu` = danach sofort neu holen).
    pub fn senden(&self, k: &Kontext, pfad: &'static str, body: Value, neu: bool) {
        let a = self.clone();
        k.aufruf(move |api| api.post(pfad, &body), move |d| {
            if neu { *sperre(&a.zuletzt) = None; } else { *sperre(&a.daten) = Some(d); }
        });
    }
}

#[derive(Default)]
pub struct Zustand {
    status: Abruf,
    websites: Abruf,
    kalender: Abruf,
    mcp: Abruf,
    neue_adresse: String,
    sicher: Option<String>,
}

fn zahl(v: &Value, feld: &str) -> f64 { v.get(feld).and_then(Value::as_f64).unwrap_or(0.0) }
fn tag_aus_ms(ms: f64) -> String {
    Local.timestamp_millis_opt(ms as i64).single().map(|d| d.format("%d.%m.%Y").to_string()).unwrap_or_default()
}

fn ampel(ui: &mut Ui, name: &str, wert: &str, gut: bool) {
    ui.label(t(name));
    ui.label(wert);
    ui.label(RichText::new(if gut { "OK".into() } else { t("Prüfen") }).color(if gut { theme::p().text } else { theme::p().danger }));
    ui.end_row();
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    let status = z.status.holen(k, "/api/server-status", 30);
    let websites = z.websites.holen(k, "/api/websites", 30);
    if let Some(f) = sperre(&z.status.fehler).as_ref() { theme::fehlerbox(ui, &format!("Nicht geladen: {f}")); }

    theme::karte(ui, "Ampel", |_| {}, |ui| {
        let Some(s) = &status else { ui.label(theme::klein(t("Wird geladen …"))); return };
        let gb = |n: f64| format!("{:.1} GB", n / 1e9);
        let frei = |k: &str| {
            let v = &s[k];
            (format!("{} {} {} {}", gb(zahl(v, "frei")), t("von"), gb(zahl(v, "gesamt")), t("frei")), zahl(v, "frei") > zahl(v, "gesamt") * 0.1)
        };
        let jetzt = Local::now().timestamp_millis() as f64;
        egui::Grid::new("ampel").num_columns(3).striped(true).spacing([24.0, 6.0]).show(ui, |ui| {
            let (w, g) = frei("platte"); ampel(ui, "Speicherplatz", &w, g);
            let (w, g) = frei("ram"); ampel(ui, "Arbeitsspeicher", &w, g);
            let laufzeit = zahl(s, "laufzeit") as u64;
            ampel(ui, "Laufzeit", &format!("{} {} {} {}", laufzeit / 86400, t("Tage"), laufzeit / 3600 % 24, t("Std")), true);
            let bruecke = s["bruecke"].as_bool() == Some(true);
            ampel(ui, "PC-Brücke", &t(if bruecke { "verbunden" } else { "nicht verbunden (PC aus?)" }), bruecke);
            let server = zahl(s, "sicherung");
            ampel(ui, "Server-Sicherung", &if server > 0.0 { tag_aus_ms(server) } else { t("noch nie") }, server > 0.0 && jetzt - server < 7.0 * 864e5);
            let tag = txt(&s["drive"], "tag");
            let alt = chrono::NaiveDate::parse_from_str(&tag, "%Y-%m-%d").ok().map(|d| (Local::now().date_naive() - d).num_days());
            let text = if s["drive"].is_null() { t("PC nicht erreichbar") } else if tag.is_empty() { t("noch nie") } else { crate::format::datum(&tag) };
            ampel(ui, "Drive-Sicherung vom PC", &text, alt.is_some_and(|n| n < 3));
        });
    });
    ui.add_space(10.0);

    theme::karte(ui, "Websites", |ui| {
        if theme::knopf_klein(ui, "Jetzt prüfen").clicked() { z.websites.senden(k, "/api/websites", json!({ "pruefen": true }), false); }
    }, |ui| {
        let Some(w) = &websites else { ui.label(theme::klein(t("Wird geladen …"))); return };
        for url in w["urls"].as_array().into_iter().flatten().filter_map(Value::as_str) {
            let stand = &w["stand"][url];
            let text = if stand.is_null() { t("noch nicht geprüft") }
                else if stand["ok"].as_bool() == Some(true) { format!("{} ({})", t("erreichbar"), txt(stand, "status")) }
                else { let grund = txt(stand, "grund"); format!("{}: {}", t("Fehler"), if grund.is_empty() { txt(stand, "status") } else { grund }) };
            let ablauf = DateTime::parse_from_rfc3339(&txt(stand, "ablauf")).ok().map(|d| format!(" · {} {}", t("Zertifikat bis"), d.format("%d.%m.%Y"))).unwrap_or_default();
            ui.horizontal(|ui| {
                ui.label(RichText::new(url.trim_start_matches("https://")).family(theme::mono()).size(12.5));
                ui.label(theme::gedaempft(format!("{text}{ablauf}")));
                if super::zweistufig(ui, &mut z.sicher, url, "Entfernen", "Wirklich entfernen") {
                    z.websites.senden(k, "/api/websites", json!({ "weg": url }), false);
                }
            });
        }
        ui.horizontal(|ui| {
            ui.add(egui::TextEdit::singleline(&mut z.neue_adresse).hint_text("https://…").desired_width(320.0));
            if theme::knopf(ui, "Hinzufügen").clicked() && !z.neue_adresse.trim().is_empty() {
                let neu = std::mem::take(&mut z.neue_adresse);
                z.websites.senden(k, "/api/websites", json!({ "neu": neu.trim() }), false);
            }
        });
    });
    ui.add_space(10.0);

    let (kalender, mcp, sicher) = (z.kalender.clone(), z.mcp.clone(), &mut z.sicher);
    tresor::gate(ui, k, "Kalender und MCP", "Der Kalender-Link zeigt Termine ohne Anmeldung, der MCP-Zugang verbindet Claude.", |ui, k| {
        theme::karte(ui, "Kalender-Abo fürs iPhone", |_| {}, |ui| {
            let Some(d) = kalender.holen(k, "/api/kalender", 60) else { ui.label(theme::klein(t("Wird geladen …"))); return };
            let token = txt(&d, "token");
            if token.is_empty() {
                ui.label(theme::gedaempft(t("Ausgeschaltet.")));
                if theme::knopf(ui, "Link erzeugen").clicked() { kalender.senden(k, "/api/kalender", json!({ "an": true }), false); }
                return;
            }
            ui.label(theme::gedaempft(t("Wer den Link hat, sieht Gespräche, Fristen und Aufgaben mit Datum.")));
            ui.horizontal(|ui| {
                if theme::primaer(ui, "Link kopieren").clicked() {
                    ui.ctx().copy_text(format!("{}/kalender/{token}.ics", crate::speicher::server_lesen().trim_end_matches('/')));
                    k.toast(t("Link kopiert"));
                }
                if theme::knopf(ui, "Neuen Link erzeugen").clicked() { kalender.senden(k, "/api/kalender", json!({ "an": true }), false); }
                if theme::knopf(ui, "Ausschalten").clicked() { kalender.senden(k, "/api/kalender", json!({ "an": false }), false); }
            });
        });
        ui.add_space(10.0);
        theme::karte(ui, "Claude-Zugang (MCP)", |_| {}, |ui| {
            let Some(d) = mcp.holen(k, "/api/mcp", 15) else { ui.label(theme::klein(t("Wird geladen …"))); return };
            if d["an"].as_bool() != Some(true) { ui.label(theme::gedaempft(t("Ausgeschaltet."))); return; }
            let bis = zahl(&d, "bis");
            ui.label(if bis > 0.0 { format!("{} {}.", t("Verbunden, weitere Anmeldungen werden abgelehnt. Ohne Nutzung verfällt die Verbindung am"), tag_aus_ms(bis)) }
                else { t("Noch nicht verbunden: die nächste Anmeldung wird angenommen.") });
            if super::zweistufig(ui, sicher, "mcp", "MCP zurücksetzen", "Verbindung wirklich trennen") {
                mcp.senden(k, "/api/mcp/zuruecksetzen", json!({}), false);
            }
        });
    });
}
