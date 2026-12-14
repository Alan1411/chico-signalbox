// Dateien: dein Google Drive über den Server (rclone dort). Ordner öffnen, Dateien herunterladen und hochladen
// (Knopf oder Datei ins Fenster ziehen), umbenennen, löschen (landet im Drive-Papierkorb) – web/seiten/dateien.js.
// Teilen: „Teilen“ bei einer Datei oder einem Ordner und „Senden“ (Dateien wählen, unverändert hochladen) legen einen Freigabe-Link an
// (server/teilen.js) und kopieren ihn. Wer ihn hat, lädt die Originale ohne Anmeldung, bis er abläuft oder zurückgezogen wird.
use super::{txt, zweistufig};
use crate::app::{sperre, Kontext};
use crate::format::{datum_zeit, zahl};
use crate::sprache::t;
use crate::theme;
use eframe::egui::{self, RichText, Ui};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

#[derive(Default)]
pub struct Zustand {
    pfad: String,
    liste: Arc<Mutex<Option<Result<Vec<Value>, String>>>>,
    geladen_fuer: Option<String>,
    suche: String,
    neuer_ordner: String,
    umbenennen: Option<(String, String)>,
    /// wird gerade verschoben: (Pfad, Name, Ordner?); Ziel ist der Ordner, den man danach öffnet
    schieben: Option<(String, String, bool)>,
    loeschen: Option<String>,
    status: Arc<Mutex<Option<String>>>,
    /// Gültigkeit neuer Links in Tagen (0 = nicht gewählt, gilt als 7)
    tage: u32,
    links: Links,
    links_offen: bool,
    links_angefordert: bool,
    link_zurueck: Option<String>,
}

type Links = Arc<Mutex<Option<Result<Vec<Value>, String>>>>;

/// Alles außer Buchstaben, Ziffern und - _ . ~ wird %-kodiert (für Adressen wie /api/dateien?pfad=…)
pub(super) fn kodieren(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}
fn verbinden(a: &str, b: &str) -> String {
    if a.is_empty() { b.to_string() } else { format!("{a}/{b}") }
}
fn eltern(p: &str) -> &str {
    p.rsplit_once('/').map_or("", |(a, _)| a)
}
/// Darf `quelle` in den Ordner `ziel`? Nicht dorthin, wo es schon liegt, und ein Ordner nie in sich selbst.
fn darf_hierher(quelle: &str, ordner: bool, ziel: &str) -> bool {
    eltern(quelle) != ziel && !(ordner && (ziel == quelle || ziel.starts_with(&format!("{quelle}/"))))
}
pub(super) fn groesse(n: Option<f64>) -> String {
    let Some(n) = n.filter(|n| *n >= 0.0) else { return "–".into() };
    if n < 1024.0 { format!("{n} B") }
    else if n < 1024.0 * 1024.0 { format!("{} KB", zahl(n / 1024.0)) }
    else if n < 1024.0_f64.powi(3) { format!("{} MB", crate::format::dezimal(n / 1024.0 / 1024.0, 1)) }
    else { format!("{} GB", crate::format::dezimal(n / 1024.0_f64.powi(3), 1)) }
}
pub(super) fn downloads() -> PathBuf {
    PathBuf::from(std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap_or_else(|_| ".".into())).join("Downloads")
}

fn laden(k: &Kontext, z: &Zustand) {
    let (pfad, slot) = (z.pfad.clone(), z.liste.clone());
    *sperre(&slot) = None;
    let (api, ctx) = (k.api.clone(), k.ctx.clone());
    let (toasts, tresor, abg) = (k.toasts.clone(), k.tresor.clone(), k.abgemeldet.clone());
    std::thread::spawn(move || {
        let r = api.get(&format!("/api/dateien?pfad={}", kodieren(&pfad)));
        *sperre(&slot) = Some(match r {
            Ok(j) => Ok(j.get("eintraege").and_then(Value::as_array).cloned().unwrap_or_default()),
            Err(e) => { crate::app::behandeln(e.clone(), &toasts, &tresor, &abg); Err(e.to_string()) }
        });
        ctx.request_repaint();
    });
}

/// Die Link-Liste vom Server holen und ablegen (blockiert: nur im Hintergrund-Thread aufrufen).
fn links_holen(api: &crate::api::Api, slot: &Mutex<Option<Result<Vec<Value>, String>>>) {
    if let Ok(j) = api.get("/api/freigaben") { *sperre(slot) = Some(Ok(j.get("eintraege").and_then(Value::as_array).cloned().unwrap_or_default())); }
}
fn links_laden(k: &Kontext, slot: Links) {
    let (api, ctx) = (k.api.clone(), k.ctx.clone());
    let (toasts, tresor, abg) = (k.toasts.clone(), k.tresor.clone(), k.abgemeldet.clone());
    std::thread::spawn(move || {
        *sperre(&slot) = Some(match api.get("/api/freigaben") {
            Ok(j) => Ok(j.get("eintraege").and_then(Value::as_array).cloned().unwrap_or_default()),
            Err(e) => { crate::app::behandeln(e.clone(), &toasts, &tresor, &abg); Err(e.to_string()) }
        });
        ctx.request_repaint();
    });
}
fn ist_abgelaufen(e: &Value) -> bool { e.get("abgelaufen").and_then(Value::as_bool) == Some(true) }

/// Den fertigen Link in die Zwischenablage legen und melden.
fn link_kopieren(ctx: &egui::Context, toasts: &crate::app::Toasts, basis: &str, freigabe: &Value, tage: Option<u32>) {
    ctx.copy_text(format!("{basis}{}", txt(freigabe, "token")));
    toasts.zeige(t(&match tage {
        Some(tg) => format!("Link kopiert, {tg} {} gültig", if tg == 1 { "Tag" } else { "Tage" }),
        None => "Link kopiert".to_string(),
    }));
}

/// Link zu einer Datei oder einem Ordner im Drive anlegen und kopieren.
fn teilen(k: &Kontext, pfad: String, tage: u32, links: Links) {
    let (ctx, toasts, api) = (k.ctx.clone(), k.toasts.clone(), k.api.clone());
    k.aufruf(move |a| a.post("/api/freigaben", &json!({ "pfad": pfad, "tage": tage })).map(|j| (a.url("/t/"), j)), move |(basis, j)| {
        link_kopieren(&ctx, &toasts, &basis, &j, Some(tage));
        links_holen(&api, &links);
    });
}

/// Dateien oder Fotos wählen, unverändert nach „Geteilt/Freigabe …“ ins Drive laden und einen Link dafür anlegen.
fn senden(k: &Kontext, status: Arc<Mutex<Option<String>>>, tage: u32, links: Links) {
    let (api, ctx, toasts) = (k.api.clone(), k.ctx.clone(), k.toasts.clone());
    std::thread::spawn(move || {
        let dateien = rfd::FileDialog::new().set_title(t("Dateien oder Fotos zum Senden wählen (bleiben im Original)")).pick_files().unwrap_or_default();
        if dateien.is_empty() { return; }
        let ordner = format!("Geteilt/Freigabe {}", chrono::Local::now().format("%Y-%m-%d %H%M"));
        let melden = |text: Option<String>| { *sperre(&status) = Some(text.unwrap_or_default()); ctx.request_repaint(); };
        for (i, d) in dateien.iter().enumerate() {
            let name = d.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            melden(Some(t(&format!("Lädt hoch {}/{}: {name} …", i + 1, dateien.len()))));
            if let Err(e) = api.hochladen(&format!("/api/dateien/hochladen?pfad={}&name={}", kodieren(&ordner), kodieren(&name)), d) {
                toasts.fehler(format!("{name}: {e}"));
                return melden(None);
            }
        }
        melden(Some(t("Link wird erstellt …")));
        match api.post("/api/freigaben", &json!({ "pfad": ordner, "tage": tage })) {
            Ok(j) => { link_kopieren(&ctx, &toasts, &api.url("/t/"), &j, Some(tage)); links_holen(&api, &links); }
            Err(e) => toasts.fehler(t(&format!("Link nicht angelegt: {e}"))),
        }
        melden(None);
    });
}

/// Dateien hochladen (jede in einem eigenen Schritt), danach die Liste neu laden. `quelle` liefert die Dateien im Hintergrund
/// (z. B. nach dem Datei-Dialog, der blockiert).
fn hochladen(k: &Kontext, status: Arc<Mutex<Option<String>>>, pfad: String, quelle: impl FnOnce() -> Vec<PathBuf> + Send + 'static) {
    let (api, ctx, toasts) = (k.api.clone(), k.ctx.clone(), k.toasts.clone());
    std::thread::spawn(move || {
        for d in quelle() {
            let name = d.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            *sperre(&status) = Some(t(&format!("Lädt hoch: {name} …")));
            ctx.request_repaint();
            match api.hochladen(&format!("/api/dateien/hochladen?pfad={}&name={}", kodieren(&pfad), kodieren(&name)), &d) {
                Ok(_) => toasts.zeige(t(&format!("Hochgeladen: {name}"))),
                Err(e) => toasts.fehler(format!("{name}: {e}")),
            }
        }
        *sperre(&status) = Some(String::new());
        ctx.request_repaint();
    });
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    if z.geladen_fuer.as_deref() != Some(&z.pfad) || sperre(&z.status).as_deref() == Some("") {
        *sperre(&z.status) = None;
        z.geladen_fuer = Some(z.pfad.clone());
        laden(k, z);
    }
    if !z.links_angefordert {
        z.links_angefordert = true;
        #[cfg(debug_assertions)] // Testmodus: KZ_APP_DATEIEN=links öffnet die Link-Liste
        if std::env::var("KZ_APP_DATEIEN").is_ok_and(|v| v.contains("links")) { z.links_offen = true; }
        links_laden(k, z.links.clone());
    }
    // Dateien ins Fenster gezogen?
    let abgelegt: Vec<PathBuf> = ui.ctx().input(|i| i.raw.dropped_files.iter().map(|f| f.path().to_path_buf()).filter(|p| p.is_file()).collect());
    if !abgelegt.is_empty() { hochladen(k, z.status.clone(), z.pfad.clone(), move || abgelegt); }

    let teile: Vec<String> = if z.pfad.is_empty() { vec![] } else { z.pfad.split('/').map(String::from).collect() };
    let mut gehe: Option<String> = None;
    let mut suche_h = z.suche.clone(); // die Kopfzeile ändert nur diese Kopie, der Inhalt liest z.suche
    let mut links_offen_h = z.links_offen; // ebenso: die Kopfzeile schaltet um, der Inhalt zeigt die Liste
    let tage_wert = if z.tage == 0 { 7 } else { z.tage };
    let aktive_links = sperre(&z.links).as_ref().and_then(|r| r.as_ref().ok()).map(|l| l.iter().filter(|e| !ist_abgelaufen(e)).count()).unwrap_or(0);
    theme::karte(ui, "Google Drive", |ui| {
        if theme::primaer(ui, "Hochladen").clicked() {
            hochladen(k, z.status.clone(), z.pfad.clone(), || rfd::FileDialog::new().set_title(t("Dateien zum Hochladen wählen")).pick_files().unwrap_or_default());
        }
        // Die Kopfzeile läuft von rechts nach links: Hochladen, Senden, Links, Anlegen, Eingabefeld, Suche ergibt sichtbar Suche | Feld | Anlegen | Links | Senden | Hochladen
        if theme::knopf_klein(ui, "Senden").on_hover_text(t("Dateien oder Fotos im Original per Link verschicken")).clicked() { senden(k, z.status.clone(), tage_wert, z.links.clone()); }
        let links_text = if aktive_links > 0 { format!("Links ({aktive_links})") } else { "Links".to_string() };
        if theme::knopf_klein(ui, &links_text).on_hover_text(t("Freigabe-Links ansehen oder zurückziehen")).clicked() { links_offen_h = !links_offen_h; }
        if theme::knopf_klein(ui, "Anlegen").clicked() && !z.neuer_ordner.trim().is_empty() {
            let (pfad, ctx) = (verbinden(&z.pfad, z.neuer_ordner.trim()), k.ctx.clone());
            let (liste, ordner_pfad, api) = (z.liste.clone(), z.pfad.clone(), k.api.clone());
            k.aufruf(move |a| a.post("/api/dateien/ordner", &json!({ "pfad": pfad })), move |_| {
                if let Ok(j) = api.get(&format!("/api/dateien?pfad={}", kodieren(&ordner_pfad))) { *sperre(&liste) = Some(Ok(j.get("eintraege").and_then(Value::as_array).cloned().unwrap_or_default())); }
                ctx.request_repaint();
            });
            z.neuer_ordner.clear();
        }
        ui.add(egui::TextEdit::singleline(&mut z.neuer_ordner).hint_text(t("Neuer Ordner")).desired_width(150.0));
        ui.add(egui::TextEdit::singleline(&mut suche_h).hint_text(t("In diesem Ordner suchen")).desired_width(200.0));
    }, |ui| {
        ui.horizontal_wrapped(|ui| {
            if theme::knopf_klein(ui, "Google Drive").clicked() { gehe = Some(String::new()); }
            for (i, teil) in teile.iter().enumerate() {
                ui.label(theme::klein("/"));
                if theme::knopf_klein_roh(ui, teil).clicked() { gehe = Some(teile[..=i].join("/")); }
            }
        });
        if let Some(s) = sperre(&z.status).as_ref().filter(|s| !s.is_empty()) { theme::hinweisbox(ui, s); }
        if let Some((quelle, name, ordner)) = z.schieben.clone() {
            theme::hinweisbox(ui, &t(&format!("„{name}“ verschieben: Zielordner öffnen, dann „Hierher verschieben“.")));
            ui.horizontal(|ui| {
                let geht = darf_hierher(&quelle, ordner, &z.pfad);
                if ui.add_enabled_ui(geht, |ui| theme::primaer(ui, "Hierher verschieben")).inner.clicked() {
                    let (von, nach) = (quelle.clone(), verbinden(&z.pfad, &name));
                    let ziel = teile.last().cloned().unwrap_or_else(|| "Google Drive".into());
                    let (api, liste, ordner_pfad, toasts) = (k.api.clone(), z.liste.clone(), z.pfad.clone(), k.toasts.clone());
                    k.aufruf(move |a| a.post("/api/dateien/umbenennen", &json!({ "von": von, "nach": nach })), move |_| {
                        toasts.zeige(t(&format!("Verschoben nach {ziel}")));
                        if let Ok(j) = api.get(&format!("/api/dateien?pfad={}", kodieren(&ordner_pfad))) { *sperre(&liste) = Some(Ok(j.get("eintraege").and_then(Value::as_array).cloned().unwrap_or_default())); }
                    });
                    z.schieben = None;
                }
                if theme::knopf_klein(ui, "Abbrechen").clicked() { z.schieben = None; }
                if !geht { ui.label(theme::klein(t(if eltern(&quelle) == z.pfad { "Liegt schon hier." } else { "Ein Ordner kann nicht in sich selbst." }))); }
            });
        }
        ui.label(theme::klein(t("Dateien lassen sich auch ins Fenster ziehen. Herunterladen speichert nach Downloads. Je nach Speicher landet Gelöschtes im Papierkorb oder ist endgültig weg.")));
        ui.horizontal(|ui| {
            ui.label(theme::klein(t("Teilen: Link gültig für")));
            for (tg, n) in [(1u32, "1 Tag"), (7, "7 Tage"), (30, "30 Tage")] { if ui.selectable_label(tage_wert == tg, t(n)).clicked() { z.tage = tg; } }
            ui.label(theme::klein(t("· Originale, nichts wird komprimiert")));
        });
        if z.links_offen {
            ui.separator();
            let basis = k.api.url("/t/");
            match sperre(&z.links).clone() {
                None => { ui.label(theme::klein(t("Lade Links …"))); }
                Some(Err(f)) => theme::fehlerbox(ui, &f),
                Some(Ok(l)) if l.is_empty() => { ui.label(theme::klein(t("Keine Links. Bei einer Datei oder einem Ordner „Teilen“ wählen oder oben „Senden“."))); }
                Some(Ok(l)) => {
                    egui::Grid::new("linkliste").striped(true).spacing([18.0, 6.0]).show(ui, |ui| {
                        for h in ["Was", "Gültig bis", "Abrufe", ""] { ui.label(theme::klein(t(h))); }
                        ui.end_row();
                        for e in &l {
                            let abgelaufen = ist_abgelaufen(e);
                            let ordner = e.get("ordner").and_then(Value::as_bool) == Some(true);
                            ui.label(format!("{}{}", if ordner { "▸ " } else { "" }, txt(e, "name")));
                            ui.label(theme::klein(if abgelaufen { t("abgelaufen") } else { datum_zeit(&txt(e, "bis")) }));
                            ui.label(RichText::new(e.get("downloads").and_then(Value::as_u64).unwrap_or(0).to_string()).family(theme::mono()).size(12.0));
                            ui.horizontal(|ui| {
                                if !abgelaufen && theme::knopf_klein(ui, "Kopieren").clicked() { link_kopieren(&k.ctx, &k.toasts, &basis, e, None); }
                                let id = txt(e, "id");
                                if zweistufig(ui, &mut z.link_zurueck, &id, "Zurückziehen", "Wirklich zurückziehen") {
                                    let (api, slot) = (k.api.clone(), z.links.clone());
                                    k.aufruf(move |a| a.post("/api/freigaben/loeschen", &json!({ "id": id })), move |_| links_holen(&api, &slot));
                                }
                            });
                            ui.end_row();
                        }
                    });
                }
            }
            ui.separator();
        }
        ui.add_space(6.0);
        let liste = sperre(&z.liste).clone();
        let eintraege = match liste {
            None => { ui.label(theme::klein(t("Lade …"))); return; }
            Some(Err(f)) => { theme::fehlerbox(ui, &f); return; }
            Some(Ok(l)) => l,
        };
        let q = z.suche.to_lowercase();
        let sichtbar: Vec<&Value> = eintraege.iter().filter(|e| q.is_empty() || txt(e, "name").to_lowercase().contains(&q)).collect();
        if sichtbar.is_empty() { theme::leer(ui, if q.is_empty() { "Dieser Ordner ist leer. Dateien hierher ziehen oder „Hochladen“." } else { "Nichts gefunden." }); }
        if !teile.is_empty() && theme::knopf_klein(ui, "← eine Ebene hoch").clicked() { gehe = Some(teile[..teile.len() - 1].join("/")); }
        egui::Grid::new("dateiliste").striped(true).spacing([18.0, 6.0]).show(ui, |ui| {
            for h in ["Name", "Größe", "Geändert", ""] { ui.label(theme::klein(t(h))); }
            ui.end_row();
            for e in sichtbar {
                let name = txt(e, "name");
                let ist_ordner = e.get("ordner").and_then(Value::as_bool) == Some(true);
                let pfad = verbinden(&z.pfad, &name);
                if ist_ordner {
                    if ui.link(RichText::new(format!("▸ {name}"))).clicked() { gehe = Some(pfad.clone()); }
                } else {
                    ui.label(&name);
                }
                ui.label(RichText::new(if ist_ordner { String::new() } else { groesse(e.get("groesse").and_then(Value::as_f64)) }).family(theme::mono()).size(12.0));
                ui.label(theme::klein(datum_zeit(&txt(e, "geaendert"))));
                ui.horizontal(|ui| {
                    if !ist_ordner && theme::knopf_klein(ui, "Herunterladen").clicked() {
                        let ziel = downloads().join(&name);
                        let (toasts, ctx) = (k.toasts.clone(), k.ctx.clone());
                        let url = format!("/api/dateien/laden?pfad={}", kodieren(&pfad));
                        k.aufruf(move |a| a.herunterladen(&url, &ziel).map(|n| (ziel, n)), move |(ziel, n)| {
                            toasts.zeige(t(&format!("Gespeichert: {} ({})", ziel.display(), groesse(Some(n as f64)))));
                            ctx.request_repaint();
                        });
                    }
                    if theme::knopf_klein(ui, "Teilen").on_hover_text(t("Link zum Weitergeben anlegen und kopieren (Original)")).clicked() { teilen(k, pfad.clone(), tage_wert, z.links.clone()); }
                    match &mut z.umbenennen {
                        Some((alt, neu)) if *alt == name => {
                            ui.add(egui::TextEdit::singleline(neu).desired_width(160.0));
                            if theme::knopf_klein(ui, "OK").clicked() && !neu.trim().is_empty() && *neu != *alt {
                                let (von, nach) = (verbinden(&z.pfad, alt), verbinden(&z.pfad, neu.trim()));
                                let (api, liste, ordner_pfad) = (k.api.clone(), z.liste.clone(), z.pfad.clone());
                                k.aufruf(move |a| a.post("/api/dateien/umbenennen", &json!({ "von": von, "nach": nach })), move |_| {
                                    if let Ok(j) = api.get(&format!("/api/dateien?pfad={}", kodieren(&ordner_pfad))) { *sperre(&liste) = Some(Ok(j.get("eintraege").and_then(Value::as_array).cloned().unwrap_or_default())); }
                                });
                                z.umbenennen = None;
                            } else if theme::knopf_klein(ui, "Abbrechen").clicked() { z.umbenennen = None; }
                        }
                        _ => { if theme::knopf_klein(ui, "Umbenennen").clicked() { z.umbenennen = Some((name.clone(), name.clone())); } }
                    }
                    if theme::knopf_klein(ui, "Verschieben").on_hover_text(t("In einen anderen Ordner verschieben")).clicked() { z.schieben = Some((pfad.clone(), name.clone(), ist_ordner)); }
                    if zweistufig(ui, &mut z.loeschen, &pfad, "Löschen", if ist_ordner { "Ordner samt Inhalt löschen" } else { "Wirklich löschen" }) {
                        let (api, liste, ordner_pfad) = (k.api.clone(), z.liste.clone(), z.pfad.clone());
                        let body = json!({ "pfad": pfad, "ordner": ist_ordner });
                        k.aufruf(move |a| a.post("/api/dateien/loeschen", &body), move |_| {
                            if let Ok(j) = api.get(&format!("/api/dateien?pfad={}", kodieren(&ordner_pfad))) { *sperre(&liste) = Some(Ok(j.get("eintraege").and_then(Value::as_array).cloned().unwrap_or_default())); }
                        });
                    }
                });
                ui.end_row();
            }
        });
    });
    z.suche = suche_h;
    z.links_offen = links_offen_h;
    if let Some(p) = gehe { z.pfad = p; z.suche.clear(); }
}

#[cfg(test)]
mod tests {
    #[test]
    fn verschieben_nur_wohin_es_geht() {
        assert!(super::darf_hierher("A/x.txt", false, "B"));
        assert!(super::darf_hierher("A/x.txt", false, ""));
        assert!(!super::darf_hierher("A/x.txt", false, "A"));
        assert!(!super::darf_hierher("x.txt", false, ""));
        assert!(!super::darf_hierher("A/Ordner", true, "A/Ordner"));
        assert!(!super::darf_hierher("A/Ordner", true, "A/Ordner/Unter"));
        assert!(super::darf_hierher("A/Ordner", true, "A/Ordner2"));
    }

    #[test]
    fn adressen_kodieren() {
        assert_eq!(super::kodieren("Ordner/Datei äö.txt"), "Ordner%2FDatei%20%C3%A4%C3%B6.txt");
        assert_eq!(super::kodieren("a-b_c.d~e"), "a-b_c.d~e");
    }
}
