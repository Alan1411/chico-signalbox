// Eingang: Du schreibst rein, was die KIs tun sollen; Claude arbeitet es beim nächsten Start ab (web/seiten/eingang.js).
// Anhänge (Fotos, Dateien) gehen im Original hoch, nichts wird verkleinert oder umgerechnet (POST /api/anhang/roh).
use super::dateien::{downloads, kodieren};
use super::{auswahl, auswahl_roh, PRIO};
use crate::app::{sperre, Kontext, Ziel};
use crate::format::{datum_zeit, relativ};
use crate::sprache::t;
use crate::theme;
use eframe::egui::{self, Id, Key, RichText, Stroke, Ui};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

const ARTEN: [(&str, &str); 4] = [("aufgabe", "Aufgabe"), ("idee", "Idee"), ("bug", "Bug"), ("frage", "Frage")];

pub struct Eingabe {
    text: String,
    art: String,
    wichtig: String,
    projekt: String,
    /// schon hochgeladene Anhänge (Pfade relativ zu data/) und was gerade hochgeladen wird
    anhaenge: Arc<Mutex<Vec<String>>>,
    hochlade_status: Arc<Mutex<Option<String>>>,
}
impl Default for Eingabe {
    fn default() -> Self {
        Eingabe { text: String::new(), art: "aufgabe".into(), wichtig: "mittel".into(), projekt: String::new(), anhaenge: Default::default(), hochlade_status: Default::default() }
    }
}

/// Anzeigename eines Anhangs: datei-1a2b3c-IMG_1234.HEIC → IMG_1234.HEIC
fn anhang_name(pfad: &str) -> String {
    let n = pfad.rsplit('/').next().unwrap_or(pfad);
    if let Some(rest) = n.strip_prefix("datei-") {
        let hex = rest.get(..6).is_some_and(|h| h.bytes().all(|b| b.is_ascii_hexdigit()));
        if hex && rest.as_bytes().get(6) == Some(&b'-') { if let Some(name) = rest.get(7..).filter(|s| !s.is_empty()) { return name.to_string(); } }
    }
    n.to_string()
}
/// Adresse eines Anhangs auf dem Server (jeder Teil %-kodiert)
fn anhang_url(pfad: &str) -> String {
    format!("/{}", pfad.split('/').map(kodieren).collect::<Vec<_>>().join("/"))
}
/// Ein Dateiname, der sicher in einem Ordner landet (keine Laufwerks- oder Ordnerangaben) und nichts überschreibt
pub(super) fn freier_pfad(ordner: PathBuf, name: &str) -> PathBuf {
    let sauber: String = name.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c }).collect();
    let sauber = if sauber.trim_matches(|c| c == '.' || c == ' ').is_empty() { "anhang".to_string() } else { sauber };
    let p = ordner.join(&sauber);
    if !p.exists() { return p; }
    let (stamm, endung) = match sauber.rsplit_once('.') { Some((s, e)) if !s.is_empty() => (s.to_string(), format!(".{e}")), _ => (sauber.clone(), String::new()) };
    (2..).map(|n| ordner.join(format!("{stamm} ({n}){endung}"))).find(|p| !p.exists()).unwrap_or(p)
}

/// Dateien wählen und im Original hochladen; die Pfade landen in `anhaenge`.
fn anhaengen(k: &Kontext, anhaenge: Arc<Mutex<Vec<String>>>, status: Arc<Mutex<Option<String>>>) {
    let (api, ctx, toasts) = (k.api.clone(), k.ctx.clone(), k.toasts.clone());
    std::thread::spawn(move || {
        let dateien = rfd::FileDialog::new().set_title(t("Fotos oder Dateien anhängen (bleiben im Original)")).pick_files().unwrap_or_default();
        for d in dateien {
            let name = d.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            *sperre(&status) = Some(t(&format!("Lädt hoch: {name} …")));
            ctx.request_repaint();
            match api.hochladen(&format!("/api/anhang/roh?name={}", kodieren(&name)), &d) {
                Ok(j) => { if let Some(p) = j.get("pfad").and_then(Value::as_str) { sperre(&anhaenge).push(p.to_string()); } }
                Err(e) => toasts.fehler(format!("{name}: {e}")),
            }
        }
        *sperre(&status) = None;
        ctx.request_repaint();
    });
}

/// Einen Anhang nach Downloads speichern (er wird nie automatisch geöffnet: es kann eine beliebige Datei sein).
fn anhang_speichern(k: &Kontext, pfad: String) {
    let (toasts, ctx) = (k.toasts.clone(), k.ctx.clone());
    k.aufruf(move |a| {
        let ziel = freier_pfad(downloads(), &anhang_name(&pfad));
        a.herunterladen(&anhang_url(&pfad), &ziel).map(|n| (ziel, n))
    }, move |(ziel, _)| {
        toasts.zeige(t(&format!("Gespeichert: {}", ziel.display())));
        ctx.request_repaint();
    });
}

#[derive(Default, PartialEq, Clone, Copy)]
enum Filter {
    #[default]
    Offen,
    Fertig,
    Alle,
}
#[derive(Default)]
pub struct Zustand {
    eingabe: Eingabe,
    filter: Filter,
    loeschen: Option<String>,
}

/// Eingabefeld (auch die Übersicht benutzt es): Enter speichert, Umschalt+Enter ist eine neue Zeile.
pub fn eingabe_ui(ui: &mut Ui, k: &mut Kontext, e: &mut Eingabe, zeilen: usize, hinweis: &str) {
    // eine Zeile (Übersicht): Feld ohne Rahmen links, Auswahl und Knöpfe rechts; zu schmal: wie im Eingang untereinander
    let einzeilig = zeilen == 1 && ui.available_width() >= 760.0;
    let zeilen = if zeilen == 1 && !einzeilig { 2 } else { zeilen };
    let id = Id::unique(("eingang_feld", zeilen));
    let enter = ui.memory(|m| m.has_focus(id)) && ui.input_mut(|i| !i.modifiers.shift && i.consume_key(egui::Modifiers::NONE, Key::Enter));
    if !einzeilig {
        ui.add(egui::TextEdit::multiline(&mut e.text).id(id).desired_rows(zeilen).desired_width(f32::INFINITY).hint_text(t(hinweis)));
        ui.add_space(4.0);
    }
    let mut senden = enter;
    let angehaengt = sperre(&e.anhaenge).clone();
    let hochlade = sperre(&e.hochlade_status).clone();
    if !angehaengt.is_empty() || hochlade.is_some() {
        ui.horizontal_wrapped(|ui| {
            for (i, p) in angehaengt.iter().enumerate() {
                ui.label(theme::klein(t(&format!("Anhang: {}", anhang_name(p)))));
                if theme::knopf_klein(ui, "×").on_hover_text(t("Anhang entfernen")).clicked() { sperre(&e.anhaenge).remove(i); }
            }
            if let Some(s) = &hochlade { theme::hinweisbox(ui, s); }
        });
        ui.add_space(4.0);
    }
    if einzeilig {
        ui.allocate_ui_with_layout(egui::Vec2::new(ui.available_width(), 30.0), egui::Layout::right_to_left(egui::Align::Center), |ui| {
            if theme::primaer(ui, "In den Eingang").clicked() { senden = true; }
            if theme::knopf_klein(ui, "Datei anhängen").on_hover_text(t("Fotos oder Dateien im Original anhängen (nichts wird verkleinert)")).clicked() { anhaengen(k, e.anhaenge.clone(), e.hochlade_status.clone()); }
            let kein = t("Kein Projekt");
            let mut projekte: Vec<(&str, &str)> = vec![("", &kein)];
            let mut aktive: Vec<_> = k.d.aktive_projekte().collect();
            aktive.sort_by_key(|p| p.name.to_lowercase());
            projekte.extend(aktive.iter().map(|p| (p.id.as_str(), p.name.as_str())));
            auswahl_roh(ui, &format!("projekt{zeilen}"), &mut e.projekt, &projekte);
            let mut w = e.wichtig.clone();
            let namen: Vec<(String, String)> = PRIO.iter().map(|(v, a)| (v.to_string(), t(&format!("Wichtigkeit: {a}")))).collect();
            let namen_ref: Vec<(&str, &str)> = namen.iter().map(|(a, b)| (a.as_str(), b.as_str())).collect();
            if auswahl_roh(ui, &format!("wichtig{zeilen}"), &mut w, &namen_ref) { e.wichtig = w; }
            auswahl(ui, &format!("art{zeilen}"), &mut e.art, &ARTEN);
            let breite = ui.available_width();
            ui.add(egui::TextEdit::multiline(&mut e.text).id(id).desired_rows(1).desired_width(breite).frame(egui::Frame::NONE).min_size(egui::Vec2::new(0.0, 28.0)).vertical_align(egui::Align::Center).font(egui::FontId::new(17.0, theme::fett())).hint_text(egui::RichText::new(t(hinweis)).font(egui::FontId::new(17.0, theme::fett()))));
        });
    } else {
        ui.horizontal_wrapped(|ui| {
            auswahl(ui, &format!("art{zeilen}"), &mut e.art, &ARTEN);
            let mut w = e.wichtig.clone();
            let namen: Vec<(String, String)> = PRIO.iter().map(|(v, a)| (v.to_string(), t(&format!("Wichtigkeit: {a}")))).collect();
            let namen_ref: Vec<(&str, &str)> = namen.iter().map(|(a, b)| (a.as_str(), b.as_str())).collect();
            if auswahl_roh(ui, &format!("wichtig{zeilen}"), &mut w, &namen_ref) { e.wichtig = w; }
            let kein = t("Kein Projekt");
            let mut projekte: Vec<(&str, &str)> = vec![("", &kein)];
            let mut aktive: Vec<_> = k.d.aktive_projekte().collect();
            aktive.sort_by_key(|p| p.name.to_lowercase());
            projekte.extend(aktive.iter().map(|p| (p.id.as_str(), p.name.as_str())));
            auswahl_roh(ui, &format!("projekt{zeilen}"), &mut e.projekt, &projekte);
            if theme::knopf_klein(ui, "Datei anhängen").on_hover_text(t("Fotos oder Dateien im Original anhängen (nichts wird verkleinert)")).clicked() { anhaengen(k, e.anhaenge.clone(), e.hochlade_status.clone()); }
            if ui.max_rect().right() - ui.cursor().left() < 150.0 { ui.end_row(); } // zu schmal: „In den Eingang“ in die nächste Zeile statt über „Datei anhängen“
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if theme::primaer(ui, "In den Eingang").clicked() { senden = true; }
            });
        });
    }
    let angehaengt = sperre(&e.anhaenge).clone(); // kann sich seit oben geändert haben (Entfernen)
    if senden && (!e.text.trim().is_empty() || !angehaengt.is_empty()) && sperre(&e.hochlade_status).is_none() {
        let daten = json!({ "text": e.text.trim(), "art": e.art, "wichtigkeit": e.wichtig, "projekt": if e.projekt.is_empty() { None } else { Some(e.projekt.clone()) }, "anhaenge": angehaengt });
        let toasts = k.toasts.clone();
        k.aktion_dann("eingang.neu", daten, move |_| toasts.zeige(t("Im Eingang gespeichert – Claude arbeitet ihn beim nächsten Start ab")));
        e.text.clear();
        sperre(&e.anhaenge).clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn anhang_namen_und_adressen() {
        assert_eq!(anhang_name("anhaenge/datei-1a2b3c-IMG_1234.HEIC"), "IMG_1234.HEIC");
        assert_eq!(anhang_name("anhaenge/datei-1a2b3c-Urlaub Ä.mov"), "Urlaub Ä.mov");
        assert_eq!(anhang_name("anhaenge/bild-1a2b3c.png"), "bild-1a2b3c.png"); // alte Bilder ohne Namen
        assert_eq!(anhang_name("anhaenge/datei-zzzzzz-x.txt"), "datei-zzzzzz-x.txt");
        assert_eq!(anhang_name("anhaenge/datei-1a2b3c-"), "datei-1a2b3c-");
        assert_eq!(anhang_url("anhaenge/datei-1a2b3c-Urlaub Ä.mov"), "/anhaenge/datei-1a2b3c-Urlaub%20%C3%84.mov");
    }

    #[test]
    fn dateinamen_bleiben_im_ordner_und_ueberschreiben_nichts() {
        let ordner = std::env::temp_dir().join(format!("kz-anhang-test-{}", std::process::id()));
        std::fs::create_dir_all(&ordner).unwrap();
        // Laufwerks- und Ordnerangaben werden entschärft
        assert_eq!(freier_pfad(ordner.clone(), "C:evil.txt"), ordner.join("C_evil.txt"));
        assert_eq!(freier_pfad(ordner.clone(), "..\\..\\x.txt"), ordner.join(".._.._x.txt"));
        assert_eq!(freier_pfad(ordner.clone(), "..."), ordner.join("anhang"));
        // vorhandene Dateien bleiben
        std::fs::write(ordner.join("foto.jpg"), b"1").unwrap();
        assert_eq!(freier_pfad(ordner.clone(), "foto.jpg"), ordner.join("foto (2).jpg"));
        std::fs::write(ordner.join("foto (2).jpg"), b"2").unwrap();
        assert_eq!(freier_pfad(ordner.clone(), "foto.jpg"), ordner.join("foto (3).jpg"));
        std::fs::remove_dir_all(&ordner).unwrap();
    }
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    if let Some(f) = k.d.fehler.get("eingang") { theme::fehlerbox(ui, f); }
    theme::karte(ui, "Neuer Punkt", |_| {}, |ui| eingabe_ui(ui, k, &mut z.eingabe, 4, "Was soll Claude machen? Enter speichert, Umschalt+Enter ist eine neue Zeile."));
    ui.add_space(12.0);

    let offen = |s: &str| s == "neu" || s == "gelesen";
    let fertig = |s: &str| s == "erledigt" || s == "verschoben";
    let n_offen = k.d.eingang.iter().filter(|e| offen(&e.status)).count();
    let n_fertig = k.d.eingang.iter().filter(|e| fertig(&e.status)).count();
    let n_alle = k.d.eingang.len();

    let mut neuer_filter = z.filter; // Kopf und Inhalt der Karte teilen sich z nicht: der Kopf ändert nur diese Kopie
    theme::karte(ui, "Eingang", |ui| {
        for (f, name, n) in [(Filter::Alle, "Alle", n_alle), (Filter::Fertig, "Erledigt", n_fertig), (Filter::Offen, "Offen", n_offen)] {
            if theme::wahl(ui, neuer_filter == f, &format!("{name} ({n})")).clicked() { neuer_filter = f; }
        }
    }, |ui| {
        let liste: Vec<_> = k.d.eingang.iter().rev().filter(|e| match z.filter { Filter::Alle => true, Filter::Offen => offen(&e.status), Filter::Fertig => fertig(&e.status) }).collect();
        if liste.is_empty() {
            theme::leer(ui, if z.filter == Filter::Offen { "Nichts offen. Schreib oben rein, was Claude machen soll." } else { "Hier ist noch nichts." });
        }
        for e in liste {
            theme::linie(ui);
            ui.add_space(6.0);
            ui.horizontal_top(|ui| {
                ui.vertical(|ui| {
                    ui.set_width((ui.available_width() - 170.0).max(200.0));
                    ui.horizontal_wrapped(|ui| {
                        let (name, farbe) = match e.status.as_str() {
                            "gelesen" => ("Von Claude gelesen", theme::ki_farbe("claude")),
                            "erledigt" => ("Erledigt", theme::p().ok),
                            "verschoben" => ("In Projekt verschoben", theme::status_farbe("fertig")),
                            _ => ("Neu", theme::p().accent),
                        };
                        theme::abzeichen(ui, name, farbe);
                        theme::abzeichen(ui, ARTEN.iter().find(|(v, _)| *v == e.art).map(|(_, a)| *a).unwrap_or(&e.art), theme::p().text3);
                        if e.wichtigkeit != "mittel" && !e.wichtigkeit.is_empty() { theme::abzeichen(ui, theme::prio_name(&e.wichtigkeit), theme::prio_farbe(&e.wichtigkeit)); }
                        if let Some(p) = e.projekt.as_ref().and_then(|id| k.d.projekt(id)) {
                            if ui.link(&p.name).clicked() { k.gehe(Ziel::Projekt(p.id.clone())); }
                        }
                        ui.label(theme::klein(relativ(&e.erstellt))).on_hover_text(datum_zeit(&e.erstellt));
                        if e.wer != "ich" && !e.wer.is_empty() { ui.label(theme::klein(t(&format!("von {}", theme::ki_name(&e.wer))))); }
                    });
                    ui.label(&e.text);
                    if !e.anhaenge.is_empty() {
                        ui.horizontal_wrapped(|ui| {
                            for p in &e.anhaenge {
                                if theme::knopf_klein(ui, &format!("Anhang: {}", anhang_name(p))).on_hover_text(t("Nach Downloads speichern")).clicked() { anhang_speichern(k, p.clone()); }
                            }
                        });
                    }
                    if let Some(erg) = e.ergebnis.as_ref().filter(|s| !s.is_empty()) {
                        egui::Frame::new().fill(theme::p().ok.gamma_multiply(0.12)).corner_radius(theme::r_karte()).inner_margin(egui::Margin::symmetric(10, 6)).show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.label(RichText::new(format!("{} {erg}", t("Ergebnis:"))).size(13.0));
                            if let Some(p) = e.ergebnis_projekt.as_ref().and_then(|id| k.d.projekt(id)) {
                                if ui.link(format!("→ {}", p.name)).clicked() { k.gehe(Ziel::Projekt(p.id.clone())); }
                            }
                        });
                    }
                });
                ui.vertical(|ui| {
                    if offen(&e.status) {
                        if theme::knopf_klein(ui, "Erledigt").on_hover_text(t("Selbst als erledigt markieren")).clicked() { k.aktion("eingang.update", json!({ "id": e.id, "status": "erledigt" })); }
                    } else if theme::knopf_klein(ui, "Wieder öffnen").clicked() {
                        k.aktion("eingang.update", json!({ "id": e.id, "status": "neu" }));
                    }
                    if z.loeschen.as_deref() == Some(&e.id) {
                        ui.horizontal(|ui| {
                            if ui.add(egui::Button::new(RichText::new(t("Wirklich löschen")).size(12.0).color(theme::p().danger)).stroke(Stroke::new(1.0, theme::p().danger))).clicked() {
                                k.aktion("eingang.loeschen", json!({ "id": e.id }));
                                z.loeschen = None;
                            }
                            if theme::knopf_klein(ui, "Nein").clicked() { z.loeschen = None; }
                        });
                    } else if theme::knopf_klein(ui, "Löschen").clicked() {
                        z.loeschen = Some(e.id.clone());
                    }
                });
            });
            ui.add_space(6.0);
        }
    });
    z.filter = neuer_filter;
}
