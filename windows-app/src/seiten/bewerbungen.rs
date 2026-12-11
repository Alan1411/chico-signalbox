// Bewerbungen: oben „Jetzt dran“, darunter Liste oder Pipeline, rechts die Detailspalte mit Kontakt, Fristen, Verlauf und Notiz
// (wie web/seiten/bewerbungen.js; die Regeln stehen in bewerbungen_modell.rs).
use super::{auswahl, auswahl_roh, im_browser, mail_oeffnen, zweistufig};
use crate::app::{sperre, Kontext};
use crate::bewerbungen_modell::*;
use crate::format::{datum, tag_key};
use crate::sprache::t;
use crate::{speicher, theme};
use eframe::egui::{self, Align2, Color32, RichText, Sense, Ui, Vec2};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

const TEXTFELDER: [&str; 17] = [
    "nr", "firma", "bereich", "ansprechpartner", "strasse", "ort", "email", "gesendet", "status", "notiz", "art", "zeitraum", "telefon", "webseite", "antwort", "termin", "nachfassen",
];
const SORT: [(&str, &str); 5] = [("relevanz", "Wichtigste zuerst"), ("nr", "Nr"), ("firma", "Firma"), ("gesendet", "Gesendet"), ("status", "Status")];

fn farbe(s: &str) -> Color32 {
    let p = theme::p();
    match s {
        "Offen" => p.warn,
        "Rückfrage" => theme::status_farbe("wartet"),
        "Gespräch" => theme::status_farbe("fertig"),
        "Zusage" => p.ok,
        "Absage" => p.danger,
        _ => theme::status_farbe("idee"),
    }
}
fn ereignis_farbe(art: &str) -> Color32 {
    let p = theme::p();
    match art {
        "Bestätigung" | "Gespräch" => theme::status_farbe("fertig"),
        "Nachgefragt" => theme::status_farbe("wartet"),
        "Antwort" => p.ok,
        "Status" => p.warn,
        _ => p.text3,
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Ansicht {
    Liste,
    Pipeline,
}

pub struct Zustand {
    ansicht: Ansicht,
    filter: String,
    suche: String,
    art: String,
    sort: String,
    sel: Option<String>,
    editor: Option<(String, Map<String, Value>)>,
    alle_jetzt: bool,
    ereignis: (String, String, String),
    loeschen: Option<String>,
    absender: String,
    puffer: HashMap<String, String>,
    /// Eine neu angelegte Bewerbung wird nach dem Speichern gleich geöffnet (der Server antwortet im Hintergrund-Thread)
    neu_gewaehlt: Arc<Mutex<Option<String>>>,
    /// Auswahl der Reiter: REITER_ALLE, REITER_OHNE oder die Id eines Reiters
    reiter_sel: String,
    /// Eingabefeld „neuer Reiter“ (None = zu) und Umbenennen (Id, neuer Name)
    reiter_neu: Option<String>,
    reiter_bearb: Option<(String, String)>,
    reiter_loeschen: Option<String>,
    verschiebe_ziel: String,
    /// Ein neu angelegter Reiter wird nach der Antwort des Servers gleich gewählt
    reiter_gewaehlt: Arc<Mutex<Option<String>>>,
    #[cfg_attr(not(debug_assertions), allow(dead_code))] // beide Felder gibt es nur für den Testmodus der Debug-Builds
    test_init: bool,
    /// nur zum Testen (KZ_APP_BW=scroll:kontakt|verlauf): scrollt die Seite zu diesem Abschnitt der Detailspalte
    #[cfg_attr(not(debug_assertions), allow(dead_code))]
    scroll_ziel: Option<String>,
}
impl Default for Zustand {
    fn default() -> Self {
        Zustand {
            ansicht: Ansicht::Liste, filter: "aktiv".into(), suche: String::new(), art: String::new(), sort: "relevanz".into(), sel: None, editor: None, alle_jetzt: false,
            ereignis: ("Notiz".into(), String::new(), String::new()), loeschen: None, absender: speicher::absender_lesen(), puffer: HashMap::new(),
            neu_gewaehlt: Arc::new(Mutex::new(None)), reiter_sel: REITER_ALLE.into(), reiter_neu: None, reiter_bearb: None, reiter_loeschen: None,
            verschiebe_ziel: String::new(), reiter_gewaehlt: Arc::new(Mutex::new(None)), test_init: false, scroll_ziel: None,
        }
    }
}

fn passt(e: &Value, q: &str) -> bool {
    TEXTFELDER.iter().any(|f| *f != "nr" && txt(e, f).to_lowercase().contains(q))
        || e.get("ereignisse").and_then(Value::as_array).is_some_and(|l| l.iter().any(|x| txt(x, "text").to_lowercase().contains(q)))
}
fn ereignisse(e: &Value) -> Vec<&Value> {
    let mut v: Vec<&Value> = e.get("ereignisse").and_then(Value::as_array).map(|l| l.iter().collect()).unwrap_or_default();
    v.sort_by(|a, b| txt(b, "datum").cmp(&txt(a, "datum")));
    v
}
fn nr(e: &Value) -> i64 {
    e.get("nr").and_then(Value::as_i64).unwrap_or(0)
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    #[cfg(debug_assertions)]
    if !z.test_init {
        // nur zum Testen: KZ_APP_BW=pipeline,sel:<Teil der Firma>,editor,alle
        z.test_init = true;
        for t in std::env::var("KZ_APP_BW").unwrap_or_default().split(',') {
            match t.split_once(':') {
                None if t == "pipeline" => z.ansicht = Ansicht::Pipeline,
                None if t == "alle" => z.filter = "alle".into(),
                None if t == "editor" => z.editor = Some((String::new(), neue_werte())),
                Some(("sel", teil)) => z.sel = k.d.bewerbungen.iter().find(|e| txt(e, "firma").contains(teil)).map(|e| txt(e, "id")),
                Some(("scroll", ziel)) => z.scroll_ziel = Some(ziel.to_string()),
                Some(("filter", f)) => z.filter = f.to_string(), // z. B. filter:bestaetigt
                Some(("reiter", id)) => z.reiter_sel = id.to_string(), // z. B. reiter:r-bbs1, reiter:- (ohne Reiter)
                _ => {}
            }
        }
    }
    if let Some(id) = sperre(&z.neu_gewaehlt).take() { z.sel = Some(id); }
    if let Some(id) = sperre(&z.reiter_gewaehlt).take() { z.reiter_sel = id; z.sel = None; }
    if let Some(f) = k.d.fehler.get("bewerbungen") { theme::fehlerbox(ui, f); }
    let d = k.d;
    let heute = tag_key(chrono::Local::now());

    // Reiter: gilt für die ganze Seite (Jetzt dran, Zähler, Liste, Pipeline zeigen nur seine Bewerbungen).
    // Ein Reiter, den es nicht mehr gibt (z. B. am Handy gelöscht), fällt auf „Alle“ zurück.
    let reiter: &[Value] = &d.bewerbungen_reiter;
    let rsel: String = if z.reiter_sel == REITER_ALLE || z.reiter_sel == REITER_OHNE || reiter.iter().any(|r| txt(r, "id") == z.reiter_sel) { z.reiter_sel.clone() } else { REITER_ALLE.into() };
    let echter_reiter: Option<&Value> = reiter.iter().find(|r| txt(r, "id") == rsel);
    let alle_im_reiter: Vec<Value> = d.bewerbungen.iter().filter(|e| in_reiter(e, &rsel, reiter)).cloned().collect();
    let alle: &[Value] = &alle_im_reiter;
    let jetzt_gesamt = erinnerungen(&d.bewerbungen, &heute);

    let q = z.suche.to_lowercase();
    let vorfilter: Vec<&Value> = alle.iter().filter(|e| (z.art.is_empty() || txt(e, "art") == z.art) && (q.is_empty() || passt(e, &q))).collect();
    let zaehler = |st: &str| vorfilter.iter().filter(|e| txt(e, "status") == st).count();
    let aktiv = vorfilter.iter().filter(|e| !ABGESCHLOSSEN.contains(&txt(e, "status").as_str())).count();
    let jetzt = erinnerungen(alle, &heute);
    let kz = kennzahlen(alle);
    let mut liste: Vec<&Value> = vorfilter.iter().copied().filter(|e| match z.filter.as_str() {
        "alle" => true,
        "aktiv" => !ABGESCHLOSSEN.contains(&txt(e, "status").as_str()),
        "bestaetigt" => !bestaetigt(e).is_empty(),
        "ohne" => ohne_rueckmeldung(e),
        st => txt(e, "status") == st,
    }).collect();
    match z.sort.as_str() {
        "nr" => liste.sort_by_key(|e| nr(e)),
        "firma" => liste.sort_by_key(|e| txt(e, "firma").to_lowercase()),
        "gesendet" => liste.sort_by(|a, b| txt(b, "gesendet").cmp(&txt(a, "gesendet")).then(nr(a).cmp(&nr(b)))),
        "status" => liste.sort_by_key(|e| (status_rang(&txt(e, "status")), nr(e))),
        _ => liste.sort_by(|a, b| {
            status_rang(&txt(a, "status")).cmp(&status_rang(&txt(b, "status")))
                .then_with(|| { let g = |e: &Value| { let t = txt(e, "gesendet"); if t.is_empty() { "9".to_string() } else { t } }; g(a).cmp(&g(b)) })
                .then(nr(a).cmp(&nr(b)))
        }),
    }
    // In „Alle“ steht der Reiter jeder Bewerbung in der Liste dabei
    let zeige_reiter: Option<&[Value]> = if rsel == REITER_ALLE { Some(reiter) } else { None };
    let sel_id = z.sel.clone();
    let gewaehlt: Option<&Value> = sel_id.as_ref().and_then(|id| alle.iter().find(|e| txt(e, "id") == *id));

    let mut neu = false;
    let datei_kaputt = d.fehler.contains_key("bewerbungen");
    theme::karte(ui, "Bewerbungen", |ui| {
        if ui.add_enabled(!datei_kaputt, egui::Button::new(RichText::new(t("Neue Bewerbung")).family(theme::fett()).color(theme::p().on_accent)).fill(theme::p().accent)).clicked() { neu = true; }
    }, |ui| {
        // ---- Reiter ----
        let mut wechsel: Option<String> = None;
        ui.horizontal_wrapped(|ui| {
            let mut tabs: Vec<(String, String)> = vec![(REITER_ALLE.into(), t("Alle"))];
            tabs.extend(reiter.iter().map(|r| (txt(r, "id"), txt(r, "name"))));
            if d.bewerbungen.iter().any(|e| reiter_von(e, reiter).is_empty()) || rsel == REITER_OHNE { tabs.push((REITER_OHNE.into(), t("Ohne Reiter"))); }
            for (id, name) in &tabs {
                let n = d.bewerbungen.iter().filter(|e| in_reiter(e, id, reiter)).count();
                let dringend = jetzt_gesamt.iter().filter(|(e, s)| s.dringend && in_reiter(e, id, reiter)).count();
                let text = format!("{name}  {n}{}", if dringend > 0 { "  •" } else { "" });
                let r = theme::wahl_roh(ui, &rsel == id, &text);
                if dringend > 0 { r.clone().on_hover_text(t(&format!("{dringend} {} dich bald", if dringend == 1 { "Bewerbung braucht" } else { "Bewerbungen brauchen" }))); }
                if r.clicked() { wechsel = Some(id.clone()); }
            }
            match z.reiter_neu.take() {
                None => { if theme::knopf_klein(ui, "+ Reiter").on_hover_text(t("Eigenen Reiter anlegen")).clicked() { z.reiter_neu = Some(String::new()); } }
                Some(mut t_neu) => {
                    let r = ui.add(egui::TextEdit::singleline(&mut t_neu).hint_text(t("Name des Reiters")).desired_width(190.0));
                    let enter = r.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
                    let anlegen = theme::primaer(ui, "Anlegen").clicked() || enter;
                    let abbrechen = theme::knopf_klein(ui, "Abbrechen").clicked() || (r.has_focus() && ui.input(|i| i.key_pressed(egui::Key::Escape)));
                    if anlegen && !t_neu.trim().is_empty() {
                        let merken = z.reiter_gewaehlt.clone();
                        k.aktion_dann("bewerbung.reiter.neu", json!({ "name": t_neu.trim() }), move |x| { *sperre(&merken) = x.get("id").and_then(Value::as_str).map(String::from); });
                    } else if !abbrechen {
                        z.reiter_neu = Some(t_neu);
                    }
                }
            }
        });
        if let Some(r) = echter_reiter {
            let rid = txt(r, "id");
            ui.horizontal_wrapped(|ui| {
                match z.reiter_bearb.take() {
                    Some((bid, mut name)) => {
                        let e = ui.add(egui::TextEdit::singleline(&mut name).desired_width(190.0));
                        let speichern = theme::primaer(ui, "Speichern").clicked() || (e.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)));
                        let abbrechen = theme::knopf_klein(ui, "Abbrechen").clicked();
                        if speichern && !name.trim().is_empty() { k.aktion("bewerbung.reiter.update", json!({ "id": bid, "name": name.trim() })); }
                        else if !abbrechen { z.reiter_bearb = Some((bid, name)); }
                    }
                    None => {
                        ui.label(theme::klein(format!("{} „{}“", t("Reiter"), txt(r, "name"))));
                        if theme::knopf_klein(ui, "Umbenennen").clicked() { z.reiter_bearb = Some((rid.clone(), txt(r, "name"))); }
                        if zweistufig(ui, &mut z.reiter_loeschen, &rid, "Löschen", "Reiter wirklich löschen") {
                            k.aktion("bewerbung.reiter.loeschen", json!({ "id": rid }));
                            wechsel = Some(REITER_ALLE.into());
                        }
                        if z.reiter_loeschen.as_deref() == Some(rid.as_str()) { ui.label(theme::klein(t(&format!("Die {} Bewerbungen bleiben erhalten („Ohne Reiter“).", alle.len())))); }
                    }
                }
            });
        }
        if rsel == REITER_OHNE && !alle.is_empty() {
            ui.horizontal_wrapped(|ui| {
                ui.label(theme::klein(t(&format!("{} noch ohne Reiter. Alle verschieben nach", if alle.len() == 1 { "Diese Bewerbung ist".to_string() } else { format!("Diese {} Bewerbungen sind", alle.len()) }))));
                let eig: Vec<(String, String)> = reiter.iter().map(|r| (txt(r, "id"), txt(r, "name"))).collect();
                let mut opt: Vec<(&str, &str)> = vec![("", "–")];
                opt.extend(eig.iter().map(|(a, b)| (a.as_str(), b.as_str())));
                auswahl_roh(ui, "bw_verschieben", &mut z.verschiebe_ziel, &opt);
                if theme::knopf_klein(ui, "Verschieben").clicked() && !z.verschiebe_ziel.is_empty() {
                    let ids: Vec<String> = alle.iter().map(|e| txt(e, "id")).collect();
                    k.aktion("bewerbung.verschieben", json!({ "ids": ids, "reiter": z.verschiebe_ziel }));
                    wechsel = Some(std::mem::take(&mut z.verschiebe_ziel));
                }
            });
        }
        if let Some(id) = wechsel { z.reiter_sel = id; z.sel = None; z.reiter_loeschen = None; z.reiter_bearb = None; ui.ctx().request_repaint(); }
        ui.add_space(8.0);

        // ---- Jetzt dran ----
        if !jetzt.is_empty() {
            let pal = theme::p();
            egui::Frame::new().fill(pal.bg2).stroke(egui::Stroke::new(1.0, pal.border)).corner_radius(4).show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.horizontal(|ui| {
                    ui.add_space(8.0);
                    ui.label(RichText::new(t("Jetzt dran")).family(theme::fett()).size(13.0));
                    ui.label(RichText::new(jetzt.len().to_string()).family(theme::mono()).size(12.0).color(pal.text2));
                    if jetzt.len() > 5 {
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if theme::knopf_klein(ui, if z.alle_jetzt { "Weniger" } else { "Alle zeigen" }).clicked() { z.alle_jetzt = !z.alle_jetzt; }
                        });
                    }
                });
                for (e, s) in jetzt.iter().take(if z.alle_jetzt { usize::MAX } else { 5 }) {
                    theme::linie(ui);
                    let r = ui.horizontal(|ui| {
                        ui.add_space(8.0);
                        ui.add_sized([96.0, 22.0], egui::Label::new(RichText::new(t(&zeit_label(s))).family(theme::mono()).size(12.0).color(if s.dringend { pal.warn } else { pal.text2 })));
                        ui.label(theme::fetter(txt(e, "firma")));
                        ui.add(egui::Label::new(theme::gedaempft(t(&s.text))).truncate());
                    });
                    if r.response.interact(Sense::click()).on_hover_cursor(egui::CursorIcon::PointingHand).clicked() { z.sel = Some(txt(e, "id")); }
                }
                ui.add_space(2.0);
            });
            ui.add_space(10.0);
        }

        // ---- Statusleiste ----
        ui.horizontal_wrapped(|ui| {
            let mut knoepfe: Vec<(String, String, usize)> = vec![("aktiv".into(), "Aktiv".into(), aktiv), ("alle".into(), "Alle".into(), vorfilter.len())];
            for st in STATUS {
                if HAUPT_STATUS.contains(&st) || zaehler(st) > 0 || z.filter == st { knoepfe.push((st.to_string(), st.to_string(), zaehler(st))); }
            }
            // quer über die Status: hat die Firma den Eingang bestätigt?
            knoepfe.push(("bestaetigt".into(), "✓ Eingang bestätigt".into(), vorfilter.iter().filter(|e| !bestaetigt(e).is_empty()).count()));
            knoepfe.push(("ohne".into(), "Keine Rückmeldung".into(), vorfilter.iter().filter(|e| ohne_rueckmeldung(e)).count()));
            for (wert, name, n) in knoepfe {
                if wert == "bestaetigt" { ui.add_space(10.0); }
                if theme::wahl_roh(ui, z.filter == wert, &format!("{}  {n}", t(&name))).clicked() { z.filter = wert; }
            }
        });
        if !alle.is_empty() {
            ui.label(theme::klein(format!(
                "{}{}{}",
                t(&format!("{} abgeschickt · {} Eingang bestätigt · {} beantwortet", kz.abgeschickt, kz.bestaetigt, kz.beantwortet)),
                kz.quote.map(|q| format!(" ({q} %)")).unwrap_or_default(),
                kz.schnitt_tage.map(|tg| t(&format!(" · Ø {tg} {} bis zur Antwort", if tg == 1 { "Tag" } else { "Tage" }))).unwrap_or_default(),
            )));
        }
        ui.add_space(6.0);
        ui.horizontal_wrapped(|ui| {
            for (a, n) in [(Ansicht::Liste, "Liste"), (Ansicht::Pipeline, "Pipeline")] {
                if theme::wahl(ui, z.ansicht == a, n).clicked() { z.ansicht = a; }
            }
            ui.add(egui::TextEdit::singleline(&mut z.suche).hint_text(t("Firma, Person, Ort, Notiz …")).desired_width(230.0));
            let mut arten: Vec<(&str, &str)> = vec![("", "Alle Arten")];
            arten.extend(ARTEN.iter().map(|a| (*a, *a)));
            auswahl(ui, "b_art", &mut z.art, &arten);
            auswahl(ui, "b_sort", &mut z.sort, &SORT);
            ui.label(theme::klein(t(&format!("{} von {}", if z.ansicht == Ansicht::Pipeline { vorfilter.len() } else { liste.len() }, alle.len()))));
        });
        ui.add_space(8.0);

        // ---- Hauptteil: Liste oder Pipeline, rechts die Details ----
        let breite = ui.available_width();
        let schmal = breite < 980.0;
        if let (Some(e), true) = (gewaehlt, schmal) {
            detail(ui, k, z, e, &heute);
        } else if let Some(e) = gewaehlt {
            let detail_breite = (breite * 0.36).clamp(410.0, 520.0);
            let haupt_breite = breite - detail_breite - 14.0;
            // beide Spalten brauchen ein Layout von oben nach unten (der Eltern-Ui läuft von links nach rechts)
            let von_oben = egui::Layout::top_down(egui::Align::Min);
            ui.horizontal_top(|ui| {
                ui.allocate_ui_with_layout(Vec2::new(haupt_breite, ui.available_height()), von_oben, |ui| { ui.set_min_width(haupt_breite); haupt(ui, z, alle, &liste, &vorfilter, &heute, zeige_reiter) });
                ui.add_space(14.0);
                ui.allocate_ui_with_layout(Vec2::new(detail_breite, ui.available_height()), von_oben, |ui| { ui.set_min_width(detail_breite); detail(ui, k, z, e, &heute) });
            });
        } else {
            haupt(ui, z, alle, &liste, &vorfilter, &heute, zeige_reiter);
        }
    });
    if neu {
        // Neue Bewerbung im gewählten Reiter anlegen, mit der dazu passenden Art
        let mut werte = neue_werte();
        if let Some(r) = echter_reiter {
            werte.insert("reiter".into(), json!(txt(r, "id")));
            werte.insert("art".into(), json!(art_zu_reiter(&txt(r, "name"))));
        }
        z.editor = Some((String::new(), werte));
    }
    editor(ui.ctx(), k, z);
}

/// Linke Spalte in „Jetzt dran“: bei Terminen „28.11. 10:00“, sonst die Art des Schritts
fn zeit_label(s: &Schritt) -> String {
    if s.art == "termin" {
        let (tag, uhr) = s.datum.split_once('T').unwrap_or((&s.datum, ""));
        let kurz = datum(tag);
        return format!("{} {uhr}", kurz.get(..5).unwrap_or("")).trim().to_string();
    }
    match s.art { "ergebnis" => "Ergebnis", "zusage" => "Zusage", "unzustellbar" => "Kam nicht an", "rueckfrage" => "Rückfrage", "nachfassen" => "Nachfassen", _ => "Geplant" }.to_string()
}

fn neue_werte() -> Map<String, Value> {
    let mut m: Map<String, Value> = TEXTFELDER.iter().map(|f| (f.to_string(), json!(""))).collect();
    m.insert("status".into(), json!("Offen"));
    m.insert("art".into(), json!("Praktikum"));
    m.insert("favorit".into(), json!(false));
    m.insert("reiter".into(), json!(""));
    m
}

// ---------- Liste und Pipeline ----------
fn haupt(ui: &mut Ui, z: &mut Zustand, alle: &[Value], liste: &[&Value], vorfilter: &[&Value], heute: &str, zeige_reiter: Option<&[Value]>) {
    if z.ansicht == Ansicht::Pipeline { pipeline(ui, z, vorfilter, heute); return; }
    if liste.is_empty() {
        theme::leer(ui, if alle.is_empty() { "Noch keine Bewerbungen. Lege mit „Neue Bewerbung“ die erste an." } else if z.filter == "aktiv" { "Keine aktive Bewerbung passt dazu. Unter „Alle“ stehen auch die abgeschlossenen." } else if z.filter == "bestaetigt" { "Noch keine Firma hat den Eingang bestätigt." } else { "Keine Bewerbung passt zum Filter." });
        return;
    }
    egui::ScrollArea::horizontal().id_salt("bw_liste_scroll").show(ui, |ui| {
        egui::Grid::new("bw_liste").striped(true).spacing([14.0, 8.0]).show(ui, |ui| {
            for h in ["Nr", "Firma", "Status", "Gesendet", "Nächster Schritt"] { ui.label(theme::klein(t(h))); }
            ui.end_row();
            for e in liste {
                let id = txt(e, "id");
                let st = txt(e, "status");
                let s = naechster_schritt(e, heute);
                ui.label(RichText::new(nr(e).to_string()).family(theme::mono()).size(12.0).color(theme::p().text3));
                ui.vertical(|ui| {
                    ui.set_min_width(190.0);
                    let name = format!("{}{}", if e.get("favorit").and_then(Value::as_bool) == Some(true) { "★ " } else { "" }, txt(e, "firma"));
                    let mut t_name = RichText::new(name).family(theme::fett());
                    if ABGESCHLOSSEN.contains(&st.as_str()) { t_name = t_name.color(theme::p().text2); }
                    if ui.selectable_label(z.sel.as_deref() == Some(id.as_str()), t_name).clicked() { z.sel = Some(id.clone()); }
                    let reiter_name = zeige_reiter.and_then(|r| r.iter().find(|x| txt(x, "id") == txt(e, "reiter")).map(|x| txt(x, "name"))).unwrap_or_default();
                    let sub: Vec<String> = [txt(e, "ansprechpartner"), txt(e, "ort"), reiter_name].into_iter().filter(|s| !s.is_empty()).collect();
                    ui.add(egui::Label::new(theme::klein(if sub.is_empty() { txt(e, "bereich") } else { sub.join(" · ") })).truncate());
                });
                ui.vertical(|ui| {
                    theme::abzeichen(ui, &st, farbe(&st));
                    let b = bestaetigt(e);
                    if !b.is_empty() { ui.add(egui::Label::new(theme::klein(t(&format!("✓ Eingang {}", datum(&b).get(..6).unwrap_or(""))))).extend()); }
                });
                ui.vertical(|ui| {
                    let g = txt(e, "gesendet");
                    ui.add(egui::Label::new(RichText::new(if g.is_empty() { "–".into() } else { datum(&g) }).family(theme::mono()).size(12.5)).extend());
                    ui.add(egui::Label::new(theme::klein(t(&vor(&g, heute)))).extend());
                });
                ui.vertical(|ui| {
                    ui.set_max_width(270.0);
                    match &s {
                        Some(s) => { ui.label(RichText::new(t(&if s.art == "termin" { termin_text(&txt(e, "termin")) } else { s.text.clone() })).size(13.0).color(if s.dringend { theme::p().warn } else { theme::p().text })); }
                        None => { let a = txt(e, "antwort"); ui.label(RichText::new(if a.is_empty() { t("Abgeschlossen") } else { t(&format!("Antwort {}", datum(&a))) }).size(13.0)); }
                    }
                    let zuletzt = ereignisse(e).first().map(|x| format!("{} {}", datum(&txt(x, "datum")).get(..5).unwrap_or(""), txt(x, "text"))).unwrap_or_else(|| txt(e, "notiz").lines().next().unwrap_or("").to_string());
                    if !zuletzt.trim().is_empty() { ui.add(egui::Label::new(theme::klein(zuletzt)).truncate()); }
                });
                ui.end_row();
            }
        });
    });
}

fn pipeline(ui: &mut Ui, z: &mut Zustand, vorfilter: &[&Value], heute: &str) {
    let mut spalten: Vec<&str> = STATUS.iter().copied().filter(|st| HAUPT_STATUS.contains(st) || vorfilter.iter().any(|e| txt(e, "status") == *st)).collect();
    spalten.sort_by_key(|st| if *st == "Geplant" { -1 } else { HAUPT_STATUS.iter().position(|h| h == st).map(|i| i as i32).unwrap_or(9) });
    let pal = theme::p();
    egui::ScrollArea::horizontal().id_salt("bw_pipeline_scroll").show(ui, |ui| {
        ui.horizontal_top(|ui| {
            for st in spalten {
                ui.vertical(|ui| {
                    ui.set_width(214.0);
                    let karten: Vec<&&Value> = vorfilter.iter().filter(|e| txt(e, "status") == st).collect();
                    ui.label(RichText::new(format!("{}  {}", t(st), karten.len())).family(theme::fett()).color(farbe(st)));
                    ui.add_space(4.0);
                    if karten.is_empty() { ui.label(theme::klein(t("Leer"))); }
                    for e in karten {
                        let id = txt(e, "id");
                        let r = egui::Frame::new().fill(if z.sel.as_deref() == Some(id.as_str()) { pal.card2 } else { pal.card }).stroke(egui::Stroke::new(1.0, if z.sel.as_deref() == Some(id.as_str()) { pal.accent } else { pal.border })).corner_radius(4).inner_margin(egui::Margin::same(8)).show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.add(egui::Label::new(theme::fetter(format!("{}{}", if e.get("favorit").and_then(Value::as_bool) == Some(true) { "★ " } else { "" }, txt(e, "firma"))).size(13.5)).truncate());
                            let sub: Vec<String> = [txt(e, "ansprechpartner"), txt(e, "ort")].into_iter().filter(|s| !s.is_empty()).collect();
                            ui.add(egui::Label::new(theme::klein(if sub.is_empty() { "–".to_string() } else { sub.join(" · ") })).truncate());
                            let g = txt(e, "gesendet");
                            let b = bestaetigt(e);
                            let eingang = if b.is_empty() { String::new() } else { t(&format!(" · Eingang {}", datum(&b).get(..6).unwrap_or(""))) };
                            ui.label(RichText::new(if g.is_empty() { t("Noch nicht gesendet") } else { format!("{}{eingang}", t(&format!("Gesendet {}", t(&vor(&g, heute))))) }).size(12.0));
                            if let Some(s) = naechster_schritt(e, heute).filter(|s| s.jetzt) {
                                ui.add(egui::Label::new(RichText::new(t(&if s.art == "termin" { termin_text(&txt(e, "termin")) } else { s.text })).size(12.0).color(if s.dringend { pal.warn } else { pal.text2 })).truncate());
                            }
                        });
                        if r.response.interact(Sense::click()).on_hover_cursor(egui::CursorIcon::PointingHand).clicked() { z.sel = Some(id); }
                        ui.add_space(6.0);
                    }
                });
                ui.add_space(8.0);
            }
        });
    });
}

// ---------- Detail ----------
/// Ein einzeiliges Feld, das beim Verlassen speichert, wenn sich etwas geändert hat.
fn feld_text(ui: &mut Ui, k: &Kontext, puffer: &mut HashMap<String, String>, id: &str, feld: &str, aktuell: &str, hint: &str, breite: f32) {
    let schluessel = format!("{id}:{feld}");
    let p = puffer.entry(schluessel.clone()).or_insert_with(|| aktuell.to_string());
    let r = ui.add(egui::TextEdit::singleline(p).hint_text(t(hint)).desired_width(breite));
    if r.lost_focus() {
        let neu = puffer.remove(&schluessel).unwrap_or_default();
        if neu != aktuell { k.aktion("bewerbung.update", json!({ "id": id, feld: neu })); }
    } else if !r.has_focus() && puffer.get(&schluessel).map(String::as_str) != Some(aktuell) {
        puffer.insert(schluessel, aktuell.to_string()); // Live-Update von außen: Puffer nachziehen, solange niemand tippt
    }
}

fn zeile(ui: &mut Ui, name: &str, inhalt: impl FnOnce(&mut Ui)) {
    ui.label(theme::klein(t(name)));
    ui.horizontal_wrapped(inhalt);
    ui.end_row();
}

fn detail(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand, e: &Value, heute: &str) {
    let id = txt(e, "id");
    let status = txt(e, "status");
    let pal = theme::p();
    let fav = e.get("favorit").and_then(Value::as_bool) == Some(true);
    egui::Frame::new().fill(pal.card).stroke(egui::Stroke::new(1.0, pal.border)).corner_radius(4).inner_margin(egui::Margin::same(14)).show(ui, |ui| {
        ui.set_width(ui.available_width());
        // Kopf: Name und Angaben, darunter die Knöpfe (keine rechtsbündigen Layouts, die breiter werden als die Spalte)
        ui.add(egui::Label::new(RichText::new(txt(e, "firma")).family(theme::fett()).size(16.0)).wrap());
        let sub: Vec<String> = [t(&format!("Nr {}", nr(e))), t(&txt(e, "art")), txt(e, "bereich")].into_iter().filter(|s| !s.is_empty()).collect();
        ui.label(theme::klein(sub.join(" · ")));
        ui.add_space(4.0);
        ui.horizontal_wrapped(|ui| {
            if theme::wahl(ui, fav, "★ Wunschfirma").clicked() { k.aktion("bewerbung.update", json!({ "id": id, "favorit": !fav })); }
            if theme::knopf_klein(ui, "Bearbeiten").clicked() { z.editor = Some((id.clone(), werte_aus(e))); }
            if theme::knopf_klein(ui, "Schließen").clicked() { z.sel = None; }
        });
        ui.add_space(8.0);
        // Status
        ui.horizontal_wrapped(|ui| {
            let mut wahl: Vec<&str> = HAUPT_STATUS.to_vec();
            if !wahl.contains(&status.as_str()) { wahl.push(status.as_str()); }
            for st in wahl {
                if theme::wahl(ui, status == st, st).clicked() && status != st { k.aktion("bewerbung.update", json!({ "id": id, "status": st })); }
            }
        });
        ui.add_space(6.0);
        // Reiter dieser Bewerbung (umhängen = in einen anderen Reiter legen)
        ui.horizontal(|ui| {
            ui.label(theme::klein(t("Reiter")));
            let reiter = &k.d.bewerbungen_reiter;
            let eig: Vec<(String, String)> = reiter.iter().map(|r| (txt(r, "id"), txt(r, "name"))).collect();
            let ohne = t("Ohne Reiter");
            let mut opt: Vec<(&str, &str)> = vec![("", &ohne)];
            opt.extend(eig.iter().map(|(a, b)| (a.as_str(), b.as_str())));
            let mut aktuell = reiter_von(e, reiter);
            if auswahl_roh(ui, &format!("bw_reiter_{id}"), &mut aktuell, &opt) { k.aktion("bewerbung.update", json!({ "id": id, "reiter": aktuell })); }
        });
        ui.add_space(8.0);

        // Nächster Schritt mit Aktionen
        if let Some(s) = naechster_schritt(e, heute).filter(|s| s.jetzt) {
            theme::hinweisbox(ui, &if s.art == "termin" { format!("{}\n{}", t(&termin_text(&txt(e, "termin"))), t(&s.text)) } else { t(&s.text) });
            ui.add_space(4.0);
            let email = txt(e, "email");
            match s.art {
                "planung" => {
                    if theme::primaer(ui, "Als heute abgeschickt eintragen").clicked() { k.aktion("bewerbung.update", json!({ "id": id, "status": "Offen", "gesendet": heute })); }
                }
                "nachfassen" => {
                    ui.horizontal_wrapped(|ui| {
                        if !email.is_empty() {
                            let (betreff, text) = nachfrage_mail(e, &z.absender);
                            if theme::primaer(ui, "Nachfrage-Mail schreiben").clicked() {
                                if z.absender.trim().is_empty() {
                                    k.toasts.fehler(t("Trag unten zuerst deinen Namen für die Unterschrift ein"));
                                } else {
                                    mail_oeffnen(&format!("mailto:{email}?subject={}&body={}", kodieren(&betreff), kodieren(&text)));
                                }
                            }
                            if theme::knopf_klein(ui, "Text kopieren").clicked() { ui.ctx().copy_text(format!("Betreff: {betreff}\n\n{text}")); k.toast(t("Text kopiert")); }
                        }
                        if theme::knopf_klein(ui, "Nachgefragt").on_hover_text(t("Trägt es im Verlauf ein und erinnert in 14 Tagen wieder")).clicked() {
                            k.aktion("bewerbung.ereignis", json!({ "id": id, "art": "Nachgefragt", "text": "Nachgefragt" }));
                        }
                    });
                    if !email.is_empty() && z.absender.trim().is_empty() {
                        ui.horizontal(|ui| {
                            let mut neu = z.puffer.remove("absender").unwrap_or_default();
                            ui.add(egui::TextEdit::singleline(&mut neu).hint_text(t("Dein Name für die Unterschrift der Mail")).desired_width(240.0));
                            if theme::knopf_klein(ui, "Merken").clicked() && !neu.trim().is_empty() {
                                speicher::absender_speichern(&neu);
                                z.absender = neu.trim().to_string();
                            } else {
                                z.puffer.insert("absender".into(), neu);
                            }
                        });
                        ui.label(theme::klein(t("Der Name bleibt nur auf diesem PC gespeichert.")));
                    }
                }
                _ => {}
            }
            ui.add_space(8.0);
        }

        // Kontakt
        #[cfg(debug_assertions)]
        if z.scroll_ziel.as_deref() == Some("kontakt") { ui.scroll_to_cursor(Some(egui::Align::TOP)); }
        ui.label(theme::fetter(t("Kontakt")));
        egui::Grid::new("bw_kontakt").num_columns(2).spacing([14.0, 5.0]).show(ui, |ui| {
            let leer = |ui: &mut Ui| { ui.label(theme::klein("–")); };
            zeile(ui, "Person", |ui| { let t_p = txt(e, "ansprechpartner"); if t_p.is_empty() { leer(ui) } else { ui.label(t_p); } });
            zeile(ui, "E-Mail", |ui| {
                let t_m = txt(e, "email");
                if t_m.is_empty() { leer(ui); } else {
                    if ui.link(&t_m).clicked() { mail_oeffnen(&format!("mailto:{t_m}")); }
                    if theme::knopf_klein(ui, "Kopieren").clicked() { ui.ctx().copy_text(t_m.clone()); k.toast(t("Adresse kopiert")); }
                }
            });
            if !txt(e, "telefon").is_empty() { zeile(ui, "Telefon", |ui| { ui.label(txt(e, "telefon")); }); }
            zeile(ui, "Adresse", |ui| {
                let a: Vec<String> = [txt(e, "strasse"), txt(e, "ort")].into_iter().filter(|s| !s.is_empty()).collect();
                if a.is_empty() { leer(ui); } else {
                    ui.label(a.join(", "));
                    if theme::knopf_klein(ui, "Karte").clicked() { im_browser(&format!("https://www.openstreetmap.org/search?query={}", kodieren(&a.join(", ")))); }
                }
            });
            let web = txt(e, "webseite");
            if !web.is_empty() { zeile(ui, "Webseite", |ui| { if ui.link(web.trim_start_matches("https://").trim_start_matches("http://").trim_end_matches('/')).clicked() { im_browser(&web); } }); }
        });
        ui.add_space(8.0);

        // Fristen (zum Anklicken und Ändern)
        ui.label(theme::fetter(t("Fristen")));
        let gesendet = txt(e, "gesendet");
        egui::Grid::new("bw_fristen").num_columns(2).spacing([14.0, 5.0]).show(ui, |ui| {
            zeile(ui, "Gesendet", |ui| {
                if gesendet.is_empty() { ui.label(theme::klein(t("noch nicht"))); } else {
                    ui.label(RichText::new(datum(&gesendet)).family(theme::mono()).size(12.5));
                    ui.label(theme::klein(t(&vor(&gesendet, heute))));
                }
            });
            for (feld, name, hint) in [("antwort", "Antwort", "JJJJ-MM-TT"), ("termin", "Termin", "JJJJ-MM-TT oder JJJJ-MM-TTTHH:MM"), ("nachfassen", "Nachfassen", "JJJJ-MM-TT"), ("zeitraum", "Zeitraum", "z. B. 22.02.–05.03.2027")] {
                let aktuell = txt(e, feld);
                ui.label(theme::klein(t(name)));
                feld_text(ui, k, &mut z.puffer, &id, feld, &aktuell, hint, if feld == "termin" { 210.0 } else { 160.0 });
                ui.end_row();
            }
        });
        ui.add_space(8.0);

        // Verlauf
        #[cfg(debug_assertions)]
        if z.scroll_ziel.as_deref() == Some("verlauf") { ui.scroll_to_cursor(Some(egui::Align::TOP)); }
        ui.label(theme::fetter(t("Verlauf")));
        ui.horizontal_wrapped(|ui| {
            for (art, text) in [("Bestätigung", "Eingangsbestätigung erhalten"), ("Nachgefragt", "Nachgefragt"), ("Antwort", "Antwort erhalten")] {
                if theme::knopf_klein(ui, text).clicked() { k.aktion("bewerbung.ereignis", json!({ "id": id, "art": art, "text": text })); }
            }
        });
        ui.horizontal(|ui| {
            let arten: Vec<(&str, &str)> = EREIGNIS_ARTEN.iter().map(|a| (*a, *a)).collect();
            auswahl(ui, "b_ev_art", &mut z.ereignis.0, &arten);
            ui.add(egui::TextEdit::singleline(&mut z.ereignis.1).hint_text(t("Datum (leer = heute)")).desired_width(120.0));
        });
        ui.horizontal(|ui| {
            ui.add(egui::TextEdit::singleline(&mut z.ereignis.2).hint_text(t("Was ist passiert?")).desired_width((ui.available_width() - 90.0).max(80.0)));
            let ok = !z.ereignis.2.trim().is_empty();
            if ui.add_enabled(ok, egui::Button::new(t("Eintragen"))).clicked() {
                let mut daten = json!({ "id": id, "art": z.ereignis.0, "text": z.ereignis.2.trim() });
                if !z.ereignis.1.trim().is_empty() { daten["datum"] = json!(z.ereignis.1.trim()); }
                k.aktion("bewerbung.ereignis", daten);
                z.ereignis.2.clear();
                z.ereignis.1.clear();
            }
        });
        ui.add_space(4.0);
        let liste = ereignisse(e);
        if liste.is_empty() {
            ui.label(theme::klein(t("Noch nichts eingetragen. Statuswechsel und „Nachgefragt“ landen hier automatisch.")));
        }
        for x in liste {
            ui.horizontal_wrapped(|ui| {
                ui.label(RichText::new(datum(&txt(x, "datum"))).family(theme::mono()).size(12.0).color(pal.warn));
                let art = txt(x, "art");
                ui.label(RichText::new(t(&art)).size(11.5).color(ereignis_farbe(&art)));
                ui.label(txt(x, "text"));
                if ui.small_button("×").on_hover_text(t("Eintrag löschen")).clicked() { k.aktion("bewerbung.ereignis.loeschen", json!({ "id": id, "ereignis": txt(x, "id") })); }
            });
        }
        ui.add_space(8.0);

        // Notiz
        ui.label(theme::fetter(t("Notiz")));
        let schluessel = format!("{id}:notiz");
        let aktuell = txt(e, "notiz");
        let p = z.puffer.entry(schluessel.clone()).or_insert_with(|| aktuell.clone());
        let r = ui.add(egui::TextEdit::multiline(p).hint_text(t("Notiz schreiben …")).desired_rows(3).desired_width(f32::INFINITY));
        if r.lost_focus() {
            let neu = z.puffer.remove(&schluessel).unwrap_or_default();
            if neu != aktuell { k.aktion("bewerbung.update", json!({ "id": id, "notiz": neu })); }
        } else if !r.has_focus() && z.puffer.get(&schluessel) != Some(&aktuell) {
            z.puffer.insert(schluessel, aktuell);
        }
        ui.add_space(8.0);
        theme::linie(ui);
        ui.add_space(4.0);
        ui.horizontal_wrapped(|ui| {
            ui.label(theme::klein(t(&format!("Angelegt {}", datum(&txt(e, "erstellt"))))));
            if zweistufig(ui, &mut z.loeschen, &id, "Löschen", "Wirklich löschen") {
                k.aktion("bewerbung.loeschen", json!({ "id": id }));
                z.sel = None;
            }
        });
    });
}

fn werte_aus(e: &Value) -> Map<String, Value> {
    let mut m: Map<String, Value> = TEXTFELDER.iter().map(|f| (f.to_string(), json!(txt(e, f)))).collect();
    m.insert("id".into(), json!(txt(e, "id")));
    m.insert("favorit".into(), json!(e.get("favorit").and_then(Value::as_bool) == Some(true)));
    m.insert("reiter".into(), json!(txt(e, "reiter")));
    m
}

// ---------- Formular ----------
fn editor(ctx: &egui::Context, k: &mut Kontext, z: &mut Zustand) {
    let Some((id, werte)) = z.editor.as_mut() else { return };
    let (mut speichern, mut schliessen, mut offen) = (false, false, true);
    let eig: Vec<(String, String)> = k.d.bewerbungen_reiter.iter().map(|r| (txt(r, "id"), txt(r, "name"))).collect();
    let ohne_reiter = t("Ohne Reiter");
    let mut reiter_opt: Vec<(&str, &str)> = vec![("", &ohne_reiter)];
    reiter_opt.extend(eig.iter().map(|(a, b)| (a.as_str(), b.as_str())));
    egui::Window::new(t(if id.is_empty() { "Neue Bewerbung" } else { "Bewerbung bearbeiten" })).open(&mut offen).collapsible(false).resizable(false).anchor(Align2::CENTER_CENTER, Vec2::ZERO).default_width(520.0).show(ctx, |ui| {
        egui::ScrollArea::vertical().max_height((ctx.content_rect().height() - 220.0).clamp(300.0, 760.0)).show(ui, |ui| {
            let text = |ui: &mut Ui, werte: &mut Map<String, Value>, f: &str, name: &str, hint: &str| {
                let mut v = txt(&Value::Object(werte.clone()), f);
                ui.label(theme::klein(t(name)));
                ui.add(egui::TextEdit::singleline(&mut v).hint_text(t(hint)).desired_width(f32::INFINITY));
                ui.end_row();
                werte.insert(f.to_string(), json!(v));
            };
            ui.label(theme::fetter(t("Bewerbung")));
            egui::Grid::new("b_form_1").num_columns(2).spacing([12.0, 6.0]).show(ui, |ui| {
                text(ui, werte, "firma", "Firma (Pflichtfeld)", "");
                ui.label(theme::klein(t("Reiter")));
                let mut rid = txt(&Value::Object(werte.clone()), "reiter");
                auswahl_roh(ui, "b_form_reiter", &mut rid, &reiter_opt);
                werte.insert("reiter".into(), json!(rid));
                ui.end_row();
                ui.label(theme::klein(t("Art")));
                let mut a = txt(&Value::Object(werte.clone()), "art");
                let mut arten: Vec<(&str, &str)> = vec![("", "–")];
                arten.extend(ARTEN.iter().map(|x| (*x, *x)));
                auswahl(ui, "b_form_art", &mut a, &arten);
                werte.insert("art".into(), json!(a));
                ui.end_row();
                text(ui, werte, "bereich", "Bereich", "");
                text(ui, werte, "zeitraum", "Zeitraum", "z. B. 22.02.–05.03.2027");
                ui.label(theme::klein(t("Status")));
                let mut s = txt(&Value::Object(werte.clone()), "status");
                let o: Vec<(&str, &str)> = STATUS.iter().map(|x| (*x, *x)).collect();
                auswahl(ui, "b_form_status", &mut s, &o);
                werte.insert("status".into(), json!(s));
                ui.end_row();
                ui.label(theme::klein(t("Wunschfirma")));
                let mut fav = werte.get("favorit").and_then(Value::as_bool) == Some(true);
                ui.checkbox(&mut fav, "");
                werte.insert("favorit".into(), json!(fav));
                ui.end_row();
            });
            ui.add_space(6.0);
            ui.label(theme::fetter(t("Kontakt")));
            egui::Grid::new("b_form_2").num_columns(2).spacing([12.0, 6.0]).show(ui, |ui| {
                text(ui, werte, "ansprechpartner", "Ansprechpartner", "");
                text(ui, werte, "email", "E-Mail", "");
                text(ui, werte, "telefon", "Telefon", "");
                text(ui, werte, "webseite", "Webseite oder Stellenanzeige", "https://");
                text(ui, werte, "strasse", "Straße", "");
                text(ui, werte, "ort", "PLZ / Ort", "");
            });
            ui.add_space(6.0);
            ui.label(theme::fetter(t("Fristen")));
            egui::Grid::new("b_form_3").num_columns(2).spacing([12.0, 6.0]).show(ui, |ui| {
                text(ui, werte, "gesendet", "Gesendet am", "JJJJ-MM-TT");
                text(ui, werte, "antwort", "Antwort am", "JJJJ-MM-TT");
                text(ui, werte, "termin", "Termin", "JJJJ-MM-TT oder JJJJ-MM-TTTHH:MM");
                text(ui, werte, "nachfassen", "Nachfassen am", "JJJJ-MM-TT");
            });
            ui.add_space(6.0);
            ui.label(theme::fetter(t("Notiz")));
            let mut n = txt(&Value::Object(werte.clone()), "notiz");
            ui.add(egui::TextEdit::multiline(&mut n).desired_rows(4).desired_width(f32::INFINITY));
            werte.insert("notiz".into(), json!(n));
        });
        ui.add_space(6.0);
        ui.horizontal(|ui| {
            if theme::primaer(ui, "Speichern").clicked() { speichern = true; }
            if theme::knopf(ui, "Abbrechen").clicked() { schliessen = true; }
        });
    });
    if speichern {
        let w = Value::Object(werte.clone());
        let datum_falsch = ["gesendet", "antwort", "nachfassen"].into_iter().find(|f| !txt(&w, f).is_empty() && chrono::NaiveDate::parse_from_str(&txt(&w, f), "%Y-%m-%d").is_err());
        if txt(&w, "firma").trim().is_empty() {
            k.toasts.fehler(t("Die Firma fehlt"));
        } else if let Some(f) = datum_falsch {
            k.toasts.fehler(t(&format!("„{f}“ bitte als JJJJ-MM-TT eingeben")));
        } else {
            let mut daten = werte.clone();
            // ein Reiter, den es nicht mehr gibt, wird zu „ohne Reiter“ (sonst lehnt der Server die Bewerbung ab)
            if !eig.iter().any(|(i, _)| *i == txt(&w, "reiter")) { daten.insert("reiter".into(), json!("")); }
            match txt(&w, "nr").trim().parse::<i64>() {
                Ok(n) => { daten.insert("nr".into(), json!(n)); }
                Err(_) => { daten.remove("nr"); }
            }
            let neu = id.is_empty();
            if neu { daten.remove("id"); }
            if neu {
                let merken = z.neu_gewaehlt.clone();
                k.aktion_dann("bewerbung.neu", Value::Object(daten), move |e| { *sperre(&merken) = e.get("id").and_then(Value::as_str).map(String::from); });
            } else {
                k.aktion("bewerbung.update", Value::Object(daten));
            }
            schliessen = true;
        }
    }
    if schliessen || !offen { z.editor = None; }
}
