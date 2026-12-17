// Chat auf der Login-Seite (server/gaeste.js, web/gaeste.js, web/seiten/gaestechat.js):
// Gäste mit PIN neben der Anmeldung, der Besitzer verwaltet ihn in den Einstellungen.
use crate::api::Api;
use crate::app::{hintergrund, sperre, Kontext, Toasts};
use crate::format::datum_zeit;
use crate::sprache::t;
use crate::theme;
use eframe::egui::{self, Frame, Margin, RichText, Stroke, Ui};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

const EMOJIS: [&str; 4] = ["👍", "❤", "😂", "🎉"];
const GB: u64 = 1024 * 1024 * 1024;
const GAST_MAX: u64 = 5 * GB;
const BESITZER_MAX: u64 = 50 * GB;

/// Was man bei einer Nachricht anklicken kann.
enum Wahl {
    Reagieren(String, &'static str),
    Antworten(String, String),
    Loeschen(String),
    Laden(String, String),
}

fn feld<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

fn groesse(n: u64) -> String {
    if n >= GB { format!("{:.1} GB", n as f64 / GB as f64) } else if n >= 1 << 20 { format!("{:.1} MB", n as f64 / (1 << 20) as f64) } else { format!("{} KB", n.div_ceil(1024)) }
}

fn kodieren(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Freier Name in „Downloads“; vom Server kommt nur der letzte Teil, nie ein Pfad.
fn ziel_in_downloads(name: &str) -> PathBuf {
    let heim = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap_or_else(|_| ".".into());
    let name = std::path::Path::new(name).file_name().and_then(|n| n.to_str()).unwrap_or("Datei");
    let ordner = PathBuf::from(heim).join("Downloads");
    let mut ziel = ordner.join(name);
    for i in 2.. {
        if !ziel.exists() { break; }
        ziel = ordner.join(format!("{i} {name}"));
    }
    ziel
}

/// Markiert die Datei wie ein Browser-Download („aus dem Internet“), damit Windows vor Programmen warnt.
fn herkunft_markieren(ziel: &std::path::Path) {
    #[cfg(windows)]
    {
        let mut strom = ziel.as_os_str().to_owned();
        strom.push(":Zone.Identifier");
        let _ = std::fs::write(PathBuf::from(strom), "[ZoneTransfer]\r\nZoneId=3\r\n");
    }
    #[cfg(not(windows))]
    let _ = ziel;
}

/// Eine Nachricht; alles Fremde als reiner Text.
fn zeile(ui: &mut Ui, n: &Value, darf_loeschen: bool) -> Option<Wahl> {
    let pal = theme::p();
    let (id, mut wahl) = (feld(n, "id").to_string(), None);
    let farbe = if n.get("ich").and_then(Value::as_bool) == Some(true) { pal.accent } else { pal.text };
    ui.horizontal(|ui| {
        ui.label(theme::fetter(feld(n, "name")).color(farbe));
        ui.label(theme::klein(datum_zeit(feld(n, "zeit"))));
    });
    if let Some(q) = n.get("antwort") {
        ui.add(egui::Label::new(theme::klein(format!("↩ {}: {}", feld(q, "name"), feld(q, "text")))).wrap());
    }
    if !feld(n, "text").is_empty() {
        ui.add(egui::Label::new(RichText::new(feld(n, "text"))).wrap());
    }
    if let Some(d) = n.get("datei") {
        let text = format!("📎 {} · {}", feld(d, "name"), groesse(d.get("groesse").and_then(Value::as_u64).unwrap_or(0)));
        if ui.add(egui::Button::new(text).wrap()).on_hover_text(t("Nach Downloads speichern")).clicked() {
            wahl = Some(Wahl::Laden(id.clone(), feld(d, "name").to_string()));
        }
    }
    ui.horizontal_wrapped(|ui| {
        for e in EMOJIS {
            let r = n.get("reaktionen").and_then(Value::as_array).and_then(|a| a.iter().find(|r| feld(r, "emoji") == e));
            let text = match r.and_then(|r| r.get("anzahl")).and_then(Value::as_u64) { Some(z) => format!("{e} {z}"), None => e.to_string() };
            let meins = r.and_then(|r| r.get("meins")).and_then(Value::as_bool) == Some(true);
            if ui.add(egui::Button::new(RichText::new(text).size(12.0)).selected(meins)).clicked() { wahl = Some(Wahl::Reagieren(id.clone(), e)); }
        }
        if ui.small_button("↩").on_hover_text(t("Antworten")).clicked() {
            let kurz = if feld(n, "text").is_empty() { n.get("datei").map_or("", |d| feld(d, "name")) } else { feld(n, "text") };
            wahl = Some(Wahl::Antworten(id.clone(), format!("{}: {}", feld(n, "name"), kurz.chars().take(60).collect::<String>())));
        }
        if darf_loeschen && theme::knopf_klein(ui, "Löschen").clicked() { wahl = Some(Wahl::Loeschen(id.clone())); }
    });
    ui.add_space(8.0);
    wahl
}

/// Zeigt, worauf geantwortet wird, mit einem Knopf zum Zurücknehmen.
fn zitat(ui: &mut Ui, antwort: &mut Option<(String, String)>) {
    let Some(text) = antwort.as_ref().map(|a| a.1.clone()) else { return };
    ui.horizontal(|ui| {
        if ui.small_button("✕").on_hover_text(t("Abbrechen")).clicked() { *antwort = None; }
        ui.add(egui::Label::new(theme::klein(format!("↩ {text}"))).truncate());
    });
}

fn gezogene_dateien(ui: &Ui) -> Vec<PathBuf> {
    ui.input(|i| i.raw.dropped_files.iter().map(|f| f.path().to_path_buf()).filter(|p| p.is_file()).collect())
}

// ---- Gast auf dem Anmeldebildschirm ----

#[derive(Default)]
struct Stand {
    an: bool,
    token: String,
    nachrichten: Vec<Value>,
    fehler: String,
    fortschritt: String,
    laeuft: bool,
    gesendet: bool,
}

#[derive(Default)]
pub struct Gast {
    stand: Arc<Mutex<Stand>>,
    server: String,
    pin: String,
    name: String,
    text: String,
    antwort: Option<(String, String)>,
    abruf: Option<f64>,
}

fn liste(api: &Api, stand: &Mutex<Stand>) {
    let token = sperre(stand).token.clone();
    if token.is_empty() { return; }
    match api.gast("/api/gaeste/liste", &token, None) {
        Ok(j) => sperre(stand).nachrichten = j.get("nachrichten").and_then(Value::as_array).cloned().unwrap_or_default(),
        // 403: PIN geändert oder abgelaufen → neu eingeben
        Err((403, _)) => sperre(stand).token.clear(),
        Err(_) => {}
    }
}

/// Dateien nacheinander hochladen; `fortschritt` bekommt „name: 42 %“.
fn alle_hochladen(api: &Api, gast: &str, pfad: impl Fn(&str) -> String, dateien: &[PathBuf], max: u64, fortschritt: impl Fn(String)) -> Result<(), String> {
    for d in dateien {
        let name = d.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        if std::fs::metadata(d).map_or(0, |m| m.len()) > max {
            return Err(format!("Datei zu groß (höchstens {} GB)", max / GB));
        }
        let mut zuletzt = 101;
        api.hochladen_gross(&pfad(&kodieren(&name)), d, gast, |fertig, alles| {
            let prozent = fertig * 100 / alles.max(1);
            if prozent != zuletzt { zuletzt = prozent; fortschritt(format!("{name}: {prozent} %")); }
        }).map_err(|e| e.to_string())?;
    }
    Ok(())
}

impl Gast {
    /// Zeichnet die Spalte nur, wenn der Server den Chat anhat. `adresse_fertig`: nicht schon beim Tippen anfragen.
    pub fn zeige(&mut self, ui: &mut Ui, server: &str, adresse_fertig: bool, toasts: &Toasts) {
        let server = server.trim();
        if adresse_fertig && server != self.server {
            // anderer Server: PIN-Token und Nachrichten gehören nicht dorthin
            *self = Gast { server: server.to_string(), name: std::mem::take(&mut self.name), ..Default::default() };
        }
        if self.server.is_empty() { return; }
        let api = Api::neu(&self.server, None);
        // nur zum Testen (Debug-Build): KZ_APP_GASTPIN=<PIN> öffnet den Chat ohne Tippen
        #[cfg(debug_assertions)]
        if let Ok(pin) = std::env::var("KZ_APP_GASTPIN") {
            if sperre(&self.stand).token.is_empty() {
                if let Ok(j) = api.gast("/api/gaeste/anmelden", "", Some(&json!({ "pin": pin }))) { sperre(&self.stand).token = feld(&j, "token").to_string(); }
            }
        }
        let jetzt = ui.input(|i| i.time);
        if self.abruf.is_none_or(|z| jetzt - z >= 5.0) {
            self.abruf = Some(jetzt);
            let (api, stand) = (api.clone(), self.stand.clone());
            hintergrund(ui.ctx(), move || {
                let an = api.gast("/api/gaeste/status", "", None).is_ok_and(|j| j.get("an").and_then(Value::as_bool) == Some(true));
                sperre(&stand).an = an;
                if an { liste(&api, &stand); }
            });
        }
        ui.ctx().request_repaint_after(Duration::from_secs(5));
        if !sperre(&self.stand).an { return; }

        let pal = theme::p();
        egui::Panel::right("gastchat").resizable(false).exact_size(340.0)
            .frame(Frame::new().fill(pal.card).stroke(Stroke::new(1.0, pal.border2)).inner_margin(Margin::same(16)))
            .show(ui, |ui| self.inhalt(ui, api, toasts));
    }

    fn inhalt(&mut self, ui: &mut Ui, api: Api, toasts: &Toasts) {
        let (token, nachrichten, fehler, fortschritt, laeuft, gesendet) = {
            let mut s = sperre(&self.stand);
            (s.token.clone(), s.nachrichten.clone(), s.fehler.clone(), s.fortschritt.clone(), s.laeuft, std::mem::take(&mut s.gesendet))
        };
        if gesendet { self.text.clear(); self.antwort = None; }
        ui.label(theme::fetter(t("Chat")));
        ui.add_space(8.0);
        let enter = ui.input(|i| i.key_pressed(egui::Key::Enter));

        if token.is_empty() {
            ui.label(theme::klein(t("4-stellige PIN")));
            let eingabe = ui.add(egui::TextEdit::singleline(&mut self.pin).password(true).char_limit(4).desired_width(f32::INFINITY));
            self.pin.retain(|c| c.is_ascii_digit());
            ui.add_space(6.0);
            if (theme::primaer(ui, "Chat öffnen").clicked() || (eingabe.lost_focus() && enter)) && self.pin.len() == 4 && !laeuft {
                let pin = std::mem::take(&mut self.pin);
                self.im_hintergrund(ui, move |stand| {
                    let j = api.gast("/api/gaeste/anmelden", "", Some(&json!({ "pin": pin }))).map_err(|e| e.1)?;
                    sperre(stand).token = feld(&j, "token").to_string();
                    liste(&api, stand);
                    Ok(())
                });
            }
        } else {
            let mut wahl = None;
            egui::ScrollArea::vertical().max_height((ui.available_height() - 190.0).max(80.0)).auto_shrink([false, false]).stick_to_bottom(true).show(ui, |ui| {
                for n in &nachrichten {
                    if let Some(w) = zeile(ui, n, n.get("meins").and_then(Value::as_bool) == Some(true)) { wahl = Some(w); }
                }
            });
            ui.separator();
            zitat(ui, &mut self.antwort);
            ui.add(egui::TextEdit::singleline(&mut self.name).hint_text(t("Name")).char_limit(30).desired_width(f32::INFINITY));
            let eingabe = ui.add(egui::TextEdit::singleline(&mut self.text).hint_text(t("Nachricht")).char_limit(500).desired_width(f32::INFINITY));
            ui.add_space(4.0);
            let name = self.name.trim().to_string();
            let antwort = self.antwort.as_ref().map(|a| a.0.clone()).unwrap_or_default();
            let mut dateien = gezogene_dateien(ui);
            ui.horizontal(|ui| {
                let fertig = !name.is_empty() && !self.text.trim().is_empty();
                if (theme::primaer(ui, "Senden").clicked() || (eingabe.lost_focus() && enter)) && fertig && !laeuft {
                    let (api, token, body) = (api.clone(), token.clone(), json!({ "name": name, "text": self.text, "antwort": antwort }));
                    self.im_hintergrund(ui, move |stand| {
                        api.gast("/api/gaeste/senden", &token, Some(&body)).map_err(|e| e.1)?;
                        sperre(stand).gesendet = true;
                        liste(&api, stand);
                        Ok(())
                    });
                }
                if theme::knopf(ui, "Datei senden").on_hover_text(t("Höchstens 5 GB. Dateien lassen sich auch ins Fenster ziehen.")).clicked() {
                    // der Dialog blockiert das Fenster kurz, dafür braucht es keinen eigenen Zustand
                    dateien = rfd::FileDialog::new().pick_files().unwrap_or_default();
                }
            });
            if !dateien.is_empty() && !laeuft {
                if name.is_empty() {
                    sperre(&self.stand).fehler = "Bitte zuerst den Namen eingeben".into();
                } else {
                    let (api, token, ctx) = (api.clone(), token.clone(), ui.ctx().clone());
                    let (name, antwort) = (kodieren(&name), kodieren(&antwort));
                    self.antwort = None;
                    self.im_hintergrund(ui, move |stand| {
                        let pfad = |datei: &str| format!("/api/gaeste/datei?name={name}&datei={datei}&antwort={antwort}");
                        let r = alle_hochladen(&api, &token, pfad, &dateien, GAST_MAX, |s| { sperre(stand).fortschritt = s; ctx.request_repaint(); });
                        liste(&api, stand);
                        r
                    });
                }
            }
            match wahl {
                Some(Wahl::Antworten(id, text)) => self.antwort = Some((id, text)),
                Some(Wahl::Reagieren(id, emoji)) => self.senden(ui, api, token, "/api/gaeste/reaktion", json!({ "id": id, "emoji": emoji })),
                Some(Wahl::Loeschen(id)) => self.senden(ui, api, token, "/api/gaeste/loeschen", json!({ "id": id })),
                Some(Wahl::Laden(id, name)) => {
                    let (toasts, ziel) = (toasts.clone(), ziel_in_downloads(&name));
                    self.im_hintergrund(ui, move |_| {
                        api.gast_herunterladen(&format!("/api/gaeste/datei?id={}", kodieren(&id)), &token, &ziel).map_err(|e| e.to_string())?;
                        herkunft_markieren(&ziel);
                        toasts.zeige(t(&format!("Gespeichert: {}", ziel.display())));
                        Ok(())
                    });
                }
                None => {}
            }
        }
        if !fortschritt.is_empty() { ui.label(theme::klein(fortschritt)); }
        if !fehler.is_empty() { ui.colored_label(theme::p().danger, t(&fehler)); }
    }

    fn senden(&self, ui: &Ui, api: Api, token: String, pfad: &'static str, body: Value) {
        self.im_hintergrund(ui, move |stand| {
            api.gast(pfad, &token, Some(&body)).map_err(|e| e.1)?;
            liste(&api, stand);
            Ok(())
        });
    }

    fn im_hintergrund(&self, ui: &Ui, f: impl FnOnce(&Mutex<Stand>) -> Result<(), String> + Send + 'static) {
        {
            let mut s = sperre(&self.stand);
            s.laeuft = true;
            s.fehler.clear();
        }
        let stand = self.stand.clone();
        hintergrund(ui.ctx(), move || {
            let r = f(&stand);
            let mut s = sperre(&stand);
            s.laeuft = false;
            s.fortschritt.clear();
            if let Err(e) = r { s.fehler = e; }
        });
    }
}

// ---- Einstellungen: PIN setzen, mitlesen, antworten, aufräumen ----

#[derive(Default)]
pub struct Verwaltung {
    daten: Arc<Mutex<Option<Value>>>,
    abruf: Option<f64>,
    pin: String,
    text: String,
    antwort: Option<(String, String)>,
    frage: Option<String>,
    fortschritt: Arc<Mutex<String>>,
}

pub fn verwaltung(ui: &mut Ui, k: &mut Kontext, z: &mut Verwaltung) {
    let jetzt = ui.input(|i| i.time);
    if z.abruf.is_none_or(|a| jetzt - a >= 10.0) {
        z.abruf = Some(jetzt);
        let slot = z.daten.clone();
        k.aufruf(|a| a.get("/api/gaestechat"), move |j| *sperre(&slot) = Some(j));
    }
    ui.ctx().request_repaint_after(Duration::from_secs(10));
    let Some(d) = sperre(&z.daten).clone() else { ui.label(theme::klein(t("Lade …"))); return };
    if d.get("verfuegbar").and_then(Value::as_bool) != Some(true) { return; }
    let an = d.get("an").and_then(Value::as_bool) == Some(true);
    let nachrichten = d.get("nachrichten").and_then(Value::as_array).cloned().unwrap_or_default();
    // Aktion schicken und danach den neuen Stand holen
    let tun = |k: &Kontext, slot: Arc<Mutex<Option<Value>>>, pfad: &'static str, body: Value| {
        k.aufruf(move |a| { a.post(pfad, &body)?; a.get("/api/gaestechat") }, move |j| *sperre(&slot) = Some(j));
    };

    theme::karte(ui, "Chat auf der Login-Seite", |_| {}, |ui| {
        ui.label(theme::klein(t(if an { "Der Chat ist an. Wer die PIN kennt, kann ohne Konto auf der Login-Seite lesen und schreiben." } else { "Der Chat ist aus, bis du eine PIN setzt." })));
        ui.label(theme::klein(t("Dateien landen auf deinem Speicher unter Claude/Login-Chat. Gäste bis 5 GB am Tag, du bis 50 GB je Datei.")));
        ui.horizontal_wrapped(|ui| {
            ui.add(egui::TextEdit::singleline(&mut z.pin).hint_text(t("Neue PIN (4 Ziffern)")).char_limit(4).desired_width(180.0));
            z.pin.retain(|c| c.is_ascii_digit());
            if theme::primaer(ui, "PIN setzen").clicked() && z.pin.len() == 4 {
                tun(k, z.daten.clone(), "/api/gaestechat/pin", json!({ "pin": std::mem::take(&mut z.pin) }));
                k.toast(t("PIN gespeichert"));
            }
            if an && theme::knopf(ui, "Chat ausschalten").clicked() { tun(k, z.daten.clone(), "/api/gaestechat/pin", json!({ "pin": "" })); }
        });
        let mut wahl = None;
        if !nachrichten.is_empty() {
            ui.add_space(8.0);
            egui::ScrollArea::vertical().id_salt("gaestechat").max_height(360.0).auto_shrink([false, true]).show(ui, |ui| {
                for n in &nachrichten {
                    if let Some(w) = zeile(ui, n, true) { wahl = Some(w); }
                }
            });
            if crate::seiten::zweistufig(ui, &mut z.frage, "alle", "Alle löschen", "Alle Nachrichten löschen") {
                tun(k, z.daten.clone(), "/api/gaestechat/loeschen", json!({ "id": "alle" }));
            }
        }
        match wahl {
            Some(Wahl::Antworten(id, text)) => z.antwort = Some((id, text)),
            Some(Wahl::Reagieren(id, emoji)) => tun(k, z.daten.clone(), "/api/gaestechat/reaktion", json!({ "id": id, "emoji": emoji })),
            Some(Wahl::Loeschen(id)) => tun(k, z.daten.clone(), "/api/gaestechat/loeschen", json!({ "id": id })),
            Some(Wahl::Laden(id, name)) => {
                let (toasts, ziel) = (k.toasts.clone(), ziel_in_downloads(&name));
                k.aufruf(move |a| a.herunterladen(&format!("/api/gaestechat/datei?id={}", kodieren(&id)), &ziel).map(|_| { herkunft_markieren(&ziel); ziel }),
                    move |ziel| toasts.zeige(t(&format!("Gespeichert: {}", ziel.display()))));
            }
            None => {}
        }
        if an || !nachrichten.is_empty() {
            ui.add_space(8.0);
            zitat(ui, &mut z.antwort);
            let antwort = z.antwort.as_ref().map(|a| a.0.clone()).unwrap_or_default();
            // nur über den Knopf, nicht durch Hineinziehen: die Datei sehen sofort alle Gäste
            let mut dateien: Vec<PathBuf> = Vec::new();
            ui.horizontal(|ui| {
                let eingabe = ui.add(egui::TextEdit::singleline(&mut z.text).hint_text(t("Antworten")).char_limit(500).desired_width(360.0));
                let enter = eingabe.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
                if (theme::knopf(ui, "Senden").clicked() || enter) && !z.text.trim().is_empty() {
                    tun(k, z.daten.clone(), "/api/gaestechat/senden", json!({ "text": std::mem::take(&mut z.text), "antwort": antwort }));
                    z.antwort = None;
                }
                if theme::knopf(ui, "Datei senden").clicked() { dateien = rfd::FileDialog::new().pick_files().unwrap_or_default(); }
            });
            if !dateien.is_empty() && sperre(&z.fortschritt).is_empty() {
                z.antwort = None;
                let (slot, stand, ctx, antwort) = (z.daten.clone(), z.fortschritt.clone(), k.ctx.clone(), kodieren(&antwort));
                *sperre(&stand) = "…".into();
                let (api, toasts) = (k.api.clone(), k.toasts.clone());
                hintergrund(&k.ctx, move || {
                    let pfad = |datei: &str| format!("/api/gaestechat/datei?datei={datei}&antwort={antwort}");
                    if let Err(e) = alle_hochladen(&api, "", pfad, &dateien, BESITZER_MAX, |s| { *sperre(&stand) = s; ctx.request_repaint(); }) {
                        toasts.fehler(t(&e));
                    }
                    if let Ok(j) = api.get("/api/gaestechat") { *sperre(&slot) = Some(j); }
                    sperre(&stand).clear();
                });
            }
            let fortschritt = sperre(&z.fortschritt).clone();
            if !fortschritt.is_empty() { ui.label(theme::klein(fortschritt)); }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[test]
    fn gast_anfrage_ohne_app_token_und_403_kommt_an() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let adresse = format!("http://{}", l.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let (mut c, _) = l.accept().unwrap();
            let mut puffer = [0u8; 2048];
            let n = c.read(&mut puffer).unwrap();
            let body = r#"{"fehler":"Bitte die PIN eingeben","pin":true}"#;
            write!(c, "HTTP/1.1 403 Forbidden\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
            String::from_utf8_lossy(&puffer[..n]).to_lowercase()
        });
        let api = Api::neu(&adresse, Some("app-token".into()));
        let fehler = api.gast("/api/gaeste/liste", "gast-token", None).unwrap_err();
        let anfrage = server.join().unwrap();
        assert_eq!(fehler.0, 403);
        assert!(anfrage.contains("x-gast: gast-token"));
        assert!(!anfrage.contains("app-token"));
    }

    #[cfg(windows)]
    #[test]
    fn download_traegt_die_internet_marke() {
        let ziel = std::env::temp_dir().join(format!("kz-marke-{}.txt", std::process::id()));
        std::fs::write(&ziel, "x").unwrap();
        herkunft_markieren(&ziel);
        let marke = std::fs::read_to_string(format!("{}:Zone.Identifier", ziel.display())).unwrap();
        std::fs::remove_file(&ziel).unwrap();
        assert!(marke.contains("ZoneId=3"));
    }

    #[test]
    fn download_name_ist_nie_ein_pfad() {
        for boese in ["../../x.exe", "C:\\Windows\\x.exe", ".."] {
            let ziel = ziel_in_downloads(boese);
            assert_eq!(ziel.parent().unwrap().file_name().unwrap(), "Downloads");
        }
    }
}
