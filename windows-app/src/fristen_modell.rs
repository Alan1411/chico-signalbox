// Die Rechenregeln der Fristen & Abos: wann ein Termin ansteht, Fixkosten, Texte. Dieselben Regeln wie
// web/fristen-modell.js (dort mit Tests abgesichert; hier prüfen die Tests dieselben Fälle).
use crate::bewerbungen_modell::{tage_zwischen, txt};
use chrono::{Datelike, NaiveDate};
use serde_json::Value;

pub const ARTEN: [&str; 6] = ["Abo", "Fahrzeug", "Vertrag", "Server & Domain", "Termin", "Sonstiges"];
pub const RHYTHMEN: [(i64, &str); 6] = [(0, "Einmalig"), (1, "Monatlich"), (3, "Vierteljährlich"), (6, "Halbjährlich"), (12, "Jährlich"), (24, "Alle 2 Jahre")];
/// So viele Tage vorher steht eine Frist unter „Bald fällig“ und im Briefing
pub const ERINNERUNG_STANDARD: i64 = 7;

fn zahl(e: &Value, feld: &str) -> Option<f64> {
    e.get(feld).and_then(Value::as_f64)
}
fn monate(e: &Value) -> i64 {
    zahl(e, "monate").unwrap_or(0.0) as i64
}

/// Datum plus n Monate; der Tag bleibt, am Monatsende wird gekürzt (31.01. + 1 Monat = 28.02.).
pub fn plus_monate(iso: &str, n: i64) -> Option<String> {
    let d = NaiveDate::parse_from_str(iso.get(..10)?, "%Y-%m-%d").ok()?;
    let x = d.year() as i64 * 12 + d.month0() as i64 + n;
    let (jahr, monat) = (x.div_euclid(12) as i32, x.rem_euclid(12) as u32 + 1);
    let letzter = (28..=31).rev().find(|t| NaiveDate::from_ymd_opt(jahr, monat, *t).is_some())?;
    Some(format!("{jahr:04}-{monat:02}-{:02}", d.day().min(letzter)))
}

/// Der Termin, der als Nächstes ansteht: bei wiederkehrenden der erste ab heute (immer vom Ursprungsdatum aus gerechnet), sonst das Datum selbst.
pub fn naechster_termin(e: &Value, heute: &str) -> String {
    let datum = txt(e, "datum");
    let m = monate(e);
    if m == 0 || datum.as_str() >= heute || NaiveDate::parse_from_str(&datum, "%Y-%m-%d").is_err() {
        return datum;
    }
    (1..2400).filter_map(|k| plus_monate(&datum, k * m)).find(|d| d.as_str() >= heute).unwrap_or(datum)
}

#[derive(Debug, Clone, PartialEq)]
pub struct Stand {
    pub datum: String,
    /// negativ, wenn der Termin vorbei ist
    pub tage: i64,
    /// erledigt | ueberfaellig | bald | spaeter
    pub status: &'static str,
}

pub fn stand(e: &Value, heute: &str) -> Stand {
    let datum = naechster_termin(e, heute);
    let tage = tage_zwischen(heute, &datum).unwrap_or(0);
    if e.get("fertig").and_then(Value::as_bool) == Some(true) {
        return Stand { datum, tage, status: "erledigt" };
    }
    let vorlauf = zahl(e, "erinnerung").map(|v| v as i64).unwrap_or(ERINNERUNG_STANDARD);
    let status = if tage < 0 { "ueberfaellig" } else if tage <= vorlauf { "bald" } else { "spaeter" };
    Stand { datum, tage, status }
}

fn rang(status: &str) -> u8 {
    match status { "ueberfaellig" => 0, "bald" => 1, "spaeter" => 2, _ => 3 }
}

/// Alle Fristen mit Stand, nach Dringlichkeit: überfällig, bald, später (jeweils nach Datum), zuletzt erledigte.
pub fn sortiert<'a>(liste: &'a [Value], heute: &str) -> Vec<(&'a Value, Stand)> {
    let mut v: Vec<(&Value, Stand)> = liste.iter().map(|e| (e, stand(e, heute))).collect();
    v.sort_by(|(ea, a), (eb, b)| {
        rang(a.status).cmp(&rang(b.status))
            .then_with(|| a.datum.cmp(&b.datum))
            .then_with(|| txt(ea, "name").to_lowercase().cmp(&txt(eb, "name").to_lowercase()))
    });
    v
}

#[derive(Debug, PartialEq)]
pub struct Fixkosten {
    pub pro_monat: f64,
    pub pro_jahr: f64,
    pub anzahl: usize,
}

/// Feste Kosten der wiederkehrenden Fristen mit Betrag (ohne erledigte)
pub fn fixkosten(liste: &[Value]) -> Fixkosten {
    let (mut pro_monat, mut anzahl) = (0.0, 0);
    for e in liste {
        let (m, betrag) = (monate(e), zahl(e, "betrag").unwrap_or(0.0));
        if m == 0 || betrag == 0.0 || e.get("fertig").and_then(Value::as_bool) == Some(true) { continue; }
        pro_monat += betrag / m as f64;
        anzahl += 1;
    }
    Fixkosten { pro_monat, pro_jahr: pro_monat * 12.0, anzahl }
}

/// „heute“, „morgen“, „in 5 Tagen“, „seit 3 Tagen überfällig“
pub fn wann_text(tage: i64) -> String {
    match tage {
        0 => "heute".into(),
        1 => "morgen".into(),
        t if t > 1 => format!("in {t} Tagen"),
        t => format!("seit {} {} überfällig", -t, if t == -1 { "Tag" } else { "Tagen" }),
    }
}

pub fn rhythmus_text(m: i64) -> &'static str {
    RHYTHMEN.iter().find(|(x, _)| *x == m).map(|(_, n)| *n).unwrap_or("Einmalig")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rechnen_mit_monaten() {
        assert_eq!(plus_monate("2027-01-31", 1).unwrap(), "2027-02-28");
        assert_eq!(plus_monate("2028-01-31", 1).unwrap(), "2028-02-29"); // Schaltjahr
        assert_eq!(plus_monate("2026-11-15", 2).unwrap(), "2027-01-15");
        assert_eq!(plus_monate("2026-12-31", 24).unwrap(), "2028-12-31");
        assert_eq!(plus_monate("kaputt", 1), None);
    }

    #[test]
    fn wiederkehrende_rollen_von_selbst_vom_ursprung_aus() {
        let abo = json!({ "datum": "2026-01-31", "monate": 1 });
        assert_eq!(naechster_termin(&abo, "2026-01-31"), "2026-01-31"); // heute zählt noch
        assert_eq!(naechster_termin(&abo, "2026-02-01"), "2026-02-28");
        assert_eq!(naechster_termin(&abo, "2026-03-01"), "2026-03-31"); // der 31. bleibt der Anker
        assert_eq!(naechster_termin(&json!({ "datum": "2024-05-13", "monate": 24 }), "2026-11-25"), "2028-05-13");
        assert_eq!(naechster_termin(&json!({ "datum": "2026-01-01", "monate": 0 }), "2026-11-25"), "2026-01-01"); // einmalig bleibt stehen
        assert_eq!(naechster_termin(&json!({ "datum": "2026-12-24", "monate": 1 }), "2026-11-25"), "2026-12-24");
    }

    #[test]
    fn stand_ueberfaellig_bald_spaeter_erledigt() {
        let heute = "2026-12-10";
        assert_eq!(stand(&json!({ "datum": "2026-12-08" }), heute), Stand { datum: "2026-12-08".into(), tage: -2, status: "ueberfaellig" });
        assert_eq!(stand(&json!({ "datum": "2026-12-10" }), heute).status, "bald");
        assert_eq!(stand(&json!({ "datum": "2026-12-17" }), heute).status, "bald"); // genau 7 Tage
        assert_eq!(stand(&json!({ "datum": "2026-12-18" }), heute).status, "spaeter");
        assert_eq!(stand(&json!({ "datum": "2026-12-18", "erinnerung": 10 }), heute).status, "bald");
        assert_eq!(stand(&json!({ "datum": "2026-12-11", "erinnerung": 0 }), heute).status, "spaeter");
        assert_eq!(stand(&json!({ "datum": "2026-12-18", "erinnerung": null }), heute).status, "spaeter"); // null = Standard (7)
        assert_eq!(stand(&json!({ "datum": "2026-12-08", "fertig": true }), heute).status, "erledigt");
        assert_eq!(stand(&json!({ "datum": "2026-11-01", "monate": 1 }), heute).status, "spaeter");
        assert_eq!(stand(&json!({ "datum": "2026-11-12", "monate": 1 }), heute).datum, "2026-12-12");
    }

    #[test]
    fn sortierung_fixkosten_texte() {
        let heute = "2026-12-10";
        let liste = vec![
            json!({ "name": "Später", "datum": "2027-06-01" }), json!({ "name": "Erledigt", "datum": "2026-12-01", "fertig": true }),
            json!({ "name": "Bald", "datum": "2026-12-12" }), json!({ "name": "Alt", "datum": "2026-12-01" }),
        ];
        let namen: Vec<String> = sortiert(&liste, heute).iter().map(|(e, _)| txt(e, "name")).collect();
        assert_eq!(namen, ["Alt", "Bald", "Später", "Erledigt"]);
        let k = fixkosten(&[
            json!({ "monate": 1, "betrag": 10 }), json!({ "monate": 12, "betrag": 120 }), json!({ "monate": 3, "betrag": 30 }),
            json!({ "monate": 0, "betrag": 99 }), json!({ "monate": 1 }), json!({ "monate": 1, "betrag": 50, "fertig": true }),
        ]);
        assert_eq!(k, Fixkosten { pro_monat: 30.0, pro_jahr: 360.0, anzahl: 3 });
        let texte: Vec<String> = [0, 1, 2, 5, -1, -3].into_iter().map(wann_text).collect();
        assert_eq!(texte, ["heute", "morgen", "in 2 Tagen", "in 5 Tagen", "seit 1 Tag überfällig", "seit 3 Tagen überfällig"]);
        assert_eq!(rhythmus_text(12), "Jährlich");
        assert_eq!(rhythmus_text(7), "Einmalig");
    }
}
