// Übersicht: Anzeigezellen (Tokens, Aufgaben, Projekte, Eingang), gerade aktive Projekte, Tokens der letzten 7 Tage,
// Schnell-Eingabe und die letzten Änderungen (web/seiten/uebersicht.js). Passt ohne Scrollen ins Fenster: die Listen zeigen nur so viele
// Zeilen, wie Platz ist (erst bei sehr kleinem Fenster darf die Seite scrollen).
use super::eingang;
use crate::app::{Kontext, Ziel};
use crate::format::{datum, kurz_teile, prozent, relativ, tag_key, zahl, datum_zeit};
use crate::sprache::t;
use crate::theme;
use crate::tokens::{self, Zeile};
use chrono::{Duration, Local};
use eframe::egui::{self, Align2, Color32, FontId, Rect, RichText, Sense, Stroke, Ui, Vec2};

/// Nach jeder `spalten`-ten Zelle eine neue Zeile im Raster
fn reihenende(ui: &mut Ui, nr: usize, spalten: usize) {
    if nr % spalten == 0 { ui.end_row(); }
}

/// Eine Zelle der Anzeigetafel: Titel klein, Wert in Punktmatrix, darunter eine Zeile Erklärung.
pub fn zelle(ui: &mut Ui, breite: f32, titel: &str, wert: Option<(String, &str)>, unter: &str, signal: Option<Color32>) -> egui::Response {
    let pal = theme::p();
    let r = egui::Frame::new().fill(pal.card).stroke(Stroke::new(1.0, signal.unwrap_or(pal.border))).corner_radius(4).inner_margin(egui::Margin::same(12)).show(ui, |ui| {
        ui.set_width(breite - 26.0);
        ui.vertical(|ui| {
            ui.label(theme::klein(t(titel)));
            ui.horizontal(|ui| {
                match &wert {
                    Some((z, einheit)) => {
                        ui.label(theme::tafel_ziffern(z, 30.0));
                        if !einheit.is_empty() { ui.label(RichText::new(t(einheit)).family(theme::mono()).size(13.0).color(pal.warn)); }
                    }
                    None => { ui.label(theme::tafel_ziffern("–", 30.0)); }
                }
            });
            ui.label(theme::klein(t(unter)));
        });
    });
    r.response.interact(Sense::click())
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, eingabe: &mut eingang::Eingabe) {
    k.tokens_anfordern();
    for n in ["projekte", "eingang", "verlauf", "einstellungen"] {
        if let Some(f) = k.d.fehler.get(n) { theme::fehlerbox(ui, f); }
    }
    let zeilen: Option<Vec<Zeile>> = k.d.tokens.as_ref().filter(|t| t.get("fehler").is_none()).map(tokens::zeilen);
    if let Some(f) = k.d.tokens.as_ref().and_then(|t| t.get("fehler")).and_then(|f| f.as_str()) { theme::fehlerbox(ui, f); }
    let v = zeilen.as_deref().map(tokens::verbrauch);
    let warnungen = v.as_ref().map(|v| tokens::limit_warnungen(v, &k.d.einstellungen)).unwrap_or_default();
    for w in &warnungen {
        let text = format!("{}: {} zu {} erreicht ({} von {} Tokens)", theme::ki_name(&w.ki), t(w.art), prozent(w.anteil * 100.0), zahl(w.wert), zahl(w.limit));
        if w.rot() { theme::fehlerbox(ui, &text); } else { theme::hinweisbox(ui, &text); }
        ui.add_space(4.0);
    }

    let aktive: Vec<_> = k.d.aktive_projekte().collect();
    let offen = k.d.offene_aufgaben();
    let in_projekten = aktive.iter().filter(|p| p.aufgaben.iter().any(|a| !a.fertig)).count();
    let laufend = aktive.iter().filter(|p| p.status == "läuft").count();
    let neu = k.d.neu_im_eingang();
    let signal = if warnungen.iter().any(|w| w.rot()) { Some(theme::p().danger) } else if !warnungen.is_empty() { Some(theme::p().warn) } else { None };
    let rtk = k.d.tokens.as_ref().and_then(|t| t.get("rtk")).and_then(|r| r.as_array()).cloned().unwrap_or_default();
    let rtk_gesamt: f64 = rtk.iter().filter_map(|r| r.get("gespart").and_then(|g| g.as_f64())).sum();
    let rtk_heute: f64 = rtk.iter().filter(|r| r.get("tag").and_then(|t| t.as_str()) == Some(&tag_key(Local::now()))).filter_map(|r| r.get("gespart").and_then(|g| g.as_f64())).sum();
    let rtk_ok = k.d.tokens.as_ref().and_then(|t| t.get("quellen")).and_then(|q| q.get("rtk")).and_then(|r| r.get("ok")).and_then(|o| o.as_bool()) == Some(true);

    // Unterkante des sichtbaren Bereichs: bis dahin wird alles eingepasst
    let unten = ui.max_rect().bottom().min(ui.clip_rect().bottom()) - 2.0;
    // Welche Bausteine wo stehen, stellt man in der Web-App ein („Startseite anpassen“, Einstellung `startseite`)
    let lay = startseite(&k.d.einstellungen);
    let mut ziel = None;
    // Anzeigezellen: bis zu 6 nebeneinander, bei schmalem Fenster umbrochen
    if !lay.kacheln.is_empty() {
        let gap = 10.0;
        let n = lay.kacheln.len();
        let spalten = ((ui.available_width() / 150.0).floor() as usize).clamp(1, n.min(6));
        let breite = (ui.available_width() - gap * (spalten as f32 - 1.0)) / spalten as f32;
        let diff = v.as_ref().filter(|v| v.vorwoche > 0.0).map(|v| (v.woche - v.vorwoche) / v.vorwoche * 100.0);
        egui::Grid::new("anzeigezellen").spacing([gap, gap]).show(ui, |ui| {
            for (i, id) in lay.kacheln.iter().enumerate() {
                let klick = match *id {
                    "tokens-heute" => {
                        let heute = v.as_ref().map(|v| (kurz_teile(v.heute), format!("{} Tokens", zahl(v.heute))));
                        zelle(ui, breite, "Tokens heute", heute.as_ref().map(|(k, _)| (k.0.clone(), k.1)), heute.as_ref().map(|(_, u)| u.as_str()).unwrap_or(""), signal).clicked().then_some(4)
                    }
                    "tokens-woche" => {
                        let woche = v.as_ref().map(|v| kurz_teile(v.woche));
                        let unter = match diff { None => "kein Vergleich zur Vorwoche".to_string(), Some(d) => format!("{}{} zur Vorwoche", if d > 0.0 { "+" } else { "" }, prozent(d)) };
                        zelle(ui, breite, "Tokens diese Woche", woche.map(|k| (k.0, k.1)), &unter, None).clicked().then_some(4)
                    }
                    "aufgaben" => zelle(ui, breite, "Offene Aufgaben", Some((zahl(offen as f64), "")), &format!("in {in_projekten} Projekten"), None).clicked().then_some(2),
                    "projekte" => zelle(ui, breite, "Aktive Projekte", Some((zahl(laufend as f64), "")), &format!("{} insgesamt", aktive.len()), None).clicked().then_some(2),
                    "eingang" => zelle(ui, breite, "Neu im Eingang", Some((zahl(neu as f64), "")), if neu > 0 { "noch nicht von Claude gelesen" } else { "alles gelesen" }, if neu > 0 { Some(theme::p().warn) } else { None }).clicked().then_some(3),
                    _ => {
                        let rt = if rtk_ok { Some(kurz_teile(rtk_gesamt)) } else { None };
                        zelle(ui, breite, "Von rtk gespart", rt, &if rtk_ok { format!("heute {}", zahl(rtk_heute)) } else { String::new() }, None).clicked().then_some(4)
                    }
                };
                if klick.is_some() { ziel = klick; }
                if i + 1 < n { reihenende(ui, i + 1, spalten); }
            }
        });
        if let Some(z) = ziel.take() { k.gehe(Ziel::Seite(z)); }
        ui.add_space(12.0);
    }

    // Karten in einer oder zwei Spalten; „Gerade dran“ und „Letzte Änderungen“ füllen, was die festen Karten übrig lassen
    let akt = k.d.aktivitaeten();
    let spalten: Vec<Vec<&'static str>> = [lay.links, lay.rechts].into_iter().filter(|s| !s.is_empty()).collect();
    let zeilen = zeilen.as_deref();
    let spalte = |ui: &mut Ui, ids: &[&'static str], k: &mut Kontext, eingabe: &mut eingang::Eingabe, ziel: &mut Option<usize>| {
        for (i, id) in ids.iter().enumerate() {
            if i > 0 { ui.add_space(12.0); }
            let danach = &ids[i + 1..];
            let fest: f32 = danach.iter().filter(|d| !fuellt(d)).map(|d| gemessen(ui, d)).sum::<f32>() + 12.0 * danach.len() as f32;
            let fuellende = 1 + danach.iter().filter(|d| fuellt(d)).count();
            let ende = ui.cursor().top() + ((unten - ui.cursor().top() - fest) / fuellende as f32).max(140.0);
            let r = ui.scope(|ui| karte(ui, id, ende, unten, k, eingabe, ziel, &aktive, &akt, zeilen));
            let h = r.response.rect.height();
            if !fuellt(id) && (h - gemessen(ui, id)).abs() > 0.5 { ui.ctx().data_mut(|d| d.insert_temp(egui::Id::new(("ue_hoehe", *id)), h)); }
        }
    };
    match spalten.len() {
        2 => ui.columns(2, |sp| {
            let (a, b) = sp.split_at_mut(1);
            spalte(&mut a[0], &spalten[0], k, eingabe, &mut ziel);
            spalte(&mut b[0], &spalten[1], k, eingabe, &mut ziel);
        }),
        1 => spalte(ui, &spalten[0], k, eingabe, &mut ziel),
        _ => {}
    }
    if let Some(z) = ziel { k.gehe(Ziel::Seite(z)); }
}

/// Bausteine der Startseite, dieselben Ids wie web/startseite-modell.js
pub const KACHELN: [&str; 6] = ["tokens-heute", "tokens-woche", "aufgaben", "projekte", "eingang", "rtk"];
pub const KARTEN: [&str; 4] = ["gerade", "eingabe", "tokens7", "aenderungen"];
pub struct Startseite { pub kacheln: Vec<&'static str>, pub links: Vec<&'static str>, pub rechts: Vec<&'static str> }

/// Einstellung `startseite` lesen: nur bekannte Ids, jede einmal; fehlt sie oder ist sie kaputt, gilt der Standard
pub fn startseite(e: &serde_json::Value) -> Startseite {
    let s = e.get("startseite");
    let liste = |k: &str| s.and_then(|s| s.get(k)).and_then(|v| v.as_array());
    if ["kacheln", "links", "rechts"].iter().all(|k| liste(k).is_none()) {
        return Startseite { kacheln: KACHELN.to_vec(), links: vec!["gerade", "eingabe"], rechts: vec!["tokens7", "aenderungen"] };
    }
    let mut gesehen: Vec<&'static str> = Vec::new();
    let mut nur = |k: &str, erlaubt: &[&'static str]| -> Vec<&'static str> {
        let mut aus = Vec::new();
        for id in liste(k).into_iter().flatten().filter_map(|v| v.as_str()) {
            if let Some(&id) = erlaubt.iter().find(|e| **e == id) {
                if !gesehen.contains(&id) { gesehen.push(id); aus.push(id); }
            }
        }
        aus
    };
    Startseite { kacheln: nur("kacheln", &KACHELN), links: nur("links", &KARTEN), rechts: nur("rechts", &KARTEN) }
}

fn fuellt(id: &str) -> bool { matches!(id, "gerade" | "aenderungen") }
/// Zuletzt gemessene Höhe einer festen Karte (Schnell-Eingabe, Tokens), damit die füllenden Karten darüber wissen, wie viel Platz bleibt
fn gemessen(ui: &Ui, id: &str) -> f32 { ui.ctx().data(|d| d.get_temp::<f32>(egui::Id::new(("ue_hoehe", id)))).unwrap_or(180.0) }

/// Eine Karte der Startseite. `ende`: Unterkante, bis zu der eine füllende Karte reicht
#[allow(clippy::too_many_arguments)]
fn karte(ui: &mut Ui, id: &str, ende: f32, unten: f32, k: &mut Kontext, eingabe: &mut eingang::Eingabe, ziel: &mut Option<usize>,
         aktive: &[&crate::modell::Projekt], akt: &std::collections::HashMap<String, String>, zeilen: Option<&[Zeile]>) {
    match id {
        "gerade" => theme::karte(ui, "Gerade dran", |ui| { if ui.link(t("Alle Projekte")).clicked() { *ziel = Some(2); } }, |ui| {
            let mut dran: Vec<_> = aktive.iter().filter(|p| p.status != "fertig").collect();
            dran.sort_by(|a, b| akt.get(&b.id).cmp(&akt.get(&a.id)));
            if dran.is_empty() { theme::leer(ui, "Noch keine aktiven Projekte."); }
            let platz = ende - 15.0 - ui.cursor().top();
            let anzahl = ((platz / 104.0).floor() as usize).clamp(1, 8); // ein Projekt ist etwa 103 Pixel hoch
            for p in dran.into_iter().take(anzahl) {
                theme::linie(ui);
                ui.add_space(3.0);
                let r = ui.vertical(|ui| {
                    ui.horizontal(|ui| {
                        ui.label(theme::fetter(&p.name));
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.label(theme::klein(relativ(akt.get(&p.id).map(String::as_str).unwrap_or(""))));
                            theme::abzeichen(ui, theme::status_name(&p.status), theme::status_farbe(&p.status));
                        });
                    });
                    ui.add(egui::Label::new(theme::klein(if p.naechster.is_empty() { t("Kein nächster Schritt eingetragen") } else { p.naechster.clone() })).truncate());
                    ui.horizontal(|ui| {
                        theme::led_balken(ui, p.fortschritt, (ui.available_width() - 50.0).max(60.0), theme::status_farbe(&p.status));
                        ui.label(theme::klein(prozent(p.fortschritt)));
                    });
                });
                if r.response.interact(Sense::click()).clicked() { k.gehe(Ziel::Projekt(p.id.clone())); }
                ui.add_space(3.0);
            }
            // bis zur Unterkante auffüllen, damit beide Spalten unten bündig enden
            let rest = ende - 15.0 - ui.cursor().top();
            if rest > 0.0 { ui.add_space(rest); }
        }),
        "eingabe" => theme::karte(ui, "Was soll Claude machen?", |ui| { if ui.link(t("Zum Eingang")).clicked() { *ziel = Some(3); } }, |ui| {
            eingang::eingabe_ui(ui, k, eingabe, 2, "Kurz reinschreiben, Enter speichert …");
        }),
        "tokens7" => theme::karte(ui, "Tokens, letzte 7 Tage", |ui| { if ui.link(t("Details")).clicked() { *ziel = Some(4); } }, |ui| {
            let hoehe = ((unten - ui.cursor().top()) * 0.28).clamp(90.0, 150.0);
            match zeilen {
                None => theme::leer(ui, if k.d.tokens.is_some() { "Keine Token-Daten." } else { "Lade …" }),
                Some(z) => saeulen(ui, z, hoehe),
            }
        }),
        _ => theme::karte(ui, "Letzte Änderungen", |_| {}, |ui| {
            let zeile = 28.0 + ui.spacing().item_spacing.y; // Zeilenhöhe plus Abstand dazwischen
            let anzahl = (((ende - ui.cursor().top() - 16.0 + ui.spacing().item_spacing.y) / zeile).floor() as usize).max(3);
            let letzte: Vec<_> = k.d.verlauf.iter().rev().take(anzahl).collect();
            if letzte.is_empty() { theme::leer(ui, "Noch keine Änderungen."); }
            for e in letzte {
                let projekt = e.projekt.as_ref().and_then(|id| k.d.projekt(id));
                if aenderung(ui, e, projekt.map(|p| p.name.as_str())).clicked() {
                    if let Some(p) = projekt { k.gehe(Ziel::Projekt(p.id.clone())); }
                }
            }
            let rest = ende - 16.0 - ui.cursor().top();
            if rest > 0.0 { ui.add_space(rest); }
        }),
    }
}

/// Eine Zeile der letzten Änderungen: Zeit in Bernstein, Punkt in der KI-Farbe, Text (gekürzt), rechts Projekt oder wer
fn aenderung(ui: &mut Ui, e: &crate::modell::VerlaufEintrag, projekt: Option<&str>) -> egui::Response {
    let pal = theme::p();
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(ui.available_width(), 28.0), Sense::click());
    let pt = ui.painter();
    let y = rect.center().y;
    pt.line_segment([egui::pos2(rect.left(), rect.bottom()), egui::pos2(rect.right(), rect.bottom())], Stroke::new(1.0, pal.border));
    if antwort.hovered() && projekt.is_some() { pt.rect_filled(rect, 0.0, pal.hover); }
    pt.with_clip_rect(Rect::from_min_size(rect.min, Vec2::new(82.0, rect.height()))).text(egui::pos2(rect.left(), y), Align2::LEFT_CENTER, relativ(&e.zeit), FontId::new(12.0, theme::mono()), pal.warn);
    pt.circle_filled(egui::pos2(rect.left() + 90.0, y), 4.0, theme::ki_farbe(&e.wer));
    let rechts = projekt.map(str::to_string).unwrap_or_else(|| theme::ki_name(&e.wer));
    let g = pt.layout_no_wrap(rechts, FontId::new(12.0, egui::FontFamily::Proportional), if projekt.is_some() { pal.accent } else { pal.text3 });
    let rechts_b = g.size().x.min(rect.width() * 0.34);
    pt.with_clip_rect(Rect::from_min_max(egui::pos2(rect.right() - rechts_b, rect.top()), rect.max)).galley(egui::pos2(rect.right() - rechts_b, y - g.size().y / 2.0), g, pal.text3);
    let text_l = rect.left() + 102.0;
    let text_r = rect.right() - rechts_b - 10.0;
    if text_r > text_l {
        let job = egui::text::LayoutJob { wrap: egui::text::TextWrapping::truncate_at_width(text_r - text_l), ..egui::text::LayoutJob::simple_singleline(e.text.clone(), FontId::new(13.0, egui::FontFamily::Proportional), pal.text) };
        let g = ui.fonts_mut(|f| f.layout_job(job));
        ui.painter().galley(egui::pos2(text_l, y - g.size().y / 2.0), g, pal.text);
    }
    antwort.on_hover_text(format!("{}\n{}", e.text, datum_zeit(&e.zeit)))
}

/// Gestapelte Säulen je Tag, eine Farbe pro KI. Selbst gezeichnet (kein Diagramm-Paket nötig).
fn saeulen(ui: &mut Ui, zeilen: &[Zeile], hoehe: f32) {
    let pal = theme::p();
    let jetzt = Local::now();
    let tage: Vec<String> = (0..7).map(|i| tag_key(jetzt - Duration::days(6 - i))).collect();
    let kis = ["claude", "codex", "antigravity"];
    let wert = |tag: &str, ki: &str| -> f64 { zeilen.iter().filter(|z| z.tag == tag && z.ki == ki).map(Zeile::summe).sum() };
    let hoechst = tage.iter().map(|t| kis.iter().map(|k| wert(t, k)).sum::<f64>()).fold(0.0_f64, f64::max).max(1.0);
    let (rect, _) = ui.allocate_exact_size(Vec2::new(ui.available_width(), hoehe + 22.0), Sense::hover());
    let pt = ui.painter();
    let breite = rect.width() / 7.0;
    for (i, tag) in tage.iter().enumerate() {
        let x = rect.left() + i as f32 * breite + breite * 0.2;
        let b = breite * 0.6;
        let mut y = rect.top() + hoehe;
        let wuchs = theme::wachstum(ui, i as f32 * 0.05, true);
        for ki in kis {
            let h = (wert(tag, ki) / hoechst) as f32 * (hoehe - 4.0) * wuchs;
            if h > 0.5 {
                pt.rect_filled(Rect::from_min_size(egui::pos2(x, y - h), Vec2::new(b, h)), 0.0, theme::ki_farbe(ki));
                y -= h;
            }
        }
        pt.text(egui::pos2(x + b / 2.0, rect.top() + hoehe + 12.0), Align2::CENTER_CENTER, datum(tag).chars().take(6).collect::<String>(), FontId::new(11.0, theme::mono()), pal.text3);
    }
    pt.line_segment([egui::pos2(rect.left(), rect.top() + hoehe), egui::pos2(rect.right(), rect.top() + hoehe)], Stroke::new(1.0, pal.border2));
    ui.horizontal(|ui| {
        for ki in kis { theme::wer_punkt(ui, ki); ui.label(theme::klein(theme::ki_name(ki))); ui.add_space(8.0); }
        ui.label(theme::klein(t(&format!("Spitze {}", crate::format::kurz(hoechst)))));
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    // Dieselben Fälle wie tests/startseite.test.js
    #[test]
    fn startseite_wie_im_web() {
        let s = startseite(&json!({}));
        assert_eq!((s.kacheln.len(), s.links, s.rechts), (6, vec!["gerade", "eingabe"], vec!["tokens7", "aenderungen"]));
        let s = startseite(&json!({ "startseite": { "kacheln": ["x", "eingang", "eingang", "gerade"], "links": ["gerade"], "rechts": ["gerade", "aenderungen"] } }));
        assert_eq!((s.kacheln, s.links, s.rechts), (vec!["eingang"], vec!["gerade"], vec!["aenderungen"]));
        let s = startseite(&json!({ "startseite": { "kacheln": [] } })); // alles ausgeblendet bleibt ausgeblendet
        assert!(s.kacheln.is_empty() && s.links.is_empty() && s.rechts.is_empty());
        let s = startseite(&json!({ "startseite": "kaputt" }));
        assert_eq!(s.kacheln.len(), 6);
    }
}
