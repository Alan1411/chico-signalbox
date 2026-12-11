// Fristen & Abos: überfällig, bald fällig, später, erledigt, dazu die Fixkosten der Abos (wie web/seiten/fristen.js;
// die Regeln stehen in fristen_modell.rs). Dieselben Fristen kommen morgens als Briefing aufs Handy.
use super::{auswahl, zweistufig};
use crate::app::Kontext;
use crate::bewerbungen_modell::{termin_text, txt};
use crate::format::{datum, dezimal, tag_key};
use crate::fristen_modell::*;
use crate::sprache::t;
use crate::theme;
use eframe::egui::{self, Align2, Color32, RichText, Ui, Vec2};
use serde_json::{json, Value};

#[derive(Default, Clone)]
struct Editor {
    /// leer = neue Frist
    id: String,
    name: String,
    datum: String,
    art: String,
    monate: String,
    betrag: String,
    erinnerung: String,
    notiz: String,
}

#[derive(Default)]
pub struct Zustand {
    editor: Option<Editor>,
    loeschen: Option<String>,
    #[cfg_attr(not(debug_assertions), allow(dead_code))] // nur für den Testmodus der Debug-Builds (KZ_APP_FRIST=editor)
    test_init: bool,
}

fn eur(n: f64) -> String {
    format!("{} €", dezimal(n, 2))
}

fn farbe(status: &str) -> Color32 {
    let p = theme::p();
    match status {
        "ueberfaellig" => p.danger,
        "bald" => p.warn,
        "erledigt" => p.ok,
        _ => p.text3,
    }
}

/// „Do 26.11.“, mit Jahr erst, wenn es nicht das laufende ist
fn kurz_datum(iso: &str, heute: &str) -> String {
    let t = termin_text(iso);
    if iso.get(..4) == heute.get(..4) { t.get(..t.len().saturating_sub(4)).unwrap_or(&t).to_string() } else { t }
}

fn editor_aus(e: &Value) -> Editor {
    Editor {
        id: txt(e, "id"), name: txt(e, "name"), datum: txt(e, "datum"), art: txt(e, "art"),
        monate: e.get("monate").and_then(Value::as_i64).unwrap_or(0).to_string(),
        betrag: e.get("betrag").and_then(Value::as_f64).map(|b| format!("{b}").replace('.', ",")).unwrap_or_default(),
        erinnerung: e.get("erinnerung").and_then(Value::as_i64).map(|v| v.to_string()).unwrap_or_default(),
        notiz: txt(e, "notiz"),
    }
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    #[cfg(debug_assertions)]
    if !z.test_init {
        z.test_init = true;
        if std::env::var("KZ_APP_FRIST").is_ok_and(|v| v == "editor") { z.editor = Some(Editor { monate: "0".into(), ..Default::default() }); }
    }
    if let Some(f) = k.d.fehler.get("fristen") { theme::fehlerbox(ui, f); }
    let d = k.d;
    let heute = tag_key(chrono::Local::now());
    let liste = sortiert(&d.fristen, &heute);
    let kosten = fixkosten(&d.fristen);
    let kaputt = d.fehler.contains_key("fristen");
    let mut neu = false;
    let mut bearbeiten: Option<Editor> = None;

    theme::karte(ui, "Fristen & Abos", |ui| {
        if ui.add_enabled(!kaputt, egui::Button::new(RichText::new(t("Neue Frist")).family(theme::fett()).color(theme::p().on_accent)).fill(theme::p().accent)).clicked() { neu = true; }
    }, |ui| {
        if d.fristen.is_empty() {
            theme::leer(ui, "Noch keine Fristen. Trag ein, was abläuft oder fällig wird: Abos, TÜV, Versicherung, Domain, Abgaben. Sie kommen vorher morgens als Briefing aufs Handy.");
            return;
        }
        ui.horizontal_wrapped(|ui| {
            if let Some((e, s)) = liste.iter().find(|(_, s)| s.status == "bald" || s.status == "spaeter") {
                ui.label(theme::gedaempft(t("Als Nächstes:")));
                ui.label(theme::fetter(txt(e, "name")));
                ui.label(theme::gedaempft(t(&wann_text(s.tage))));
                ui.add_space(14.0);
            }
            if kosten.anzahl > 0 {
                ui.label(theme::gedaempft(t(&format!("Fixkosten {} im Monat · {} im Jahr ({} wiederkehrende mit Betrag)", eur(kosten.pro_monat), eur(kosten.pro_jahr), kosten.anzahl))));
            }
        });
        for (status, name) in [("ueberfaellig", "Überfällig"), ("bald", "Bald fällig"), ("spaeter", "Später"), ("erledigt", "Erledigt")] {
            let zeilen: Vec<&(&Value, Stand)> = liste.iter().filter(|(_, s)| s.status == status).collect();
            if zeilen.is_empty() { continue; }
            ui.add_space(12.0);
            ui.horizontal(|ui| {
                theme::abzeichen(ui, name, farbe(status));
                ui.label(theme::klein(zeilen.len().to_string()));
            });
            ui.add_space(4.0);
            egui::ScrollArea::horizontal().id_salt(format!("fr_scroll_{status}")).show(ui, |ui| {
                egui::Grid::new(format!("fr_{status}")).striped(true).spacing([16.0, 8.0]).show(ui, |ui| {
                    for (e, s) in zeilen {
                        let id = txt(e, "id");
                        let m = e.get("monate").and_then(Value::as_i64).unwrap_or(0);
                        let erledigt = s.status == "erledigt";
                        ui.vertical(|ui| {
                            ui.set_width(118.0);
                            ui.label(RichText::new(t(&kurz_datum(&s.datum, &heute))).family(theme::mono_fett()).size(13.0).color(farbe(status)));
                        });
                        ui.vertical(|ui| {
                            ui.set_width(300.0);
                            let mut t_name = RichText::new(txt(e, "name")).family(theme::fett());
                            if erledigt { t_name = t_name.strikethrough().color(theme::p().text3); }
                            ui.add(egui::Label::new(t_name).truncate());
                            let notiz = txt(e, "notiz");
                            if !notiz.is_empty() { ui.add(egui::Label::new(theme::klein(notiz.lines().next().unwrap_or(""))).truncate()); }
                        });
                        ui.vertical(|ui| {
                            ui.set_width(120.0);
                            let art = txt(e, "art");
                            if !art.is_empty() { theme::abzeichen(ui, &art, theme::p().text2); }
                        });
                        ui.vertical(|ui| {
                            ui.set_width(160.0);
                            let text = if erledigt {
                                match e.get("erledigt").and_then(Value::as_str) {
                                    Some(x) => t(&format!("erledigt am {}", datum(x))),
                                    None => t("erledigt"),
                                }
                            } else {
                                t(&wann_text(s.tage))
                            };
                            ui.label(RichText::new(text).size(12.5).color(if s.status == "ueberfaellig" { theme::p().danger } else { theme::p().text2 }));
                        });
                        ui.vertical(|ui| {
                            ui.set_width(100.0);
                            if let Some(b) = e.get("betrag").and_then(Value::as_f64) { ui.label(RichText::new(eur(b)).family(theme::mono()).size(12.5)); }
                            if m > 0 { ui.label(theme::klein(t(rhythmus_text(m)))); }
                        });
                        ui.horizontal(|ui| {
                            if m == 0 {
                                if erledigt {
                                    if theme::knopf_klein(ui, "Wieder öffnen").clicked() { k.aktion("frist.fertig", json!({ "id": id, "fertig": false })); }
                                } else if theme::knopf_klein(ui, "Erledigt").clicked() { k.aktion("frist.fertig", json!({ "id": id, "fertig": true })); }
                            }
                            if theme::knopf_klein(ui, "Bearbeiten").clicked() { bearbeiten = Some(editor_aus(e)); }
                            if zweistufig(ui, &mut z.loeschen, &id, "Löschen", "Wirklich löschen") { k.aktion("frist.loeschen", json!({ "id": id })); }
                        });
                        ui.end_row();
                    }
                });
            });
        }
        ui.add_space(10.0);
        ui.label(theme::klein(t("Wiederkehrende Fristen (Rhythmus gesetzt) rollen von selbst zum nächsten Termin weiter. Einmalige bleiben überfällig, bis du sie erledigst.")));
    });
    if neu { z.editor = Some(Editor { monate: "0".into(), ..Default::default() }); }
    if let Some(b) = bearbeiten { z.editor = Some(b); }
    editor(ui.ctx(), k, z);
}

// ---------- Formular ----------
fn editor(ctx: &egui::Context, k: &mut Kontext, z: &mut Zustand) {
    let Some(w) = z.editor.as_mut() else { return };
    let (mut speichern, mut schliessen, mut offen) = (false, false, true);
    let neu = w.id.is_empty();
    egui::Window::new(t(if neu { "Neue Frist" } else { "Frist bearbeiten" })).open(&mut offen).collapsible(false).resizable(false).anchor(Align2::CENTER_CENTER, Vec2::ZERO).default_width(480.0).show(ctx, |ui| {
        egui::Grid::new("f_form").num_columns(2).spacing([12.0, 8.0]).show(ui, |ui| {
            ui.label(theme::klein(t("Name (Pflichtfeld)")));
            ui.add(egui::TextEdit::singleline(&mut w.name).hint_text(t("z. B. Streaming-Abo, TÜV, Domain")).desired_width(f32::INFINITY));
            ui.end_row();
            ui.label(theme::klein(t(if w.monate != "0" && !w.monate.is_empty() { "Nächster Termin (Pflichtfeld)" } else { "Datum (Pflichtfeld)" })));
            ui.add(egui::TextEdit::singleline(&mut w.datum).hint_text(t("JJJJ-MM-TT")).desired_width(160.0));
            ui.end_row();
            ui.label(theme::klein(t("Rhythmus")));
            let rh: Vec<(String, &str)> = RHYTHMEN.iter().map(|(m, n)| (m.to_string(), *n)).collect();
            let opt: Vec<(&str, &str)> = rh.iter().map(|(a, b)| (a.as_str(), *b)).collect();
            auswahl(ui, "f_rhythmus", &mut w.monate, &opt);
            ui.end_row();
            ui.label(theme::klein(t("Art")));
            let mut arten: Vec<(&str, &str)> = vec![("", "–")];
            arten.extend(ARTEN.iter().map(|a| (*a, *a)));
            auswahl(ui, "f_art", &mut w.art, &arten);
            ui.end_row();
            ui.label(theme::klein(t("Betrag pro Zahlung in €")));
            ui.add(egui::TextEdit::singleline(&mut w.betrag).hint_text(t("z. B. 13,99")).desired_width(120.0));
            ui.end_row();
            ui.label(theme::klein(t("Erinnerung, Tage vorher")));
            ui.add(egui::TextEdit::singleline(&mut w.erinnerung).hint_text(ERINNERUNG_STANDARD.to_string()).desired_width(80.0));
            ui.end_row();
            ui.label(theme::klein(t("Notiz")));
            ui.add(egui::TextEdit::multiline(&mut w.notiz).desired_rows(3).desired_width(f32::INFINITY));
            ui.end_row();
        });
        ui.add_space(4.0);
        ui.label(theme::klein(t(if w.monate != "0" && !w.monate.is_empty() { "Rollt nach dem Termin von selbst zum nächsten weiter (immer vom eingetragenen Tag aus gerechnet)." } else { "Bleibt überfällig, bis du sie erledigst." })));
        ui.add_space(6.0);
        ui.horizontal(|ui| {
            if theme::primaer(ui, "Speichern").clicked() { speichern = true; }
            if theme::knopf(ui, "Abbrechen").clicked() { schliessen = true; }
        });
    });
    if speichern {
        let betrag = w.betrag.trim().replace(',', ".");
        if w.name.trim().is_empty() {
            k.toasts.fehler(t("Der Name fehlt"));
        } else if chrono::NaiveDate::parse_from_str(w.datum.trim(), "%Y-%m-%d").is_err() {
            k.toasts.fehler(t("Das Datum bitte als JJJJ-MM-TT eingeben"));
        } else if !betrag.is_empty() && betrag.parse::<f64>().is_err() {
            k.toasts.fehler(t("Der Betrag muss eine Zahl sein, z. B. 13,99"));
        } else if !w.erinnerung.trim().is_empty() && w.erinnerung.trim().parse::<i64>().is_err() {
            k.toasts.fehler(t("Die Erinnerung muss eine ganze Zahl sein (Tage vorher)"));
        } else {
            let mut daten = json!({
                "name": w.name.trim(), "datum": w.datum.trim(), "art": w.art, "monate": w.monate.parse::<i64>().unwrap_or(0),
                "betrag": betrag, "erinnerung": w.erinnerung.trim(), "notiz": w.notiz.trim(),
            });
            if neu {
                k.aktion("frist.neu", daten);
            } else {
                daten["id"] = json!(w.id);
                k.aktion("frist.update", daten);
            }
            schliessen = true;
        }
    }
    if schliessen || !offen { z.editor = None; }
}
