// Anmeldedaten: gespeicherte Passwörter, erst nach dem Entsperren sichtbar (web/seiten/anmeldedaten.js).
// Für KIs gesperrt: der Server gibt sie nur Browser- und App-Sitzungen. Ein Passwort wird erst auf Klick geholt und nach 15 s wieder verborgen.
use super::{txt, zweistufig};
use crate::app::{sperre, Kontext};
use crate::api::Api;
use crate::sprache::t;
use crate::theme;
use crate::tresor;
use eframe::egui::{self, Align2, RichText, Ui, Vec2};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const SICHTBAR: Duration = Duration::from_secs(15);

#[derive(Default)]
pub struct Zustand {
    liste: Arc<Mutex<Option<Vec<Value>>>>,
    angefordert: bool,
    suche: String,
    editor: Option<Editor>,
    klar: HashMap<String, (String, Instant)>,
    eingetroffen: Arc<Mutex<Vec<(String, String)>>>,
}

struct Editor {
    id: String,
    hat_passwort: bool,
    dienst: String,
    url: String,
    benutzer: String,
    passwort: String,
    notiz: String,
    zeigen: bool,
    loeschen: Option<String>,
}

fn laden(api: &Api, slot: &Mutex<Option<Vec<Value>>>) -> Result<(), crate::api::Fehler> {
    let j = api.get("/api/anmeldedaten")?;
    *sperre(slot) = Some(j.get("eintraege").and_then(Value::as_array).cloned().unwrap_or_default());
    Ok(())
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    tresor::gate(ui, k, "Anmeldedaten", "Hier liegen deine gespeicherten Passwörter.", |ui, k| inhalt(ui, k, z));
}

fn inhalt(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    if !z.angefordert {
        z.angefordert = true;
        let slot = z.liste.clone();
        k.aufruf(move |a| laden(a, &slot), |_| {});
    }
    for (id, pw) in sperre(&z.eingetroffen).drain(..) { z.klar.insert(id, (pw, Instant::now())); }
    z.klar.retain(|_, (_, t)| t.elapsed() < SICHTBAR);
    if !z.klar.is_empty() { ui.ctx().request_repaint_after(Duration::from_secs(1)); }

    let Some(liste) = sperre(&z.liste).clone() else { ui.label(theme::klein(t("Lade …"))); return };
    let q = z.suche.to_lowercase();
    let mut sichtbar: Vec<&Value> = liste.iter().filter(|e| ["dienst", "url", "benutzer", "notiz"].iter().any(|f| txt(e, f).to_lowercase().contains(&q))).collect();
    sichtbar.sort_by_key(|e| txt(e, "dienst").to_lowercase());

    let mut neu = false;
    theme::karte(ui, &format!("Anmeldedaten ({}/{})", sichtbar.len(), liste.len()), |ui| { if theme::primaer(ui, "+ Neuer Eintrag").clicked() { neu = true; } }, |ui| {
        ui.label(theme::klein(t("Passwörter liegen verschlüsselt auf dem Server und sind nur hier und in der Web-Version sichtbar. Claude, Codex und Antigravity kommen nicht heran.")));
        ui.add(egui::TextEdit::singleline(&mut z.suche).hint_text(t("Suche …")).desired_width(300.0));
        ui.add_space(6.0);
        if sichtbar.is_empty() { theme::leer(ui, if liste.is_empty() { "Noch keine Anmeldedaten. Lege den ersten Eintrag an." } else { "Nichts gefunden." }); }
        for e in &sichtbar {
            let id = txt(e, "id");
            theme::linie(ui);
            ui.add_space(4.0);
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    ui.label(theme::fetter(txt(e, "dienst")).size(15.0));
                    let url = txt(e, "url");
                    if url.starts_with("http://") || url.starts_with("https://") { if ui.link(&url).clicked() { super::im_browser(&url); } } else if !url.is_empty() { ui.label(theme::klein(&url)); }
                    ui.horizontal(|ui| {
                        ui.label(theme::klein(t("Benutzer")));
                        let b = txt(e, "benutzer");
                        ui.label(RichText::new(if b.is_empty() { "–" } else { &b }).family(theme::mono()));
                        if !b.is_empty() && theme::knopf_klein(ui, "Kopieren").clicked() { ui.ctx().copy_text(b); }
                    });
                    if e.get("hatPasswort").and_then(Value::as_bool) == Some(true) {
                        ui.horizontal(|ui| {
                            ui.label(theme::klein(t("Passwort")));
                            let klar = z.klar.get(&id).map(|(p, _)| p.clone());
                            ui.label(RichText::new(klar.clone().unwrap_or_else(|| "••••••••".into())).family(theme::mono()));
                            if theme::knopf_klein(ui, if klar.is_some() { "Verbergen" } else { "Anzeigen" }).clicked() {
                                if klar.is_some() { z.klar.remove(&id); } else { passwort_holen(k, &id, z.eingetroffen.clone(), false); }
                            }
                            if theme::knopf_klein(ui, "Kopieren").clicked() { passwort_holen(k, &id, z.eingetroffen.clone(), true); }
                        });
                    }
                    let notiz = txt(e, "notiz");
                    if !notiz.is_empty() { ui.label(theme::klein(notiz)); }
                });
                ui.with_layout(egui::Layout::right_to_left(egui::Align::TOP), |ui| {
                    if theme::knopf_klein(ui, "Bearbeiten").clicked() {
                        z.editor = Some(Editor { id: id.clone(), hat_passwort: e.get("hatPasswort").and_then(Value::as_bool) == Some(true), dienst: txt(e, "dienst"), url: txt(e, "url"),
                            benutzer: txt(e, "benutzer"), passwort: String::new(), notiz: txt(e, "notiz"), zeigen: false, loeschen: None });
                    }
                });
            });
            ui.add_space(4.0);
        }
    });
    if neu { z.editor = Some(Editor { id: String::new(), hat_passwort: false, dienst: String::new(), url: String::new(), benutzer: String::new(), passwort: String::new(), notiz: String::new(), zeigen: false, loeschen: None }); }
    editor_fenster(ui.ctx(), k, z);
}

/// Das Passwort einzeln vom Server holen (der Server liefert es nie in der Liste). `kopieren`: gleich in die Zwischenablage, ohne es zu zeigen.
fn passwort_holen(k: &Kontext, id: &str, ziel: Arc<Mutex<Vec<(String, String)>>>, kopieren: bool) {
    let (id, ctx) = (id.to_string(), k.ctx.clone());
    let id2 = id.clone();
    k.aufruf(move |a| a.post("/api/anmeldedaten/passwort", &json!({ "id": id2 })), move |j| {
        let pw = txt(&j, "passwort");
        if kopieren { ctx.copy_text(pw); } else { sperre(&ziel).push((id, pw)); }
        ctx.request_repaint();
    });
}

fn editor_fenster(ctx: &egui::Context, k: &mut Kontext, z: &mut Zustand) {
    let Some(e) = z.editor.as_mut() else { return };
    let mut schliessen = false;
    let mut speichern = false;
    let mut loeschen = false;
    let mut offen = true;
    egui::Window::new(t(if e.id.is_empty() { "Neue Anmeldedaten" } else { "Anmeldedaten bearbeiten" })).open(&mut offen).collapsible(false).resizable(false).anchor(Align2::CENTER_CENTER, Vec2::ZERO).default_width(460.0).show(ctx, |ui| {
        ui.label(theme::klein(t("Dienst (Pflichtfeld)")));
        ui.add(egui::TextEdit::singleline(&mut e.dienst).desired_width(f32::INFINITY));
        ui.label(theme::klein(t("Link")));
        ui.add(egui::TextEdit::singleline(&mut e.url).hint_text("https://…").desired_width(f32::INFINITY));
        ui.label(theme::klein(t("Benutzername oder E-Mail")));
        ui.add(egui::TextEdit::singleline(&mut e.benutzer).desired_width(f32::INFINITY));
        ui.label(theme::klein(t(if e.hat_passwort { "Passwort (leer lassen = unverändert)" } else { "Passwort" })));
        ui.horizontal(|ui| {
            ui.add(egui::TextEdit::singleline(&mut e.passwort).password(!e.zeigen).desired_width(300.0));
            if theme::knopf_klein(ui, if e.zeigen { "Verbergen" } else { "Anzeigen" }).clicked() { e.zeigen = !e.zeigen; }
        });
        ui.label(theme::klein(t("Notiz")));
        ui.add(egui::TextEdit::multiline(&mut e.notiz).desired_rows(4).desired_width(f32::INFINITY));
        ui.add_space(6.0);
        ui.horizontal(|ui| {
            if theme::primaer(ui, "Speichern").clicked() { speichern = true; }
            if theme::knopf(ui, "Abbrechen").clicked() { schliessen = true; }
            if !e.id.is_empty() {
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let id = e.id.clone();
                    if zweistufig(ui, &mut e.loeschen, &id, "Löschen", "Wirklich löschen (nicht rückgängig)") { loeschen = true; }
                });
            }
        });
    });
    let (api, slot) = (k.api.clone(), z.liste.clone());
    if speichern && e.dienst.trim().is_empty() { k.toasts.fehler(t("Der Dienst fehlt")); speichern = false; }
    if speichern {
        let body = json!({ "id": e.id, "dienst": e.dienst, "url": e.url, "benutzer": e.benutzer, "passwort": e.passwort, "notiz": e.notiz });
        let (api, slot) = (api.clone(), slot.clone());
        k.aufruf(move |a| { a.post("/api/anmeldedaten/speichern", &body)?; laden(&api, &slot) }, |_| {});
        schliessen = true;
    }
    if loeschen {
        let body = json!({ "id": e.id });
        k.aufruf(move |a| { a.post("/api/anmeldedaten/loeschen", &body)?; laden(&api, &slot) }, |_| {});
        schliessen = true;
    }
    if schliessen || !offen { z.editor = None; }
}
