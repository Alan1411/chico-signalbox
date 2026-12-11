// Chats: Hello-Claude-Gespräche (wie web/seiten/chats.js). Claude Code läuft unsichtbar am PC (server/chats.js),
// hier stehen Frage und Antwort. Oben ein neuer Chat, links die Liste, rechts der Verlauf mit Weiterschreiben.
use super::{txt, zweistufig};
use crate::app::{lade_datei, Kontext};
use crate::format::{datum_zeit, relativ};
use crate::sprache::t;
use crate::theme;
use eframe::egui::{self, Color32, Id, Key, RichText, ScrollArea, Ui};
use serde_json::{json, Value};

#[derive(Default)]
pub struct Zustand {
    neu: String,
    weiter: String,
    offen: Option<String>,
    loeschen: Option<String>,
}

fn status(s: &str) -> (&'static str, Color32) {
    let p = theme::p();
    match s {
        "läuft" => ("Claude denkt nach …", p.warn),
        "fehler" => ("Fehler", p.danger),
        _ => ("Fertig", p.ok),
    }
}

/// Mehrzeiliges Feld: Enter schickt ab, Umschalt+Enter ist eine neue Zeile. true = abschicken.
fn feld(ui: &mut Ui, id: &str, text: &mut String, hinweis: &str, aktiv: bool, knopf: &str) -> bool {
    let id = Id::new(id);
    let enter = aktiv && ui.memory(|m| m.has_focus(id)) && ui.input_mut(|i| !i.modifiers.shift && i.consume_key(egui::Modifiers::NONE, Key::Enter));
    ui.add_enabled(aktiv, egui::TextEdit::multiline(text).id(id).desired_rows(2).desired_width(f32::INFINITY).hint_text(t(hinweis)));
    ui.add_space(4.0);
    let mut los = enter;
    ui.horizontal(|ui| {
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            if ui.add_enabled(aktiv && !text.trim().is_empty(), egui::Button::new(RichText::new(t(knopf)).family(theme::fett()).color(theme::p().on_accent)).fill(theme::p().accent)).clicked() { los = true; }
        });
    });
    los && !text.trim().is_empty()
}

/// POST an /api/chat/…, danach chats.json neu laden
fn schicken(k: &Kontext, pfad: &'static str, body: Value) {
    let (api, geteilt, ctx) = (k.api.clone(), k.geteilt.clone(), k.ctx.clone());
    k.aufruf(move |a| a.post(pfad, &body), move |_| {
        lade_datei(&api, &geteilt, "chats");
        ctx.request_repaint();
    });
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    if let Some(f) = k.d.fehler.get("chats") { theme::fehlerbox(ui, f); }
    theme::karte(ui, "Neuer Chat", |_| {}, |ui| {
        if feld(ui, "chat_neu", &mut z.neu, "Was soll Claude am PC machen? Enter schickt ab.", true, "Neuer Chat") {
            schicken(k, "/api/chat/neu", json!({ "text": z.neu.trim() }));
            z.neu.clear();
            z.offen = None; // der neue Chat steht oben und wird gleich angezeigt
        }
    });
    ui.add_space(12.0);

    let alle = &k.d.chats;
    if alle.is_empty() {
        theme::karte(ui, "Chats", |_| {}, |ui| theme::leer(ui, "Noch keine Chats. Sag am iPhone „Hello Claude“ oder schreib oben rein. Claude läuft dann unsichtbar an deinem PC und die Antwort erscheint hier."));
        return;
    }
    let chat = z.offen.as_ref().and_then(|id| alle.iter().find(|c| txt(c, "id") == *id)).unwrap_or(&alle[0]).clone();
    let id = txt(&chat, "id");
    let st = txt(&chat, "status");

    ui.horizontal_top(|ui| {
        let breite = (ui.available_width() * 0.3).clamp(220.0, 320.0);
        ui.vertical(|ui| {
            ui.set_width(breite);
            theme::karte(ui, "Chats", |ui| { ui.label(theme::klein(alle.len().to_string())); }, |ui| {
                for c in alle {
                    let cid = txt(c, "id");
                    let (_, f) = status(&txt(c, "status"));
                    ui.horizontal(|ui| {
                        ui.label(RichText::new("●").color(f).size(10.0));
                        let titel = RichText::new(txt(c, "titel")).color(if cid == id { theme::p().accent } else { theme::p().text });
                        if ui.add(egui::Label::new(titel).truncate().sense(egui::Sense::click())).on_hover_text(relativ(&txt(c, "aktualisiert"))).clicked() {
                            z.offen = Some(cid.clone());
                            z.weiter.clear();
                        }
                    });
                    theme::linie(ui);
                }
            });
        });
        ui.vertical(|ui| {
            let (name, f) = status(&st);
            let mut weg = false;
            theme::karte_roh(ui, &txt(&chat, "titel"), |ui| {
                weg = zweistufig(ui, &mut z.loeschen, &id, "Löschen", "Wirklich löschen");
                theme::abzeichen(ui, name, f);
            }, |ui| {
                ScrollArea::vertical().max_height(ui.available_height() - 110.0).stick_to_bottom(true).show(ui, |ui| {
                    for n in chat.get("nachrichten").and_then(Value::as_array).into_iter().flatten() {
                        let ich = txt(n, "wer") == "ich";
                        ui.label(theme::klein(format!("{} · {}", t(if ich { "Du" } else { "Claude" }), datum_zeit(&txt(n, "zeit")))));
                        let farbe = if n.get("fehler").and_then(Value::as_bool) == Some(true) { theme::p().danger } else { theme::p().text };
                        ui.add(egui::Label::new(RichText::new(txt(n, "text")).color(farbe)).selectable(true).wrap());
                        ui.add_space(6.0);
                        theme::linie(ui);
                        ui.add_space(6.0);
                    }
                    if st == "läuft" { ui.label(theme::klein(t("Claude denkt nach …"))); }
                });
                ui.add_space(8.0);
                let laeuft = st == "läuft";
                if feld(ui, "chat_weiter", &mut z.weiter, if laeuft { "Claude antwortet noch …" } else { "Weiterschreiben …" }, !laeuft, "Senden") {
                    schicken(k, "/api/chat/weiter", json!({ "id": id, "text": z.weiter.trim() }));
                    z.weiter.clear();
                }
            });
            if weg {
                k.aktion("chat.loeschen", json!({ "id": id }));
                z.offen = None;
            }
        });
    });
}
