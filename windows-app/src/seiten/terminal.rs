// Terminal: eine Shell auf dem Server, rechts die Befehlsliste (web/seiten/terminal.js). Nur nach dem Entsperren.
// Ein Klick auf einen Befehl fügt ihn nur ein; ausgeführt wird erst mit Enter. „Ändert etwas“ markiert Befehle, die etwas verändern.
use super::{txt, zweistufig};
use crate::app::{sperre, Kontext};
use crate::sprache::t;
use crate::terminal::{anzeigen, Verbindung, Zust};
use crate::theme;
use crate::tresor;
use eframe::egui::{self, Align2, RichText, Ui, Vec2};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};

#[derive(Default)]
pub struct Zustand {
    status: Arc<Mutex<Option<Value>>>,
    status_angefordert: bool,
    verbindung: Option<Verbindung>,
    befehle: Arc<Mutex<Option<Value>>>,
    befehle_angefordert: bool,
    suche: String,
    editor: Option<Editor>,
    #[cfg(debug_assertions)]
    test_eingabe_gesendet: bool,
}

struct Editor {
    id: String,
    titel: String,
    gruppe: String,
    befehl: String,
    notiz: String,
    loeschen: Option<String>,
}

const TASTEN: [(&str, &str); 8] = [("Esc", "\x1b"), ("Tab", "\t"), ("Strg+C", "\x03"), ("↑", "\x1b[A"), ("↓", "\x1b[B"), ("←", "\x1b[D"), ("→", "\x1b[C"), ("Enter", "\r")];

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    tresor::gate(ui, k, "Terminal", "Das Terminal gibt dir eine Shell auf dem Server.", |ui, k| inhalt(ui, k, z));
}

fn befehle_laden(k: &Kontext, slot: Arc<Mutex<Option<Value>>>) {
    k.aufruf(|a| a.get("/api/terminal/befehle"), move |j| *sperre(&slot) = Some(j));
}

fn inhalt(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    if !z.status_angefordert {
        z.status_angefordert = true;
        let slot = z.status.clone();
        k.aufruf(|a| a.get("/api/terminal/status"), move |j| *sperre(&slot) = Some(j));
    }
    let Some(status) = sperre(&z.status).clone() else { ui.label(theme::klein(t("Lade …"))); return };
    if status.get("verfuegbar").and_then(Value::as_bool) != Some(true) {
        theme::karte(ui, "Terminal", |_| {}, |ui| { ui.label(theme::gedaempft(txt(&status, "grund"))); });
        return;
    }
    if !z.befehle_angefordert { z.befehle_angefordert = true; befehle_laden(k, z.befehle.clone()); }
    let leerlauf = status.get("leerlaufMin").and_then(Value::as_u64).unwrap_or(15);
    if z.verbindung.is_none() { z.verbindung = Some(Verbindung::starten(&k.api, &k.ctx, k.tresor.clone())); }

    let breite = ui.available_width();
    let rechts = 340.0_f32.min(breite * 0.34);
    ui.horizontal_top(|ui| {
        ui.vertical(|ui| {
            ui.set_width(breite - rechts - 12.0);
            let v = z.verbindung.as_mut().expect("Verbindung ist gesetzt");
            let (zust, meldung) = { let g = sperre(&v.zustand); (g.0, g.1.clone()) };
            ui.horizontal(|ui| {
                let (text, f) = match zust { Zust::Offen => ("Verbunden", theme::p().ok), Zust::Verbindet => ("Verbindet …", theme::p().warn), Zust::Getrennt => ("Getrennt", theme::p().danger) };
                theme::abzeichen(ui, text, f);
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if theme::knopf(ui, "Sperren").clicked() { tresor::jetzt_sperren(k); }
                    if zust == Zust::Getrennt && theme::knopf(ui, "Neu verbinden").clicked() { z.verbindung = None; }
                });
            });
            if !meldung.is_empty() { ui.label(theme::gedaempft(&meldung)); }
            #[cfg(debug_assertions)]
            if zust == Zust::Offen && !z.test_eingabe_gesendet {
                // nur zum Testen: KZ_APP_TERMINAL_EINGABE wird einmal getippt (r steht fuer Enter, e fuer Escape, jeweils mit vorangestelltem Backslash)
                z.test_eingabe_gesendet = true;
                if let (Some(v), Ok(e)) = (z.verbindung.as_ref(), std::env::var("KZ_APP_TERMINAL_EINGABE")) { v.senden(&e.replace("\\r", "\r").replace("\\e", "\x1b")); }
            }
            if let Some(v) = z.verbindung.as_mut() { anzeigen(ui, v, 70.0); }
            ui.horizontal_wrapped(|ui| {
                for (n, t) in TASTEN {
                    if theme::knopf_klein(ui, n).clicked() { if let Some(v) = z.verbindung.as_mut() { v.senden(t); v.fokus_holen = true; } }
                }
            });
            ui.label(theme::klein(t(&format!("Sperrt sich nach {leerlauf} Minuten ohne Eingabe. Markieren kopiert automatisch, Strg+V fügt ein."))));
        });
        ui.vertical(|ui| {
            ui.set_width(rechts);
            befehle(ui, z);
        });
    });
    editor_fenster(ui.ctx(), k, z);
}

fn befehle(ui: &mut Ui, z: &mut Zustand) {
    let mut neu: Option<Editor> = None; // der Kopf legt nur das hier an, die Liste darunter ändert z.editor selbst
    theme::karte(ui, "Befehle", |ui| {
        if theme::knopf_klein(ui, "+ Eigener Befehl").clicked() { neu = Some(Editor { id: String::new(), titel: String::new(), gruppe: "Eigene".into(), befehl: String::new(), notiz: String::new(), loeschen: None }); }
    }, |ui| {
        ui.label(theme::klein(t("Klick fügt den Befehl ins Terminal ein. Ausgeführt wird erst, wenn du Enter drückst.")));
        ui.add(egui::TextEdit::singleline(&mut z.suche).hint_text(t("Befehle suchen …")).desired_width(f32::INFINITY));
        let Some(daten) = sperre(&z.befehle).clone() else { ui.label(theme::klein(t("Lade …"))); return };
        // Gruppen: erst die Standardliste des Servers, dann die eigenen Befehle (jeweils (Titel, Befehl, Notiz, achtung, eigen, id))
        let mut gruppen: Vec<(String, Vec<(String, String, String, bool, bool, String)>)> = Vec::new();
        for g in daten.get("standard").and_then(Value::as_array).into_iter().flatten() {
            let eintraege = g.get("befehle").and_then(Value::as_array).into_iter().flatten().filter_map(|b| {
                let b = b.as_array()?;
                let s = |i: usize| b.get(i).and_then(Value::as_str).unwrap_or("").to_string();
                Some((s(0), s(1), s(2), b.get(3).map(|a| a.as_bool().unwrap_or(!a.is_null())).unwrap_or(false), false, String::new()))
            }).collect();
            gruppen.push((txt(g, "gruppe"), eintraege));
        }
        for e in daten.get("eintraege").and_then(Value::as_array).into_iter().flatten() {
            let name = txt(e, "gruppe");
            let i = match gruppen.iter().position(|g| g.0 == name) { Some(i) => i, None => { gruppen.push((name, vec![])); gruppen.len() - 1 } };
            gruppen[i].1.push((txt(e, "titel"), txt(e, "befehl"), txt(e, "notiz"), false, true, txt(e, "id")));
        }
        let q = z.suche.to_lowercase();
        egui::ScrollArea::vertical().max_height(ui.available_height().max(300.0)).show(ui, |ui| {
            for (gi, (name, eintraege)) in gruppen.iter().enumerate() {
                let sichtbar: Vec<_> = eintraege.iter().filter(|e| q.is_empty() || format!("{} {} {} {}", e.0, e.1, e.2, name).to_lowercase().contains(&q)).collect();
                if sichtbar.is_empty() { continue; }
                egui::CollapsingHeader::new(format!("{name} ({})", sichtbar.len())).id_salt(("befehlsgruppe", gi)).default_open(gi == 0 || !q.is_empty()).show(ui, |ui| {
                    for (titel, befehl, notiz, achtung, eigen, id) in sichtbar {
                        ui.horizontal(|ui| {
                            let text = RichText::new(format!("{}{}", if *achtung { t("[Ändert etwas] ") } else { String::new() }, titel)).size(13.0).color(if *achtung { theme::p().warn } else { theme::p().text });
                            if ui.add(egui::Button::new(text).frame(false)).on_hover_text(t(if *achtung { "Verändert etwas. Wird nur eingefügt, erst Enter führt aus." } else { "In das Terminal einfügen" })).clicked() {
                                if let Some(v) = z.verbindung.as_mut() { v.senden(befehl); v.fokus_holen = true; }
                            }
                            if *eigen && theme::knopf_klein(ui, "Bearbeiten").clicked() {
                                z.editor = Some(Editor { id: id.clone(), titel: titel.clone(), gruppe: name.clone(), befehl: befehl.clone(), notiz: notiz.clone(), loeschen: None });
                            }
                        });
                        ui.label(RichText::new(befehl).family(theme::mono()).size(11.5).color(theme::p().text2));
                        if !notiz.is_empty() { ui.label(theme::klein(notiz)); }
                        ui.add_space(4.0);
                    }
                });
            }
        });
    });
    if neu.is_some() { z.editor = neu; }
}

fn editor_fenster(ctx: &egui::Context, k: &mut Kontext, z: &mut Zustand) {
    let Some(e) = z.editor.as_mut() else { return };
    let (mut speichern, mut loeschen, mut schliessen, mut offen) = (false, false, false, true);
    egui::Window::new(t(if e.id.is_empty() { "Eigener Befehl" } else { "Befehl bearbeiten" })).open(&mut offen).collapsible(false).resizable(false).anchor(Align2::CENTER_CENTER, Vec2::ZERO).default_width(480.0).show(ctx, |ui| {
        ui.label(theme::klein(t("Titel (Pflichtfeld)")));
        ui.add(egui::TextEdit::singleline(&mut e.titel).char_limit(80).desired_width(f32::INFINITY));
        ui.label(theme::klein(t("Befehl (eine Zeile, Pflichtfeld)")));
        ui.add(egui::TextEdit::singleline(&mut e.befehl).char_limit(1000).font(egui::TextStyle::Monospace).desired_width(f32::INFINITY));
        ui.label(theme::klein(t("Gruppe")));
        ui.add(egui::TextEdit::singleline(&mut e.gruppe).char_limit(40).desired_width(f32::INFINITY));
        ui.label(theme::klein(t("Notiz")));
        ui.add(egui::TextEdit::singleline(&mut e.notiz).char_limit(300).desired_width(f32::INFINITY));
        ui.label(theme::klein(t("Mehrere Befehle mit && oder ; verbinden. Der Befehl wird beim Klick nur eingefügt, nie sofort ausgeführt.")));
        ui.add_space(6.0);
        ui.horizontal(|ui| {
            if theme::primaer(ui, "Speichern").clicked() { speichern = true; }
            if theme::knopf(ui, "Abbrechen").clicked() { schliessen = true; }
            if !e.id.is_empty() {
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let id = e.id.clone();
                    if zweistufig(ui, &mut e.loeschen, &id, "Löschen", "Wirklich löschen") { loeschen = true; }
                });
            }
        });
    });
    let (slot, api) = (z.befehle.clone(), k.api.clone());
    if speichern && (e.titel.trim().is_empty() || e.befehl.trim().is_empty() || e.befehl.contains(['\n', '\r'])) { k.toasts.fehler(t("Titel und Befehl brauchen eine Zeile ohne Zeilenumbruch.")); speichern = false; }
    if speichern {
        let body = json!({ "titel": e.titel, "gruppe": e.gruppe, "befehl": e.befehl, "notiz": e.notiz, "id": e.id });
        k.aufruf(move |a| { a.post("/api/terminal/befehle/speichern", &body)?; api.get("/api/terminal/befehle") }, move |j| *sperre(&slot) = Some(j));
        schliessen = true;
    } else if loeschen {
        let body = json!({ "id": e.id });
        k.aufruf(move |a| { a.post("/api/terminal/befehle/loeschen", &body)?; api.get("/api/terminal/befehle") }, move |j| *sperre(&slot) = Some(j));
        schliessen = true;
    }
    if schliessen || !offen { z.editor = None; }
}
