// Token-Verbrauch aus /api/tokens (die Zusammenfassung des Servers). Eine Zeile je Tag, Stunde, KI, Modell, Projekt:
// [tag, stunde, ki, modell, projekt, input, output, cacheWrite, cacheRead, anfragen]  (wie T in web/util.js)
use crate::format::tag_key;
use chrono::{Datelike, Duration, Local};
use serde_json::Value;
use std::collections::HashMap;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Zeile {
    pub tag: String,
    pub stunde: usize,
    pub ki: String,
    pub modell: String,
    pub projekt: String,
    pub input: f64,
    pub output: f64,
    pub cache_schreiben: f64,
    pub cache_lesen: f64,
    pub anfragen: f64,
}
impl Zeile {
    pub fn summe(&self) -> f64 {
        self.input + self.output + self.cache_schreiben + self.cache_lesen
    }
}

pub fn zeilen(t: &Value) -> Vec<Zeile> {
    let z = |r: &[Value], i: usize| r.get(i).and_then(Value::as_f64).unwrap_or(0.0);
    let s = |r: &[Value], i: usize| r.get(i).and_then(Value::as_str).unwrap_or("").to_string();
    t.get("zeilen").and_then(Value::as_array).map(|a| {
        a.iter().filter_map(Value::as_array).map(|r| Zeile {
            tag: s(r, 0), stunde: z(r, 1) as usize, ki: s(r, 2), modell: s(r, 3), projekt: s(r, 4),
            input: z(r, 5), output: z(r, 6), cache_schreiben: z(r, 7), cache_lesen: z(r, 8), anfragen: z(r, 9),
        }).collect()
    }).unwrap_or_default()
}

/// Kosten in Euro für eine Zeile (Preis pro 1 Mio. Tokens, längster passender Modell-Anfang). None = kein Preis eingetragen.
pub fn kosten(z: &Zeile, einstellungen: &Value) -> Option<f64> {
    let preise = einstellungen.get("preise")?.as_object()?;
    let schluessel = preise.keys().filter(|p| z.modell.starts_with(p.as_str())).max_by_key(|p| p.len())?;
    let p = &preise[schluessel];
    let f = |n: &str| p.get(n).and_then(Value::as_f64).unwrap_or(0.0);
    let kurs = if p.get("waehrung").and_then(Value::as_str) == Some("USD") { einstellungen.get("usdZuEur").and_then(Value::as_f64).filter(|k| *k > 0.0).unwrap_or(0.86) } else { 1.0 };
    Some((z.input * f("input") + z.output * f("output") + z.cache_schreiben * f("cacheWrite") + z.cache_lesen * f("cacheRead")) * kurs / 1e6)
}

#[derive(Default, Debug)]
pub struct Verbrauch {
    pub heute: f64,
    pub woche: f64,
    pub vorwoche: f64,
    /// KI → (heute, woche)
    pub ki: HashMap<String, (f64, f64)>,
}

/// Verbrauch heute, diese Woche (Montag bis heute) und die gleiche Spanne der Vorwoche (wie `verbrauch` in util.js)
pub fn verbrauch(zeilen: &[Zeile]) -> Verbrauch {
    let jetzt = Local::now();
    let heute = tag_key(jetzt);
    let wochenstart = jetzt - Duration::days(jetzt.weekday().num_days_from_monday() as i64);
    let ws = tag_key(wochenstart);
    let vws = tag_key(wochenstart - Duration::days(7));
    let vwe = tag_key(jetzt - Duration::days(7));
    let mut v = Verbrauch::default();
    for z in zeilen {
        let n = z.summe();
        let k = v.ki.entry(z.ki.clone()).or_default();
        if z.tag == heute { v.heute += n; k.0 += n; }
        if z.tag >= ws { v.woche += n; k.1 += n; }
        if z.tag >= vws && z.tag <= vwe { v.vorwoche += n; }
    }
    v
}

pub struct Warnung {
    pub ki: String,
    pub art: &'static str,
    pub wert: f64,
    pub limit: f64,
    pub anteil: f64,
}
impl Warnung {
    pub fn rot(&self) -> bool {
        self.anteil >= 1.0
    }
}

/// Limits aus den Einstellungen (einstellungen.limits.<ki>.tag|woche): ab 80 % gelb, ab 100 % rot
pub fn limit_warnungen(v: &Verbrauch, einstellungen: &Value) -> Vec<Warnung> {
    let mut w = Vec::new();
    let Some(limits) = einstellungen.get("limits").and_then(Value::as_object) else { return w };
    for (ki, l) in limits {
        for (art, name) in [("tag", "Tageslimit"), ("woche", "Wochenlimit")] {
            let limit = l.get(art).and_then(Value::as_f64).unwrap_or(0.0);
            if limit <= 0.0 { continue; }
            let wert = v.ki.get(ki).map(|k| if art == "tag" { k.0 } else { k.1 }).unwrap_or(0.0);
            let anteil = wert / limit;
            if anteil >= 0.8 {
                w.push(Warnung { ki: ki.clone(), art: name, wert, limit, anteil });
            }
        }
    }
    w
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn zeilen_und_verbrauch() {
        let heute = tag_key(Local::now());
        let t = json!({ "zeilen": [
            [heute, 10, "claude", "m", "p1", 100, 50, 10, 40, 3],
            [heute, 11, "codex", "m", "p2", 1, 2, 3, 4, 1],
            ["2000-01-01", 1, "claude", "m", "p1", 999, 0, 0, 0, 1],
        ] });
        let z = zeilen(&t);
        assert_eq!(z.len(), 3);
        assert_eq!(z[0].summe(), 200.0);
        let v = verbrauch(&z);
        assert_eq!(v.heute, 210.0);
        assert_eq!(v.ki["claude"].0, 200.0);
        assert!(v.woche >= v.heute);
    }
    #[test]
    fn kosten_mit_laengstem_modellanfang_und_waehrung() {
        let einst = json!({ "usdZuEur": 0.5, "preise": {
            "claude-opus": { "input": 10.0, "output": 0.0, "cacheWrite": 0.0, "cacheRead": 0.0, "waehrung": "USD" },
            "claude-opus-5": { "input": 4.0, "output": 20.0, "cacheWrite": 0.0, "cacheRead": 1.0, "waehrung": "EUR" } } });
        let z = Zeile { modell: "claude-opus-5-5".into(), input: 1e6, output: 1e6, cache_lesen: 2e6, ..Default::default() };
        assert_eq!(kosten(&z, &einst), Some(4.0 + 20.0 + 2.0)); // der längere Anfang „claude-opus-5“ gewinnt, EUR ohne Umrechnung
        let z2 = Zeile { modell: "claude-opus-4".into(), input: 1e6, ..Default::default() };
        assert_eq!(kosten(&z2, &einst), Some(5.0)); // USD mit Kurs 0,5
        assert_eq!(kosten(&Zeile { modell: "gpt-x".into(), ..Default::default() }, &einst), None);
    }
    #[test]
    fn warnung_ab_80_prozent() {
        let mut v = Verbrauch::default();
        v.ki.insert("codex".into(), (0.0, 85.0));
        let w = limit_warnungen(&v, &json!({ "limits": { "codex": { "tag": null, "woche": 100 }, "claude": { "tag": 5, "woche": null } } }));
        assert_eq!(w.len(), 1);
        assert!(!w[0].rot());
        v.ki.insert("codex".into(), (0.0, 120.0));
        assert!(limit_warnungen(&v, &json!({ "limits": { "codex": { "woche": 100 } } }))[0].rot());
    }
}
