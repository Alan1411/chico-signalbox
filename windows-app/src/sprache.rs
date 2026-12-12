// Mehrsprachigkeit (Deutsch als Quelltext, English, Polski): Wörterbuch aus windows-app/sprachen.json.
// Wie in web/sprache.js bleibt Deutsch im Code; t() übersetzt beim Anzeigen (exakt oder mit {}-Platzhaltern).
use std::collections::HashMap;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::OnceLock;

pub const SPRACHEN: [(&str, &str); 3] = [("de", "Deutsch"), ("en", "English"), ("pl", "Polski")];
const WOERTER_JSON: &str = include_str!("../sprachen.json");

static AKTUELLE_SPRACHE: AtomicU8 = AtomicU8::new(1); // Englisch ist der Standard

struct Woerterbuch {
    exakt: HashMap<String, [String; 2]>,
    muster: Vec<(Vec<String>, [String; 2])>,
}

fn sprach_index(code: &str) -> u8 {
    match code {
        "de" => 0,
        "pl" => 2,
        _ => 1,
    }
}

pub fn setzen(code: &str) {
    AKTUELLE_SPRACHE.store(sprach_index(code), Ordering::Relaxed);
}

pub fn aktuell() -> &'static str {
    match AKTUELLE_SPRACHE.load(Ordering::Relaxed) {
        0 => "de",
        2 => "pl",
        _ => "en",
    }
}

fn woerterbuch() -> &'static Woerterbuch {
    static WB: OnceLock<Woerterbuch> = OnceLock::new();
    WB.get_or_init(|| {
        let roh: HashMap<String, [String; 2]> = serde_json::from_str(WOERTER_JSON).expect("sprachen.json ist ungültig");
        let mut exakt = HashMap::new();
        let mut muster_roh: Vec<(usize, usize, Vec<String>, [String; 2])> = Vec::new();
        for (k, v) in roh {
            if k.contains("{}") {
                let teile: Vec<String> = k.split("{}").map(str::to_string).collect();
                let fest: usize = teile.iter().map(String::len).sum();
                muster_roh.push((fest, k.len(), teile, v));
            } else {
                exakt.insert(k, v);
            }
        }
        muster_roh.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
        let muster = muster_roh.into_iter().map(|(_, _, teile, v)| (teile, v)).collect();
        Woerterbuch { exakt, muster }
    })
}

fn muster_passt<'a>(teile: &[String], mut s: &'a str) -> Option<Vec<&'a str>> {
    let erste = &teile[0];
    let letzte = &teile[teile.len() - 1];
    if !s.starts_with(erste.as_str()) {
        return None;
    }
    s = &s[erste.len()..];
    if !s.ends_with(letzte.as_str()) {
        return None;
    }
    s = &s[..s.len() - letzte.len()];
    let mut gefangen = Vec::with_capacity(teile.len() - 1);
    for sep in &teile[1..teile.len() - 1] {
        let pos = s.find(sep.as_str())?;
        gefangen.push(&s[..pos]);
        s = &s[pos + sep.len()..];
    }
    gefangen.push(s);
    Some(gefangen)
}

fn einsetzen(ziel: &str, werte: &[String]) -> String {
    let mut aus = String::with_capacity(ziel.len() + werte.iter().map(String::len).sum::<usize>());
    let mut teile = ziel.split("{}");
    if let Some(erstes) = teile.next() {
        aus.push_str(erstes);
    }
    for (i, rest) in teile.enumerate() {
        if let Some(w) = werte.get(i) {
            aus.push_str(w);
        }
        aus.push_str(rest);
    }
    aus
}

fn kern(wb: &Woerterbuch, lang: usize, s: &str) -> String {
    if let Some(direkt) = wb.exakt.get(s) {
        return direkt[lang].clone();
    }
    for (teile, ziel) in &wb.muster {
        if let Some(gefangen) = muster_passt(teile, s) {
            let teile_ueb: Vec<String> = gefangen
                .into_iter()
                .map(|g| if g.len() < s.len() { kern(wb, lang, g) } else { g.to_string() })
                .collect();
            return einsetzen(&ziel[lang], &teile_ueb);
        }
    }
    if s.contains(" · ") {
        return s.split(" · ").map(|teil| kern(wb, lang, teil)).collect::<Vec<_>>().join(" · ");
    }
    s.to_string()
}

pub fn uebersetzen_mit(code: &str, s: &str) -> String {
    let idx = sprach_index(code);
    if idx == 0 || s.is_empty() {
        return s.to_string();
    }
    let trim_start = s.trim_start();
    let vorn = &s[..s.len() - trim_start.len()];
    let mitte = trim_start.trim_end();
    if mitte.is_empty() {
        return s.to_string();
    }
    let hinten = &trim_start[mitte.len()..];
    let u = kern(woerterbuch(), (idx - 1) as usize, mitte);
    if u == mitte { s.to_string() } else { format!("{vorn}{u}{hinten}") }
}

pub fn t(s: &str) -> String {
    uebersetzen_mit(aktuell(), s)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn woerterbuch_wird_geladen() {
        let wb = woerterbuch();
        assert!(!wb.exakt.is_empty());
        assert!(!wb.muster.is_empty());
    }

    #[test]
    fn exakte_uebersetzung() {
        assert_eq!(uebersetzen_mit("de", "Einstellungen"), "Einstellungen");
        assert_eq!(uebersetzen_mit("en", "Einstellungen"), "Settings");
        assert_eq!(uebersetzen_mit("pl", "Einstellungen"), "Ustawienia");
        assert_eq!(uebersetzen_mit("en", "  Abmelden\n"), "  Sign out\n");
        assert_eq!(uebersetzen_mit("pl", "Schließen"), "Zamknij");
        assert_eq!(uebersetzen_mit("pl", "Unbekannter Projektname"), "Unbekannter Projektname");
    }

    #[test]
    fn muster_uebersetzung() {
        assert_eq!(uebersetzen_mit("en", "5 offene Aufgaben"), "5 open tasks");
        assert_eq!(uebersetzen_mit("pl", "5 offene Aufgaben"), "5 otwarte zadania");
        assert_eq!(
            uebersetzen_mit("en", "Version 0.4.0 ist da (du hast 0.3.15)."),
            "Version 0.4.0 is available (you have 0.3.15)."
        );
        assert_eq!(
            uebersetzen_mit("pl", "Letzte Aktivität vor 3 Tagen · angelegt 01.12.2026"),
            "Ostatnia aktywność 3 dni temu · utworzono 01.12.2026"
        );
        assert_eq!(
            uebersetzen_mit("en", "Claude: Tageslimit zu 85 % erreicht (850 von 1.000)"),
            "Claude: Daily limit at 85 % (850 of 1.000)"
        );
    }
}
