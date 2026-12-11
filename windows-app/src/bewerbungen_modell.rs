// Die Regeln der Bewerbungen: was als Nächstes zu tun ist, Kennzahlen, Nachfrage-Mail. Dieselben Regeln wie
// web/bewerbungen-modell.js (dort sind sie mit Tests abgesichert; hier prüfen die Tests dieselben Fälle).
use chrono::{Datelike, NaiveDate, Weekday};
use serde_json::Value;

pub const STATUS: [&str; 7] = ["Offen", "Rückfrage", "Gespräch", "Zusage", "Absage", "Geplant", "Zurückgezogen"];
pub const HAUPT_STATUS: [&str; 5] = ["Offen", "Rückfrage", "Gespräch", "Zusage", "Absage"];
pub const ARTEN: [&str; 5] = ["Praktikum", "Ausbildung", "Minijob", "Ferienjob", "Sonstiges"];
pub const EREIGNIS_ARTEN: [&str; 7] = ["Gesendet", "Bestätigung", "Nachgefragt", "Antwort", "Gespräch", "Status", "Notiz"];
pub const ABGESCHLOSSEN: [&str; 2] = ["Absage", "Zurückgezogen"];
pub const NACHFASS_TAGE: i64 = 14;

pub fn txt(e: &Value, feld: &str) -> String {
    match e.get(feld) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn tag(iso: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(iso.get(..10)?, "%Y-%m-%d").ok()
}
/// Ganze Tage von `von` bis `bis` (negativ, wenn `bis` früher liegt); None bei fehlendem Datum.
pub fn tage_zwischen(von: &str, bis: &str) -> Option<i64> {
    Some((tag(bis)? - tag(von)?).num_days())
}
pub fn deutsch(iso: &str) -> String {
    tag(iso).map(|d| format!("{:02}.{:02}.{}", d.day(), d.month(), d.year())).unwrap_or_default()
}
/// „Sa 28.11.2026, 10:00 Uhr“ aus JJJJ-MM-TT oder JJJJ-MM-TTTHH:MM
pub fn termin_text(t: &str) -> String {
    let Some(d) = tag(t) else { return t.to_string() };
    let wt = match d.weekday() { Weekday::Mon => "Mo", Weekday::Tue => "Di", Weekday::Wed => "Mi", Weekday::Thu => "Do", Weekday::Fri => "Fr", Weekday::Sat => "Sa", Weekday::Sun => "So" };
    let uhr = t.split_once('T').map(|(_, u)| format!(", {u} Uhr")).unwrap_or_default();
    format!("{wt} {}{uhr}", deutsch(t))
}
/// „heute“, „gestern“, „vor 5 Tagen“, „in 3 Tagen“
pub fn vor(tag_iso: &str, heute: &str) -> String {
    match tage_zwischen(tag_iso, heute) {
        None => String::new(),
        Some(0) => "heute".into(),
        Some(1) => "gestern".into(),
        Some(t) if t < 0 => format!("in {} Tagen", -t),
        Some(t) => format!("vor {t} Tagen"),
    }
}
fn tage(n: i64) -> String {
    format!("{n} {}", if n == 1 { "Tag" } else { "Tage" })
}

// ---------- Ist die Bewerbung angekommen? ----------
fn ereignis_liste(e: &Value) -> &[Value] {
    e.get("ereignisse").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[])
}
/// Neuestes Ereignis (nach Datum, am selben Tag das zuletzt eingetragene).
pub fn letztes_ereignis(e: &Value) -> Option<&Value> {
    ereignis_liste(e).iter().fold(None, |a, x| match a { Some(a) if txt(x, "datum") < txt(a, "datum") => Some(a), _ => Some(x) })
}
/// Datum der ersten Eingangsbestätigung (Ereignis „Bestätigung“, auch vom Praktikum-Check) oder "" (keine).
pub fn bestaetigt(e: &Value) -> String {
    ereignis_liste(e).iter().filter(|x| txt(x, "art") == "Bestätigung").map(|x| txt(x, "datum")).min().unwrap_or_default()
}
/// Abgeschickt, offen und noch gar nichts gehört (keine Bestätigung, keine Antwort).
pub fn ohne_rueckmeldung(e: &Value) -> bool {
    txt(e, "status") == "Offen" && !txt(e, "gesendet").is_empty() && txt(e, "antwort").is_empty()
        && !ereignis_liste(e).iter().any(|x| ["Bestätigung", "Antwort", "Gespräch"].contains(&txt(x, "art").as_str()))
}
/// Der Praktikum-Check trägt eine zurückgekommene Mail als Notiz „Mail unzustellbar: …“ ein; gilt, bis etwas Neueres im Verlauf steht.
pub fn unzustellbar(e: &Value) -> bool {
    letztes_ereignis(e).is_some_and(|l| txt(l, "art") == "Notiz" && txt(l, "text").starts_with("Mail unzustellbar"))
}

pub fn status_rang(s: &str) -> u8 {
    match s { "Gespräch" => 0, "Zusage" => 1, "Rückfrage" => 2, "Offen" => 3, "Geplant" => 4, "Absage" => 5, "Zurückgezogen" => 6, _ => 7 }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Schritt {
    /// termin | ergebnis | zusage | unzustellbar | rueckfrage | nachfassen | planung | warten
    pub art: &'static str,
    pub rang: u8,
    /// soll in „Jetzt dran“ erscheinen
    pub jetzt: bool,
    pub dringend: bool,
    pub datum: String,
    pub text: String,
}
fn schritt(art: &'static str, rang: u8, jetzt: bool, dringend: bool, datum: &str, text: String) -> Schritt {
    Schritt { art, rang, jetzt, dringend, datum: datum.to_string(), text }
}

/// Der nächste Schritt zu einer Bewerbung oder None (abgeschlossen).
pub fn naechster_schritt(e: &Value, heute: &str) -> Option<Schritt> {
    let status = txt(e, "status");
    if ABGESCHLOSSEN.contains(&status.as_str()) {
        return None;
    }
    let termin = txt(e, "termin");
    if !termin.is_empty() {
        if let Some(d) = tage_zwischen(heute, &termin) {
            if d >= 0 {
                let wann = match d { 0 => "Heute".to_string(), 1 => "Morgen".to_string(), _ => format!("In {d} Tagen") };
                return Some(schritt("termin", 0, true, d <= 2, &termin, format!("{wann}: Termin{}", if status == "Gespräch" { " (Gespräch)" } else { "" })));
            }
            if status == "Gespräch" {
                return Some(schritt("ergebnis", 1, true, true, &termin[..10], format!("Termin war vor {} Tagen: Ergebnis eintragen", -d)));
            }
        }
    }
    if status == "Zusage" { return Some(schritt("zusage", 2, true, true, "", "Zusage da: antworten und Einzelheiten klären".into())); }
    if status == "Geplant" { return Some(schritt("planung", 5, true, false, "", "Noch nicht abgeschickt".into())); }
    if unzustellbar(e) { return Some(schritt("unzustellbar", 2, true, true, "", "Mail kam nicht an: Adresse prüfen und neu schicken".into())); }
    let nachfassen = txt(e, "nachfassen");
    if !nachfassen.is_empty() {
        if let Some(d) = tage_zwischen(heute, &nachfassen) {
            if d <= 0 {
                let t = if d == 0 { "Heute nachfassen".to_string() } else { format!("Nachfassen überfällig ({})", tage(-d)) };
                return Some(schritt("nachfassen", 3, true, true, &nachfassen, t));
            }
            return Some(schritt("warten", 6, false, false, &nachfassen, format!("Nachfassen am {}", deutsch(&nachfassen))));
        }
    }
    if status == "Rückfrage" { return Some(schritt("rueckfrage", 2, true, true, "", "Rückfrage der Firma beantworten".into())); }
    let gesendet = txt(e, "gesendet");
    match tage_zwischen(&gesendet, heute) {
        None => Some(schritt("warten", 6, false, false, "", "Wartet auf Antwort".into())),
        Some(t) if t >= NACHFASS_TAGE => Some(schritt("nachfassen", 4, true, false, &gesendet, format!("{t} Tage ohne Antwort: nachfassen"))),
        Some(t) => Some(schritt("warten", 6, false, false, "", format!("Wartet auf Antwort ({})", tage(t)))),
    }
}

/// Alle Bewerbungen, die jetzt etwas brauchen: Termine nach Datum, Zusage, am längsten Wartende zuerst, Geplantes zuletzt.
pub fn erinnerungen<'a>(liste: &'a [Value], heute: &str) -> Vec<(&'a Value, Schritt)> {
    let mut v: Vec<(&Value, Schritt)> = liste.iter().filter_map(|e| naechster_schritt(e, heute).filter(|s| s.jetzt).map(|s| (e, s))).collect();
    let nr = |e: &Value| e.get("nr").and_then(Value::as_i64).unwrap_or(0);
    v.sort_by(|(ea, a), (eb, b)| a.rang.cmp(&b.rang).then_with(|| a.datum.cmp(&b.datum)).then_with(|| nr(ea).cmp(&nr(eb))));
    v
}

#[derive(Debug, PartialEq)]
pub struct Kennzahlen {
    pub abgeschickt: usize,
    pub beantwortet: usize,
    pub bestaetigt: usize,
    pub quote: Option<i64>,
    pub schnitt_tage: Option<i64>,
}
pub fn kennzahlen(liste: &[Value]) -> Kennzahlen {
    let abgeschickt = liste.iter().filter(|e| txt(e, "status") != "Geplant").count();
    let beantwortet = liste.iter().filter(|e| !["Offen", "Geplant"].contains(&txt(e, "status").as_str())).count();
    let zeiten: Vec<i64> = liste.iter().filter_map(|e| tage_zwischen(&txt(e, "gesendet"), &txt(e, "antwort"))).filter(|t| *t >= 0).collect();
    Kennzahlen {
        abgeschickt,
        beantwortet,
        bestaetigt: liste.iter().filter(|e| !bestaetigt(e).is_empty()).count(),
        quote: (abgeschickt > 0).then(|| (beantwortet as f64 / abgeschickt as f64 * 100.0).round() as i64),
        schnitt_tage: (!zeiten.is_empty()).then(|| (zeiten.iter().sum::<i64>() as f64 / zeiten.len() as f64).round() as i64),
    }
}

// ---------- Nachfrage-Mail ----------
pub fn anrede(ansprechpartner: &str) -> String {
    let n = ansprechpartner.trim();
    let (anrede, rest) = if let Some(r) = n.strip_prefix("Frau ").or_else(|| n.strip_prefix("frau ")) { ("Frau", r) } else if let Some(r) = n.strip_prefix("Herr ").or_else(|| n.strip_prefix("herr ")) { ("Herr", r) } else { return "Guten Tag".into() };
    match rest.split_whitespace().last() {
        Some(nachname) => format!("Guten Tag {anrede} {nachname}"),
        None => "Guten Tag".into(),
    }
}
/// Betreff und Text der Nachfrage. `absender` ist der Name unter der Mail (steht nicht im Code, die App fragt einmal danach).
pub fn nachfrage_mail(e: &Value, absender: &str) -> (String, String) {
    let gesendet = txt(e, "gesendet");
    let (wann, betreff) = if tag(&gesendet).is_some() {
        (format!("am {}", deutsch(&gesendet)), format!("Nachfrage zu meiner Bewerbung vom {}", deutsch(&gesendet)))
    } else {
        ("vor einiger Zeit".to_string(), "Nachfrage zu meiner Bewerbung".to_string())
    };
    let fuer = match txt(e, "art").as_str() { "Praktikum" => " für ein Praktikum", "Ausbildung" => " für einen Ausbildungsplatz", "Minijob" => " für den Minijob", "Ferienjob" => " für den Ferienjob", _ => "" };
    let zeitraum = txt(e, "zeitraum");
    let zeitraum = if zeitraum.is_empty() { String::new() } else { format!(" im Zeitraum {zeitraum}") };
    let text = format!(
        "{},\n\n{wann} habe ich Ihnen meine Bewerbung{fuer}{zeitraum} geschickt. Ich wollte kurz nachfragen, ob sie angekommen ist und ob es schon einen Stand gibt.\n\nIch freue mich über eine kurze Rückmeldung.\n\nMit freundlichen Grüßen\n{absender}",
        anrede(&txt(e, "ansprechpartner"))
    );
    (betreff, text.trim_end().to_string())
}

// ---------- Reiter ----------
// Wie in web/bewerbungen-modell.js: jede Bewerbung hat `reiter` = Id eines Reiters oder leer.
pub const REITER_ALLE: &str = "*";
pub const REITER_OHNE: &str = "-";

/// Id des Reiters einer Bewerbung; leer = ohne Reiter (auch wenn der Reiter inzwischen gelöscht wurde)
pub fn reiter_von(e: &Value, reiter: &[Value]) -> String {
    let id = txt(e, "reiter");
    if reiter.iter().any(|r| txt(r, "id") == id) { id } else { String::new() }
}

/// Gehört die Bewerbung zur Auswahl (REITER_ALLE, REITER_OHNE oder die Id eines Reiters)?
pub fn in_reiter(e: &Value, auswahl: &str, reiter: &[Value]) -> bool {
    auswahl == REITER_ALLE || reiter_von(e, reiter) == if auswahl == REITER_OHNE { "" } else { auswahl }
}

/// Zu „Praktikum Schule“ passt die Art „Praktikum“, zu „Ausbildung“ die Art „Ausbildung“ (für neue Bewerbungen)
pub fn art_zu_reiter(name: &str) -> &'static str {
    let n = name.to_lowercase();
    ARTEN.iter().find(|a| n.contains(&a.to_lowercase())).copied().unwrap_or("Praktikum")
}

/// Prozent-Kodierung für mailto:-Adressen (alles außer Buchstaben, Ziffern und - _ . ~)
pub fn kodieren(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const HEUTE: &str = "2026-11-25";
    fn e(nr: i64, felder: Value) -> Value {
        let mut b = json!({ "nr": nr, "firma": format!("F{nr}"), "status": "Offen", "gesendet": "", "termin": "", "nachfassen": "", "antwort": "" });
        for (k, v) in felder.as_object().unwrap() { b[k] = v.clone(); }
        b
    }
    fn art(felder: Value) -> &'static str { naechster_schritt(&e(1, felder), HEUTE).unwrap().art }

    #[test]
    fn reiter_auswahl_und_art() {
        let reiter = vec![json!({ "id": "r-a", "name": "A" })];
        let (mit, ohne, tot) = (json!({ "reiter": "r-a" }), json!({}), json!({ "reiter": "r-weg" }));
        let pruefe = |auswahl: &str| [&mit, &ohne, &tot].map(|e| in_reiter(e, auswahl, &reiter));
        assert_eq!(pruefe(REITER_ALLE), [true, true, true]);
        assert_eq!(pruefe(REITER_OHNE), [false, true, true]); // ein gelöschter Reiter zählt als „ohne“
        assert_eq!(pruefe("r-a"), [true, false, false]);
        assert_eq!(reiter_von(&tot, &reiter), "");
        assert_eq!(art_zu_reiter("Praktikum Schule"), "Praktikum");
        assert_eq!(art_zu_reiter("Ausbildung"), "Ausbildung");
        assert_eq!(art_zu_reiter("minijob"), "Minijob");
        assert_eq!(art_zu_reiter("Sommer"), "Praktikum");
    }

    #[test]
    fn tage_und_texte() {
        assert_eq!(tage_zwischen("2026-11-01", "2026-11-25"), Some(24));
        assert_eq!(tage_zwischen("2026-11-25", "2026-11-01"), Some(-24));
        assert_eq!(tage_zwischen("", "2026-11-01"), None);
        assert_eq!(tage_zwischen("2026-03-28", "2026-03-30"), Some(2));
        assert_eq!(termin_text("2026-11-28T10:00"), "Sa 28.11.2026, 10:00 Uhr");
        assert_eq!(termin_text("2026-11-28"), "Sa 28.11.2026");
        assert_eq!(vor("2026-11-20", HEUTE), "vor 5 Tagen");
        assert_eq!(vor("2026-11-24", HEUTE), "gestern");
        assert_eq!(vor("", HEUTE), "");
    }

    #[test]
    fn naechster_schritt_regeln() {
        assert!(naechster_schritt(&e(1, json!({ "status": "Absage" })), HEUTE).is_none());
        assert!(naechster_schritt(&e(1, json!({ "status": "Zurückgezogen", "termin": "2026-11-26" })), HEUTE).is_none());
        assert_eq!(naechster_schritt(&e(1, json!({ "termin": "2026-11-25T10:00" })), HEUTE).unwrap().text, "Heute: Termin");
        assert!(naechster_schritt(&e(1, json!({ "termin": "2026-11-26" })), HEUTE).unwrap().text.starts_with("Morgen"));
        assert!(!naechster_schritt(&e(1, json!({ "termin": "2026-11-28" })), HEUTE).unwrap().dringend);
        assert!(naechster_schritt(&e(1, json!({ "termin": "2026-11-27" })), HEUTE).unwrap().dringend);
        assert_eq!(art(json!({ "status": "Gespräch", "termin": "2026-11-20" })), "ergebnis");
        assert_eq!(art(json!({ "termin": "2026-11-20", "gesendet": "2026-11-24" })), "warten"); // alter Termin, aber kein Gespräch
        assert_eq!(art(json!({ "status": "Zusage" })), "zusage");
        assert_eq!(art(json!({ "status": "Rückfrage", "gesendet": "2026-11-20" })), "rueckfrage");
        assert_eq!(art(json!({ "status": "Geplant" })), "planung");
        assert_eq!(art(json!({ "gesendet": "2026-11-12" })), "warten"); // 13 Tage
        let n = naechster_schritt(&e(1, json!({ "gesendet": "2026-11-11" })), HEUTE).unwrap(); // 14 Tage
        assert_eq!((n.art, n.jetzt, n.text.as_str()), ("nachfassen", true, "14 Tage ohne Antwort: nachfassen"));
        assert_eq!(art(json!({ "gesendet": "2026-11-01", "nachfassen": "2026-11-30" })), "warten"); // eigenes Nachfass-Datum geht vor
        assert_eq!(naechster_schritt(&e(1, json!({ "gesendet": "2026-11-24", "nachfassen": "2026-11-24" })), HEUTE).unwrap().text, "Nachfassen überfällig (1 Tag)");
        assert_eq!(naechster_schritt(&e(1, json!({ "nachfassen": "2026-11-25" })), HEUTE).unwrap().text, "Heute nachfassen");
        assert!(!naechster_schritt(&e(1, json!({})), HEUTE).unwrap().jetzt); // nie gesendet, nichts eingetragen
    }

    #[test]
    fn erinnerungen_und_kennzahlen() {
        let liste = vec![
            e(1, json!({ "gesendet": "2026-11-24" })),
            e(2, json!({ "status": "Geplant" })),
            e(3, json!({ "gesendet": "2026-10-01" })),
            e(4, json!({ "gesendet": "2026-11-01" })),
            e(5, json!({ "status": "Gespräch", "termin": "2026-12-01T10:00" })),
            e(6, json!({ "status": "Gespräch", "termin": "2026-11-26T09:00" })),
            e(7, json!({ "status": "Zusage" })),
            e(8, json!({ "status": "Absage" })),
        ];
        let nrs: Vec<i64> = erinnerungen(&liste, HEUTE).iter().map(|(e, _)| e["nr"].as_i64().unwrap()).collect();
        assert_eq!(nrs, vec![6, 5, 7, 3, 4, 2]);
        let k = kennzahlen(&[
            e(1, json!({})), e(2, json!({ "status": "Geplant" })),
            e(3, json!({ "status": "Absage", "gesendet": "2026-11-01", "antwort": "2026-11-05" })),
            e(4, json!({ "status": "Gespräch", "gesendet": "2026-11-01", "antwort": "2026-11-04" })), e(5, json!({ "status": "Rückfrage" })),
        ]);
        assert_eq!(k, Kennzahlen { abgeschickt: 4, beantwortet: 3, bestaetigt: 0, quote: Some(75), schnitt_tage: Some(4) });
        assert_eq!(kennzahlen(&[]), Kennzahlen { abgeschickt: 0, beantwortet: 0, bestaetigt: 0, quote: None, schnitt_tage: None });
    }

    #[test]
    fn eingang_rueckmeldung_unzustellbar() {
        // dieselben Fälle wie in tests/bewerbungen.test.js
        let x = |datum: &str, art: &str, text: &str| json!({ "id": format!("{datum}{art}"), "datum": datum, "art": art, "text": text });
        let b = |felder: Value| {
            let mut v = json!({ "nr": 1, "firma": "F", "status": "Offen", "gesendet": "2026-11-29", "termin": "", "nachfassen": "", "antwort": "", "ereignisse": [] });
            for (k, w) in felder.as_object().unwrap() { v[k] = w.clone(); }
            v
        };
        assert_eq!(bestaetigt(&b(json!({}))), "");
        assert_eq!(bestaetigt(&json!({})), ""); // alter Eintrag ohne Ereignisse
        assert_eq!(bestaetigt(&b(json!({ "ereignisse": [x("2026-11-29", "Gesendet", "g"), x("2026-12-01", "Bestätigung", "b"), x("2026-11-30", "Bestätigung", "b")] }))), "2026-11-30");
        assert!(ohne_rueckmeldung(&b(json!({}))));
        assert!(ohne_rueckmeldung(&b(json!({ "ereignisse": [x("2026-11-30", "Nachgefragt", "n"), x("2026-11-30", "Notiz", "n")] }))));
        assert!(!ohne_rueckmeldung(&b(json!({ "ereignisse": [x("2026-11-30", "Bestätigung", "b")] }))));
        assert!(!ohne_rueckmeldung(&b(json!({ "ereignisse": [x("2026-11-30", "Antwort", "a")] }))));
        assert!(!ohne_rueckmeldung(&b(json!({ "antwort": "2026-11-30" }))));
        assert!(!ohne_rueckmeldung(&b(json!({ "status": "Absage" }))));
        assert!(!ohne_rueckmeldung(&b(json!({ "gesendet": "" }))));
        let weg = vec![x("2026-11-29", "Gesendet", "Gesendet"), x("2026-11-29", "Notiz", "Mail unzustellbar: „Undelivered Mail“")];
        let mit = |neu: Vec<Value>| { let mut l = weg.clone(); l.extend(neu); b(json!({ "ereignisse": l })) };
        assert_eq!(txt(letztes_ereignis(&mit(vec![])).unwrap(), "art"), "Notiz"); // am selben Tag zählt das zuletzt eingetragene
        assert!(unzustellbar(&mit(vec![])));
        let s = naechster_schritt(&mit(vec![]), "2026-12-01").unwrap();
        assert_eq!((s.art, s.jetzt, s.dringend, s.rang), ("unzustellbar", true, true, 2));
        assert!(!unzustellbar(&mit(vec![x("2026-11-29", "Gesendet", "Neu geschickt")])));
        assert!(!unzustellbar(&mit(vec![x("2026-11-30", "Notiz", "Adresse korrigiert")])));
        assert!(!unzustellbar(&b(json!({ "ereignisse": [x("2026-11-29", "Notiz", "Rückfrage: Mail unzustellbar?")] }))));
        let mut zu = mit(vec![]);
        zu["status"] = json!("Absage");
        assert!(naechster_schritt(&zu, "2026-12-01").is_none());
        let k = kennzahlen(&[b(json!({})), b(json!({ "ereignisse": [x("2026-11-30", "Bestätigung", "b")] })), b(json!({ "status": "Absage", "ereignisse": [x("2026-11-30", "Bestätigung", "b")] }))]);
        assert_eq!(k.bestaetigt, 2);
    }

    #[test]
    fn mail_text() {
        assert_eq!(anrede("Frau Erika Beispiel"), "Guten Tag Frau Beispiel");
        assert_eq!(anrede("herr Fatih Yüce"), "Guten Tag Herr Yüce");
        assert_eq!(anrede("Erika Beispiel"), "Guten Tag");
        assert_eq!(anrede(""), "Guten Tag");
        let (b, t) = nachfrage_mail(&json!({ "ansprechpartner": "Frau Erika Beispiel", "gesendet": "2026-10-02", "art": "Praktikum", "zeitraum": "22.02.–05.03.2027" }), "Max Beispiel");
        assert_eq!(b, "Nachfrage zu meiner Bewerbung vom 02.10.2026");
        assert!(t.starts_with("Guten Tag Frau Beispiel,\n\nam 02.10.2026 habe ich Ihnen meine Bewerbung für ein Praktikum im Zeitraum 22.02.–05.03.2027 geschickt."));
        assert!(t.ends_with("Mit freundlichen Grüßen\nMax Beispiel"));
        let (_, t) = nachfrage_mail(&json!({}), "");
        assert!(t.starts_with("Guten Tag,\n\nvor einiger Zeit habe ich Ihnen meine Bewerbung geschickt."));
        assert!(t.ends_with("Mit freundlichen Grüßen"));
        assert_eq!(kodieren("Betreff: ä & Co\n"), "Betreff%3A%20%C3%A4%20%26%20Co%0A");
    }
}
