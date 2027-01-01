// Übersicht (web/seiten/uebersicht.js, „Signallampen“): Eingabezeile, Tokens als Lampenfeld (eine Lampe = gleich viele Tokens, Farbe = KI,
// Gruppe = Projekt), darunter nebeneinander „Gerade dran“, „Wann gearbeitet wurde“ und „Letzte Änderungen“. Passt ohne Scrollen ins Fenster:
// die Listen zeigen nur so viele ganze Zeilen, wie Platz ist (erst bei sehr kleinem Fenster darf die Seite scrollen).
use super::{eingang, tokens::projekt_name};
use crate::app::{Kontext, Ziel};
use crate::format::{datum, datum_zeit, euro, kurz, kurz_teile, prozent, relativ, tag_key, zahl};
use crate::sprache::t;
use crate::theme;
use crate::tokens::{self, Zeile};
use chrono::{Datelike, Duration, Local};
use eframe::egui::{self, pos2, Align2, Color32, FontFamily, FontId, Pos2, Rect, RichText, Sense, Ui, Vec2};

/// Nach jeder `spalten`-ten Zelle eine neue Zeile im Raster
fn reihenende(ui: &mut Ui, nr: usize, spalten: usize) {
    if nr % spalten == 0 { ui.end_row(); }
}

/// Eine Kachel: Titel klein, große Zahl (in der Signalfarbe, wenn etwas wartet), darunter eine Zeile Erklärung.
pub fn zelle(ui: &mut Ui, breite: f32, titel: &str, wert: Option<(String, &str)>, unter: &str, signal: Option<Color32>) -> egui::Response {
    let pal = theme::p();
    let r = egui::Frame::new().fill(pal.card).corner_radius(theme::r_karte()).inner_margin(egui::Margin::symmetric(18, 12)).show(ui, |ui| {
        ui.set_width(breite - 36.0);
        ui.vertical(|ui| {
            ui.label(theme::klein(t(titel)));
            ui.horizontal(|ui| {
                match &wert {
                    Some((z, einheit)) => {
                        ui.label(theme::tafel_ziffern(z, 30.0).color(signal.unwrap_or(pal.text)));
                        if !einheit.is_empty() { ui.label(RichText::new(t(einheit)).size(13.0).color(pal.text2)); }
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

    // Breite Karten oben, die übrigen darunter nebeneinander bis zur Unterkante
    let akt = k.d.aktivitaeten();
    let zeilen = zeilen.as_deref();
    let (breit, neben): (Vec<_>, Vec<_>) = lay.links.iter().chain(&lay.rechts).copied().partition(|id| BREIT.contains(id));
    for id in breit {
        karte(ui, id, unten, k, eingabe, &mut ziel, &aktive, &akt, zeilen);
        ui.add_space(GAP);
    }
    if ui.available_width() < SCHMAL {
        // schmales Fenster: untereinander, die Seite scrollt dann (main.rs)
        for id in neben {
            let ende = ui.cursor().top() + 230.0;
            karte(ui, id, ende, k, eingabe, &mut ziel, &aktive, &akt, zeilen);
            ui.add_space(GAP);
        }
    } else if !neben.is_empty() {
        let oben = ui.cursor().min;
        let ende = unten.max(oben.y + 170.0);
        let gewicht = |id: &str| if id == "gerade" { 1.25 } else { 1.0 };
        let je = (ui.available_width() - GAP * (neben.len() - 1) as f32) / neben.iter().map(|id| gewicht(id)).sum::<f32>();
        let mut x = oben.x;
        for id in neben {
            let platz = Rect::from_min_max(pos2(x, oben.y), pos2(x + je * gewicht(id), ende));
            ui.scope_builder(egui::UiBuilder::new().max_rect(platz).id_salt(id), |ui| karte(ui, id, ende, k, eingabe, &mut ziel, &aktive, &akt, zeilen));
            x = platz.right() + GAP;
        }
    }
    if let Some(z) = ziel { k.gehe(Ziel::Seite(z)); }
}

const GAP: f32 = 12.0;
/// Darunter stehen die unteren Karten untereinander und die Übersicht darf scrollen
pub const SCHMAL: f32 = 760.0;

/// Bausteine der Startseite, dieselben Ids wie web/startseite-modell.js
pub const KACHELN: [&str; 6] = ["tokens-heute", "tokens-woche", "aufgaben", "projekte", "eingang", "rtk"];
pub const KARTEN: [&str; 5] = ["eingabe", "tokens7", "gerade", "stunden", "aenderungen"];
/// Diese Karten gehen über die ganze Breite und stehen oben
const BREIT: [&str; 2] = ["eingabe", "tokens7"];
pub struct Startseite { pub kacheln: Vec<&'static str>, pub links: Vec<&'static str>, pub rechts: Vec<&'static str> }

/// Einstellung `startseite` lesen: nur bekannte Ids, jede einmal; fehlt sie oder ist sie kaputt, gilt der Standard
pub fn startseite(e: &serde_json::Value) -> Startseite {
    let s = e.get("startseite");
    let liste = |k: &str| s.and_then(|s| s.get(k)).and_then(|v| v.as_array());
    if ["kacheln", "links", "rechts"].iter().all(|k| liste(k).is_none()) {
        return Startseite { kacheln: vec![], links: vec!["eingabe", "tokens7", "gerade"], rechts: vec!["stunden", "aenderungen"] };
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

/// Eine Karte der Startseite. `ende`: Unterkante, bis zu der die unteren Karten reichen
#[allow(clippy::too_many_arguments)]
fn karte(ui: &mut Ui, id: &str, ende: f32, k: &mut Kontext, eingabe: &mut eingang::Eingabe, ziel: &mut Option<usize>,
         aktive: &[&crate::modell::Projekt], akt: &std::collections::HashMap<String, String>, zeilen: Option<&[Zeile]>) {
    let innen = ende - f32::from(theme::KARTE_RAND.bottom);
    // bis zur Unterkante auffüllen, damit alle Karten unten bündig enden
    let auffuellen = |ui: &mut Ui| { let rest = innen - ui.cursor().top(); if rest > 0.0 { ui.add_space(rest); } };
    let ohne_tokens = if k.d.tokens.is_some() { "Keine Token-Daten." } else { "Lade …" };
    match id {
        "eingabe" => {
            egui::Frame::new().fill(theme::p().card).corner_radius(28).inner_margin(egui::Margin { left: 24, right: 14, top: 9, bottom: 9 }).show(ui, |ui| {
                ui.set_width(ui.available_width());
                eingang::eingabe_ui(ui, k, eingabe, 1, "Was soll Claude machen?");
            });
        }
        "tokens7" => {
            egui::Frame::new().fill(theme::p().card).corner_radius(theme::r_karte()).inner_margin(egui::Margin::symmetric(24, 16)).show(ui, |ui| {
                ui.set_width(ui.available_width());
                match zeilen {
                    None => theme::leer(ui, ohne_tokens),
                    Some(z) => token_karte(ui, z, k, ziel),
                }
            });
        }
        "gerade" => theme::karte(ui, "Gerade dran", |ui| { if ui.link(t("Alle Projekte")).clicked() { *ziel = Some(2); } }, |ui| {
            let mut dran: Vec<_> = aktive.iter().filter(|p| p.status != "fertig").collect();
            dran.sort_by(|a, b| akt.get(&b.id).cmp(&akt.get(&a.id)));
            if dran.is_empty() { theme::leer(ui, "Noch keine aktiven Projekte."); }
            ui.spacing_mut().item_spacing.y = 0.0;
            let hoehe = 50.0;
            let anzahl = (((innen - ui.cursor().top()) / hoehe).floor() as usize).max(1);
            for p in dran.into_iter().take(anzahl) {
                if projekt_zeile(ui, p, hoehe).clicked() { k.gehe(Ziel::Projekt(p.id.clone())); }
            }
            auffuellen(ui);
        }),
        "stunden" => theme::karte(ui, "Wann gearbeitet wurde", |_| {}, |ui| {
            match zeilen {
                None => theme::leer(ui, ohne_tokens),
                Some(z) => stunden(ui, z, innen - ui.cursor().top()),
            }
            auffuellen(ui);
        }),
        _ => theme::karte(ui, "Letzte Änderungen", |_| {}, |ui| {
            ui.spacing_mut().item_spacing.y = 0.0;
            let hoehe = 32.0;
            let anzahl = (((innen - ui.cursor().top()) / hoehe).floor() as usize).max(1);
            let letzte: Vec<_> = k.d.verlauf.iter().rev().take(anzahl).collect();
            if letzte.is_empty() { theme::leer(ui, "Noch keine Änderungen."); }
            for e in letzte {
                let projekt = e.projekt.as_ref().and_then(|id| k.d.projekt(id));
                if aenderung(ui, e, projekt.map(|p| p.name.as_str()), hoehe).clicked() {
                    if let Some(p) = projekt { k.gehe(Ziel::Projekt(p.id.clone())); }
                }
            }
            auffuellen(ui);
        }),
    }
}

/// Eine Zeile Text ab `pos` (links, senkrecht mittig), zu lange mit „…“ gekürzt
fn text(ui: &Ui, pos: Pos2, breite: f32, text: &str, font: FontId, farbe: Color32) {
    if breite < 8.0 { return; }
    let job = egui::text::LayoutJob { wrap: egui::text::TextWrapping::truncate_at_width(breite), ..egui::text::LayoutJob::simple_singleline(text.to_string(), font, farbe) };
    let g = ui.fonts_mut(|f| f.layout_job(job));
    ui.painter().galley(pos2(pos.x, pos.y - g.size().y / 2.0), g, farbe);
}
fn normal(groesse: f32) -> FontId { FontId::new(groesse, FontFamily::Proportional) }
fn fett(groesse: f32) -> FontId { FontId::new(groesse, theme::fett()) }

/// Projekt: Name, nächster Schritt, rechts zehn Lampen und die Prozentzahl
fn projekt_zeile(ui: &mut Ui, p: &crate::modell::Projekt, hoehe: f32) -> egui::Response {
    let pal = theme::p();
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(ui.available_width(), hoehe), Sense::click());
    if antwort.hovered() { ui.painter().rect_filled(rect.expand2(Vec2::new(8.0, -2.0)), 12, pal.hover); }
    ui.painter().text(pos2(rect.right(), rect.center().y), Align2::RIGHT_CENTER, prozent(p.fortschritt), fett(14.5), pal.text);
    // schmale Karte: kleinere Lampen, damit der Name lesbar bleibt
    let d = (rect.width() * 0.026).clamp(6.0, 11.0);
    let lampen = Rect::from_min_size(pos2(rect.right() - 50.0 - d * 12.52, rect.center().y - d / 2.0), Vec2::new(d * 12.52, d));
    theme::zehn_lampen(&mut ui.new_child(egui::UiBuilder::new().max_rect(lampen)), p.fortschritt, d, theme::status_farbe(&p.status));
    let frei = lampen.left() - rect.left() - 14.0;
    text(ui, pos2(rect.left(), rect.center().y - 9.0), frei, &p.name, fett(14.5), pal.text);
    let schritt = if p.naechster.is_empty() { t("Kein nächster Schritt eingetragen") } else { p.naechster.clone() };
    text(ui, pos2(rect.left(), rect.center().y + 10.0), frei, &schritt, normal(12.5), pal.text2);
    antwort.on_hover_text(format!("{}\n{schritt}", p.name))
}

const KIS: [&str; 3] = ["claude", "codex", "antigravity"];
const LAMPEN_HOCH: usize = 7;

/// Eine Lampe steht für 1, 2 oder 5 mal 10ⁿ Tokens, so dass es höchstens rund 200 Lampen werden
fn lampen_einheit(gesamt: f64) -> f64 {
    let roh = gesamt.max(1.0) / 200.0;
    let zehn = 10f64.powf(roh.log10().floor());
    [1.0, 2.0, 5.0, 10.0].map(|x| x * zehn).into_iter().find(|x| *x >= roh).unwrap_or(roh)
}

/// Große Zahl, Zeitraum und Lampenfeld
fn token_karte(ui: &mut Ui, zeilen: &[Zeile], k: &mut Kontext, ziel: &mut Option<usize>) {
    let pal = theme::p();
    let fenster = ui.ctx().content_rect().height();
    let merk = egui::Id::new("ue_zeitraum");
    let mut tage = ui.ctx().data(|d| d.get_temp::<i64>(merk)).unwrap_or(7);
    let ab = tag_key(Local::now() - Duration::days(tage - 1));
    let (mut summe, mut eur) = (0.0, 0.0);
    let mut von = [(0.0, 0.0); 3]; // je KI: Tokens, Euro
    let mut nach: std::collections::HashMap<&str, [f64; 3]> = Default::default();
    for z in zeilen.iter().filter(|z| z.tag >= ab) {
        let (n, e) = (z.summe(), tokens::kosten(z, &k.d.einstellungen).unwrap_or(0.0));
        summe += n; eur += e;
        if let Some(i) = KIS.iter().position(|ki| *ki == z.ki) { von[i].0 += n; von[i].1 += e; nach.entry(&z.projekt).or_default()[i] += n; }
    }
    ui.horizontal(|ui| {
        let gross = (fenster * 0.05).clamp(30.0, 46.0);
        if ui.add(egui::Label::new(RichText::new(kurz(summe)).font(fett(gross)).color(pal.text)).sense(Sense::click())).on_hover_text(t("Details")).clicked() { *ziel = Some(4); }
        ui.add_space(10.0);
        ui.vertical(|ui| {
            ui.add_space((gross * 1.2 - 36.0).max(0.0) / 2.0);
            ui.spacing_mut().item_spacing.y = 2.0;
            ui.label(theme::gedaempft(t("Tokens sind in deine Projekte geflossen.")));
            if eur > 0.0 { ui.label(theme::gedaempft(t(&format!("Das wären {} nach Listenpreis.", euro(eur))))); }
        });
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            ui.spacing_mut().item_spacing.x = 4.0;
            for (n, name) in [(99_999, "Alles"), (30, "Monat"), (7, "Woche"), (1, "Heute")] {
                if theme::wahl(ui, tage == n, name).clicked() { tage = n; }
            }
        });
    });
    ui.ctx().data_mut(|d| d.insert_temp(merk, tage));
    ui.add_space((fenster * 0.014).clamp(6.0, 16.0));
    if nach.is_empty() { theme::leer(ui, "In diesem Zeitraum leuchtet noch nichts."); return; }

    let eins = lampen_einheit(summe);
    let mut gruppen: Vec<(&str, [f64; 3])> = nach.into_iter().collect();
    gruppen.sort_by(|a, b| b.1.iter().sum::<f64>().total_cmp(&a.1.iter().sum::<f64>()).then(a.0.cmp(b.0)));
    gruppen.truncate(5);
    let lampen = |w: &[f64; 3]| -> Vec<usize> { (0..3).filter(|i| w[*i] > 0.0).flat_map(|i| std::iter::repeat_n(i, ((w[i] / eins).round() as usize).max(1))).collect() };
    let felder: Vec<(&str, f64, Vec<usize>, String)> = gruppen.iter().map(|(id, w)| (*id, w.iter().sum(), lampen(w), projekt_name(k.d, id))).collect();

    // größte Lampe, mit der alle Gruppen neben die Legende passen
    let legende = 240.0;
    let (frei, luecke) = (ui.available_width() - legende - 20.0, (ui.available_width() * 0.025).clamp(14.0, 34.0));
    let namen: Vec<f32> = felder.iter().map(|f| ui.painter().layout_no_wrap(f.3.clone(), fett(14.5), pal.text).size().x.clamp(60.0, (frei / felder.len() as f32 - luecke).clamp(61.0, 150.0))).collect();
    let breiten = |l: f32| -> Vec<f32> { felder.iter().zip(&namen).map(|(f, n)| (f.2.len().div_ceil(LAMPEN_HOCH) as f32 * l * 1.3).max(*n)).collect() };
    let mut l = (fenster * 0.019).clamp(8.0, 18.0);
    while l > 4.0 && breiten(l).iter().sum::<f32>() + luecke * (felder.len() - 1) as f32 > frei { l -= 0.5; }
    let feld_h = LAMPEN_HOCH as f32 * l * 1.3;
    let (rect, _) = ui.allocate_exact_size(Vec2::new(ui.available_width(), feld_h + 42.0), Sense::hover());
    let mut x = rect.left();
    for (g, ((id, n, punkte, name), breite)) in felder.iter().zip(breiten(l)).enumerate() {
        let platz = Rect::from_min_size(pos2(x, rect.top()), Vec2::new(breite, rect.height()));
        if platz.left() > rect.left() + frei - 40.0 { break; } // sehr schmales Fenster
        let an = theme::wachstum(ui, g as f32 * 0.06, true);
        for (i, ki) in punkte.iter().enumerate() {
            let mitte = pos2(x + l / 2.0 + (i / LAMPEN_HOCH) as f32 * l * 1.3, rect.top() + l / 2.0 + (i % LAMPEN_HOCH) as f32 * l * 1.3);
            ui.painter().circle_filled(mitte, l / 2.0 * an, theme::ki_farbe(KIS[*ki]));
        }
        text(ui, pos2(x, rect.top() + feld_h + 12.0), breite + luecke - 8.0, name, fett(14.5), pal.text);
        text(ui, pos2(x, rect.top() + feld_h + 31.0), breite, &kurz(*n), normal(12.5), pal.text2);
        let antwort = ui.interact(platz, ui.id().with(("lampen", *id)), Sense::click()).on_hover_text(format!("{name}: {} Tokens", kurz(*n)));
        if antwort.clicked() && k.d.projekt(id).is_some() { k.gehe(Ziel::Projekt(id.to_string())); }
        x += breite + luecke;
    }
    // Legende rechts
    let links = rect.right() - legende;
    let mut y = rect.top() + 9.0;
    for (i, (n, e)) in von.iter().enumerate().filter(|(_, v)| v.0 > 0.0) {
        ui.painter().circle_filled(pos2(links + 5.0, y), 5.0, theme::ki_farbe(KIS[i]));
        let name = theme::ki_name(KIS[i]);
        let b = ui.painter().layout_no_wrap(name.clone(), fett(13.0), pal.text).size().x;
        text(ui, pos2(links + 18.0, y), 120.0, &name, fett(13.0), pal.text);
        text(ui, pos2(links + 26.0 + b, y), legende - 26.0 - b, &format!("{}, {}", kurz(*n), euro(*e)), normal(13.0), pal.text2);
        y += 23.0;
    }
    text(ui, pos2(links, y + 2.0), legende, &t(&format!("1 Lampe = {} Tokens", kurz(eins))), normal(12.5), pal.text2);
}

/// Zehn Tage mal 24 Stunden: je mehr Tokens, desto größer die Lampe
fn stunden(ui: &mut Ui, zeilen: &[Zeile], platz: f32) {
    const TAGE: usize = 10;
    let pal = theme::p();
    let jetzt = Local::now();
    let tage: Vec<_> = (0..TAGE).map(|i| jetzt - Duration::days((TAGE - 1 - i) as i64)).collect();
    let schluessel: Vec<String> = tage.iter().map(|d| tag_key(*d)).collect();
    let mut w = [[0.0_f64; 24]; TAGE];
    for z in zeilen {
        if let Some(i) = schluessel.iter().position(|s| *s == z.tag) { w[i][z.stunde.min(23)] += z.summe(); }
    }
    let max = w.iter().flatten().fold(1.0_f64, |a, b| a.max(*b));
    let fuss = 16.0;
    let zeile = ((platz - fuss) / TAGE as f32).clamp(8.0, 30.0);
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(ui.available_width(), zeile * TAGE as f32 + fuss), Sense::hover());
    let links = rect.left() + 50.0;
    let zelle = (rect.right() - links) / 24.0;
    let d = (zelle * 0.96).min(zeile * 0.86).min(14.0);
    let an = theme::wachstum(ui, 0.1, true);
    for (i, tag) in tage.iter().enumerate() {
        let y = rect.top() + (i as f32 + 0.5) * zeile;
        let heute = i == TAGE - 1;
        if zeile >= 14.0 || (TAGE - 1 - i) % 2 == 0 {
            let name = if heute { t("Heute") } else { format!("{} {}.", t(["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"][tag.weekday().num_days_from_monday() as usize]), tag.day()) };
            text(ui, pos2(rect.left(), y), 48.0, &name, if heute { fett(12.0) } else { normal(12.0) }, if heute { pal.text } else { pal.text2 });
        }
        for (h, n) in w[i].iter().enumerate() {
            let (g, farbe) = if *n > 0.0 { ((0.34 + 0.66 * (n / max).sqrt()) as f32 * an, theme::bernstein()) } else { (0.16, theme::lampe_aus()) };
            ui.painter().circle_filled(pos2(links + (h as f32 + 0.5) * zelle, y), (d * g / 2.0).max(1.0), farbe);
        }
    }
    for h in [0, 6, 12, 18] {
        ui.painter().text(pos2(links + (h as f32 + 0.5) * zelle, rect.bottom() - 6.0), Align2::CENTER_CENTER, h.to_string(), normal(11.0), pal.text2);
    }
    if let Some(m) = antwort.hover_pos().filter(|m| m.x >= links && m.y < rect.bottom() - fuss) {
        let (h, i) = ((((m.x - links) / zelle) as usize).min(23), (((m.y - rect.top()) / zeile) as usize).min(TAGE - 1));
        antwort.on_hover_text_at_pointer(t(&format!("{}, {h} Uhr: {} Tokens", datum(&schluessel[i]), kurz(w[i][h]))));
    }
}

/// Eine Zeile der letzten Änderungen: Zeit, Punkt in der KI-Farbe, Text (gekürzt); Projekt und genaue Zeit beim Draufzeigen
fn aenderung(ui: &mut Ui, e: &crate::modell::VerlaufEintrag, projekt: Option<&str>, hoehe: f32) -> egui::Response {
    let pal = theme::p();
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(ui.available_width(), hoehe), Sense::click());
    let y = rect.center().y;
    if antwort.hovered() && projekt.is_some() { ui.painter().rect_filled(rect.expand2(Vec2::new(8.0, 0.0)), 12, pal.hover); }
    text(ui, pos2(rect.left(), y), 80.0, &relativ(&e.zeit), normal(12.5), pal.text2);
    ui.painter().circle_filled(pos2(rect.left() + 92.0, y), 4.0, theme::ki_farbe(&e.wer));
    text(ui, pos2(rect.left() + 106.0, y), rect.width() - 106.0, &e.text, normal(13.0), pal.text);
    antwort.on_hover_text(format!("{}\n{} · {}", e.text, projekt.map(str::to_string).unwrap_or_else(|| theme::ki_name(&e.wer)), datum_zeit(&e.zeit)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    // Dieselben Fälle wie tests/startseite.test.js
    #[test]
    fn startseite_wie_im_web() {
        let s = startseite(&json!({}));
        assert_eq!((s.kacheln.len(), s.links, s.rechts), (0, vec!["eingabe", "tokens7", "gerade"], vec!["stunden", "aenderungen"]));
        let s = startseite(&json!({ "startseite": { "kacheln": ["x", "eingang", "eingang", "gerade"], "links": ["gerade"], "rechts": ["gerade", "aenderungen"] } }));
        assert_eq!((s.kacheln, s.links, s.rechts), (vec!["eingang"], vec!["gerade"], vec!["aenderungen"]));
        let s = startseite(&json!({ "startseite": { "kacheln": [] } })); // alles ausgeblendet bleibt ausgeblendet
        assert!(s.kacheln.is_empty() && s.links.is_empty() && s.rechts.is_empty());
        let s = startseite(&json!({ "startseite": "kaputt" }));
        assert_eq!(s.links.len(), 3);
    }

    #[test]
    fn lampen_einheit_ist_rund_und_reicht() {
        assert_eq!(lampen_einheit(200.0), 1.0);
        assert_eq!(lampen_einheit(201.0), 2.0);
        assert_eq!(lampen_einheit(100_000_000.0), 500_000.0);
        for n in [0.0, 1.0, 999.0, 13_800_367.0, 4.2e9] { assert!(n / lampen_einheit(n) <= 200.0); }
    }
}
