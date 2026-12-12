// Zahlen und Zeiten auf Deutsch (wie web/util.js). Gespeichert wird ISO-UTC, angezeigt wird die Ortszeit im Format TT.MM.JJJJ.
use chrono::{DateTime, Datelike, Local, NaiveDate, Timelike};

pub fn zahl(n: f64) -> String {
    let s = format!("{}", n.round() as i64);
    let (vorzeichen, ziffern) = s.strip_prefix('-').map(|z| ("-", z)).unwrap_or(("", &s));
    let mut aus = String::new();
    for (i, c) in ziffern.chars().enumerate() {
        if i > 0 && (ziffern.len() - i) % 3 == 0 {
            aus.push('.');
        }
        aus.push(c);
    }
    format!("{vorzeichen}{aus}")
}

pub fn dezimal(n: f64, stellen: usize) -> String {
    format!("{:.*}", stellen, n).replace('.', ",")
}

/// 12.345 → ("12", "Tsd."), 3.400.000 → ("3,4", "Mio."), 999 → ("999", "")
pub fn kurz_teile(n: f64) -> (String, &'static str) {
    let a = n.abs();
    if a >= 1e9 { (dezimal(n / 1e9, 1), "Mrd.") }
    else if a >= 1e6 { (dezimal(n / 1e6, 1), "Mio.") }
    else if a >= 1e4 { (zahl(n / 1e3), "Tsd.") }
    else { (zahl(n), "") }
}

/// wie `kurz` in util.js: "3,4 Mio."
pub fn kurz(n: f64) -> String {
    let (z, e) = kurz_teile(n);
    if e.is_empty() { z } else { format!("{z} {}", crate::sprache::t(e)) }
}

pub fn prozent(n: f64) -> String {
    format!("{} %", dezimal(n, 0))
}

pub fn euro(n: f64) -> String {
    format!("{} €", dezimal(n, if n.abs() < 10.0 { 2 } else { 0 }))
}

fn lokal(iso: &str) -> Option<DateTime<Local>> {
    DateTime::parse_from_rfc3339(iso).ok().map(|d| d.with_timezone(&Local))
}

/// ISO-Zeit oder reines Datum (JJJJ-MM-TT) → TT.MM.JJJJ
pub fn datum(iso: &str) -> String {
    if let Ok(d) = NaiveDate::parse_from_str(iso, "%Y-%m-%d") {
        return format!("{:02}.{:02}.{}", d.day(), d.month(), d.year());
    }
    lokal(iso).map(|d| format!("{:02}.{:02}.{}", d.day(), d.month(), d.year())).unwrap_or_else(|| "–".into())
}

pub fn datum_zeit(iso: &str) -> String {
    lokal(iso).map(|d| format!("{}, {:02}:{:02}", datum(iso), d.hour(), d.minute())).unwrap_or_else(|| "–".into())
}

pub fn relativ(iso: &str) -> String {
    let Some(d) = lokal(iso) else { return "–".into() };
    let s = (Local::now() - d).num_seconds();
    match s {
        i64::MIN..=59 => crate::sprache::t("gerade eben"),
        60..=3599 => crate::sprache::t(&format!("vor {} Min.", s / 60)),
        3600..=86399 => crate::sprache::t(&format!("vor {} Std.", s / 3600)),
        86400..=604799 => if s / 86400 == 1 { crate::sprache::t("gestern") } else { crate::sprache::t(&format!("vor {} Tagen", s / 86400)) },
        _ => datum(iso),
    }
}

/// Lokaler Tag als JJJJ-MM-TT (wie tagKey in util.js)
pub fn tag_key(d: DateTime<Local>) -> String {
    format!("{}-{:02}-{:02}", d.year(), d.month(), d.day())
}

pub fn uhrzeit() -> String {
    let n = Local::now();
    format!("{:02}:{:02}", n.hour(), n.minute())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn zahlen_deutsch() {
        assert_eq!(zahl(1234567.0), "1.234.567");
        assert_eq!(zahl(-1200.0), "-1.200");
        assert_eq!(zahl(0.0), "0");
        assert_eq!(kurz(3_400_000.0), format!("3,4 {}", crate::sprache::t("Mio.")));
        assert_eq!(kurz(12_345.0), format!("12 {}", crate::sprache::t("Tsd.")));
        assert_eq!(kurz(999.0), "999");
        assert_eq!(prozent(42.4), "42 %");
        assert_eq!(euro(3.5), "3,50 €");
        assert_eq!(euro(120.0), "120 €");
    }
    #[test]
    fn datum_deutsch() {
        assert_eq!(datum("2026-10-25"), "25.10.2026");
        assert_eq!(datum("kaputt"), "–");
    }
}
