// Zwischenablage (alles, was du kopiert hast) und Ablage (Snippets, Links, Prompts, Befehle) – web/seiten/zwischenablage.js.
// Noch nicht dabei: Bilder aus der Zwischenablage anzeigen (sie stehen in der Liste als „Bild“).
use super::{auswahl, auswahl_roh, zweistufig};
use crate::app::Kontext;
use crate::format::{datum_zeit, relativ, zahl};
use crate::modell::AblageEintrag;
use crate::sprache::t;
use crate::theme;
use eframe::egui::{self, Align2, RichText, Ui, Vec2};
use serde_json::json;

#[derive(Default, PartialEq, Clone, Copy)]
enum Reiter {
    #[default]
    Zwischenablage,
    Ablage,
}

const ARTEN: [(&str, &str); 4] = [("snippet", "Snippet"), ("link", "Link"), ("prompt", "Prompt"), ("befehl", "Befehl")];

#[derive(Default)]
pub struct Zustand {
    reiter: Reiter,
    suche: String,
    art: String,
    loeschen: Option<String>,
    leeren: Option<String>,
    // Ablage
    ordner: Option<String>,
    a_suche: String,
    neuer_ordner: String,
    offen: std::collections::HashSet<String>,
    editor: Option<Editor>,
}

#[derive(Default)]
struct Editor {
    id: String,
    titel: String,
    art: String,
    ordner: String,
    tags: String,
    sprache: String,
    inhalt: String,
    zw_id: String,
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    ui.horizontal(|ui| {
        if theme::wahl(ui, z.reiter == Reiter::Zwischenablage, "Zwischenablage").clicked() { z.reiter = Reiter::Zwischenablage; }
        if theme::wahl(ui, z.reiter == Reiter::Ablage, "Ablage").clicked() { z.reiter = Reiter::Ablage; }
    });
    ui.add_space(8.0);
    match z.reiter {
        Reiter::Zwischenablage => zwischenablage(ui, k, z),
        Reiter::Ablage => ablage(ui, k, z),
    }
    editor_fenster(ui.ctx(), k, z);
}

fn zwischenablage(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    if let Some(f) = k.d.fehler.get("zwischenablage") { theme::fehlerbox(ui, f); }
    let ein = k.d.einstellungen.get("zwischenablage").cloned().unwrap_or_default();
    let aktiv = ein.get("aktiv").and_then(|a| a.as_bool()).unwrap_or(true);
    let max = ein.get("max").and_then(|m| m.as_f64()).unwrap_or(1000.0);
    if !aktiv { theme::hinweisbox(ui, "Der Zwischenablage-Wächter ist pausiert. Neue Kopien werden nicht gespeichert."); ui.add_space(6.0); }
    let alle = &k.d.zwischenablage;
    ui.horizontal_wrapped(|ui| {
        ui.add(egui::TextEdit::singleline(&mut z.suche).hint_text(t("Zwischenablage durchsuchen …")).desired_width(280.0));
        for (v, n) in [("", "Alle"), ("text", "Text"), ("link", "Links"), ("bild", "Bilder"), ("gepinnt", "Gepinnt")] {
            if theme::wahl(ui, z.art == v, n).clicked() { z.art = v.to_string(); }
        }
        ui.label(theme::klein(t(&format!("{} Einträge (max. {}, gepinnte bleiben)", zahl(alle.len() as f64), zahl(max)))));
        if theme::knopf_klein(ui, if aktiv { "Pausieren" } else { "Fortsetzen" }).clicked() {
            k.aktion("einstellungen.update", json!({ "patch": { "zwischenablage": { "aktiv": !aktiv } } }));
        }
        if super::zweistufig(ui, &mut z.leeren, "alle", "Leeren", "Alle außer gepinnten löschen") { k.aktion("zwischenablage.loeschen", json!({ "alle": true })); }
    });
    ui.add_space(6.0);
    let w = z.suche.to_lowercase();
    let mut liste: Vec<_> = alle.iter().filter(|e| (z.art.is_empty() || if z.art == "gepinnt" { e.gepinnt } else { e.art == z.art }) && (w.is_empty() || format!("{} {}", e.inhalt, e.app.clone().unwrap_or_default()).to_lowercase().contains(&w))).collect();
    liste.sort_by(|a, b| b.gepinnt.cmp(&a.gepinnt).then(b.zuletzt.cmp(&a.zuletzt)));
    theme::karte(ui, "Verlauf", |_| {}, |ui| {
        if liste.is_empty() { theme::leer(ui, if alle.is_empty() { "Noch nichts kopiert. Der Wächter läuft mit der PC-Brücke und speichert alles, was du kopierst (außer Passwörtern)." } else { "Nichts gefunden." }); }
        for e in liste.iter().take(300) {
            theme::linie(ui);
            ui.add_space(4.0);
            ui.horizontal_top(|ui| {
                ui.vertical(|ui| {
                    ui.set_width((ui.available_width() - 420.0).max(200.0));
                    if e.art == "bild" {
                        ui.label(theme::gedaempft(t("[Bild] – in der Web-Version sichtbar")));
                    } else {
                        let vorschau: String = e.inhalt.chars().take(600).collect();
                        ui.add(egui::Label::new(RichText::new(vorschau).family(theme::mono()).size(12.5)).wrap());
                    }
                    ui.horizontal(|ui| {
                        if e.gepinnt { theme::abzeichen(ui, "gepinnt", theme::p().accent); }
                        ui.label(theme::klein(relativ(&e.zuletzt))).on_hover_text(datum_zeit(&e.zuletzt));
                        if let Some(a) = &e.app { ui.label(theme::klein(t(&format!("aus {}", a.trim_end_matches(".exe"))))); }
                        if e.anzahl > 1 { ui.label(theme::klein(t(&format!("{}× kopiert", e.anzahl)))); }
                    });
                });
                if e.art != "bild" && theme::knopf_klein(ui, "Kopieren").clicked() { ui.ctx().copy_text(e.inhalt.clone()); }
                if theme::knopf_klein(ui, if e.gepinnt { "Lösen" } else { "Anpinnen" }).clicked() { k.aktion("zwischenablage.update", json!({ "id": e.id, "gepinnt": !e.gepinnt })); }
                if e.art != "bild" && theme::knopf_klein(ui, "In die Ablage").clicked() {
                    z.editor = Some(Editor { art: if e.art == "link" { "link".into() } else { "snippet".into() }, inhalt: e.inhalt.clone(), zw_id: e.id.clone(), ordner: z.ordner.clone().unwrap_or_default(), ..Default::default() });
                    z.reiter = Reiter::Ablage;
                }
                if zweistufig(ui, &mut z.loeschen, &e.id, "Löschen", "Wirklich löschen") { k.aktion("zwischenablage.loeschen", json!({ "id": e.id })); }
            });
            ui.add_space(4.0);
        }
    });
}

fn ablage(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    if let Some(f) = k.d.fehler.get("ablage") { theme::fehlerbox(ui, f); }
    let a = &k.d.ablage;
    let w = z.a_suche.to_lowercase();
    let mut liste: Vec<&AblageEintrag> = a.eintraege.iter().filter(|e| z.ordner.as_ref().is_none_or(|o| e.ordner.as_ref() == Some(o)) && (w.is_empty() || format!("{} {} {}", e.titel, e.inhalt, e.tags.join(" ")).to_lowercase().contains(&w))).collect();
    liste.sort_by(|x, y| y.aktualisiert.cmp(&x.aktualisiert));

    ui.horizontal_top(|ui| {
        ui.vertical(|ui| {
            ui.set_width(200.0);
            theme::karte(ui, "Ordner", |_| {}, |ui| {
                if theme::wahl(ui, z.ordner.is_none(), &format!("Alles ({})", a.eintraege.len())).clicked() { z.ordner = None; }
                for o in &a.ordner {
                    let n = a.eintraege.iter().filter(|e| e.ordner.as_ref() == Some(o)).count();
                    if theme::wahl_roh(ui, z.ordner.as_ref() == Some(o), &format!("{o} ({n})")).clicked() { z.ordner = Some(o.clone()); }
                }
                ui.add_space(6.0);
                ui.add(egui::TextEdit::singleline(&mut z.neuer_ordner).hint_text(t("Neuer Ordner")).desired_width(f32::INFINITY));
                if theme::knopf_klein(ui, "Anlegen").clicked() && !z.neuer_ordner.trim().is_empty() {
                    k.aktion("ablage.ordner", json!({ "neu": z.neuer_ordner.trim() }));
                    z.neuer_ordner.clear();
                }
                if let Some(o) = z.ordner.clone() {
                    let mut offen = z.loeschen.clone();
                    if zweistufig(ui, &mut offen, &format!("ordner:{o}"), "Ordner löschen", "Ordner löschen (Einträge bleiben)") {
                        k.aktion("ablage.ordner", json!({ "loeschen": o }));
                        z.ordner = None;
                    }
                    z.loeschen = offen;
                }
            });
        });
        ui.vertical(|ui| {
            ui.horizontal(|ui| {
                ui.add(egui::TextEdit::singleline(&mut z.a_suche).hint_text(t("Ablage durchsuchen …")).desired_width(300.0));
                if theme::primaer(ui, "+ Neu").clicked() { z.editor = Some(Editor { art: "snippet".into(), ordner: z.ordner.clone().unwrap_or_default(), ..Default::default() }); }
            });
            ui.add_space(6.0);
            if liste.is_empty() { theme::leer(ui, if a.eintraege.is_empty() { "Die Ablage ist leer. Lege Snippets, Links, Prompts und Befehle an, die du oft brauchst." } else { "Nichts gefunden." }); }
            for e in liste {
                let auf = z.offen.contains(&e.id);
                theme::karte_roh(ui, &e.titel, |ui| {
                    if zweistufig(ui, &mut z.loeschen, &e.id, "Löschen", "Wirklich löschen") { k.aktion("ablage.loeschen", json!({ "id": e.id })); }
                    if theme::knopf_klein(ui, "Bearbeiten").clicked() {
                        z.editor = Some(Editor { id: e.id.clone(), titel: e.titel.clone(), art: e.art.clone(), ordner: e.ordner.clone().unwrap_or_default(), tags: e.tags.join(", "), sprache: e.sprache.clone().unwrap_or_default(), inhalt: e.inhalt.clone(), zw_id: String::new() });
                    }
                    if theme::knopf_klein(ui, "Kopieren").clicked() { ui.ctx().copy_text(e.inhalt.clone()); }
                }, |ui| {
                    ui.horizontal(|ui| {
                        theme::abzeichen(ui, ARTEN.iter().find(|(v, _)| *v == e.art).map(|(_, n)| *n).unwrap_or(&e.art), theme::p().text3);
                        if let Some(o) = &e.ordner { ui.label(theme::klein(o)); }
                        for t in &e.tags { ui.label(theme::klein(format!("#{t}"))); }
                    });
                    let zeilen: Vec<&str> = e.inhalt.lines().collect();
                    let text = if auf || zeilen.len() <= 7 { e.inhalt.clone() } else { zeilen[..7].join("\n") };
                    if e.art == "link" && (e.inhalt.starts_with("http://") || e.inhalt.starts_with("https://")) {
                        if ui.link(e.inhalt.trim()).clicked() { super::im_browser(e.inhalt.trim()); }
                    } else {
                        ui.add(egui::Label::new(RichText::new(text).family(theme::mono()).size(12.5)).wrap());
                    }
                    if zeilen.len() > 7 && theme::knopf_klein(ui, if auf { "Weniger" } else { "Alles zeigen" }).clicked() {
                        if auf { z.offen.remove(&e.id); } else { z.offen.insert(e.id.clone()); }
                    }
                });
                ui.add_space(8.0);
            }
        });
    });
}

fn editor_fenster(ctx: &egui::Context, k: &mut Kontext, z: &mut Zustand) {
    let ordner: Vec<String> = k.d.ablage.ordner.clone();
    let Some(e) = z.editor.as_mut() else { return };
    let (mut speichern, mut schliessen, mut offen) = (false, false, true);
    egui::Window::new(t(if e.id.is_empty() { "Neu in der Ablage" } else { "Ablage-Eintrag bearbeiten" })).open(&mut offen).collapsible(false).resizable(true).anchor(Align2::CENTER_CENTER, Vec2::ZERO).default_width(560.0).show(ctx, |ui| {
        ui.label(theme::klein(t("Titel (leer = erste Zeile)")));
        ui.add(egui::TextEdit::singleline(&mut e.titel).desired_width(f32::INFINITY));
        ui.horizontal(|ui| {
            ui.vertical(|ui| { ui.label(theme::klein(t("Art"))); auswahl(ui, "abl_art", &mut e.art, &ARTEN); });
            ui.vertical(|ui| {
                ui.label(theme::klein(t("Ordner")));
                let ohne = t("ohne Ordner");
                let mut optionen: Vec<(&str, &str)> = vec![("", &ohne)];
                optionen.extend(ordner.iter().map(|o| (o.as_str(), o.as_str())));
                auswahl_roh(ui, "abl_ordner", &mut e.ordner, &optionen);
            });
        });
        ui.label(theme::klein(t("Tags (mit Komma)")));
        ui.add(egui::TextEdit::singleline(&mut e.tags).desired_width(f32::INFINITY));
        ui.label(theme::klein(t("Sprache (für Hervorhebung)")));
        ui.add(egui::TextEdit::singleline(&mut e.sprache).hint_text(t("z. B. bash, powershell, js")).desired_width(f32::INFINITY));
        ui.label(theme::klein(t("Inhalt")));
        ui.add(egui::TextEdit::multiline(&mut e.inhalt).desired_rows(12).font(egui::TextStyle::Monospace).desired_width(f32::INFINITY));
        ui.add_space(6.0);
        ui.horizontal(|ui| {
            if theme::primaer(ui, "Speichern").clicked() { speichern = true; }
            if theme::knopf(ui, "Abbrechen").clicked() { schliessen = true; }
        });
    });
    if speichern {
        if e.inhalt.trim().is_empty() {
            k.toasts.fehler(t("Inhalt fehlt"));
        } else {
            let daten = json!({ "titel": e.titel, "inhalt": e.inhalt, "art": e.art, "ordner": if e.ordner.is_empty() { None } else { Some(e.ordner.clone()) }, "tags": e.tags, "sprache": if e.sprache.is_empty() { None } else { Some(e.sprache.clone()) } });
            if e.id.is_empty() {
                k.aktion("ablage.neu", daten);
                if !e.zw_id.is_empty() { k.aktion("zwischenablage.loeschen", json!({ "id": e.zw_id })); }
                k.toast(t("In der Ablage gespeichert"));
            } else {
                let mut d = daten;
                d["id"] = json!(e.id);
                k.aktion("ablage.update", d);
            }
            schliessen = true;
        }
    }
    if schliessen || !offen { z.editor = None; }
}
