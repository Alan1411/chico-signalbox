// Projekte: Kartenübersicht mit Filtern, Detailseite mit Aufgaben, Notizen, Verlauf und Tokens, Dialog „Neues Projekt“
// (web/seiten/projekte.js). Noch nicht dabei: Tabellen- und Kanban-Ansicht, Git-Reiter.
use super::{auswahl, auswahl_roh, PRIO, STATUS};
use crate::app::{Kontext, Ziel};
use crate::format::{datum, datum_zeit, kurz, prozent, relativ, tag_key, zahl};
use crate::sprache::t;
use crate::theme;
use crate::tokens::{self, Zeile};
use chrono::Local;
use eframe::egui::{self, Align2, RichText, Sense, Ui, Vec2};
use serde_json::json;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

#[derive(Default, PartialEq, Clone, Copy)]
enum Sortierung {
    #[default]
    Aktivitaet,
    Name,
    Fortschritt,
    Prioritaet,
}
#[derive(Default, PartialEq, Clone, Copy)]
enum Ansicht {
    #[default]
    Karten,
    Tabelle,
    Kanban,
}
#[derive(Default, PartialEq, Clone, Copy)]
enum Reiter {
    #[default]
    Aufgaben,
    Dateien,
    Notizen,
    Verlauf,
    Tokens,
}

/// Reiter „Dateien“: der Drive-Ordner des Projekts, Unterordner zum Durchklicken
#[derive(Default)]
struct DateienListe {
    unter: String,
    /// (Projekt, Pfad), für den die Liste geladen wurde
    geladen_fuer: Option<(String, String)>,
    liste: Arc<Mutex<Option<Result<Vec<serde_json::Value>, String>>>>,
}

#[derive(Default)]
pub struct Zustand {
    #[cfg(debug_assertions)]
    test_init: bool,
    test_reiter: bool,
    ansicht: Ansicht,
    q: String,
    status: String,
    prio: String,
    tag: String,
    sort: Sortierung,
    archiv: bool,
    reiter: Reiter,
    /// Eingabepuffer der Felder auf der Detailseite, Schlüssel "<projekt>:<feld>". Solange einer da ist, überschreibt ihn kein Live-Update.
    puffer: HashMap<String, String>,
    neue_aufgabe: String,
    aufgabe_wer: String,
    aufgabe_faellig: String,
    zeige_fertige: Option<bool>,
    loeschen: Option<String>,
    notizen: Option<String>,
    dateien: DateienListe,
}

// ---------- Liste ----------
pub fn liste(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    #[cfg(debug_assertions)]
    if !z.test_init {
        // nur zum Testen: KZ_APP_ANSICHT=tabelle|kanban
        z.test_init = true;
        match std::env::var("KZ_APP_ANSICHT").as_deref() { Ok("tabelle") => z.ansicht = Ansicht::Tabelle, Ok("kanban") => z.ansicht = Ansicht::Kanban, _ => {} }
    }
    k.tokens_anfordern();
    if let Some(f) = k.d.fehler.get("projekte") { theme::fehlerbox(ui, f); }
    let akt = k.d.aktivitaeten();
    let alle = &k.d.projekte;
    let mut tags: Vec<&str> = alle.iter().flat_map(|p| p.tags.iter().map(String::as_str)).collect();
    tags.sort();
    tags.dedup();

    ui.horizontal_wrapped(|ui| {
        for (a, n) in [(Ansicht::Karten, "Karten"), (Ansicht::Tabelle, "Tabelle"), (Ansicht::Kanban, "Kanban")] {
            if theme::wahl(ui, z.ansicht == a, n).clicked() { z.ansicht = a; }
        }
        ui.add(egui::TextEdit::singleline(&mut z.q).hint_text(t("Projekte filtern …")).desired_width(220.0));
        let mut s: Vec<(&str, &str)> = vec![("", "Alle Status")];
        s.extend(STATUS);
        auswahl(ui, "f_status", &mut z.status, &s);
        let mut p: Vec<(&str, &str)> = vec![("", "Alle Prioritäten")];
        p.extend(PRIO);
        auswahl(ui, "f_prio", &mut z.prio, &p);
        let alle_tags = t("Alle Tags");
        let mut tag_opt: Vec<(&str, &str)> = vec![("", &alle_tags)];
        tag_opt.extend(tags.iter().map(|x| (*x, *x)));
        auswahl_roh(ui, "f_tag", &mut z.tag, &tag_opt);
        let namen = [(Sortierung::Aktivitaet, "Letzte Aktivität"), (Sortierung::Name, "Name"), (Sortierung::Fortschritt, "Fortschritt"), (Sortierung::Prioritaet, "Priorität")];
        egui::ComboBox::from_id_salt("f_sort").selected_text(namen.iter().find(|(s, _)| *s == z.sort).map(|(_, n)| t(n)).unwrap_or_default()).show_ui(ui, |ui| {
            for (s, n) in namen { ui.selectable_value(&mut z.sort, s, t(n)); }
        });
        ui.checkbox(&mut z.archiv, t("Archivierte"));
    });
    ui.add_space(8.0);

    let q = z.q.to_lowercase();
    let mut liste: Vec<_> = alle.iter().filter(|p| {
        (z.archiv || !p.archiviert)
            && (z.status.is_empty() || p.status == z.status)
            && (z.prio.is_empty() || p.prioritaet == z.prio)
            && (z.tag.is_empty() || p.tags.contains(&z.tag))
            && (q.is_empty() || format!("{} {} {} {}", p.name, p.beschreibung, p.naechster, p.tags.join(" ")).to_lowercase().contains(&q))
    }).collect();
    let rang = |p: &str| match p { "hoch" => 0, "mittel" => 1, _ => 2 };
    match z.sort {
        Sortierung::Aktivitaet => liste.sort_by(|a, b| akt.get(&b.id).cmp(&akt.get(&a.id))),
        Sortierung::Name => liste.sort_by_key(|p| p.name.to_lowercase()),
        Sortierung::Fortschritt => liste.sort_by(|a, b| b.fortschritt.total_cmp(&a.fortschritt)),
        Sortierung::Prioritaet => liste.sort_by_key(|p| rang(&p.prioritaet)),
    }
    ui.label(theme::klein(t(&format!("{} von {}", liste.len(), alle.len()))));
    ui.add_space(4.0);
    if alle.is_empty() { theme::leer(ui, "Noch keine Projekte. Lege eins mit Strg+N an."); return; }
    if liste.is_empty() { theme::leer(ui, "Kein Projekt passt zu den Filtern."); return; }

    let tok = k.d.tokens.as_ref().filter(|t| t.get("fehler").is_none()).map(tokens::zeilen);
    let mut je_projekt: HashMap<&str, f64> = HashMap::new();
    if let Some(t) = &tok { for r in t { *je_projekt.entry(r.projekt.as_str()).or_default() += r.summe(); } }

    if z.ansicht == Ansicht::Tabelle {
        theme::karte(ui, "Projekte", |_| {}, |ui| {
            egui::ScrollArea::horizontal().show(ui, |ui| {
                egui::Grid::new("projekttabelle").striped(true).spacing([16.0, 6.0]).show(ui, |ui| {
                    for h in ["Name", "Status", "Fortschritt", "Nächster Schritt", "Priorität", "Tags", "Letzte Aktivität", "Offen", "Tokens"] { ui.label(theme::klein(t(h))); }
                    ui.end_row();
                    for p in &liste {
                        if ui.link(RichText::new(&p.name).family(theme::fett())).clicked() { k.gehe(Ziel::Projekt(p.id.clone())); }
                        theme::abzeichen(ui, theme::status_name(&p.status), theme::status_farbe(&p.status));
                        ui.label(RichText::new(prozent(p.fortschritt)).family(theme::mono()));
                        ui.scope(|ui| { ui.set_max_width(280.0); ui.label(if p.naechster.is_empty() { "–" } else { &p.naechster }); }); // bricht um statt abzuschneiden
                        theme::abzeichen(ui, theme::prio_name(&p.prioritaet), theme::prio_farbe(&p.prioritaet));
                        ui.label(theme::klein(p.tags.join(", ")));
                        ui.label(theme::klein(datum(akt.get(&p.id).map(String::as_str).unwrap_or(""))));
                        ui.label(RichText::new(p.aufgaben.iter().filter(|a| !a.fertig).count().to_string()).family(theme::mono()));
                        ui.label(RichText::new(if tok.is_some() { zahl(je_projekt.get(p.id.as_str()).copied().unwrap_or(0.0)) } else { "–".into() }).family(theme::mono()));
                        ui.end_row();
                    }
                });
            });
        });
        return;
    }
    if z.ansicht == Ansicht::Kanban {
        // Status ändern: im Auswahlfeld der Karte (Ziehen gibt es in der Web-Version)
        ui.columns(STATUS.len(), |sp| {
            for (i, (id, name)) in STATUS.iter().enumerate() {
                let karten: Vec<_> = liste.iter().filter(|p| p.status == *id).collect();
                sp[i].horizontal(|ui| { ui.label(RichText::new(format!("{}  {}", t(name), karten.len())).family(theme::fett()).color(theme::status_farbe(id))); });
                for p in karten {
                    let pal = theme::p();
                    egui::Frame::new().fill(pal.card).stroke(egui::Stroke::new(1.0, pal.border)).corner_radius(4).inner_margin(egui::Margin::same(8)).show(&mut sp[i], |ui| {
                        ui.set_width(ui.available_width());
                        if ui.link(RichText::new(&p.name).family(theme::fett())).clicked() { k.gehe(Ziel::Projekt(p.id.clone())); }
                        ui.add(egui::Label::new(theme::klein(if p.naechster.is_empty() { "–" } else { &p.naechster })).truncate());
                        theme::led_balken(ui, p.fortschritt, (ui.available_width() - 4.0).max(40.0), theme::status_farbe(&p.status));
                        let mut s = p.status.clone();
                        if auswahl(ui, &format!("kanban_{}", p.id), &mut s, &STATUS) { k.aktion("projekt.update", json!({ "id": p.id, "status": s })); }
                    });
                    sp[i].add_space(6.0);
                }
            }
        });
        return;
    }
    let spalten = ((ui.available_width() / 330.0).floor() as usize).max(1);
    for zeile in liste.chunks(spalten) {
        ui.columns(spalten, |cols| {
            for (i, p) in zeile.iter().enumerate() {
                projektkarte(&mut cols[i], k, p, akt.get(&p.id).map(String::as_str).unwrap_or(""), tok.is_some().then(|| je_projekt.get(p.id.as_str()).copied().unwrap_or(0.0)));
            }
        });
        ui.add_space(4.0);
    }
}

fn projektkarte(ui: &mut Ui, k: &mut Kontext, p: &crate::modell::Projekt, aktivitaet: &str, tokens: Option<f64>) {
    let pal = theme::p();
    let r = egui::Frame::new().fill(pal.card).stroke(egui::Stroke::new(1.0, pal.border)).corner_radius(4).inner_margin(egui::Margin::same(12)).show(ui, |ui| {
        ui.set_width(ui.available_width());
        ui.set_min_height(116.0);
        ui.horizontal(|ui| {
            ui.add(egui::Label::new(theme::fetter(&p.name).size(14.5)).truncate());
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| theme::abzeichen(ui, theme::status_name(&p.status), theme::status_farbe(&p.status)));
        });
        ui.add(egui::Label::new(theme::gedaempft(if p.naechster.is_empty() { t("Kein nächster Schritt eingetragen") } else { p.naechster.clone() }).size(13.0)).truncate());
        ui.horizontal(|ui| {
            theme::led_balken(ui, p.fortschritt, (ui.available_width() - 48.0).max(60.0), theme::status_farbe(&p.status));
            ui.label(theme::klein(prozent(p.fortschritt)));
        });
        ui.horizontal_wrapped(|ui| {
            theme::abzeichen(ui, theme::prio_name(&p.prioritaet), theme::prio_farbe(&p.prioritaet));
            for t in p.tags.iter().take(3) { ui.label(theme::klein(format!("#{t}"))); }
            ui.label(theme::klein(relativ(aktivitaet))).on_hover_text(datum_zeit(aktivitaet));
        });
        ui.horizontal(|ui| {
            ui.label(theme::klein(t(&format!("{} offen", p.aufgaben.iter().filter(|a| !a.fertig).count()))));
            if let Some(tok) = tokens { ui.label(theme::klein(t(&format!("{} Tokens", kurz(tok))))); }
            if let Some(o) = &p.ordner { ui.add(egui::Label::new(theme::klein(o.rsplit(['\\', '/']).next().unwrap_or(o))).truncate()); }
        });
    });
    if r.response.interact(Sense::click()).on_hover_cursor(egui::CursorIcon::PointingHand).clicked() { k.gehe(Ziel::Projekt(p.id.clone())); }
}

// ---------- Detail ----------
/// Ein einzeiliges Feld, das beim Verlassen speichert, wenn sich etwas geändert hat.
fn textfeld(ui: &mut Ui, k: &Kontext, z: &mut Zustand, pid: &str, feld: &str, aktuell: &str, zeilen: usize, breite: f32) {
    let schluessel = format!("{pid}:{feld}");
    let puffer = z.puffer.entry(schluessel.clone()).or_insert_with(|| aktuell.to_string());
    let r = if zeilen > 1 {
        ui.add(egui::TextEdit::multiline(puffer).desired_rows(zeilen).desired_width(breite))
    } else {
        ui.add(egui::TextEdit::singleline(puffer).desired_width(breite))
    };
    if r.lost_focus() {
        let neu = z.puffer.remove(&schluessel).unwrap_or_default();
        if neu != aktuell {
            let wert = if feld == "tags" { json!(neu.split(',').map(str::trim).filter(|t| !t.is_empty()).collect::<Vec<_>>()) } else { json!(neu) };
            k.aktion("projekt.update", json!({ "id": pid, feld: wert }));
        }
    } else if !r.has_focus() && z.puffer.get(&schluessel).map(String::as_str) != Some(aktuell) {
        z.puffer.insert(schluessel, aktuell.to_string()); // Live-Update von außen: Puffer nachziehen, solange niemand tippt
    }
}

fn beschriftung(ui: &mut Ui, text: &str) {
    ui.label(theme::klein(t(text)));
}

pub fn detail(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand, id: &str) {
    let Some(p) = k.d.projekt(id) else {
        theme::karte(ui, "Projekt", |_| {}, |ui| {
            ui.label(t(&format!("Projekt „{id}“ gibt es nicht (mehr).")));
            if theme::knopf(ui, "Zur Projektliste").clicked() { k.gehe(Ziel::Seite(2)); }
        });
        return;
    };
    let akt = k.d.aktivitaeten();
    ui.horizontal(|ui| {
        if theme::knopf(ui, "← Projekte").clicked() { k.gehe(Ziel::Seite(2)); }
        ui.label(theme::klein(t(&format!("Letzte Aktivität {} · angelegt {}", relativ(akt.get(&p.id).map(String::as_str).unwrap_or("")), datum(&p.erstellt)))));
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            let ordner = p.ordner.clone().filter(|o| !o.is_empty());
            if ui.add_enabled(ordner.is_some(), egui::Button::new(t("Terminal"))).clicked() { if let Some(o) = &ordner { oeffnen("wt", &["-d", o]); } }
            if ui.add_enabled(ordner.is_some(), egui::Button::new("VS Code")).clicked() { if let Some(o) = &ordner { oeffnen("cmd", &["/C", "code", o]); } }
            if ui.add_enabled(ordner.is_some(), egui::Button::new(t("Ordner"))).clicked() { if let Some(o) = &ordner { oeffnen("explorer", &[o]); } }
        });
    });
    ui.add_space(8.0);

    theme::karte_roh(ui, &p.name, |_| {}, |ui| {
        let pid = p.id.clone();
        beschriftung(ui, "Name");
        textfeld(ui, k, z, &pid, "name", &p.name, 1, ui.available_width());
        beschriftung(ui, "Beschreibung");
        textfeld(ui, k, z, &pid, "beschreibung", &p.beschreibung, 2, ui.available_width());
        ui.add_space(6.0);
        egui::Grid::new("projektfelder").num_columns(4).spacing([16.0, 6.0]).show(ui, |ui| {
            ui.vertical(|ui| {
                beschriftung(ui, "Status");
                let mut s = p.status.clone();
                if auswahl(ui, "d_status", &mut s, &STATUS) { k.aktion("projekt.update", json!({ "id": pid, "status": s })); }
            });
            ui.vertical(|ui| {
                beschriftung(ui, "Priorität");
                let mut s = p.prioritaet.clone();
                if auswahl(ui, "d_prio", &mut s, &PRIO) { k.aktion("projekt.update", json!({ "id": pid, "prioritaet": s })); }
            });
            ui.vertical(|ui| {
                beschriftung(ui, "Fortschritt");
                ui.horizontal(|ui| {
                    theme::led_balken(ui, p.fortschritt, 120.0, theme::status_farbe(&p.status));
                    let mut f = p.fortschritt;
                    let r = ui.add(egui::DragValue::new(&mut f).range(0.0..=100.0).speed(1.0).suffix(" %").max_decimals(0));
                    if (r.drag_stopped() || r.lost_focus()) && (f - p.fortschritt).abs() > 0.4 { k.aktion("projekt.update", json!({ "id": pid, "fortschritt": f.round() })); }
                });
            });
            ui.vertical(|ui| {
                beschriftung(ui, "Archiv");
                let mut a = p.archiviert;
                if ui.checkbox(&mut a, t("archiviert")).changed() { k.aktion("projekt.update", json!({ "id": pid, "archiviert": a })); }
            });
            ui.end_row();
        });
        ui.add_space(6.0);
        beschriftung(ui, "Tags (mit Komma)");
        textfeld(ui, k, z, &pid, "tags", &p.tags.join(", "), 1, ui.available_width());
        beschriftung(ui, "Nächster Schritt");
        textfeld(ui, k, z, &pid, "naechster", &p.naechster, 1, ui.available_width());
        beschriftung(ui, "Ordner");
        textfeld(ui, k, z, &pid, "ordner", p.ordner.as_deref().unwrap_or(""), 1, ui.available_width());
        beschriftung(ui, "Obsidian-Notiz (relativ zum Vault)");
        textfeld(ui, k, z, &pid, "obsidian", p.obsidian.as_deref().unwrap_or(""), 1, ui.available_width());
        beschriftung(ui, "Dateien-Ordner im Drive (Reiter „Dateien“)");
        textfeld(ui, k, z, &pid, "dateien", p.dateien.as_deref().unwrap_or(""), 1, ui.available_width());
    });
    ui.add_space(10.0);

    #[cfg(debug_assertions)]
    if !z.test_reiter {
        // nur zum Testen: KZ_APP_REITER=tokens öffnet den Reiter Tokens
        z.test_reiter = true;
        if std::env::var("KZ_APP_REITER").as_deref() == Ok("tokens") { z.reiter = Reiter::Tokens; }
    }
    let offen = p.aufgaben.iter().filter(|a| !a.fertig).count();
    ui.horizontal(|ui| {
        for (r, name) in [(Reiter::Aufgaben, format!("Aufgaben ({offen} offen)")), (Reiter::Dateien, "Dateien".into()), (Reiter::Notizen, "Notizen".into()), (Reiter::Verlauf, "Verlauf".into()), (Reiter::Tokens, "Tokens".into())] {
            if theme::wahl(ui, z.reiter == r, &name).clicked() { z.reiter = r; }
        }
    });
    ui.add_space(6.0);
    let name = match z.reiter { Reiter::Aufgaben => "Aufgaben", Reiter::Dateien => "Dateien", Reiter::Notizen => "Notizen", Reiter::Verlauf => "Verlauf", Reiter::Tokens => "Tokens" };
    theme::karte(ui, name, |_| {}, |ui| match z.reiter {
        Reiter::Aufgaben => aufgaben(ui, k, z, p),
        Reiter::Dateien => projekt_dateien(ui, k, z, p),
        Reiter::Notizen => notizen(ui, k, z, p),
        Reiter::Verlauf => {
            let l: Vec<_> = k.d.verlauf.iter().rev().filter(|v| v.projekt.as_deref() == Some(&p.id)).collect();
            if l.is_empty() { theme::leer(ui, "Noch keine Änderungen an diesem Projekt."); }
            for v in l {
                ui.horizontal(|ui| {
                    theme::wer_punkt(ui, &v.wer);
                    ui.vertical(|ui| {
                        ui.label(&v.text);
                        ui.label(theme::klein(format!("{} · {}", theme::ki_name(&v.wer), datum_zeit(&v.zeit))));
                    });
                });
            }
        }
        Reiter::Tokens => projekt_tokens(ui, k, p),
    });
}

fn projekt_dateien(ui: &mut Ui, k: &Kontext, z: &mut Zustand, p: &crate::modell::Projekt) {
    use super::dateien::{downloads, groesse, kodieren};
    let basis = p.dateien.clone().unwrap_or_default();
    if basis.is_empty() {
        theme::leer(ui, "Noch kein Dateien-Ordner. Oben bei „Dateien-Ordner im Drive“ eintragen, z. B. Claude/3D-Druck/Projektname.");
        return;
    }
    let d = &mut z.dateien;
    if d.geladen_fuer.as_ref().map(|(id, u)| (id.as_str(), u.as_str())) != Some((p.id.as_str(), d.unter.as_str())) {
        d.geladen_fuer = Some((p.id.clone(), d.unter.clone()));
        let pfad = if d.unter.is_empty() { basis.clone() } else { format!("{basis}/{}", d.unter) };
        let (slot, api, ctx) = (d.liste.clone(), k.api.clone(), k.ctx.clone());
        *crate::app::sperre(&slot) = None;
        std::thread::spawn(move || {
            *crate::app::sperre(&slot) = Some(match api.get(&format!("/api/dateien?pfad={}", kodieren(&pfad))) {
                Ok(j) => Ok(j.get("eintraege").and_then(|e| e.as_array()).cloned().unwrap_or_default()),
                Err(e) => Err(e.to_string()),
            });
            ctx.request_repaint();
        });
    }
    let pfad = if d.unter.is_empty() { basis.clone() } else { format!("{basis}/{}", d.unter) };
    let mut gehe: Option<String> = None;
    ui.horizontal_wrapped(|ui| {
        if ui.link(RichText::new(&basis).family(theme::mono()).size(12.0)).clicked() { gehe = Some(String::new()); }
        let teile: Vec<String> = d.unter.split('/').filter(|t| !t.is_empty()).map(String::from).collect();
        for (i, t) in teile.iter().enumerate() {
            ui.label("/");
            if ui.link(RichText::new(t).family(theme::mono()).size(12.0)).clicked() { gehe = Some(teile[..=i].join("/")); }
        }
    });
    ui.add_space(4.0);
    let liste = crate::app::sperre(&d.liste).clone();
    match liste {
        None => { ui.label(theme::klein(t("Lade …"))); }
        Some(Err(f)) => theme::fehlerbox(ui, &f),
        Some(Ok(l)) if l.is_empty() => theme::leer(ui, "Der Ordner ist leer."),
        Some(Ok(l)) => {
            egui::Grid::new("projekt_dateien").striped(true).spacing([18.0, 6.0]).show(ui, |ui| {
                for e in &l {
                    let name = e.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    if e.get("ordner").and_then(|v| v.as_bool()) == Some(true) {
                        if ui.link(RichText::new(format!("▸ {name}"))).clicked() {
                            gehe = Some(if d.unter.is_empty() { name.clone() } else { format!("{}/{name}", d.unter) });
                        }
                        ui.label("");
                        ui.label("");
                    } else {
                        ui.label(&name);
                        ui.label(RichText::new(groesse(e.get("groesse").and_then(|v| v.as_f64()))).family(theme::mono()).size(12.0));
                        if theme::knopf_klein(ui, "Herunterladen").clicked() {
                            let ziel = downloads().join(&name);
                            let (toasts, ctx) = (k.toasts.clone(), k.ctx.clone());
                            let url = format!("/api/dateien/laden?pfad={}", kodieren(&format!("{pfad}/{name}")));
                            k.aufruf(move |a| a.herunterladen(&url, &ziel).map(|n| (ziel, n)), move |(ziel, n)| {
                                toasts.zeige(t(&format!("Gespeichert: {} ({})", ziel.display(), groesse(Some(n as f64)))));
                                ctx.request_repaint();
                            });
                        }
                    }
                    ui.end_row();
                }
            });
        }
    }
    if let Some(g) = gehe { d.unter = g; }
}

fn aufgaben(ui: &mut Ui, k: &Kontext, z: &mut Zustand, p: &crate::modell::Projekt) {
    let heute = tag_key(Local::now());
    ui.horizontal_wrapped(|ui| {
        let r = ui.add(egui::TextEdit::singleline(&mut z.neue_aufgabe).hint_text(t("Neue Aufgabe …")).desired_width(300.0));
        let ich = theme::ki_name("ich");
        auswahl(ui, "a_wer", &mut z.aufgabe_wer, &[("", "–"), ("ich", ich.as_str()), ("claude", "Claude"), ("codex", "Codex")]);
        ui.add(egui::TextEdit::singleline(&mut z.aufgabe_faellig).hint_text(t("fällig JJJJ-MM-TT")).desired_width(130.0));
        let enter = r.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
        if (theme::primaer(ui, "Hinzufügen").clicked() || enter) && !z.neue_aufgabe.trim().is_empty() {
            let faellig = z.aufgabe_faellig.trim();
            let gueltig = faellig.is_empty() || chrono::NaiveDate::parse_from_str(faellig, "%Y-%m-%d").is_ok();
            if gueltig {
                k.aktion("aufgabe.neu", json!({ "projekt": p.id, "text": z.neue_aufgabe.trim(), "wer_macht": if z.aufgabe_wer.is_empty() { None } else { Some(&z.aufgabe_wer) }, "faellig": if faellig.is_empty() { None } else { Some(faellig) } }));
                z.neue_aufgabe.clear();
                z.aufgabe_faellig.clear();
            } else {
                k.toasts.fehler(t("Fälligkeit bitte als JJJJ-MM-TT eingeben, zum Beispiel 2026-12-24"));
            }
        }
    });
    let mut fertige = z.zeige_fertige.unwrap_or(true);
    ui.checkbox(&mut fertige, t("Erledigte zeigen"));
    z.zeige_fertige = Some(fertige);
    ui.add_space(4.0);
    let sichtbar: Vec<_> = p.aufgaben.iter().filter(|a| fertige || !a.fertig).collect();
    if sichtbar.is_empty() { theme::leer(ui, "Keine Aufgaben. Oben eine eintragen."); }
    for a in sichtbar {
        theme::linie(ui);
        ui.horizontal(|ui| {
            let mut f = a.fertig;
            if ui.checkbox(&mut f, "").changed() { k.aktion("aufgabe.update", json!({ "id": a.id, "fertig": f })); }
            let mut text = RichText::new(&a.text);
            if a.fertig { text = text.strikethrough().color(theme::p().text3); }
            ui.add(egui::Label::new(text).wrap());
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if z.loeschen.as_deref() == Some(&a.id) {
                    if ui.add(egui::Button::new(RichText::new(t("Wirklich löschen")).size(12.0).color(theme::p().danger))).clicked() {
                        k.aktion("aufgabe.loeschen", json!({ "id": a.id }));
                        z.loeschen = None;
                    }
                } else if theme::knopf_klein(ui, "Löschen").clicked() {
                    z.loeschen = Some(a.id.clone());
                }
                if let Some(w) = a.wer.as_deref().filter(|w| !w.is_empty()) {
                    ui.label(RichText::new(theme::ki_name(w)).size(12.0).color(theme::ki_farbe(w)));
                }
                if let Some(fa) = a.faellig.as_deref().filter(|f| !f.is_empty()) {
                    let ueberfaellig = !a.fertig && fa < heute.as_str();
                    ui.label(RichText::new(datum(fa)).size(12.0).family(theme::mono()).color(if ueberfaellig { theme::p().danger } else { theme::p().text3 }));
                }
            });
        });
    }
}

fn notizen(ui: &mut Ui, k: &Kontext, z: &mut Zustand, p: &crate::modell::Projekt) {
    match z.notizen.take() {
        Some(mut text) => {
            let r = ui.add(egui::TextEdit::multiline(&mut text).desired_rows(14).desired_width(f32::INFINITY).font(egui::TextStyle::Monospace));
            let strg_enter = r.has_focus() && ui.input(|i| i.modifiers.command && i.key_pressed(egui::Key::Enter));
            let mut behalten = true;
            ui.horizontal(|ui| {
                if theme::primaer(ui, "Speichern").clicked() || strg_enter {
                    k.aktion("projekt.update", json!({ "id": p.id, "notizen": text }));
                    behalten = false;
                }
                if theme::knopf(ui, "Abbrechen").clicked() { behalten = false; }
                ui.label(theme::klein(t("Strg+Enter speichert (Markdown)")));
            });
            if behalten { z.notizen = Some(text); }
        }
        None => {
            if theme::knopf(ui, "Bearbeiten").clicked() { z.notizen = Some(p.notizen.clone()); }
            ui.add_space(4.0);
            if p.notizen.trim().is_empty() { theme::leer(ui, "Noch keine Notizen."); } else { ui.label(&p.notizen); }
        }
    }
}

/// Token-Checks nach Änderungen: API-Kosten, Limits und wie viel % jede Änderung ungefähr verbraucht hat
fn token_checks(ui: &mut Ui, p: &crate::modell::Projekt) {
    let ueber = ui.label(theme::klein(t("TOKEN-CHECKS NACH ÄNDERUNGEN")));
    #[cfg(debug_assertions)]
    if std::env::var("KZ_APP_REITER").as_deref() == Ok("tokens") { ueber.scroll_to_me(Some(egui::Align::TOP)); }
    let _ = ueber;
    ui.add_space(6.0);
    let l: Vec<_> = p.tokenchecks.iter().rev().collect();
    let Some(neu) = l.first() else {
        ui.label(theme::klein(format!("{} node kz.js tokencheck {} \"…\"", t("Noch keine Token-Checks. Claude trägt nach jeder Änderung einen ein:"), p.id)));
        ui.add_space(16.0);
        return;
    };
    let dollar = |x: f64| format!("${}", format!("{x:.2}").replace('.', ","));
    let plus = |v: Option<f64>| v.map_or("–".to_string(), |v| format!("+{v} %"));
    let summe = |f: fn(&crate::modell::Tokencheck) -> Option<f64>| {
        if l.iter().any(|c| f(c).is_some()) { Some(l.iter().filter_map(|c| f(c)).sum::<f64>()) } else { None }
    };
    let pal = theme::p();
    let farbe = |v: f64| if v >= 90.0 { pal.danger } else if v >= 70.0 { pal.warn } else { pal.ok };
    let api: f64 = l.iter().map(|c| c.plus_usd).sum();
    ui.horizontal_top(|ui| {
        ui.vertical(|ui| {
            ui.label(theme::klein(t("API-Kosten im Projekt")));
            ui.label(RichText::new(dollar(api)).size(20.0).family(theme::mono()));
            ui.label(theme::klein(format!("{} · {} {}", t("Listenpreis"), t("letzter Check"), relativ(&neu.zeit))));
        });
        ui.add_space(28.0);
        for (titel, wert, reset, letzter, gesamt) in [
            ("5-Stunden-Limit", neu.limit5h, &neu.reset5h, neu.plus5h, summe(|c| c.plus5h)),
            ("Wochenlimit", neu.limit_woche, &neu.reset_woche, neu.plus_woche, summe(|c| c.plus_woche)),
        ] {
            ui.vertical(|ui| {
                ui.label(theme::klein(t(titel)));
                match wert {
                    Some(v) => {
                        ui.label(RichText::new(format!("{v} %")).size(20.0).family(theme::mono()));
                        theme::led_balken(ui, v, 180.0, farbe(v));
                    }
                    None => { ui.label(RichText::new("–").size(20.0)); }
                }
                ui.label(theme::klein(format!("{}: {} {} · ca. {} {}", t("Verbraucht"), plus(letzter), t("letzter Check"), plus(gesamt), t("im Projekt"))));
                ui.label(theme::klein(reset.as_deref().map_or(t("kein Reset bekannt").to_string(), |r| format!("Reset {}", datum_zeit(r)))));
            });
            ui.add_space(28.0);
        }
    });
    ui.add_space(10.0);
    egui::Grid::new("token_checks").striped(true).spacing([18.0, 6.0]).show(ui, |ui| {
        for kopf in ["Zeit", "Änderung", "Tokens", "+ Tokens", "API", "+ API", "5 h", "+ 5 h", "Woche", "+ Woche"] { ui.label(theme::klein(t(kopf))); }
        ui.end_row();
        let pro = |v: Option<f64>| v.map_or("–".to_string(), |v| format!("{v} %"));
        for c in &l {
            ui.label(RichText::new(datum_zeit(&c.zeit)).family(theme::mono()));
            ui.label(if c.text.is_empty() { "–" } else { c.text.as_str() });
            for s in [zahl(c.tokens), zahl(c.plus_tokens), dollar(c.usd), dollar(c.plus_usd), pro(c.limit5h), plus(c.plus5h), pro(c.limit_woche), plus(c.plus_woche)] {
                ui.label(RichText::new(s).family(theme::mono()));
            }
            ui.end_row();
        }
    });
    ui.add_space(20.0);
}

fn projekt_tokens(ui: &mut Ui, k: &Kontext, p: &crate::modell::Projekt) {
    token_checks(ui, p);
    ui.label(theme::klein(t("TOKENS AUS DEN LOGS (PROJEKTORDNER)")));
    ui.add_space(6.0);
    k.tokens_anfordern();
    let Some(t_dat) = &k.d.tokens else { ui.label(theme::klein(t("Lade …"))); return };
    let z: Vec<Zeile> = tokens::zeilen(t_dat).into_iter().filter(|r| r.projekt == p.id).collect();
    if z.is_empty() {
        theme::leer(ui, "Keine Token-Daten für dieses Projekt. Mit einem eingetragenen Ordner werden Sessions daraus zugeordnet.");
        return;
    }
    let mut je_ki: Vec<(String, [f64; 4])> = Vec::new();
    for r in &z {
        let i = match je_ki.iter().position(|(n, _)| *n == r.ki) { Some(i) => i, None => { je_ki.push((r.ki.clone(), [0.0; 4])); je_ki.len() - 1 } };
        je_ki[i].1[0] += r.input; je_ki[i].1[1] += r.output; je_ki[i].1[2] += r.cache_schreiben; je_ki[i].1[3] += r.cache_lesen;
    }
    egui::Grid::new("projekt_tokens").striped(true).spacing([20.0, 6.0]).show(ui, |ui| {
        for kopf in ["KI", "Input", "Output", "Cache schreiben", "Cache lesen", "Gesamt"] { ui.label(theme::klein(t(kopf))); }
        ui.end_row();
        for (ki, w) in &je_ki {
            ui.horizontal(|ui| { theme::wer_punkt(ui, ki); ui.label(theme::ki_name(ki)); });
            for x in w { ui.label(RichText::new(zahl(*x)).family(theme::mono())); }
            ui.label(RichText::new(zahl(w.iter().sum())).family(theme::mono()).strong());
            ui.end_row();
        }
    });
}

/// Öffnet etwas auf diesem PC (die App läuft ja hier, die PC-Brücke braucht sie dafür nicht)
fn oeffnen(programm: &str, args: &[&str]) {
    let _ = std::process::Command::new(programm).args(args).spawn();
}

// ---------- Neues Projekt ----------
pub struct Neu {
    name: String,
    beschreibung: String,
    ordner: String,
    status: String,
    prioritaet: String,
    tags: String,
    obsidian: String,
    naechster: String,
    obsidian_anlegen: bool,
    git_anlegen: bool,
    laeuft: std::sync::Arc<std::sync::atomic::AtomicBool>,
}
impl Default for Neu {
    fn default() -> Self {
        Neu { name: String::new(), beschreibung: String::new(), ordner: String::new(), status: "idee".into(), prioritaet: "mittel".into(), tags: String::new(),
            obsidian: String::new(), naechster: String::new(), obsidian_anlegen: false, git_anlegen: false, laeuft: Default::default() }
    }
}

/// Gibt true zurück, wenn der Dialog geschlossen werden soll.
pub fn neues_projekt_dialog(ctx: &egui::Context, k: &mut Kontext, n: &mut Neu) -> bool {
    use std::sync::atomic::Ordering;
    let mut schliessen = false;
    let mut offen = true;
    egui::Window::new(t("Neues Projekt")).open(&mut offen).collapsible(false).resizable(false).anchor(Align2::CENTER_CENTER, Vec2::ZERO).default_width(520.0).show(ctx, |ui| {
        ui.label(theme::klein(t("Name *")));
        ui.add(egui::TextEdit::singleline(&mut n.name).desired_width(f32::INFINITY));
        ui.label(theme::klein(t("Beschreibung")));
        ui.add(egui::TextEdit::multiline(&mut n.beschreibung).desired_rows(2).desired_width(f32::INFINITY));
        ui.label(theme::klein(t("Ordner")));
        ui.add(egui::TextEdit::singleline(&mut n.ordner).hint_text("C:\\Users\\Name\\Documents\\GitHub\\…").desired_width(f32::INFINITY));
        ui.horizontal(|ui| {
            ui.vertical(|ui| { ui.label(theme::klein(t("Status"))); auswahl(ui, "n_status", &mut n.status, &STATUS); });
            ui.vertical(|ui| { ui.label(theme::klein(t("Priorität"))); auswahl(ui, "n_prio", &mut n.prioritaet, &PRIO); });
        });
        ui.label(theme::klein(t("Tags (mit Komma)")));
        ui.add(egui::TextEdit::singleline(&mut n.tags).desired_width(f32::INFINITY));
        ui.label(theme::klein(t("Obsidian-Notiz")));
        ui.add(egui::TextEdit::singleline(&mut n.obsidian).hint_text(format!("Projekte/{}.md", if n.name.is_empty() { "Name" } else { &n.name })).desired_width(f32::INFINITY));
        ui.label(theme::klein(t("Nächster Schritt")));
        ui.add(egui::TextEdit::singleline(&mut n.naechster).desired_width(f32::INFINITY));
        ui.checkbox(&mut n.obsidian_anlegen, t("Obsidian-Notiz anlegen (falls es sie noch nicht gibt)"));
        ui.checkbox(&mut n.git_anlegen, t("Git-Repo im Ordner anlegen (git init -b main)"));
        ui.add_space(6.0);
        ui.horizontal(|ui| {
            let laeuft = n.laeuft.load(Ordering::Relaxed);
            if ui.add_enabled(!laeuft, egui::Button::new(RichText::new(t("Anlegen")).family(theme::fett()).color(theme::p().on_accent)).fill(theme::p().accent)).clicked() {
                if n.name.trim().is_empty() {
                    k.toasts.fehler(t("Name fehlt"));
                } else {
                    n.laeuft.store(true, Ordering::Relaxed);
                    let tags: Vec<&str> = n.tags.split(',').map(str::trim).filter(|t| !t.is_empty()).collect();
                    let opt = |s: &str| if s.trim().is_empty() { None } else { Some(s.trim().to_string()) };
                    let body = json!({ "felder": { "name": n.name.trim(), "beschreibung": n.beschreibung, "ordner": opt(&n.ordner), "status": n.status, "prioritaet": n.prioritaet,
                        "tags": tags, "obsidian": opt(&n.obsidian), "naechster": n.naechster }, "obsidianAnlegen": n.obsidian_anlegen, "gitAnlegen": n.git_anlegen });
                    let (api, geteilt, toasts, navi, laeuft, c) = (k.api.clone(), k.geteilt.clone(), k.toasts.clone(), k.navi.clone(), n.laeuft.clone(), k.ctx.clone());
                    k.aufruf(move |a| a.post("/api/projekt-anlegen", &body), move |r| {
                        crate::app::lade_datei(&api, &geteilt, "projekte");
                        crate::app::lade_datei(&api, &geteilt, "verlauf");
                        for h in r.get("hinweise").and_then(|h| h.as_array()).into_iter().flatten().filter_map(|h| h.as_str()) { toasts.zeige(h); }
                        if let Some(p) = r.get("projekt") {
                            toasts.zeige(t(&format!("Projekt „{}“ angelegt", p.get("name").and_then(|x| x.as_str()).unwrap_or(""))));
                            if let Some(id) = p.get("id").and_then(|x| x.as_str()) { *crate::app::sperre(&navi) = Some(Ziel::Projekt(id.to_string())); }
                        }
                        laeuft.store(false, Ordering::Relaxed);
                        c.request_repaint();
                    });
                    schliessen = true;
                }
            }
            if theme::knopf(ui, "Abbrechen").clicked() { schliessen = true; }
        });
    });
    schliessen || !offen
}
