// Tokens: Verbrauch aller KIs nach Zeitraum, KI, Modell und Projekt, mit Kosten, Limits, Heatmap und Tabelle (web/seiten/tokens.js).
use super::{auswahl, auswahl_roh, uebersicht::zelle};
use crate::app::{sperre, Kontext};
use crate::diagramm::{balken_liste, heatmap, saeulen, Serie};
use crate::format::{datum, datum_zeit, euro, kurz, prozent, tag_key, zahl};
use crate::modell::Daten;
use crate::sprache::t;
use crate::theme;
use crate::tokens::{self, Zeile};
use chrono::{Datelike, Duration, Local, NaiveDate};
use eframe::egui::{self, RichText, Ui};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};

/// Das Agent-Team (Modellanfang, wofür); * am Ende = alle Modelle mit diesem Anfang
const TEAM: [(&str, &str, &str); 11] = [
    ("claude", "claude-opus-5-5", "Team-Leiter: Planung, große Änderungen, Prüfen"),
    ("claude", "claude-sonnet-5*", "Claude Code, schnellere Arbeiten"),
    ("claude", "claude-haiku-*", "Claude Code, Kleinkram/Unteragenten"),
    ("codex", "gpt-6-astra", "schwere Bugs, große Refactorings, Architektur"),
    ("codex", "gpt-6.1-sol", "normales Coding, Reviews, Tests"),
    ("antigravity", "gemini-3.8-flash-low", "schnell und günstig: einfache Aufgaben"),
    ("antigravity", "gemini-3.8-flash-medium", "Webrecherche, Bilder, PDFs, UI prüfen"),
    ("antigravity", "gemini-3.8-flash-high", "schwierigere Recherche"),
    ("antigravity", "claude-opus-4-6-thinking", "zweite Claude-Meinung"),
    ("antigravity", "claude-sonnet-4-6", "Coding/Reviews, wenn Codex knapp ist"),
    ("antigravity", "gpt-oss-120b-medium", "weitere Meinung, einfache Texte"),
];
const KIS: [&str; 3] = ["claude", "codex", "antigravity"];
const WOCHENTAGE: [&str; 7] = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

#[derive(Default, PartialEq, Clone, Copy)]
enum Zeit {
    T7,
    #[default]
    T30,
    T90,
    Alles,
}

#[derive(Default)]
pub struct Zustand {
    zeit: Zeit,
    ki: String,
    modell: String,
    projekt: String,
}

pub fn projekt_name(d: &Daten, id: &str) -> String {
    if id == "~ohne" { return t("Ohne Projektordner"); }
    if let Some(r) = id.strip_prefix('~') { return t(&format!("{r} (kein Projekt)")); }
    d.projekt(id).map(|p| p.name.clone()).unwrap_or_else(|| id.to_string())
}

fn tage_von_bis(von: NaiveDate, bis: NaiveDate) -> Vec<String> {
    let mut r = Vec::new();
    let mut t = von;
    while t <= bis { r.push(t.format("%Y-%m-%d").to_string()); t += Duration::days(1); }
    r
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    k.tokens_anfordern();
    let Some(tok) = k.d.tokens.clone() else {
        ui.label(theme::klein(t("Token-Logs werden eingelesen … beim allerersten Start dauert das ein paar Sekunden.")));
        return;
    };
    if let Some(f) = tok.get("fehler").and_then(Value::as_str) { theme::fehlerbox(ui, f); return; }
    let alle = tokens::zeilen(&tok);
    let einst = &k.d.einstellungen;
    let heute = Local::now().date_naive();
    let heute_s = tag_key(Local::now());

    prognose_karte(ui, &k.d.projekte);

    // Filterzeile
    let mut modelle: Vec<String> = alle.iter().map(|r| r.modell.clone()).collect::<HashSet<_>>().into_iter().collect();
    modelle.sort();
    let mut projekte: Vec<String> = alle.iter().map(|r| r.projekt.clone()).collect::<HashSet<_>>().into_iter().collect();
    projekte.sort_by_key(|p| projekt_name(k.d, p).to_lowercase());
    ui.horizontal_wrapped(|ui| {
        for (zt, n) in [(Zeit::T7, "7 Tage"), (Zeit::T30, "30 Tage"), (Zeit::T90, "90 Tage"), (Zeit::Alles, "Alles")] {
            if theme::wahl(ui, z.zeit == zt, n).clicked() { z.zeit = zt; }
        }
        let mut ki: Vec<(&str, &str)> = vec![("", "Alle KIs")];
        ki.extend(KIS.iter().map(|k| (*k, *k)));
        auswahl(ui, "t_ki", &mut z.ki, &ki);
        let alle_m = t("Alle Modelle");
        let mut m: Vec<(&str, &str)> = vec![("", &alle_m)];
        m.extend(modelle.iter().map(|x| (x.as_str(), x.as_str())));
        auswahl_roh(ui, "t_modell", &mut z.modell, &m);
        let namen: Vec<String> = projekte.iter().map(|p| projekt_name(k.d, p)).collect();
        let alle_p = t("Alle Projekte");
        let mut p: Vec<(&str, &str)> = vec![("", &alle_p)];
        p.extend(projekte.iter().zip(&namen).map(|(id, n)| (id.as_str(), n.as_str())));
        auswahl_roh(ui, "t_projekt", &mut z.projekt, &p);
        ui.label(theme::klein(t(&format!("Stand {}", datum_zeit(tok.get("stand").and_then(Value::as_str).unwrap_or(""))))));
        if theme::knopf_klein(ui, "Neu einlesen").clicked() {
            let (geteilt, toasts) = (k.geteilt.clone(), k.toasts.clone());
            k.aufruf(|a| a.get("/api/tokens?neu=1"), move |j| { sperre(&geteilt).tokens = Some(j); toasts.zeige(t("Token-Daten neu eingelesen")); });
        }
    });
    ui.add_space(8.0);

    // Datenquellen
    theme::karte(ui, "Datenquellen", |_| {}, |ui| {
        let breite = (ui.available_width() / 4.0 - 14.0).clamp(150.0, 260.0);
        ui.horizontal_wrapped(|ui| {
            for (id, name) in [("claude", "Claude Code"), ("codex", "Codex"), ("antigravity", "Antigravity"), ("rtk", "rtk (gespart)")] {
                let q = tok.get("quellen").and_then(|q| q.get(id)).cloned().unwrap_or(Value::Null);
                let ok = q.get("ok").and_then(Value::as_bool) == Some(true);
                ui.vertical(|ui| {
                    ui.set_width(breite);
                    ui.horizontal(|ui| {
                        theme::wer_punkt(ui, id);
                        ui.label(theme::fetter(t(name)));
                        if q.get("experimentell").and_then(Value::as_bool) == Some(true) { theme::abzeichen(ui, "experimentell", theme::p().warn); }
                    });
                    let f = q.get("fehler").and_then(Value::as_str).unwrap_or("");
                    if !ok { ui.label(RichText::new(if f.is_empty() { t("keine Daten verfügbar") } else { f.to_string() }).size(12.0).color(theme::p().danger)); }
                    else if id == "rtk" { ui.label(theme::klein(t(&format!("{} Tokens gespart", zahl(q.get("gesamt").and_then(Value::as_f64).unwrap_or(0.0)))))); }
                    else { ui.label(theme::klein(t(&format!("{} Dateien, {} Anfragen", zahl(q.get("dateien").and_then(Value::as_f64).unwrap_or(0.0)), zahl(q.get("datensaetze").and_then(Value::as_f64).unwrap_or(0.0)))))); }
                });
            }
        });
        if let Some(l) = tok.get("quellen").and_then(|q| q.get("codex")).and_then(|c| c.get("limit")).filter(|l| l.is_object()) {
            ui.label(theme::klein(t(&format!("Codex-Limit laut Codex selbst: {} verbraucht (Stand {})", prozent(l.get("prozent").and_then(Value::as_f64).unwrap_or(0.0)), datum_zeit(l.get("zeit").and_then(Value::as_str).unwrap_or(""))))));
        }
    });
    ui.add_space(8.0);

    let v = tokens::verbrauch(&alle);
    for w in tokens::limit_warnungen(&v, einst) {
        let text = t(&format!("{}: {} zu {} erreicht ({} von {})", theme::ki_name(&w.ki), t(w.art), prozent(w.anteil * 100.0), zahl(w.wert), zahl(w.limit)));
        if w.rot() { theme::fehlerbox(ui, &text); } else { theme::hinweisbox(ui, &text); }
        ui.add_space(4.0);
    }

    // Auswahl nach Filtern
    let von_s = match z.zeit {
        Zeit::Alles => "0000".to_string(),
        zt => tag_key(Local::now() - Duration::days(match zt { Zeit::T7 => 6, Zeit::T30 => 29, _ => 89 })),
    };
    let sel: Vec<&Zeile> = alle.iter().filter(|r| r.tag >= von_s && (z.ki.is_empty() || r.ki == z.ki) && (z.modell.is_empty() || r.modell == z.modell) && (z.projekt.is_empty() || r.projekt == z.projekt)).collect();
    if sel.is_empty() { theme::leer(ui, "Keine Token-Daten für diese Auswahl."); return; }
    let erster = sel.iter().map(|r| r.tag.as_str()).min().unwrap_or(&heute_s);
    let von = if z.zeit == Zeit::Alles { NaiveDate::parse_from_str(erster, "%Y-%m-%d").unwrap_or(heute) } else { NaiveDate::parse_from_str(&von_s, "%Y-%m-%d").unwrap_or(heute) };
    let tage = tage_von_bis(von, heute);

    let gesamt: f64 = sel.iter().map(|r| r.summe()).sum();
    let (s_in, s_out, s_cr, s_n) = (sel.iter().map(|r| r.input).sum::<f64>(), sel.iter().map(|r| r.output).sum::<f64>(), sel.iter().map(|r| r.cache_lesen).sum::<f64>(), sel.iter().map(|r| r.anfragen).sum::<f64>());
    let mut eur = 0.0;
    let mut ohne_preis: HashSet<&str> = HashSet::new();
    let mut kosten_ki: HashMap<&str, f64> = HashMap::new();
    for r in &sel {
        match tokens::kosten(r, einst) { Some(c) => { eur += c; *kosten_ki.entry(r.ki.as_str()).or_default() += c; } None => { ohne_preis.insert(r.modell.as_str()); } }
    }

    let spalten = ((ui.available_width() / 200.0).floor() as usize).clamp(1, 5);
    let breite = (ui.available_width() - 10.0 * (spalten as f32 - 1.0)) / spalten as f32 - 1.0;
    egui::Grid::new("token_zellen").spacing([10.0, 10.0]).show(ui, |ui| {
        let (a, au) = kurz_paar(gesamt);
        zelle(ui, breite, "Tokens gesamt", Some((a, au)), &zahl(gesamt), None);
        if spalten == 1 { ui.end_row(); }
        let (i, iu) = kurz_paar(s_in);
        zelle(ui, breite, "Input (ohne Cache)", Some((i, iu)), &format!("Output {}", kurz(s_out)), None);
        if spalten <= 2 { ui.end_row(); }
        let (c, cu) = kurz_paar(s_cr);
        zelle(ui, breite, "Cache gelesen", Some((c, cu)), &format!("{} aller Tokens", prozent(s_cr / gesamt.max(1.0) * 100.0)), None);
        if spalten <= 3 { ui.end_row(); }
        zelle(ui, breite, "Anfragen", Some((zahl(s_n), "")), &format!("Ø {} pro Anfrage", kurz(gesamt / s_n.max(1.0))), None);
        if spalten <= 4 { ui.end_row(); }
        zelle(ui, breite, "Geschätzte Kosten", Some((euro(eur), "")), &if ohne_preis.is_empty() { "API-Listenpreis".to_string() } else { format!("{} Modell(e) ohne Preis", ohne_preis.len()) }, None);
        ui.end_row();
    });
    ui.add_space(10.0);

    let kis: Vec<&str> = KIS.iter().copied().filter(|k| sel.iter().any(|r| r.ki == *k)).collect();
    let labels: Vec<String> = tage.iter().map(|t| datum(t).chars().take(6).collect()).collect();
    let mut je_tag_ki: HashMap<(&str, &str), f64> = HashMap::new();
    for r in &sel { *je_tag_ki.entry((r.tag.as_str(), r.ki.as_str())).or_default() += r.summe(); }
    theme::karte(ui, "Verlauf pro Tag", |_| {}, |ui| {
        let serien: Vec<Serie> = kis.iter().map(|ki| Serie { name: theme::ki_name(ki), farbe: theme::ki_farbe(ki), werte: tage.iter().map(|t| je_tag_ki.get(&(t.as_str(), *ki)).copied().unwrap_or(0.0)).collect() }).collect();
        saeulen(ui, 220.0, &labels, &serien, kurz);
    });
    ui.add_space(10.0);

    // Anteile
    let mut je_ki: BTreeMap<&str, f64> = BTreeMap::new();
    let mut je_modell: HashMap<(&str, &str), f64> = HashMap::new();
    let mut je_projekt: HashMap<&str, f64> = HashMap::new();
    for r in &sel {
        *je_ki.entry(r.ki.as_str()).or_default() += r.summe();
        *je_modell.entry((r.ki.as_str(), r.modell.as_str())).or_default() += r.summe();
        *je_projekt.entry(r.projekt.as_str()).or_default() += r.summe();
    }
    ui.columns(3, |sp| {
        theme::karte(&mut sp[0], "Anteil pro KI", |_| {}, |ui| {
            let z: Vec<_> = je_ki.iter().map(|(k, n)| (theme::ki_name(k), *n, theme::ki_farbe(k))).collect();
            balken_liste(ui, &z, kurz);
        });
        theme::karte(&mut sp[1], "Verbrauch pro Modell", |_| {}, |ui| {
            let mut e: Vec<_> = je_modell.iter().collect();
            e.sort_by(|a, b| b.1.total_cmp(a.1));
            let z: Vec<_> = e.into_iter().take(12).map(|((ki, m), n)| (m.to_string(), *n, theme::ki_farbe(ki))).collect();
            balken_liste(ui, &z, kurz);
        });
        theme::karte(&mut sp[2], "Top 10 Projekte", |_| {}, |ui| {
            let mut e: Vec<_> = je_projekt.iter().collect();
            e.sort_by(|a, b| b.1.total_cmp(a.1));
            let z: Vec<_> = e.into_iter().take(10).map(|(p, n)| (projekt_name(k.d, p), *n, theme::p().accent)).collect();
            balken_liste(ui, &z, kurz);
        });
    });
    ui.add_space(10.0);

    // Heatmap Wochentag × Stunde
    let mut heat = vec![vec![0.0_f64; 24]; 7];
    for r in &sel {
        if let Ok(d) = NaiveDate::parse_from_str(&r.tag, "%Y-%m-%d") { heat[d.weekday().num_days_from_monday() as usize][r.stunde.min(23)] += r.summe(); }
    }
    theme::karte(ui, "Uhrzeit-Heatmap (Tokens nach Wochentag und Stunde)", |_| {}, |ui| {
        let namen: Vec<String> = WOCHENTAGE.iter().map(|s| t(s)).collect();
        let spalten: Vec<(usize, String)> = (0..24).step_by(3).map(|h| (h, h.to_string())).collect();
        heatmap(ui, &heat, &namen, &spalten, theme::p().accent, |r, c, w| t(&format!("{} {c}:00 – {} Tokens", t(WOCHENTAGE[r]), zahl(w))));
    });
    ui.add_space(10.0);

    // Team, Kosten, Limits
    theme::karte(ui, "Team-Modelle (auch ohne Verbrauch)", |_| {}, |ui| {
        egui::Grid::new("team").striped(true).spacing([20.0, 5.0]).show(ui, |ui| {
            for h in ["KI", "Modell", "Wofür", "Tokens im Zeitraum", "Anfragen"] { ui.label(theme::klein(t(h))); }
            ui.end_row();
            for (ki, m, rolle) in TEAM {
                let passt = |r: &&&Zeile| r.ki == ki && if let Some(a) = m.strip_suffix('*') { r.modell.starts_with(a) } else { r.modell == m };
                let n: f64 = sel.iter().filter(passt).map(|r| r.summe()).sum();
                let a: f64 = sel.iter().filter(passt).map(|r| r.anfragen).sum();
                ui.horizontal(|ui| { theme::wer_punkt(ui, ki); ui.label(theme::ki_name(ki)); });
                ui.label(RichText::new(m).family(theme::mono()).size(12.0));
                ui.label(theme::klein(t(rolle)));
                ui.label(RichText::new(if n > 0.0 { zahl(n) } else { "–".into() }).family(theme::mono()));
                ui.label(RichText::new(zahl(a)).family(theme::mono()));
                ui.end_row();
            }
        });
    });
    ui.add_space(10.0);
    ui.columns(2, |sp| {
        theme::karte(&mut sp[0], "Geschätzte Kosten pro KI", |_| {}, |ui| {
            egui::Grid::new("kosten_ki").spacing([20.0, 5.0]).show(ui, |ui| {
                for h in ["KI", "Tokens", "Kosten"] { ui.label(theme::klein(t(h))); }
                ui.end_row();
                for ki in &kis {
                    ui.horizontal(|ui| { theme::wer_punkt(ui, ki); ui.label(theme::ki_name(ki)); });
                    ui.label(RichText::new(zahl(je_ki.get(ki).copied().unwrap_or(0.0))).family(theme::mono()));
                    ui.label(match kosten_ki.get(ki) { Some(c) => RichText::new(euro(*c)).family(theme::mono()), None => theme::klein(t("kein Preis")) });
                    ui.end_row();
                }
            });
            ui.label(theme::klein(t("API-Listenpreise als Vergleichswert. Mit Abo zahlst du den Abo-Preis.")));
        });
        theme::karte(&mut sp[1], "Limits", |_| {}, |ui| {
            let mut n = 0;
            for (ki, l) in einst.get("limits").and_then(Value::as_object).into_iter().flatten() {
                for (art, name) in [("tag", "heute"), ("woche", "Woche")] {
                    let limit = l.get(art).and_then(Value::as_f64).unwrap_or(0.0);
                    if limit <= 0.0 { continue; }
                    n += 1;
                    let wert = v.ki.get(ki).map(|x| if art == "tag" { x.0 } else { x.1 }).unwrap_or(0.0);
                    let a = wert / limit;
                    ui.horizontal(|ui| { theme::wer_punkt(ui, ki); ui.label(format!("{} – {}", theme::ki_name(ki), t(name))); ui.label(theme::klein(format!("{} / {} ({})", zahl(wert), zahl(limit), prozent(a * 100.0)))); });
                    theme::led_balken(ui, a * 100.0, 260.0, if a >= 1.0 { theme::p().danger } else if a >= 0.8 { theme::p().warn } else { theme::ki_farbe(ki) });
                    ui.add_space(4.0);
                }
            }
            if n == 0 { theme::leer(ui, "Keine Limits eingetragen. In den Einstellungen setzt du pro KI ein Tages- oder Wochenlimit."); }
        });
    });
    ui.add_space(10.0);

    // Tabelle
    let mut tabelle: BTreeMap<(String, String, String, String), [f64; 5]> = BTreeMap::new();
    for r in &sel {
        let e = tabelle.entry((r.tag.clone(), r.ki.clone(), r.modell.clone(), r.projekt.clone())).or_default();
        e[0] += r.input; e[1] += r.output; e[2] += r.cache_schreiben; e[3] += r.cache_lesen; e[4] += r.anfragen;
    }
    let mut zeilen: Vec<_> = tabelle.into_iter().collect();
    zeilen.sort_by(|a, b| b.0.0.cmp(&a.0.0).then((b.1[0] + b.1[1] + b.1[2] + b.1[3]).total_cmp(&(a.1[0] + a.1[1] + a.1[2] + a.1[3]))));
    theme::karte(ui, "Tabelle", |ui| {
        if theme::knopf_klein(ui, "CSV speichern").clicked() {
            let mut csv = String::from("\u{feff}Datum;KI;Modell;Projekt;Input;Output;Cache schreiben;Cache lesen;Gesamt;Anfragen\r\n");
            for ((tag, ki, modell, projekt), w) in &zeilen {
                csv += &format!("{};{};{};\"{}\";{};{};{};{};{};{}\r\n", datum(tag), theme::ki_name(ki), modell, projekt_name(k.d, projekt).replace('"', "\"\""), w[0], w[1], w[2], w[3], w[0] + w[1] + w[2] + w[3], w[4]);
            }
            let pfad = super::dateien::downloads().join(format!("tokens-{heute_s}.csv"));
            match std::fs::write(&pfad, csv) { Ok(()) => k.toast(t(&format!("Gespeichert: {}", pfad.display()))), Err(e) => k.toasts.fehler(t(&format!("CSV nicht gespeichert: {e}"))) }
        }
        let n_z = zahl(zeilen.len() as f64);
        ui.label(theme::klein(t(&if zeilen.len() > 200 { format!("{n_z} Zeilen, die ersten 200 angezeigt") } else { format!("{n_z} Zeilen") })));
    }, |ui| {
        egui::ScrollArea::horizontal().show(ui, |ui| {
            egui::Grid::new("token_tabelle").striped(true).spacing([14.0, 4.0]).show(ui, |ui| {
                for h in ["Datum", "KI", "Modell", "Projekt", "Input", "Output", "Cache schr.", "Cache lesen", "Gesamt", "Anfragen"] { ui.label(theme::klein(t(h))); }
                ui.end_row();
                for ((tag, ki, modell, projekt), w) in zeilen.iter().take(200) {
                    ui.label(datum(tag));
                    ui.horizontal(|ui| { theme::wer_punkt(ui, ki); ui.label(theme::ki_name(ki)); });
                    ui.label(RichText::new(modell).family(theme::mono()).size(12.0));
                    ui.add(egui::Label::new(projekt_name(k.d, projekt)).truncate());
                    for x in &w[..4] { ui.label(RichText::new(zahl(*x)).family(theme::mono())); }
                    ui.label(RichText::new(zahl(w[0] + w[1] + w[2] + w[3])).family(theme::mono()).strong());
                    ui.label(RichText::new(zahl(w[4])).family(theme::mono()));
                    ui.end_row();
                }
            });
        });
    });
}

fn kurz_paar(n: f64) -> (String, &'static str) {
    crate::format::kurz_teile(n)
}

/// Wann ist das Claude-Limit voll? Wie web/prognose.js: Tempo = Durchschnitt seit Fensterbeginn, aus den Token-Checks.
fn prognose_karte(ui: &mut Ui, projekte: &[crate::modell::Projekt]) {
    let jetzt = Local::now().timestamp_millis();
    let ms = |s: &str| chrono::DateTime::parse_from_rfc3339(s).map(|d| d.timestamp_millis()).ok();
    let wann = |m: i64| chrono::DateTime::from_timestamp_millis(m).map(|d| d.with_timezone(&Local).format("%d.%m. %H:%M").to_string()).unwrap_or_default();
    let mut zeilen = Vec::new();
    for (name, woche, dauer) in [("5 Stunden", false, 5 * 3_600_000i64), ("Woche", true, 7 * 86_400_000)] {
        let letzter = projekte.iter().flat_map(|p| &p.tokenchecks).filter_map(|c| {
            let (prozent, reset) = if woche { (c.limit_woche, &c.reset_woche) } else { (c.limit5h, &c.reset5h) };
            let reset = ms(reset.as_deref()?)?;
            (reset > jetzt).then_some((c.zeit.as_str(), prozent?, reset))
        }).max_by_key(|x| x.0);
        let Some((zeit, prozent, reset)) = letzter else { continue };
        let Some(stand) = ms(zeit) else { continue };
        let seit = stand - (reset - dauer);
        let voll = if prozent >= 100.0 { Some(stand) } else if prozent > 0.0 && seit > dauer / 50 { Some(stand + ((100.0 - prozent) * (seit as f64 / prozent)) as i64) } else { None };
        let text = voll.filter(|v| *v < reset).map(|v| format!("{} {}", t("voll etwa"), wann(v))).unwrap_or_else(|| t("reicht bis zum Reset"));
        zeilen.push((name, format!("{prozent:.0} %  ·  {text}  ·  Reset {}", wann(reset))));
    }
    if zeilen.is_empty() { return; }
    theme::karte(ui, "Claude-Limit Prognose", |_| {}, |ui| {
        for (name, text) in &zeilen {
            ui.horizontal(|ui| { ui.label(t(name)); ui.label(theme::gedaempft(text.clone())); });
        }
    });
    ui.add_space(10.0);
}
