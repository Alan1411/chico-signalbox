// Statistiken: Serie aktiver Tage, Jahres-Heatmap, erledigte Aufgaben, Projekte nach Status, Fortschritt über die Zeit,
// wer was gemacht hat, Commits pro Projekt und Woche (web/seiten/statistik.js). Commits liefert der PC über den Server.
use super::uebersicht::zelle;
use crate::app::{sperre, Kontext};
use crate::diagramm::{balken_liste, heatmap, linien, saeulen, Serie};
use crate::format::{datum, tag_key, zahl};
use crate::sprache::t;
use crate::theme;
use chrono::{DateTime, Datelike, Duration, Local, NaiveDate};
use eframe::egui::{self, Color32, Ui};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex};
use std::time::{Duration as Dauer, Instant};

const WOCHEN: usize = 12;
const FARBEN: [u32; 10] = [0x818cf8, 0x34d399, 0xf472b6, 0xfbbf24, 0x60a5fa, 0xe07a5f, 0xa78bfa, 0x2dd4bf, 0xf87171, 0x94a3b8];
const STATUS: [(&str, &str); 5] = [("idee", "Idee"), ("läuft", "Läuft"), ("pausiert", "Pausiert"), ("wartet", "Wartet"), ("fertig", "Fertig")];

#[derive(Default)]
pub struct Zustand {
    st: Arc<Mutex<Option<Value>>>,
    zuletzt: Option<Instant>,
}

fn farbe(i: usize) -> Color32 {
    let h = FARBEN[i % FARBEN.len()];
    Color32::from_rgb((h >> 16) as u8, (h >> 8) as u8, h as u8)
}

fn montag(d: NaiveDate) -> NaiveDate {
    d - Duration::days(d.weekday().num_days_from_monday() as i64)
}
fn schluessel(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}
fn lokal_tag(iso: &str) -> Option<String> {
    DateTime::parse_from_rfc3339(iso).ok().map(|d| tag_key(d.with_timezone(&Local)))
}
fn kalenderwoche(d: NaiveDate) -> u32 {
    d.iso_week().week()
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    k.tokens_anfordern();
    if z.zuletzt.is_none_or(|t| t.elapsed() > Dauer::from_secs(120)) {
        z.zuletzt = Some(Instant::now());
        let slot = z.st.clone();
        k.aufruf(|a| a.get("/api/statistik"), move |j| *sperre(&slot) = Some(j));
    }
    let st = sperre(&z.st).clone();
    if let Some(f) = st.as_ref().and_then(|s| s.get("fehler")).and_then(Value::as_str) { theme::fehlerbox(ui, &format!("Git-Statistik: {f}")); }
    if let Some(h) = st.as_ref().and_then(|s| s.get("hinweis")).and_then(Value::as_str) { theme::hinweisbox(ui, &format!("Git-Statistik: {h}")); }

    let heute = Local::now().date_naive();
    // erledigte Aufgaben je Tag
    let mut erledigt: HashMap<String, f64> = HashMap::new();
    for p in &k.d.projekte {
        for a in p.aufgaben.iter().filter(|a| a.fertig) {
            if let Some(t) = a.erledigt.as_deref().and_then(lokal_tag) { *erledigt.entry(t).or_default() += 1.0; }
        }
    }
    // Commits je Tag und je Projekt/Woche
    let mut commits: HashMap<String, f64> = HashMap::new();
    let mut commits_pw: BTreeMap<String, HashMap<String, f64>> = BTreeMap::new();
    let wochen: Vec<NaiveDate> = (0..WOCHEN).rev().map(|i| montag(heute) - Duration::days(7 * i as i64)).collect();
    for (pid, tage) in st.as_ref().and_then(|s| s.get("commits")).and_then(Value::as_object).into_iter().flatten() {
        for (tag, n) in tage.as_object().into_iter().flatten() {
            let n = n.as_f64().unwrap_or(0.0);
            *commits.entry(tag.clone()).or_default() += n;
            if let Ok(d) = NaiveDate::parse_from_str(tag, "%Y-%m-%d") {
                if montag(d) >= wochen[0] { *commits_pw.entry(pid.clone()).or_default().entry(schluessel(montag(d))).or_default() += n; }
            }
        }
    }
    let sitzungen: HashMap<String, f64> = k.d.tokens.as_ref().and_then(|t| t.get("sitzungen")).and_then(Value::as_object).map(|o| o.iter().map(|(k, v)| (k.clone(), v.as_f64().unwrap_or(0.0))).collect()).unwrap_or_default();
    let mut aktiv: HashMap<String, f64> = HashMap::new();
    for quelle in [&commits, &erledigt, &sitzungen] { for (t, n) in quelle { *aktiv.entry(t.clone()).or_default() += n; } }
    let hat = |d: NaiveDate| aktiv.get(&schluessel(d)).copied().unwrap_or(0.0) > 0.0;
    let mut tag = heute;
    if !hat(tag) { tag -= Duration::days(1); } // heute zählt erst, wenn etwas passiert ist
    let mut streak = 0;
    while hat(tag) { streak += 1; tag -= Duration::days(1); }
    let (mut laengste, mut lauf) = (0, 0);
    let mut x = heute - Duration::days(365);
    while x <= heute { lauf = if hat(x) { lauf + 1 } else { 0 }; laengste = laengste.max(lauf); x += Duration::days(1); }
    let jahr_ab = schluessel(heute - Duration::days(365));
    let aktive_tage = aktiv.iter().filter(|(t, n)| **t >= jahr_ab && **n > 0.0).count();

    let spalten = ((ui.available_width() / 200.0).floor() as usize).clamp(1, 5);
    let breite = (ui.available_width() - 10.0 * (spalten as f32 - 1.0)) / spalten as f32 - 1.0;
    egui::Grid::new("stat_zellen").spacing([10.0, 10.0]).show(ui, |ui| {
        zelle(ui, breite, "Streak", Some((zahl(streak as f64), if streak == 1 { "Tag" } else { "Tage" })), "am Stück aktiv", None);
        if spalten == 1 { ui.end_row(); }
        zelle(ui, breite, "Längster Streak", Some((zahl(laengste as f64), "Tage")), "im letzten Jahr", None);
        if spalten <= 2 { ui.end_row(); }
        zelle(ui, breite, "Aktive Tage", Some((zahl(aktive_tage as f64), "")), "im letzten Jahr", None);
        if spalten <= 3 { ui.end_row(); }
        zelle(ui, breite, "Commits", Some((if st.is_some() { zahl(commits.values().sum()) } else { "…".into() }, "")), "im letzten Jahr", None);
        if spalten <= 4 { ui.end_row(); }
        zelle(ui, breite, "Erledigte Aufgaben", Some((zahl(erledigt.values().sum()), "")), "insgesamt", None);
        ui.end_row();
    });
    ui.add_space(10.0);

    // Jahres-Heatmap: Spalten = Wochen, Zeilen = Wochentage
    theme::karte(ui, "Aktivität im letzten Jahr (Commits + erledigte Aufgaben + KI-Sessions pro Tag)", |_| {}, |ui| {
        let anfang = montag(heute - Duration::days(364));
        let spalten_n = ((heute - anfang).num_days() / 7 + 1) as usize;
        let mut zeilen = vec![vec![0.0_f64; spalten_n]; 7];
        let mut monate: Vec<(usize, String)> = Vec::new();
        for c in 0..spalten_n {
            let montag_c = anfang + Duration::days(7 * c as i64);
            if montag_c.day() <= 7 { monate.push((c, t(["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"][montag_c.month0() as usize]))); }
            for r in 0..7 {
                let d = montag_c + Duration::days(r as i64);
                if d <= heute { zeilen[r][c] = aktiv.get(&schluessel(d)).copied().unwrap_or(0.0); }
            }
        }
        let namen: Vec<String> = ["Mo", "", "Mi", "", "Fr", "", "So"].iter().map(|s| if s.is_empty() { String::new() } else { t(s) }).collect();
        heatmap(ui, &zeilen, &namen, &monate, theme::p().ok, |r, c, w| {
            let d = schluessel(anfang + Duration::days(7 * c as i64 + r as i64));
            if w > 0.0 { t(&format!("{}: {} Commits, {} Aufgaben, {} Sessions", datum(&d), commits.get(&d).copied().unwrap_or(0.0), erledigt.get(&d).copied().unwrap_or(0.0), sitzungen.get(&d).copied().unwrap_or(0.0))) } else { t(&format!("{}: nichts", datum(&d))) }
        });
    });
    ui.add_space(10.0);

    let wochen_namen: Vec<String> = wochen.iter().map(|w| t(&format!("KW {}", kalenderwoche(*w)))).collect();
    ui.columns(2, |sp| {
        theme::karte(&mut sp[0], "Aufgaben erledigt pro Woche", |_| {}, |ui| {
            let werte: Vec<f64> = wochen.iter().map(|w| (0..7).map(|i| erledigt.get(&schluessel(*w + Duration::days(i))).copied().unwrap_or(0.0)).sum()).collect();
            if werte.iter().all(|n| *n == 0.0) { theme::leer(ui, "In den letzten 12 Wochen wurde noch keine Aufgabe abgehakt."); }
            else { saeulen(ui, 160.0, &wochen_namen, &[Serie { name: t("Erledigt"), farbe: theme::p().ok, werte }], |n| zahl(n)); }
        });
        theme::karte(&mut sp[1], "Projekte nach Status", |_| {}, |ui| {
            let z: Vec<_> = STATUS.iter().map(|(id, n)| (t(n), k.d.aktive_projekte().filter(|p| p.status == *id).count() as f64, theme::status_farbe(id))).collect();
            balken_liste(ui, &z, |n| zahl(n));
        });
    });
    ui.add_space(10.0);

    // Fortschritt über die Zeit (die 8 zuletzt geänderten Projekte) und wer was gemacht hat
    let mut reihen: Vec<(String, f64, Vec<(f64, f64)>)> = Vec::new(); // (Projekt-ID, letzte Zeit, Punkte)
    for p in k.d.aktive_projekte() {
        let mut punkte: Vec<(f64, f64)> = k.d.verlauf.iter().filter(|v| v.projekt.as_deref() == Some(&p.id)).filter_map(|v| {
            let f = v.daten.get("fortschritt").and_then(Value::as_f64)?;
            Some((DateTime::parse_from_rfc3339(&v.zeit).ok()?.timestamp() as f64, f))
        }).collect();
        if punkte.is_empty() { continue; }
        let letzte = punkte.last().map(|p| p.0).unwrap_or(0.0);
        punkte.push((Local::now().timestamp() as f64, p.fortschritt));
        reihen.push((p.id.clone(), letzte, punkte));
    }
    reihen.sort_by(|a, b| b.1.total_cmp(&a.1));
    reihen.truncate(8);
    ui.columns(2, |sp| {
        theme::karte(&mut sp[0], "Fortschritt über die Zeit (die 8 zuletzt geänderten Projekte)", |_| {}, |ui| {
            if reihen.is_empty() { theme::leer(ui, "Noch kein Fortschritt im Verlauf."); return; }
            let r: Vec<_> = reihen.iter().enumerate().map(|(i, (id, _, p))| (k.d.projekt(id).map(|p| p.name.clone()).unwrap_or_default(), farbe(i), p.clone())).collect();
            linien(ui, 170.0, &r, 100.0, |x| datum(&DateTime::from_timestamp(x as i64, 0).map(|d| d.to_rfc3339()).unwrap_or_default()).chars().take(6).collect(), |y| format!("{} %", y.round()));
        });
        theme::karte(&mut sp[1], "Wer hat was gemacht (Änderungen im Verlauf)", |_| {}, |ui| {
            let mut wer: HashMap<&str, f64> = HashMap::new();
            for v in &k.d.verlauf { *wer.entry(v.wer.as_str()).or_default() += 1.0; }
            if wer.is_empty() { theme::leer(ui, "Noch keine Änderungen."); return; }
            let z: Vec<_> = ["ich", "claude", "codex", "antigravity"].iter().map(|w| (theme::ki_name(w), wer.get(w).copied().unwrap_or(0.0), theme::ki_farbe(w))).collect();
            balken_liste(ui, &z, |n| zahl(n));
        });
    });
    ui.add_space(10.0);

    theme::karte(ui, "Commits pro Projekt und Woche", |_| {}, |ui| {
        if st.is_none() { ui.label(theme::klein(t("Lade …"))); return; }
        if commits_pw.is_empty() { theme::leer(ui, "Keine Commits in den letzten 12 Wochen (oder keine Projektordner mit Git)."); return; }
        let serien: Vec<Serie> = commits_pw.iter().enumerate().map(|(i, (pid, je_woche))| Serie {
            name: k.d.projekt(pid).map(|p| p.name.clone()).unwrap_or_else(|| pid.clone()), farbe: farbe(i),
            werte: wochen.iter().map(|w| je_woche.get(&schluessel(*w)).copied().unwrap_or(0.0)).collect(),
        }).collect();
        saeulen(ui, 190.0, &wochen_namen, &serien, |n| zahl(n));
    });
}
