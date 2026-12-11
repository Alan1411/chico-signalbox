// Besucher: Weltkarte, Zahlen, Ranglisten und jeder Besucher mit seinem Weg (web/seiten/besucher.js, server/besucher.js).
// Lädt alle 15 Sekunden neu.
use super::txt;
use crate::app::{sperre, Kontext};
use crate::format::datum_zeit;
use crate::sprache::t;
use crate::theme;
use eframe::egui::{self, Color32, Pos2, RichText, Sense, Stroke, Ui, Vec2};
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

// Kartenausschnitte: Name, West, Ost, Süd, Nord
const AUSSCHNITTE: [(&str, f32, f32, f32, f32); 3] = [("Welt", -180.0, 180.0, -60.0, 84.0), ("Europa", -12.0, 38.0, 34.0, 62.0), ("Deutschland", 5.0, 16.0, 47.0, 55.5)];
const LISTEN: [(&str, &str); 9] = [("land", "Länder"), ("ort", "Städte"), ("pfad", "Seiten"), ("von", "Kommen von"), ("anbieter", "Anbieter"), ("geraet", "Geräte"), ("system", "Systeme"), ("browser", "Browser"), ("sprache", "Sprachen")];

#[derive(Default)]
pub struct Zustand {
    daten: Arc<Mutex<Option<Value>>>,
    fehler: Arc<Mutex<Option<String>>>,
    laedt: Arc<AtomicBool>,
    zuletzt: Option<Instant>,
    seite: String,
    bots: bool,
    ausschnitt: usize,
    /// angeklickter Punkt auf der Karte (Breite, Länge)
    ort: Option<(f64, f64)>,
}

/// Küstenlinien aus web/welt.json (Natural Earth), einmal eingelesen
fn umrisse() -> &'static Vec<Vec<(f32, f32)>> {
    static U: OnceLock<Vec<Vec<(f32, f32)>>> = OnceLock::new();
    U.get_or_init(|| {
        let g: Value = serde_json::from_str(include_str!("../../../web/welt.json")).unwrap_or_default();
        let ring = |r: &Value| r.as_array().into_iter().flatten().map(|p| (p[0].as_f64().unwrap_or(0.0) as f32, p[1].as_f64().unwrap_or(0.0) as f32)).collect();
        g["features"].as_array().into_iter().flatten().flat_map(|f| f["geometry"]["coordinates"].as_array().cloned().unwrap_or_default()).map(|r| ring(&r)).collect()
    })
}

/// Zweibuchstabige Länderkürzel ausschreiben, soweit häufig; sonst bleibt das Kürzel
fn land(k: &str) -> String {
    let name = match k {
        "DE" => "Deutschland", "AT" => "Österreich", "CH" => "Schweiz", "NL" => "Niederlande", "BE" => "Belgien", "FR" => "Frankreich", "GB" => "Großbritannien",
        "IE" => "Irland", "US" => "USA", "CA" => "Kanada", "PL" => "Polen", "CZ" => "Tschechien", "DK" => "Dänemark", "SE" => "Schweden", "NO" => "Norwegen",
        "FI" => "Finnland", "IT" => "Italien", "ES" => "Spanien", "PT" => "Portugal", "TR" => "Türkei", "RU" => "Russland", "UA" => "Ukraine", "RO" => "Rumänien",
        "BG" => "Bulgarien", "LT" => "Litauen", "LU" => "Luxemburg", "CN" => "China", "HK" => "Hongkong", "JP" => "Japan", "KR" => "Südkorea", "IN" => "Indien",
        "SG" => "Singapur", "VN" => "Vietnam", "ID" => "Indonesien", "AU" => "Australien", "BR" => "Brasilien", "AR" => "Argentinien", "MX" => "Mexiko",
        "ZA" => "Südafrika", "EG" => "Ägypten", "IR" => "Iran", "IL" => "Israel", "AE" => "Emirate", "" | "ZZ" => "Unbekannt", _ => k,
    };
    t(name)
}

fn wo(b: &Value) -> String {
    let (ort, l) = (txt(b, "ort"), land(&txt(b, "land")));
    if ort.is_empty() { l } else { format!("{ort}, {l}") }
}

fn liste<'a>(v: &'a Value, feld: &str) -> &'a [Value] { v.get(feld).and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]) }

fn punkt_von(v: &Value) -> Option<(f64, f64)> { Some((v.get("lat")?.as_f64()?, v.get("lon")?.as_f64()?)) }

fn karte(ui: &mut Ui, z: &mut Zustand, punkte: &[Value]) {
    let (_, west, ost, sued, nord) = AUSSCHNITTE[z.ausschnitt];
    // gleiche Verzerrung wie im Browser (Länge und Breite gleich skaliert), in die Breite eingepasst, höchstens 460 hoch
    let m = (ui.available_width() / (ost - west)).min(460.0 / (nord - sued));
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new((ost - west) * m, (nord - sued) * m), Sense::click());
    let ort = |lon: f32, lat: f32| Pos2::new(rect.left() + (lon - west) * m, rect.top() + (nord - lat) * m);
    let maler = ui.painter_at(rect);
    maler.rect_filled(rect, 0.0, theme::p().bg);
    for ring in umrisse() {
        maler.add(egui::Shape::line(ring.iter().map(|&(x, y)| ort(x, y)).collect(), Stroke::new(1.0, theme::p().text3)));
    }
    let maus = antwort.hover_pos();
    let mut unter_maus = None;
    for p in punkte {
        let Some((lat, lon)) = punkt_von(p) else { continue };
        let mitte = ort(lon as f32, lat as f32);
        let personen = p["personen"].as_u64().unwrap_or(1) as f32;
        let radius = (3.0 + personen.sqrt() * 1.6).min(14.0);
        let jetzt = p["jetzt"].as_u64().unwrap_or(0);
        let farbe: Color32 = if jetzt > 0 { theme::p().accent } else { theme::p().text2 };
        let rand = if z.ort == Some((lat, lon)) { theme::p().warn } else { theme::p().bg };
        maler.circle(mitte, radius, farbe, Stroke::new(2.0, rand));
        if maus.is_some_and(|m| m.distance(mitte) <= radius + 2.0) {
            let text = if jetzt > 0 {
                t(&format!("{}: {} Personen, {} gerade da", wo(p), personen as u64, jetzt))
            } else {
                t(&format!("{}: {} Personen", wo(p), personen as u64))
            };
            unter_maus = Some(((lat, lon), text));
        }
    }
    if let Some((punkt, text)) = unter_maus {
        if antwort.clicked() { z.ort = if z.ort == Some(punkt) { None } else { Some(punkt) }; }
        antwort.on_hover_text(text);
    }
}

fn besucher(ui: &mut Ui, b: &Value) {
    let geraet = if b["bot"].as_bool() == Some(true) { t("Bot") } else { format!("{}, {}, {}", txt(b, "geraet"), txt(b, "system"), txt(b, "browser")) };
    let da = if b["jetzt"].as_bool() == Some(true) { format!("{} · ", t("GERADE DA")) } else { String::new() };
    let titel = format!("{da}{} · {} · {geraet} · {}", datum_zeit(&txt(b, "zeit")), wo(b), t(&format!("{} Aufrufe", txt(b, "aufrufe"))));
    let id = format!("{}|{}", txt(b, "ip"), txt(b, "agent"));
    egui::CollapsingHeader::new(RichText::new(titel).color(if da.is_empty() { theme::p().text } else { theme::p().accent })).id_salt(&id).show(ui, |ui| {
        let ort = [txt(b, "ort"), txt(b, "region"), land(&txt(b, "land"))].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ");
        let zeilen = [
            ("IP-Adresse", txt(b, "ip")), ("Ort (geschätzt)", ort), ("Anbieter", txt(b, "anbieter")), ("Gerät", txt(b, "geraet")),
            ("System", format!("{} {}", txt(b, "system"), txt(b, "systemVersion"))), ("Browser", format!("{} {}", txt(b, "browser"), txt(b, "version"))),
            ("Sprachen", txt(b, "sprachen")), ("Kommt von", txt(b, "von")), ("Verbindung", txt(b, "protokoll")), ("Datenschutz-Signal", txt(b, "signale")),
            ("Erster Besuch", datum_zeit(&txt(b, "erste"))), ("Browser-Kennung", txt(b, "agent")),
        ];
        for (name, wert) in zeilen.iter().filter(|(_, w)| !w.trim().is_empty()) {
            ui.horizontal_top(|ui| {
                ui.add_sized([130.0, 16.0], egui::Label::new(theme::klein(t(name))));
                ui.add(egui::Label::new(wert).wrap());
            });
        }
        ui.add_space(4.0);
        for w in liste(b, "weg").iter().rev() {
            ui.label(RichText::new(format!("{}  {}{}", datum_zeit(&txt(w, "zeit")), txt(w, "seite"), txt(w, "pfad"))).family(theme::mono()).size(12.0));
        }
    });
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    let faellig = z.zuletzt.is_none_or(|t| t.elapsed() > Duration::from_secs(15));
    if faellig && !z.laedt.swap(true, Ordering::Relaxed) {
        z.zuletzt = Some(Instant::now());
        let (slot, fehler, laedt) = (z.daten.clone(), z.fehler.clone(), z.laedt.clone());
        // Seitennamen sind Hostnamen (Buchstaben, Ziffern, Punkt, Strich), also ohne Kodieren in die Adresse
        let seite: String = z.seite.chars().filter(|c| c.is_ascii_alphanumeric() || ".-".contains(*c)).collect();
        let pfad = format!("/api/besucher?seite={seite}&bots={}", u8::from(z.bots));
        let api = k.api.clone();
        let ctx = k.ctx.clone();
        std::thread::spawn(move || {
            match api.get(&pfad) {
                Ok(d) => { *sperre(&slot) = Some(d); *sperre(&fehler) = None; }
                Err(e) => *sperre(&fehler) = Some(e.to_string()),
            }
            laedt.store(false, Ordering::Relaxed);
            ctx.request_repaint();
        });
    }
    ui.ctx().request_repaint_after(Duration::from_secs(5));

    ui.label(theme::gedaempft(t("Wer deine Seiten öffnet. „Personen“ ist geschätzt (gleiche IP und gleicher Browser zählen einmal). Alles wird nach 30 Tagen gelöscht.")));
    if let Some(f) = sperre(&z.fehler).as_ref() { theme::fehlerbox(ui, &format!("Nicht geladen: {f}")); }
    let daten = sperre(&z.daten).clone();
    let Some(d) = daten else { ui.label(theme::klein(t("Wird geladen …"))); return };
    ui.add_space(6.0);

    let mut neu_laden = false;
    ui.horizontal_wrapped(|ui| {
        if theme::wahl(ui, z.seite.is_empty(), "Alle Seiten").clicked() { z.seite.clear(); neu_laden = true; }
        for s in liste(&d, "seiten").iter().filter_map(Value::as_str) {
            if theme::wahl_roh(ui, z.seite == s, s).clicked() { z.seite = s.to_string(); neu_laden = true; }
        }
        neu_laden |= ui.checkbox(&mut z.bots, t("Bots mitzählen")).changed();
    });
    if neu_laden { z.zuletzt = None; ui.ctx().request_repaint(); }
    ui.add_space(6.0);

    ui.horizontal_top(|ui| {
        let kachel = |ui: &mut Ui, titel: &str, zahl: String, unter: String| {
            ui.allocate_ui(Vec2::new(170.0, 70.0), |ui| ui.vertical(|ui| {
                ui.label(theme::klein(t(titel)));
                ui.label(theme::tafel_ziffern(zahl, 28.0));
                ui.label(theme::klein(t(&unter)));
            }));
        };
        kachel(ui, "Gerade da", txt(&d, "jetzt"), "letzte 5 Minuten".into());
        for (feld, titel) in [("heute", "Heute"), ("woche", "7 Tage"), ("monat", "30 Tage")] {
            kachel(ui, titel, txt(&d[feld], "personen"), format!("Personen · {} Aufrufe", txt(&d[feld], "aufrufe")));
        }
    });
    ui.add_space(8.0);

    let mut ausschnitt = z.ausschnitt;
    theme::karte(ui, "Weltkarte", |ui| {
        for (i, a) in AUSSCHNITTE.iter().enumerate().rev() {
            if theme::wahl(ui, ausschnitt == i, a.0).clicked() { ausschnitt = i; }
        }
    }, |ui| {
        karte(ui, z, liste(&d, "punkte"));
        ui.label(theme::klein(t("Orange: in den letzten 5 Minuten da. Der Ort ist aus der IP geschätzt und kann weit daneben liegen. Punkt anklicken zeigt nur diesen Ort.")));
    });
    z.ausschnitt = ausschnitt;
    ui.add_space(8.0);

    ui.horizontal(|ui| {
        ui.label(theme::fetter(t("Besucher")));
        if z.ort.is_some() && theme::knopf_klein(ui, "Alle Orte zeigen").clicked() { z.ort = None; }
    });
    let alle = liste(&d, "besucher");
    let gewaehlt: Vec<&Value> = alle.iter().filter(|b| z.ort.is_none() || punkt_von(b) == z.ort).collect();
    if gewaehlt.is_empty() { theme::leer(ui, "Noch keine Aufrufe erfasst."); }
    for b in gewaehlt { besucher(ui, b); }
    ui.add_space(8.0);

    for (feld, titel) in LISTEN {
        let zeilen = liste(&d["top"], feld);
        if zeilen.is_empty() { continue; }
        theme::karte(ui, titel, |_| {}, |ui| {
            for e in zeilen {
                let name = if feld == "land" { land(&txt(e, "name")) } else { txt(e, "name") };
                ui.horizontal(|ui| {
                    ui.add_sized([60.0, 16.0], egui::Label::new(RichText::new(txt(e, "n")).family(theme::mono())));
                    ui.add(egui::Label::new(name).truncate());
                });
            }
        });
        ui.add_space(6.0);
    }
    ui.label(theme::klein(t("Länder, Städte und Anbieter: IP Geolocation by DB-IP.com (CC BY 4.0). Karte: Natural Earth.")));
}

#[cfg(test)]
mod test {
    #[test]
    fn karte_wird_eingelesen() {
        let u = super::umrisse();
        assert!(u.len() > 100, "{}", u.len());
        assert!(u.iter().flatten().all(|&(x, y)| (-180.0..=180.0).contains(&x) && (-90.0..=90.0).contains(&y)));
    }
}
