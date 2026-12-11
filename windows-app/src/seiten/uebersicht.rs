// Übersicht: Anzeigezellen (Tokens, Aufgaben, Projekte, Eingang), gerade aktive Projekte, Tokens der letzten 7 Tage,
// Schnell-Eingabe und die letzten Änderungen (web/seiten/uebersicht.js).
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

    // Anzeigezellen: 6 nebeneinander, bei schmalem Fenster umbrochen
    let gap = 10.0;
    let spalten = ((ui.available_width() / 200.0).floor() as usize).clamp(1, 6);
    let breite = (ui.available_width() - gap * (spalten as f32 - 1.0)) / spalten as f32;
    let diff = v.as_ref().filter(|v| v.vorwoche > 0.0).map(|v| (v.woche - v.vorwoche) / v.vorwoche * 100.0);
    let mut ziel = None;
    egui::Grid::new("anzeigezellen").spacing([gap, gap]).show(ui, |ui| {
        let heute = v.as_ref().map(|v| (kurz_teile(v.heute), format!("{} Tokens", zahl(v.heute))));
        if zelle(ui, breite, "Tokens heute", heute.as_ref().map(|(k, _)| (k.0.clone(), k.1)), heute.as_ref().map(|(_, u)| u.as_str()).unwrap_or(""), signal).clicked() { ziel = Some(4); }
        reihenende(ui, 1, spalten);
        let woche = v.as_ref().map(|v| kurz_teile(v.woche));
        let unter = match diff { None => "kein Vergleich zur Vorwoche".to_string(), Some(d) => format!("{}{} zur Vorwoche", if d > 0.0 { "+" } else { "" }, prozent(d)) };
        if zelle(ui, breite, "Tokens diese Woche", woche.map(|k| (k.0, k.1)), &unter, None).clicked() { ziel = Some(4); }
        reihenende(ui, 2, spalten);
        if zelle(ui, breite, "Offene Aufgaben", Some((zahl(offen as f64), "")), &format!("in {in_projekten} Projekten"), None).clicked() { ziel = Some(2); }
        reihenende(ui, 3, spalten);
        if zelle(ui, breite, "Aktive Projekte", Some((zahl(laufend as f64), "")), &format!("{} insgesamt", aktive.len()), None).clicked() { ziel = Some(2); }
        reihenende(ui, 4, spalten);
        if zelle(ui, breite, "Neu im Eingang", Some((zahl(neu as f64), "")), if neu > 0 { "noch nicht von Claude gelesen" } else { "alles gelesen" }, if neu > 0 { Some(theme::p().warn) } else { None }).clicked() { ziel = Some(3); }
        reihenende(ui, 5, spalten);
        let rt = if rtk_ok { Some(kurz_teile(rtk_gesamt)) } else { None };
        if zelle(ui, breite, "Von rtk gespart", rt, &if rtk_ok { format!("heute {}", zahl(rtk_heute)) } else { String::new() }, None).clicked() { ziel = Some(4); }
    });
    if let Some(z) = ziel { k.gehe(Ziel::Seite(z)); }
    ui.add_space(12.0);

    let akt = k.d.aktivitaeten();
    ui.columns(2, |sp| {
        // Gerade dran
        theme::karte(&mut sp[0], "Gerade dran", |ui| { if ui.link(t("Alle Projekte")).clicked() { ziel = Some(2); } }, |ui| {
            let mut dran: Vec<_> = aktive.iter().filter(|p| p.status != "fertig").collect();
            dran.sort_by(|a, b| akt.get(&b.id).cmp(&akt.get(&a.id)));
            if dran.is_empty() { theme::leer(ui, "Noch keine aktiven Projekte."); }
            for p in dran.into_iter().take(3) {
                theme::linie(ui);
                ui.add_space(6.0);
                let r = ui.vertical(|ui| {
                    ui.horizontal(|ui| {
                        ui.label(theme::fetter(&p.name));
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.label(theme::klein(relativ(akt.get(&p.id).map(String::as_str).unwrap_or(""))));
                            theme::abzeichen(ui, theme::status_name(&p.status), theme::status_farbe(&p.status));
                        });
                    });
                    ui.label(theme::klein(if p.naechster.is_empty() { t("Kein nächster Schritt eingetragen") } else { p.naechster.clone() }));
                    ui.horizontal(|ui| {
                        theme::led_balken(ui, p.fortschritt, (ui.available_width() - 50.0).max(60.0), theme::status_farbe(&p.status));
                        ui.label(theme::klein(prozent(p.fortschritt)));
                    });
                });
                if r.response.interact(Sense::click()).clicked() { k.gehe(Ziel::Projekt(p.id.clone())); }
                ui.add_space(6.0);
            }
        });

        // Tokens, letzte 7 Tage
        theme::karte(&mut sp[1], "Tokens, letzte 7 Tage", |ui| { if ui.link(t("Details")).clicked() { ziel = Some(4); } }, |ui| {
            match &zeilen {
                None => theme::leer(ui, if k.d.tokens.is_some() { "Keine Token-Daten." } else { "Lade …" }),
                Some(z) => saeulen(ui, z),
            }
        });
    });
    if let Some(z) = ziel { k.gehe(Ziel::Seite(z)); }
    ui.add_space(12.0);

    ui.columns(2, |sp| {
        theme::karte(&mut sp[0], "Was soll Claude machen?", |ui| { if ui.link(t("Zum Eingang")).clicked() { ziel = Some(3); } }, |ui| {
            eingang::eingabe_ui(ui, k, eingabe, 2, "Kurz reinschreiben, Enter speichert …");
        });
        theme::karte(&mut sp[1], "Letzte Änderungen", |_| {}, |ui| {
            let letzte: Vec<_> = k.d.verlauf.iter().rev().take(15).collect();
            if letzte.is_empty() { theme::leer(ui, "Noch keine Änderungen."); }
            for e in letzte {
                ui.horizontal(|ui| {
                    theme::wer_punkt(ui, &e.wer);
                    ui.vertical(|ui| {
                        ui.add(egui::Label::new(&e.text).truncate());
                        ui.horizontal(|ui| {
                            ui.label(theme::klein(theme::ki_name(&e.wer)));
                            if let Some(p) = e.projekt.as_ref().and_then(|id| k.d.projekt(id)) {
                                if ui.link(RichText::new(&p.name).size(12.0)).clicked() { k.gehe(Ziel::Projekt(p.id.clone())); }
                            }
                            ui.label(theme::klein(relativ(&e.zeit))).on_hover_text(datum_zeit(&e.zeit));
                        });
                    });
                });
            }
        });
    });
    if let Some(z) = ziel { k.gehe(Ziel::Seite(z)); }
}

/// Gestapelte Säulen je Tag, eine Farbe pro KI. Selbst gezeichnet (kein Diagramm-Paket nötig).
fn saeulen(ui: &mut Ui, zeilen: &[Zeile]) {
    let pal = theme::p();
    let jetzt = Local::now();
    let tage: Vec<String> = (0..7).map(|i| tag_key(jetzt - Duration::days(6 - i))).collect();
    let kis = ["claude", "codex", "antigravity"];
    let wert = |tag: &str, ki: &str| -> f64 { zeilen.iter().filter(|z| z.tag == tag && z.ki == ki).map(Zeile::summe).sum() };
    let hoechst = tage.iter().map(|t| kis.iter().map(|k| wert(t, k)).sum::<f64>()).fold(0.0_f64, f64::max).max(1.0);
    let hoehe = 150.0;
    let (rect, _) = ui.allocate_exact_size(Vec2::new(ui.available_width(), hoehe + 22.0), Sense::hover());
    let pt = ui.painter();
    let breite = rect.width() / 7.0;
    for (i, tag) in tage.iter().enumerate() {
        let x = rect.left() + i as f32 * breite + breite * 0.2;
        let b = breite * 0.6;
        let mut y = rect.top() + hoehe;
        for ki in kis {
            let h = (wert(tag, ki) / hoechst) as f32 * (hoehe - 4.0);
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
