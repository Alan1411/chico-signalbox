// Chico Signalbox für Windows: eine eigene, native App (Rust + egui), kein eingebetteter Browser.
// Sie spricht dieselbe Schnittstelle wie die Web-App und sieht aus wie die Abfahrtstafel dort.
#![cfg_attr(not(test), windows_subsystem = "windows")]

mod api;
mod app;
mod bewerbungen_modell;
mod bruecke;
mod einrichten;
mod diagramm;
#[cfg(debug_assertions)]
mod dev;
mod design_datei;
mod effekte;
mod fehlerlog;
mod deinstallieren;
#[cfg(target_os = "macos")]
mod menueleiste;
#[cfg_attr(not(windows), path = "fenster_andere.rs")]
mod fenster;
mod format;
mod fristen_modell;
mod gastchat;
mod icons;
mod guacamole;
mod modell;
mod rdp;
mod seiten;
mod speicher;
mod sprache;
mod terminal;
mod theme;
mod tokens;
mod tresor;
mod update;

use crate::api::{Api, Fehler};
use crate::app::{hintergrund, lade_alles, lade_datei, sperre, tokens_laden, Geteilt, Kontext, Toasts, Ziel};
use crate::modell::Daten;
use crate::sprache::t;
use crate::tresor::Tresor;
use eframe::egui::{self, Align, Align2, Frame, Key, Layout, Margin, Modifiers, RichText, Stroke, Vec2};
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// (Name, kurzer Name, Pfad in der Web-App). Die Reihenfolge ist die der Gleisnummern 1 bis 16 und dieselbe wie in `SEITEN` in web/app.js:
/// Arbeit (1–4), KI-Zahlen (5–6), Alltag (7–10), Server und Zugang (11–13), Chats (14), Wächter (15), Besucher (16), zuletzt die Einstellungen (Zahnrad ganz rechts).
pub const SEITEN: [(&str, &str, &str); 19] = [
    ("Übersicht", "Übersicht", "/"),
    ("Projekte", "Projekte", "/projekte"),
    ("Eingang", "Eingang", "/eingang"),
    ("Läufe", "Läufe", "/laeufe"),
    ("Tokens", "Tokens", "/tokens"),
    ("Statistiken", "Statistiken", "/statistik"),
    ("Bewerbungen", "Bewerbungen", "/bewerbungen"),
    ("Fristen & Abos", "Fristen", "/fristen"),
    ("Dateien", "Dateien", "/dateien"),
    ("Zwischenablage & Ablage", "Zwischenablage", "/ablage"),
    ("Anmeldedaten", "Anmeldedaten", "/anmeldedaten"),
    ("Remote-Desktop", "Desktop", "/rdp"),
    ("Terminal", "Terminal", "/terminal"),
    ("Chats", "Chats", "/chats"),
    ("Wächter", "Wächter", "/waechter"),
    ("Besucher", "Besucher", "/besucher"),
    ("Server", "Server", "/server"),
    ("Converter", "Converter", "/converter"),
    ("Einstellungen", "Einstellungen", "/einstellungen"),
];
/// Seitennummern, auf die der Code besonders reagiert (die Tests unten prüfen, dass sie zur Liste passen)
pub const S_EINGANG: usize = 3;
pub const S_RDP: usize = 12;
pub const S_TERMINAL: usize = 13;
pub const S_EINSTELLUNGEN: usize = 19;

const GRUPPEN: [&str; 4] = ["Arbeit", "KI-Zahlen", "Alltag", "Server & Zugang"];

/// Kategorie einer Seite in der Seitenleiste (Navigation links oder rechts), wie `gruppe` in web/app.js
fn gruppe_von(seite: usize) -> Option<&'static str> {
    match seite {
        1..=4 => Some(GRUPPEN[0]),
        5..=6 => Some(GRUPPEN[1]),
        7..=10 => Some(GRUPPEN[2]),
        11..S_EINSTELLUNGEN => Some(GRUPPEN[3]),
        _ => None,
    }
}

/// Jede Kategorie klappt für sich auf und zu, alle dürfen gleichzeitig offen sein.
fn gruppe_umschalten(offen: &mut Vec<&'static str>, gruppe: &'static str) {
    if offen.contains(&gruppe) { offen.retain(|g| *g != gruppe); } else { offen.push(gruppe); }
}

/// Die Seiten ohne die ausgeschalteten Module, als Seitennummern. Die Gleisnummer ist die Stelle in dieser Liste (wie in web/app.js).
pub fn sichtbare(module: &Value) -> Vec<usize> {
    SEITEN.iter().enumerate().filter(|(_, (_, _, pfad))| {
        let id = if *pfad == "/ablage" { "zwischenablage" } else { pfad.trim_start_matches('/') };
        module.get(id).and_then(Value::as_bool) != Some(false)
    }).map(|(i, _)| i + 1).collect()
}

/// Hinweis zum Tastenkürzel einer Seite: Strg+1 bis Strg+0 für die ersten zehn, Strg+, für die Einstellungen
fn kuerzel_text(nr: usize) -> String {
    match nr {
        1..=10 => format!(" (Strg+{})", nr % 10),
        S_EINSTELLUNGEN => " (Strg+,)".to_string(),
        _ => String::new(),
    }
}

#[derive(Default)]
enum UpdateInfo {
    #[default]
    Nichts,
    Verfuegbar(update::Manifest),
    Laedt(String),
}

struct Anmeldung {
    server: String,
    passwort: String,
    code: String,
    laeuft: Arc<AtomicBool>,
    ergebnis: Arc<Mutex<Option<Result<(String, Option<String>), String>>>>,
}

struct App {
    assistent: einrichten::Assistent,
    api: Api,
    geteilt: Geteilt,
    toasts: Toasts,
    tresor: Arc<Tresor>,
    abgemeldet: Arc<AtomicBool>,
    tokens_laedt: Arc<AtomicBool>,
    gate: tresor::Eingabe,
    ziel: Option<Ziel>,
    navi: Arc<Mutex<Option<Ziel>>>,
    seite: usize,
    projekt: Option<String>,
    gruppen_offen: Vec<&'static str>,
    /// Scrollposition der Seitenleiste, solange jemand die Pille zieht
    leiste_roll: Option<f32>,
    /// Bis zu diesem Zeitpunkt rollt die Seitenleiste zur aktiven Seite (nach einem Seitenwechsel)
    leiste_folgt: f64,
    /// Seitenwechsel für die Einblende-Bewegung der Designs: welche Seite, seit wann
    wechsel: (usize, Option<String>, f64),
    seiten: seiten::Zustand,
    angemeldet: bool,
    gestartet: bool,
    /// Die Windows-Titelleiste ist ausgeblendet (`fenster.rs`), dann zeichnet die App Fensterknöpfe und Rand selbst
    fenster_bereit: bool,
    /// fürs Log: zuletzt notierte Breite, Höhe, Vordergrund
    fenster_zuletzt: (i32, i32, bool),
    #[cfg(target_os = "macos")]
    menue: Option<menueleiste::Menueleiste>,
    eigene_titelleiste: bool,
    design: speicher::Design,
    durchsicht_angewandt: u8,
    designs_geholt: bool,
    /// Vor der Anmeldung gewähltes Design: wird nach dem Login auf dem Server gespeichert
    look_wahl: Option<&'static str>,
    anmeldung: Anmeldung,
    /// Chat neben der Anmeldung (nur wenn der Server ihn anhat)
    gast: gastchat::Gast,
    update: Arc<Mutex<UpdateInfo>>,
    /// Weckt die Update-Suche sofort (Ereignis „update“ vom Server, oder nach einem Verbindungsabbruch)
    update_wecker: std::sync::mpsc::Sender<()>,
    /// Version, bei der „Später“ gedrückt wurde: dafür kommt das Popup in diesem Lauf nicht wieder (der Knopf unten bleibt)
    update_spaeter: Option<String>,
    bruecke: bruecke::Dialog,
    neues_projekt: Option<seiten::projekte::Neu>,
    kuerzel: bool,
    palette: Option<Palette>,
    #[cfg(debug_assertions)]
    foto: Option<dev::Foto>,
}

struct Palette {
    q: String,
    auswahl: usize,
}

enum Befehl {
    Gehe(Ziel),
    NeuesProjekt,
    Sperren,
    Abmelden,
}

impl App {
    fn neu(cc: &eframe::CreationContext<'_>) -> Self {
        let design = speicher::design_lesen();
        sprache::setzen(&design.sprache);
        theme::schriften_einrichten(&cc.egui_ctx, &design.schrift, &design.look);
        theme::eigene_farben_merken(&design.schriftfarbe, &design.grundfarbe);
        theme::look_farben_merken(&design.look_akzent, &design.look_schrift);
        theme::einrichten(&cc.egui_ctx, &design.look, &design.theme, &design.akzent);
        effekte::einrichten(cc); // Hintergrund-Shader auf der Grafikkarte
        update::aufraeumen();
        bruecke::paket_aktualisieren();
        #[cfg(debug_assertions)]
        dev::protokoll("gestartet");
        let server = speicher::server_lesen();
        let token = speicher::token_lesen();
        #[cfg(debug_assertions)]
        let (server, token) = (std::env::var("KZ_APP_SERVER").unwrap_or(server), std::env::var("KZ_APP_TOKEN").ok().or(token));
        fehlerlog::system(cc, &design.look, &design.sprache, token.is_some());
        let (wecker, geweckt) = std::sync::mpsc::channel::<()>();
        // installiert, aber nicht aktiv (PC neu gestartet, Autostart aus): Brücke bzw. lokalen Server still starten
        bruecke::wecken();
        einrichten::server_wecken(&server);
        let bruecke = bruecke::Dialog::neu(&server);
        let app = App {
            update_wecker: wecker,
            // beim allerersten Start (noch kein Server gemerkt) gleich den Assistenten zeigen
            assistent: {
                let mut a = einrichten::Assistent::default();
                // der Assistent richtet Windows ein: anderswo gleich die Anmeldung
                if server.is_empty() && cfg!(windows) { a.schritt = einrichten::Schritt::Wahl; }
                // nur zum Testen (Debug-Build): KZ_APP_ASSISTENT=wahl|domain|lokal|netz|pc
                #[cfg(debug_assertions)]
                if let Ok(s) = std::env::var("KZ_APP_ASSISTENT") {
                    use einrichten::Schritt::*;
                    a.schritt = match s.as_str() { "domain" => Domain, "lokal" => Lokal, "netz" => Netz, "pc" => DieserPc, _ => Wahl };
                }
                a
            },
            api: Api::neu(&server, token.clone()),
            geteilt: Arc::new(Mutex::new(Daten::default())),
            toasts: Toasts::default(),
            tresor: Arc::new(Tresor::default()),
            abgemeldet: Arc::new(AtomicBool::new(false)),
            tokens_laedt: Arc::new(AtomicBool::new(false)),
            gate: Default::default(),
            ziel: None,
            navi: Arc::new(Mutex::new(None)),
            seite: 1,
            projekt: None,
            gruppen_offen: gruppe_von(1).into_iter().collect(),
            leiste_roll: None,
            leiste_folgt: 0.0,
            wechsel: (1, None, 0.0),
            seiten: Default::default(),
            angemeldet: token.is_some(),
            gestartet: false,
            fenster_bereit: false,
            fenster_zuletzt: (0, 0, true),
            #[cfg(target_os = "macos")]
            menue: menueleiste::bauen(&cc.egui_ctx),
            eigene_titelleiste: false,
            design,
            durchsicht_angewandt: 0,
            designs_geholt: false,
            look_wahl: None,
    anmeldung: Anmeldung { server, passwort: String::new(), code: String::new(), laeuft: Arc::new(AtomicBool::new(false)), ergebnis: Arc::new(Mutex::new(None)) },
            gast: Default::default(),
            update: Arc::new(Mutex::new(UpdateInfo::Nichts)),
            update_spaeter: None,
            bruecke,
            neues_projekt: None,
            kuerzel: false,
            #[cfg(debug_assertions)]
            foto: dev::aus_env(),
            // nur zum Testen (Debug-Build): KZ_APP_PALETTE=<Suchtext> startet mit offener Suche (Strg+K)
            palette: if cfg!(debug_assertions) { std::env::var("KZ_APP_PALETTE").ok().map(|q| Palette { q, auswahl: 0 }) } else { None },
        };
        let (basis, upd, c) = (app.api.basis.to_string(), app.update.clone(), cc.egui_ctx.clone());
        // Nach einer neuen Version sehen, sobald der Server „update“ meldet; zur Sicherheit auch alle 2 Minuten (z. B. auf dem Anmeldebildschirm)
        std::thread::spawn(move || { let mut gemeldet = String::new(); loop {
            // beim ersten Start ist die Adresse noch leer: nach der Anmeldung steht sie in server.txt
            let basis = if basis.is_empty() { speicher::server_lesen() } else { basis.clone() };
            let gefunden = update::pruefen(&basis);
            match &gefunden {
                Ok(Some(m)) => fehlerlog::zeile("info", "update", &format!("Version {} ist da", m.version)),
                Ok(None) => fehlerlog::zeile("debug", "update", "geprüft: aktuell"),
                Err(e) => fehlerlog::zeile("warn", "update", &format!("Prüfung fehlgeschlagen: {e}")),
            }
            if let Ok(Some(m)) = gefunden {
                #[cfg(debug_assertions)]
                if std::env::var("KZ_APP_AUTOUPDATE").is_ok() { dev::protokoll("Update gefunden, installiere"); let e = update::installieren(&m); dev::protokoll(&format!("Update fehlgeschlagen: {e:?}")); } // nur zum Testen des Update-Wegs
                // jede Version einmal: Symbol in der Taskleiste blinkt, falls die App gerade nicht vorne ist
                if gemeldet != m.version {
                    gemeldet = m.version.clone();
                    c.send_viewport_cmd(egui::ViewportCommand::RequestUserAttention(egui::UserAttentionType::Informational));
                }
                let mut stand = sperre(&upd);
                if !matches!(*stand, UpdateInfo::Laedt(_)) { *stand = UpdateInfo::Verfuegbar(m); } // einen laufenden Download nicht überschreiben
                drop(stand);
                c.request_repaint();
            }
            let _ = geweckt.recv_timeout(Duration::from_secs(120));
        }});
        app
    }

    /// Hintergrund-Threads, einmal nach der Anmeldung: Daten laden, Live-Ereignisse, Entsperr-Stand, Update-Suche.
    fn starten(&mut self, ctx: &egui::Context) {
        self.gestartet = true;
        let (api, geteilt, abg) = (self.api.clone(), self.geteilt.clone(), self.abgemeldet.clone());
        let c = ctx.clone();
        std::thread::spawn(move || {
            loop {
                match lade_alles(&api, &geteilt) {
                    Ok(()) => break,
                    Err(Fehler::NichtAngemeldet) => { abg.store(true, Ordering::Relaxed); break; }
                    Err(_) => { sperre(&geteilt).offline = true; c.request_repaint(); std::thread::sleep(Duration::from_secs(5)); }
                }
            }
            c.request_repaint();
        });

        let (api, geteilt, toasts, abg, laedt, c) = (self.api.clone(), self.geteilt.clone(), self.toasts.clone(), self.abgemeldet.clone(), self.tokens_laedt.clone(), ctx.clone());
        let api2 = api.clone();
        let (wecker, wecker_neu) = (self.update_wecker.clone(), self.update_wecker.clone());
        std::thread::spawn(move || {
            let (g1, g2, c1, c2, a1) = (geteilt.clone(), geteilt.clone(), c.clone(), c.clone(), api.clone());
            api2.ereignisse(
                move |name, daten| {
                    match name {
                        "aenderung" => {
                            let j: Value = serde_json::from_str(daten).unwrap_or(Value::Null);
                            let datei = j.get("datei").and_then(Value::as_str).unwrap_or("");
                            fehlerlog::zeile("debug", "live", &format!("{datei}.json geändert"));
                            if datei.is_empty() { return; }
                            if datei == "meldungen" {
                                let vorher = sperre(&g1).meldungen.last().map(|m| m.id.clone());
                                lade_datei(&a1, &g1, datei);
                                if let Some(m) = sperre(&g1).meldungen.last().filter(|m| Some(&m.id) != vorher.as_ref()) {
                                    toasts.zeige(if m.text.is_empty() { m.titel.clone() } else { format!("{}: {}", m.titel, m.text) });
                                }
                            } else {
                                lade_datei(&a1, &g1, datei);
                                if j.get("extern").and_then(Value::as_bool) == Some(true) && datei != "zwischenablage" {
                                    let wer = j.get("wer").and_then(Value::as_str).filter(|w| *w != "ich").map(theme::ki_name).unwrap_or_else(|| t("Jemand"));
                                    toasts.zeige(t(&format!("{wer} hat {datei}.json geändert")));
                                }
                            }
                        }
                        "tokens" => if sperre(&g1).tokens.is_some() { tokens_laden(&a1, &g1, &laedt, &c1) },
                        "bruecke" => sperre(&g1).bruecke = serde_json::from_str(daten).ok(),
                        "update" => { let _ = wecker.send(()); }
                        "abgemeldet" => { fehlerlog::zeile("warn", "live", "Der Server kennt diese Anmeldung nicht mehr"); abg.store(true, Ordering::Relaxed) }
                        _ => {}
                    }
                    c1.request_repaint();
                },
                move |getrennt| {
                    let war_offline = std::mem::replace(&mut sperre(&g2).offline, getrennt);
                    if war_offline != getrennt { fehlerlog::zeile(if getrennt { "warn" } else { "info" }, "live", if getrennt { "Verbindung zum Server getrennt" } else { "Wieder mit dem Server verbunden" }); }
                    if war_offline && !getrennt {
                        let _ = lade_alles(&api, &g2);
                        let _ = wecker_neu.send(()); // während der Trennung kann ein Update gekommen sein
                    }
                    c2.request_repaint();
                },
            );
        });

        tresor::ueberwachen(self.api.clone(), self.tresor.clone(), ctx.clone());
    }

    fn abmelden(&mut self) {
        fehlerlog::notieren("info", "Abgemeldet");
        let api = self.api.clone();
        std::thread::spawn(move || { let _ = api.post("/api/logout", &serde_json::json!({})); api.token_setzen(None); });
        speicher::token_loeschen();
        self.angemeldet = false;
        self.gestartet = false;
        *sperre(&self.geteilt) = Daten::default();
    }

    fn anmelden_ui(&mut self, ui: &mut egui::Ui, ctx: &egui::Context) {
        let pal = theme::p();
        if let Some(r) = sperre(&self.anmeldung.ergebnis).take() {
            self.anmeldung.laeuft.store(false, Ordering::Relaxed);
            match r {
                Ok((token, bruecke_schluessel)) => {
                    if let Some(s) = bruecke_schluessel { self.bruecke.automatisch(s); }
                    speicher::server_speichern(&self.anmeldung.server);
                    speicher::token_speichern(&token);
                    self.api.token_setzen(Some(token));
                    self.angemeldet = true;
                    fehlerlog::notieren("info", "Angemeldet");
                    self.anmeldung.passwort.clear();
                    self.anmeldung.code.clear();
                    self.look_wahl = None; // gespeichert: eine spätere Anmeldung überschreibt nichts
                }
                Err(e) => self.toasts.fehler(e),
            }
        }
        if self.assistent.schritt == einrichten::Schritt::Zu {
            let fertig = !ctx.memory(|m| m.has_focus(egui::Id::new("server")));
            self.gast.zeige(ui, &self.anmeldung.server, fertig, &self.toasts);
        }
        egui::CentralPanel::default().frame(Frame::new().fill(pal.bg)).show(ui, |ui| {
            ui.add_space((ui.available_height() * if self.assistent.schritt == einrichten::Schritt::Zu { 0.18 } else { 0.03 }).max(20.0));
            ui.vertical_centered(|ui| {
                ui.label(RichText::new("CHICO SIGNALBOX").family(theme::anzeige()).size(24.0));
                ui.label(theme::tafel_ziffern(crate::format::uhrzeit(), 28.0));
                ui.add_space(14.0);
                let karte = Frame::new().fill(pal.card).corner_radius(theme::r_karte()).inner_margin(Margin::same(28)).show(ui, |ui| {
                    ui.set_width(360.0);
                    ui.spacing_mut().interact_size.y = 30.0;
                    if self.assistent.schritt != einrichten::Schritt::Zu {
                        // Anleitungen sind länger als das Fenster: scrollen
                        egui::ScrollArea::vertical().max_height((ui.available_height() - 110.0).max(200.0)).show(ui, |ui| {
                            ui.set_width(360.0);
                            ui.with_layout(egui::Layout::top_down(egui::Align::Min), |ui| {
                                if let Some(adresse) = self.assistent.zeige(ui) { self.anmeldung.server = adresse; }
                            });
                        });
                        return;
                    }
                    ui.label(theme::klein(t("Server")));
                    let server_neu = !self.gestartet;
                    ui.add_enabled(server_neu, egui::TextEdit::singleline(&mut self.anmeldung.server).id(egui::Id::new("server")).hint_text("https://kz.example.com").desired_width(f32::INFINITY));
                    ui.add_space(4.0);
                    ui.label(theme::klein(t("Passwort")));
                    let pw = ui.add(egui::TextEdit::singleline(&mut self.anmeldung.passwort).password(true).desired_width(f32::INFINITY));
                    ui.label(theme::klein(t("2FA-Code (lokal ohne 2FA leer lassen)")));
                    let code = ui.add(egui::TextEdit::singleline(&mut self.anmeldung.code).desired_width(f32::INFINITY).char_limit(8));
                    let enter = (pw.lost_focus() || code.lost_focus()) && ui.input(|i| i.key_pressed(Key::Enter));
                    ui.add_space(8.0);
                    let laeuft = self.anmeldung.laeuft.load(Ordering::Relaxed);
                    let klick = ui.add_enabled(!laeuft, egui::Button::new(RichText::new(t(if laeuft { "Melde an …" } else { "Anmelden" })).family(theme::fett()).color(pal.on_accent)).fill(pal.accent).min_size(Vec2::new(ui.available_width(), 40.0))).clicked();
                    if (klick || enter) && !laeuft && !self.anmeldung.passwort.is_empty() && !self.anmeldung.server.trim().is_empty() {
                        self.anmeldung.laeuft.store(true, Ordering::Relaxed);
                        if !self.gestartet {
            fehlerlog::seite(SEITEN[self.seite - 1].0);
                            self.api = Api::neu(&self.anmeldung.server, None);
                        }
                        let (api, pw, code, slot, c) = (self.api.clone(), self.anmeldung.passwort.clone(), self.anmeldung.code.trim().to_string(), self.anmeldung.ergebnis.clone(), ctx.clone());
                        let wahl = self.look_wahl;
                        hintergrund(ctx, move || {
                            let r = api.login(&pw, &code, bruecke::fehlt(&api.basis));
                            // vor den Einstellungen speichern, sonst setzt der Server das alte Design zurück
                            if let (Ok((token, _)), Some(look)) = (&r, wahl) {
                                api.token_setzen(Some(token.clone()));
                                let _ = api.aktion("einstellungen.update", serde_json::json!({ "patch": { "look": look } }));
                            }
                            *sperre(&slot) = Some(r.map_err(|e| e.to_string()));
                            c.request_repaint();
                        });
                    }
                    ui.add_space(4.0);
                    ui.label(theme::klein(t("Dein Login auf deinem Server (Passwort + Code aus der 2FA-App).")));
                    if cfg!(windows) && !self.gestartet && theme::knopf(ui, "Neu hier? Einrichten").clicked() { self.assistent.schritt = einrichten::Schritt::Wahl; }
                    let upd = match &*sperre(&self.update) { UpdateInfo::Verfuegbar(m) => Some(format!("Update {} installieren", m.version)), _ => None };
                    if let Some(text) = upd {
                        ui.add_space(6.0);
                        if theme::knopf(ui, &text).clicked() { self.update_installieren(ctx); }
                    }
                });
                // Akzentkante oben an der Karte
                let r = karte.response.rect;
                ui.painter().hline(r.x_range().shrink(f32::from(theme::r_karte().nw)), r.top() + 1.0, Stroke::new(3.0, pal.accent));
                ui.add_space(14.0);
                self.design_wahl(ui, ctx);
            });
        });
    }

    /// Design schon vor dem Einrichten und Anmelden wählen
    fn design_wahl(&mut self, ui: &mut egui::Ui, ctx: &egui::Context) {
        let pal = theme::p();
        ui.label(theme::klein(t("Design")));
        let (d, luecke) = (30.0, 6.0);
        let alle = theme::looks();
        let breite = alle.len() as f32 * (d + luecke) - luecke;
        ui.allocate_ui_with_layout(Vec2::new(breite, d), egui::Layout::left_to_right(egui::Align::Center), |ui| {
            ui.spacing_mut().item_spacing.x = luecke;
            for l in alle.iter().copied() {
                let (rect, antwort) = ui.allocate_exact_size(Vec2::splat(d), egui::Sense::click());
                antwort.widget_info(|| egui::WidgetInfo::labeled(egui::WidgetType::Button, true, l.anzeige_name()));
                let aktiv = self.design.look == l.id;
                let rand = if aktiv { Stroke::new(2.0, pal.text) } else { Stroke::new(1.0, if antwort.hovered() { pal.text2 } else { pal.border2 }) };
                ui.painter().circle(rect.center(), d / 2.0 - 1.0, l.pal.bg, rand);
                ui.painter().circle_filled(rect.center(), 6.0, l.pal.accent);
                if antwort.on_hover_text(l.anzeige_name()).clicked() && !aktiv {
                    self.look_wahl = Some(l.id);
                    self.design.look = l.id.to_string();
                    self.design.look_akzent.clear();
                    self.design.look_schrift.clear();
                    speicher::design_speichern(&self.design);
                    theme::look_farben_merken("", "");
                    theme::schriften_einrichten(ctx, &self.design.schrift, &self.design.look);
                    theme::einrichten(ctx, &self.design.look, &self.design.theme, &self.design.akzent);
                }
            }
        });
    }

    fn toasts_zeigen(&self, ctx: &egui::Context) {
        let pal = theme::p();
        let mut t = sperre(&self.toasts.0);
        t.retain(|x| x.seit.elapsed() < Duration::from_secs(6));
        if t.is_empty() { return; }
        egui::Area::new(egui::Id::unique("toasts")).anchor(Align2::RIGHT_BOTTOM, Vec2::new(-16.0, -44.0)).order(egui::Order::Foreground).show(ctx, |ui| {
            for x in t.iter() {
                Frame::new().fill(pal.card2).corner_radius(theme::r_klein()).inner_margin(Margin::symmetric(16, 10)).show(ui, |ui| {
                    ui.set_max_width(420.0);
                    ui.label(RichText::new(&x.text).color(if x.fehler { pal.danger } else { pal.text }));
                });
            }
        });
        ctx.request_repaint_after(Duration::from_millis(500));
    }
}

impl App {
    /// Die Titelleiste ersetzt die von Windows: Logo und Name, Suche, „Neues Projekt“, Uhr und die Fensterknöpfe in einer einzigen Leiste
    /// (das Fenster hat keinen Windows-Rahmen mehr, siehe `main`). Sie steht auch auf dem Anmeldebildschirm, damit man das Fenster
    /// dort bewegen und schließen kann. Der freie Teil der Leiste zieht das Fenster, ein Doppelklick maximiert oder stellt es wieder her.
    fn titelleiste(&mut self, ui: &mut egui::Ui, ctx: &egui::Context) {
        const HOEHE: f32 = 40.0;
        let pal = theme::p();
        let maximiert = ctx.input(|i| i.viewport().maximized.unwrap_or(false));
        egui::Panel::top("titel").frame(Frame::new().fill(pal.bg2)).show(ui, |ui| {
            // Die ganze Leiste ist eine ziehbare Fläche; die Knöpfe darauf kommen später dazu und bekommen so den Vorrang
            let (rect, flaeche) = ui.allocate_exact_size(Vec2::new(ui.available_width(), HOEHE), egui::Sense::click_and_drag());
            if flaeche.drag_started_by(egui::PointerButton::Primary) { ctx.send_viewport_cmd(egui::ViewportCommand::StartDrag); }
            if flaeche.double_clicked() { ctx.send_viewport_cmd(egui::ViewportCommand::Maximized(!maximiert)); }
            let mut leiste = ui.new_child(egui::UiBuilder::new().max_rect(rect).layout(Layout::left_to_right(Align::Center)));
            let ui = &mut leiste;
            ui.add_space(if cfg!(target_os = "macos") { 80.0 } else { 12.0 }); // links sitzen am Mac die Ampel-Knöpfe
            let (logo, _) = ui.allocate_exact_size(Vec2::splat(22.0), egui::Sense::hover());
            ui.painter().rect_filled(logo, 3.0, pal.accent);
            ui.painter().text(logo.center(), Align2::CENTER_CENTER, "S", egui::FontId::new(13.0, theme::anzeige()), pal.on_accent);
            ui.add_space(2.0);
            ui.label(RichText::new("Chico Signalbox").family(theme::anzeige()).size(13.0));
            if self.angemeldet {
                ui.add_space(14.0);
                if ui.add(egui::Button::new(theme::klein(t("Suchen oder Befehl …    Strg K"))).min_size(Vec2::new(260.0, 26.0))).clicked() { self.palette = Some(Palette { q: String::new(), auswahl: 0 }); }
            }
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                ui.spacing_mut().item_spacing.x = 0.0; // die Fensterknöpfe sitzen bündig am Rand
                if self.eigene_titelleiste {
                    if theme::fensterknopf(ui, theme::Fensterknopf::Schliessen, HOEHE).on_hover_text(t("Schließen")).clicked() { ctx.send_viewport_cmd(egui::ViewportCommand::Close); }
                    if theme::fensterknopf(ui, theme::Fensterknopf::Maximieren { maximiert }, HOEHE).on_hover_text(t(if maximiert { "Wiederherstellen" } else { "Maximieren" })).clicked() {
                        ctx.send_viewport_cmd(egui::ViewportCommand::Maximized(!maximiert));
                    }
                    if theme::fensterknopf(ui, theme::Fensterknopf::Minimieren, HOEHE).on_hover_text(t("Minimieren")).clicked() { ctx.send_viewport_cmd(egui::ViewportCommand::Minimized(true)); }
                }
                if self.angemeldet {
                    ui.add_space(14.0);
                    if theme::primaer(ui, "+ Neues Projekt").clicked() { self.neues_projekt = Some(Default::default()); }
                    ui.add_space(12.0);
                    ui.label(theme::tafel_ziffern(crate::format::uhrzeit(), 22.0));
                }
            });
        });
    }
}

#[cfg(target_os = "macos")]
impl App {
    /// Menüleisten-Fenster: angeklickte Befehle ausführen und den aktuellen Stand hinschicken
    fn menue_bedienen(&mut self, ctx: &egui::Context) {
        use egui::ViewportCommand as V;
        let befehle = self.menue.as_ref().map(|m| m.abholen()).unwrap_or_default();
        for b in befehle {
            let (was, wert) = b.split_once(' ').unwrap_or((&b, ""));
            match was {
                "beenden" => ctx.send_viewport_cmd(V::Close),
                "durchsicht" | "theme" | "akzent" => {
                    let (feld, wert) = (was.to_string(), match wert.parse::<u8>() { Ok(n) => serde_json::json!(n), Err(_) => serde_json::json!(wert) });
                    let api = self.api.clone();
                    hintergrund(ctx, move || { let _ = api.aktion("einstellungen.update", serde_json::json!({ "patch": { feld: wert } })); });
                    continue; // nur umstellen, das Fenster nicht nach vorn holen
                }
                "update" => {
                    let (basis, toasts) = (self.api.basis.to_string(), self.toasts.clone());
                    hintergrund(ctx, move || match update::pruefen(&basis).and_then(|m| m.map(|m| update::installieren(&m)).transpose()) {
                        Ok(_) => toasts.zeige(t("Du hast schon die neueste Version.")),
                        Err(e) => toasts.fehler(t(&e)),
                    });
                }
                "seite" => self.ziel = wert.parse().ok().map(Ziel::Seite),
                "einstellungen" => self.ziel = Some(Ziel::Seite(S_EINSTELLUNGEN)),
                "neu" => self.neues_projekt = Some(Default::default()),
                _ => {}
            }
            ctx.send_viewport_cmd(V::Minimized(false));
            ctx.send_viewport_cmd(V::Visible(true));
            ctx.send_viewport_cmd(V::Focus);
        }
        let angemeldet = self.angemeldet;
        let (offen, eingang, projekte, bruecke) = {
            let d = sperre(&self.geteilt);
            let aktiv = || d.projekte.iter().filter(|p| !p.archiviert);
            (aktiv().flat_map(|p| &p.aufgaben).filter(|a| !a.fertig).count(),
             d.eingang.iter().filter(|e| e.status == "neu").count(),
             aktiv().filter(|p| p.status == "läuft").count(),
             d.bruecke.as_ref().and_then(|b| b.get("verbunden")).and_then(serde_json::Value::as_bool) == Some(true))
        };
        let texte: std::collections::HashMap<&str, String> = ["Offene Aufgaben", "Neu im Eingang", "Laufende Projekte", "PC-Brücke", "verbunden", "aus", "Durchsichtig",
            "Dunkles Design", "Signalfarbe", "Signalbox öffnen", "Neues Projekt", "Einstellungen", "Nach Update suchen", "Beenden"]
            .into_iter().map(|s| (s, t(s))).collect();
        let stand = serde_json::json!({
            "angemeldet": angemeldet,
            "status": t(if angemeldet { "Angemeldet" } else { "Nicht angemeldet" }),
            "offen": offen, "eingang": eingang, "projekte": projekte, "bruecke": bruecke,
            "version": update::VERSION, "durchsicht": self.design.durchsicht, "theme": self.design.theme, "akzent": self.design.akzent,
            "texte": texte,
        });
        if let Some(m) = self.menue.as_mut() { m.senden(&stand); }
    }
}

impl App {
    /// Was mit dem Fenster passiert: Größe, Vordergrund, hängende Bilder
    fn fenster_protokoll(&mut self, ctx: &egui::Context, frame: &eframe::Frame) {
        let (groesse, skala, fokus) = ctx.input(|i| (i.content_rect().size(), i.pixels_per_point(), i.viewport().focused.unwrap_or(true)));
        let jetzt = (groesse.x as i32, groesse.y as i32, fokus);
        if (jetzt.0, jetzt.1) != (self.fenster_zuletzt.0, self.fenster_zuletzt.1) && !ctx.input(|i| i.pointer.any_down()) {
            fehlerlog::zeile("debug", "fenster", &format!("{}x{} Punkte, Skalierung {:.0} %", jetzt.0, jetzt.1, skala * 100.0));
            (self.fenster_zuletzt.0, self.fenster_zuletzt.1) = (jetzt.0, jetzt.1);
        }
        if fokus != self.fenster_zuletzt.2 { fehlerlog::zeile("debug", "fenster", if fokus { "im Vordergrund" } else { "im Hintergrund" }); self.fenster_zuletzt.2 = fokus; }
        if let Some(s) = frame.info().cpu_usage.filter(|s| *s > 0.25) { fehlerlog::zeile("warn", "ui", &format!("langsames Bild: {:.0}ms auf Seite {}", s * 1000.0, SEITEN[self.seite - 1].0)); }
    }
}

impl eframe::App for App {
    // fehlt die Zeile im Log, ist die App abgestürzt oder wurde hart beendet
    fn on_exit(&mut self) { fehlerlog::notieren("info", "Ende: App geschlossen"); }

    fn clear_color(&self, visuals: &egui::Visuals) -> [f32; 4] {
        if self.durchsicht_angewandt == 0 { visuals.panel_fill.to_normalized_gamma_f32() } else { [0.0; 4] }
    }

    // läuft auch, wenn das Fenster minimiert ist: nur so kommen Klicks aus der Menüleiste an
    #[cfg(target_os = "macos")]
    fn logic(&mut self, ctx: &egui::Context, frame: &mut eframe::Frame) {
        fenster::ampel_ausrichten(frame);
        self.menue_bedienen(ctx);
    }

    fn ui(&mut self, ui: &mut egui::Ui, frame: &mut eframe::Frame) {
        let ctx = ui.ctx().clone();
        self.fenster_protokoll(&ctx, frame);
        if !self.fenster_bereit {
            // Einmal im ersten Bild (dann gibt es das Fenster): die Windows-Titelleiste ausblenden, die App zeichnet ihre eigene
            self.fenster_bereit = true;
            self.eigene_titelleiste = fenster::titelleiste_ausblenden(frame);
        }
        // Darstellung vom Server live übernehmen (inkl. Änderungen aus der Web-App) und lokal für den Start merken
        if self.angemeldet {
            // Eigene Designs (Server: data/designs) einmal nach der Anmeldung holen; danach richtet sich das gewählte Design neu ein
            if !self.designs_geholt {
                self.designs_geholt = true;
                let api = self.api.clone();
                hintergrund(&ctx, move || { let _ = design_datei::vom_server_laden(&api); });
            }
            if theme::NEU_EINRICHTEN.swap(false, std::sync::atomic::Ordering::Relaxed) {
                theme::einrichten(&ctx, &self.design.look, &self.design.theme, &self.design.akzent);
                theme::schriften_einrichten(&ctx, &self.design.schrift, &self.design.look);
            }
            let server_design = {
                let d = sperre(&self.geteilt);
                d.geladen.then(|| speicher::Design::aus_einstellungen(&d.einstellungen))
            };
            if let Some(neu) = server_design {
                if neu != self.design {
                    let farbe_neu = neu.theme != self.design.theme || neu.akzent != self.design.akzent || neu.look != self.design.look
                        || neu.schriftfarbe != self.design.schriftfarbe || neu.grundfarbe != self.design.grundfarbe
                        || neu.look_akzent != self.design.look_akzent || neu.look_schrift != self.design.look_schrift;
                    let sprache_neu = neu.sprache != self.design.sprache;
                    let durchsicht_neu = neu.durchsicht != self.design.durchsicht;
                    let schrift_neu = neu.schrift != self.design.schrift || neu.look != self.design.look;
                    self.design = neu;
                    speicher::design_speichern(&self.design);
                    theme::eigene_farben_merken(&self.design.schriftfarbe, &self.design.grundfarbe);
                    theme::look_farben_merken(&self.design.look_akzent, &self.design.look_schrift);
                    if farbe_neu { theme::einrichten(&ctx, &self.design.look, &self.design.theme, &self.design.akzent); }
                    if schrift_neu { theme::schriften_einrichten(&ctx, &self.design.schrift, &self.design.look); }
                    if sprache_neu { sprache::setzen(&self.design.sprache); }
                    if durchsicht_neu { theme::durchsicht_vorschau_setzen(None); }
                }
            }
        }
        let wunsch_durchsicht = theme::durchsicht_vorschau().unwrap_or(self.design.durchsicht);
        if wunsch_durchsicht != self.durchsicht_angewandt && fenster::durchsicht_setzen(frame, wunsch_durchsicht) {
            self.durchsicht_angewandt = wunsch_durchsicht;
            theme::durchsicht_merken(wunsch_durchsicht);
            theme::einrichten(&ctx, &self.design.look, &self.design.theme, &self.design.akzent);
        }
        effekte::malen(ui); // bewegter Hintergrund des Designs, unter allem anderen
        effekte::schnee(&ui.ctx().clone(), self.design.schnee || theme::look().schnee); // Schneefall über allem
        self.titelleiste(ui, &ctx);
        if !self.angemeldet {
            self.anmelden_ui(ui, &ctx);
            #[cfg(debug_assertions)]
            if let Some(f) = self.foto.as_mut() { f.schritt(&ctx, &mut self.ziel, true); }
            self.update_popup(&ctx);
            self.toasts_zeigen(&ctx);
            return;
        }
        if self.abgemeldet.swap(false, Ordering::Relaxed) {
            self.abmelden();
            return;
        }
        if !self.gestartet {
            self.starten(&ctx);
        }
        #[cfg(debug_assertions)]
        if let Some(f) = self.foto.as_mut() {
            let geladen = sperre(&self.geteilt).geladen;
            f.schritt(&ctx, &mut self.ziel, geladen);
        }

        let (offene, neu, offline, geladen) = {
            let d = sperre(&self.geteilt);
            (d.offene_aufgaben(), d.neu_im_eingang(), d.offline, d.geladen)
        };

        let da = sichtbare(&sperre(&self.geteilt).module); // eingeschaltete Seiten, in Gleisreihenfolge

        // Tastenkürzel wie in der Web-App: Strg+1…9/0 Seite, Strg+N neues Projekt, Strg+E Eingang
        // Terminal und Remote-Desktop behalten alle Tasten für sich
        if self.seite != S_TERMINAL && self.seite != S_RDP {
            let nummern = [Key::Num1, Key::Num2, Key::Num3, Key::Num4, Key::Num5, Key::Num6, Key::Num7, Key::Num8, Key::Num9, Key::Num0];
            for (i, taste) in nummern.into_iter().enumerate() {
                if ctx.input_mut(|inp| inp.consume_key(Modifiers::COMMAND, taste)) {
                    if let Some(&s) = da.get(i) { self.ziel = Some(Ziel::Seite(s)); }
                }
            }
            if ctx.input_mut(|inp| inp.consume_key(Modifiers::COMMAND, Key::N)) { self.neues_projekt = Some(Default::default()); }
            if ctx.input_mut(|inp| inp.consume_key(Modifiers::COMMAND, Key::K)) { self.palette = Some(Palette { q: String::new(), auswahl: 0 }); }
            if ctx.input_mut(|inp| inp.consume_key(Modifiers::COMMAND, Key::E)) { self.ziel = Some(Ziel::Seite(S_EINGANG)); }
            if ctx.input_mut(|inp| inp.consume_key(Modifiers::COMMAND, Key::Comma)) { self.ziel = Some(Ziel::Seite(S_EINSTELLUNGEN)); }
        }

        let pal = theme::p();
        let breit = ctx.content_rect().width() >= 1700.0;

        // (Die Titelleiste mit Logo, Suche, Uhr und Fensterknöpfen steht oben in `titelleiste`.)
        ctx.request_repaint_after(Duration::from_secs(10)); // die Uhr

        // Gleisleiste: jede Seite ein Gleisschild, die aktive leuchtet orange
        let nav = self.design.navigation.clone();
        let gleisleiste = |app: &mut Self, ui: &mut egui::Ui| { let leiste = if nav == "unten" { egui::Panel::bottom("gleise") } else { egui::Panel::top("gleise") }; leiste.frame(Frame::new().fill(pal.bg2).inner_margin(Margin::symmetric(12, 4))).show(ui, |ui| {
            // Das Zahnrad der Einstellungen sitzt fest ganz rechts, die übrigen Gleise scrollen links davon
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                let r = theme::zahnrad(ui, app.seite == S_EINSTELLUNGEN);
                if r.clicked() { app.ziel = Some(Ziel::Seite(S_EINSTELLUNGEN)); }
                r.on_hover_text(format!("{}{}", t(SEITEN[S_EINSTELLUNGEN - 1].0), t(&kuerzel_text(S_EINSTELLUNGEN))));
                ui.with_layout(Layout::left_to_right(Align::Center), |ui| {
                    egui::ScrollArea::horizontal().id_salt("gleise").show(ui, |ui| {
                        for (i, &seite) in da.iter().filter(|s| **s != S_EINSTELLUNGEN).enumerate() {
                            let (name, kurz, _) = SEITEN[seite - 1];
                            let aktiv = app.seite == seite;
                            let zahl = if seite == S_EINGANG { neu } else { 0 };
                            let r = theme::gleisschild(ui, seite, if breit || aktiv { kurz } else { "" }, aktiv, zahl);
                            if r.clicked() { app.ziel = Some(Ziel::Seite(seite)); }
                            r.on_hover_text(format!("{}{}", t(name), t(&kuerzel_text(i + 1))));
                        }
                    });
                });
            });
        }); };
        // Seitenleiste links oder rechts: aufklappbare Kategorien und ein festes Zahnrad.
        let seitenleiste = |app: &mut Self, ui: &mut egui::Ui| {
            let rechts = nav == "rechts";
            let panel = if rechts { egui::Panel::right("seitenleiste") } else { egui::Panel::left("seitenleiste") };
            let ruhig = theme::bewegung_reduziert();
            let offen = app.gruppen_offen.clone();
            let aktiv = gruppe_von(app.seite);
            let folgt = ui.input(|i| i.time) < app.leiste_folgt;
            if folgt { ui.ctx().request_repaint(); }
            let zaehler = |seite| match seite {
                S_EINGANG => neu,
                _ => 0,
            };
            panel.resizable(false).exact_size(236.0).frame(Frame::new().fill(pal.bg2).inner_margin(Margin::symmetric(8, 4))).show(ui, |ui| {
                ui.with_layout(Layout::bottom_up(Align::Min), |ui| {
                    ui.add_space(6.0);
                    let r = theme::zahnrad(ui, app.seite == S_EINSTELLUNGEN);
                    if r.clicked() { app.ziel = Some(Ziel::Seite(S_EINSTELLUNGEN)); }
                    r.on_hover_text(format!("{}{}", t(SEITEN[S_EINSTELLUNGEN - 1].0), t(&kuerzel_text(S_EINSTELLUNGEN))));
                    ui.with_layout(Layout::top_down(Align::Min), |ui| {
                        let mut leiste = egui::ScrollArea::vertical().id_salt("seitenleiste");
                        if let Some(y) = app.leiste_roll.take() { leiste = leiste.vertical_scroll_offset(y); }
                        let bereich = leiste
                            .scroll_bar_visibility(egui::scroll_area::ScrollBarVisibility::AlwaysHidden)
                            .auto_shrink([false, false]).show(ui, |ui| {
                                ui.spacing_mut().item_spacing.y = 2.0;
                                for gruppe in GRUPPEN {
                                    let mut eintraege = da.iter().copied().enumerate()
                                        .filter(|&(_, seite)| gruppe_von(seite) == Some(gruppe)).peekable();
                                    if eintraege.peek().is_none() { continue; }
                                    let aufgeklappt = offen.contains(&gruppe);
                                    let zahl = if aufgeklappt { 0 } else { eintraege.clone().map(|(_, seite)| zaehler(seite)).sum() };
                                    ui.push_id(gruppe, |ui| {
                                        if theme::leisten_gruppe(ui, gruppe, aktiv == Some(gruppe), aufgeklappt, zahl).clicked() {
                                            gruppe_umschalten(&mut app.gruppen_offen, gruppe);
                                            ui.ctx().request_repaint();
                                        }
                                        let inhalt = |ui: &mut egui::Ui| {
                                            if !aufgeklappt { ui.disable(); }
                                            ui.horizontal_top(|ui| {
                                                ui.add_space(10.0);
                                                ui.vertical(|ui| {
                                                    for (i, seite) in eintraege {
                                                        let (name, _, _) = SEITEN[seite - 1];
                                                        let r = theme::leisten_eintrag(ui, seite, name, app.seite == seite, zaehler(seite), rechts);
                                                        if r.clicked() { app.ziel = Some(Ziel::Seite(seite)); }
                                                        if folgt && app.seite == seite { r.scroll_to_me(None); }
                                                        r.on_hover_text(format!("{}{}", t(name), t(&kuerzel_text(i + 1))));
                                                    }
                                                });
                                            });
                                        };
                                        if ruhig {
                                            if aufgeklappt { inhalt(ui); }
                                        } else {
                                            let id = ui.make_persistent_id("klappe");
                                            let mut klappe = egui::collapsing_header::CollapsingState::load_with_default_open(ui.ctx(), id, aufgeklappt);
                                            klappe.set_open(aufgeklappt);
                                            klappe.show_body_unindented(ui, inhalt);
                                        }
                                    });
                                }
                            });
                        app.leiste_roll = theme::rollpille(ui, bereich, rechts);
                        if app.leiste_roll.is_some() { ui.ctx().request_repaint(); }
                    });
                });
            });
        };
        if nav == "oben" { gleisleiste(self, ui); }

        // Zugzielzeile unten
        egui::Panel::bottom("fuss").frame(Frame::new().fill(pal.bg2).inner_margin(Margin::symmetric(8, 0))).show(ui, |ui| {
            ui.horizontal(|ui| {
                theme::fuss_zelle(ui, Some(if offline { pal.danger } else { pal.ok }), if offline { "Server getrennt" } else { "Server verbunden" }, false);
                theme::fuss_zelle(ui, None, &format!("{offene} offene Aufgaben"), false);
                if neu > 0 && theme::fuss_zelle(ui, None, &format!("{neu} neu im Eingang"), true).clicked() { self.ziel = Some(Ziel::Seite(S_EINGANG)); }
                let dauerhaft = self.tresor.dauerhaft.load(Ordering::Relaxed);
                if tresor::offen_anzeige(&self.tresor) && theme::fuss_zelle(ui, None, if dauerhaft { "Dauerhaft entsperrt · jetzt sperren" } else { "Entsperrt · jetzt sperren" }, true)
                    .on_hover_text(t("Terminal, Remote-Desktop, Anmeldedaten, Zugang und Sicherungen sofort sperren (danach wieder Passwort und 2FA-Code)")).clicked() {
                    let t = self.tresor.clone();
                    let api = self.api.clone();
                    hintergrund(&ctx, move || { if api.post("/api/sperren", &serde_json::json!({})).is_ok() { t.entsperrt.store(false, Ordering::Relaxed); t.dauerhaft.store(false, Ordering::Relaxed); } });
                }
                let upd_text = match &*sperre(&self.update) {
                    UpdateInfo::Verfuegbar(m) => Some((format!("Update {} installieren", m.version), true)),
                    UpdateInfo::Laedt(v) => Some((format!("Lade Version {v} …"), false)),
                    UpdateInfo::Nichts => None,
                };
                if let Some((text, klickbar)) = upd_text {
                    if theme::fuss_zelle(ui, None, &text, klickbar).clicked() && klickbar { self.update_installieren(&ctx); }
                }
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    if theme::fuss_zelle(ui, None, "Abmelden", true).clicked() { self.abgemeldet.store(true, Ordering::Relaxed); }
                    theme::fuss_zelle(ui, None, &format!("Version {}", update::VERSION), false);
                    if theme::fuss_zelle(ui, None, "Tastenkürzel  ?", true).clicked() { self.kuerzel = !self.kuerzel; }
                });
            });
        });
        if nav == "unten" { gleisleiste(self, ui); }
        if nav == "links" || nav == "rechts" { seitenleiste(self, ui); }
        if ctx.input(|i| i.key_pressed(Key::Questionmark)) && !ctx.egui_wants_keyboard_input() { self.kuerzel = !self.kuerzel; }

        // Navigation (aus Klicks und Kürzeln dieses Bildes, oder von einem Hintergrund-Thread angefordert)
        if let Some(z) = sperre(&self.navi).take() { self.ziel = Some(z); }
        if let Some(z) = self.ziel.take() {
            let vorher = (self.seite, self.projekt.clone());
            match z {
                Ziel::Seite(n) => { self.seite = n.clamp(1, SEITEN.len()); self.projekt = None; }
                Ziel::Projekt(id) => { self.seite = 2; self.projekt = Some(id); }
            }
            if vorher != (self.seite, self.projekt.clone()) { fehlerlog::seite(if self.projekt.is_some() { "Projekt" } else { SEITEN[self.seite - 1].0 }); }
            if let Some(g) = gruppe_von(self.seite).filter(|g| !self.gruppen_offen.contains(g)) { self.gruppen_offen.push(g); }
            self.leiste_folgt = ctx.input(|i| i.time) + 0.4;
            if nav == "links" || nav == "rechts" { ctx.request_repaint(); }
        }

        // Die Tafel: Seitentitel, darunter die Seite
        egui::CentralPanel::default().frame(Frame::new().fill(pal.bg).inner_margin(Margin::symmetric(24, 14))).show(ui, |ui| {
            ui.horizontal(|ui| {
                let titel = if self.projekt.is_some() { "Projekt" } else { SEITEN[self.seite - 1].0 };
                ui.label(theme::seitentitel(t(titel)));
            });
            ui.add_space(8.0);
            // Seitenwechsel wie bei transitions.dev: neue Seite blendet weich ein und gleitet hoch (nicht in der Abfahrtstafel)
            let jetzt = ctx.input(|i| i.time);
            if (self.wechsel.0, &self.wechsel.1) != (self.seite, &self.projekt) { self.wechsel = (self.seite, self.projekt.clone(), jetzt); theme::wechsel_merken(jetzt); }
            let lauf = ((jetzt - self.wechsel.2) / 0.38).clamp(0.0, 1.0) as f32;
            if theme::look().id != "tafel" && lauf < 1.0 {
                let weich = 1.0 - (1.0 - lauf).powi(3);
                ui.multiply_opacity(weich);
                ui.add_space((1.0 - weich) * 12.0);
                ctx.request_repaint();
            }
            if offline { theme::fehlerbox(ui, "Server nicht erreichbar. Ich versuche es weiter."); ui.add_space(8.0); }
            let hochgeladen = sperre(&self.geteilt).geladen;
            if !hochgeladen && !geladen {
                ui.label(theme::klein(t("Lade Daten …")));
                return;
            }
            let geteilt = self.geteilt.clone();
            let daten = sperre(&geteilt);
            let mut k = Kontext {
                d: &daten, api: self.api.clone(), ctx: ctx.clone(), geteilt: self.geteilt.clone(), toasts: self.toasts.clone(),
                tresor: self.tresor.clone(), abgemeldet: self.abgemeldet.clone(), tokens_laedt: self.tokens_laedt.clone(),
                gate: &mut self.gate, ziel: &mut self.ziel, navi: self.navi.clone(),
            };
            if self.seite == 1 && self.projekt.is_none() && ui.available_height() >= 560.0 && ui.available_width() >= seiten::uebersicht::SCHMAL {
                // Die Übersicht passt sich ins Fenster ein und scrollt nicht (erst bei sehr kleinem Fenster)
                seiten::zeige(self.seite, None, ui, &mut k, &mut self.seiten);
            } else {
                egui::ScrollArea::vertical().auto_shrink([false, false]).show(ui, |ui| {
                    seiten::zeige(self.seite, self.projekt.as_deref(), ui, &mut k, &mut self.seiten);
                });
            }
        });

        // Dialoge
        if self.neues_projekt.is_some() {
            let geteilt = self.geteilt.clone();
            let daten = sperre(&geteilt);
            let mut k = Kontext {
                d: &daten, api: self.api.clone(), ctx: ctx.clone(), geteilt: self.geteilt.clone(), toasts: self.toasts.clone(),
                tresor: self.tresor.clone(), abgemeldet: self.abgemeldet.clone(), tokens_laedt: self.tokens_laedt.clone(),
                gate: &mut self.gate, ziel: &mut self.ziel, navi: self.navi.clone(),
            };
            if let Some(neu) = self.neues_projekt.as_mut() {
                if seiten::projekte::neues_projekt_dialog(&ctx, &mut k, neu) { self.neues_projekt = None; }
            }
        }
        if self.kuerzel {
            let mut offen = true;
            egui::Window::new(t("Tastenkürzel")).open(&mut offen).collapsible(false).resizable(false).anchor(Align2::CENTER_CENTER, Vec2::ZERO).show(&ctx, |ui| {
                for (k, txt) in [("Strg + 1 … 9 / 0", "Seite 1 bis 10 wechseln"), ("Strg + ,", "Einstellungen"), ("Strg + K", "Suchen oder Befehl"), ("Strg + N", "Neues Projekt"), ("Strg + E", "Zum Eingang"), ("Enter", "Im Eingang: speichern"), ("Umschalt + Enter", "Im Eingang: neue Zeile"), ("?", "Diese Liste")] {
                    ui.horizontal(|ui| { ui.label(RichText::new(t(k)).family(theme::mono()).color(pal.warn)); ui.label(t(txt)); });
                }
            });
            self.kuerzel = offen;
        }
        self.palette_ui(&ctx);
        self.update_popup(&ctx);
        self.bruecke.zeige(&ctx, &self.api, &self.toasts, &self.tresor, &self.abgemeldet);
        self.toasts_zeigen(&ctx);
    }
}

impl App {
    /// Suchen oder Befehl (Strg+K): Seiten, Projekte und ein paar Aktionen
    fn palette_ui(&mut self, ctx: &egui::Context) {
        let Some(p) = self.palette.as_mut() else { return };
        let mut eintraege: Vec<(String, Befehl)> = sichtbare(&sperre(&self.geteilt).module).into_iter().map(|s| (t(&format!("Gehe zu: {}", SEITEN[s - 1].0)), Befehl::Gehe(Ziel::Seite(s)))).collect();
        for pr in sperre(&self.geteilt).aktive_projekte() { eintraege.push((format!("{}: {}", t("Projekt"), pr.name), Befehl::Gehe(Ziel::Projekt(pr.id.clone())))); }
        eintraege.push((t("Neues Projekt anlegen"), Befehl::NeuesProjekt));
        eintraege.push((t("Terminal, Remote-Desktop & Co. sperren"), Befehl::Sperren));
        eintraege.push((t("Abmelden"), Befehl::Abmelden));
        let q = p.q.to_lowercase();
        let treffer: Vec<(String, Befehl)> = eintraege.into_iter().filter(|(titel, _)| q.is_empty() || titel.to_lowercase().contains(&q)).take(10).collect();
        p.auswahl = p.auswahl.min(treffer.len().saturating_sub(1));
        let (runter, hoch, enter, esc) = ctx.input(|i| (i.key_pressed(Key::ArrowDown), i.key_pressed(Key::ArrowUp), i.key_pressed(Key::Enter), i.key_pressed(Key::Escape)));
        if runter { p.auswahl = (p.auswahl + 1).min(treffer.len().saturating_sub(1)); }
        if hoch { p.auswahl = p.auswahl.saturating_sub(1); }
        let mut gewaehlt: Option<usize> = if enter && !treffer.is_empty() { Some(p.auswahl) } else { None };
        egui::Window::new(t("Suchen")).title_bar(false).anchor(Align2::CENTER_TOP, Vec2::new(0.0, 110.0)).collapsible(false).resizable(false).fixed_size(Vec2::new(520.0, 0.0)).show(ctx, |ui| {
            let r = ui.add(egui::TextEdit::singleline(&mut p.q).hint_text(t("Seite, Projekt oder Befehl …")).desired_width(f32::INFINITY));
            r.request_focus();
            if r.changed() { p.auswahl = 0; }
            ui.add_space(4.0);
            for (i, (titel, _)) in treffer.iter().enumerate() {
                if theme::wahl_roh(ui, i == p.auswahl, titel).clicked() { gewaehlt = Some(i); }
            }
            if treffer.is_empty() { ui.label(theme::klein(t("Nichts gefunden."))); }
        });
        if esc { self.palette = None; return; }
        if let Some(i) = gewaehlt {
            if let Some((_, b)) = treffer.into_iter().nth(i) {
                match b {
                    Befehl::Gehe(z) => self.ziel = Some(z),
                    Befehl::NeuesProjekt => self.neues_projekt = Some(Default::default()),
                    Befehl::Abmelden => self.abgemeldet.store(true, Ordering::Relaxed),
                    Befehl::Sperren => {
                        let (t, api) = (self.tresor.clone(), self.api.clone());
                        hintergrund(ctx, move || { if api.post("/api/sperren", &serde_json::json!({})).is_ok() { t.entsperrt.store(false, Ordering::Relaxed); t.dauerhaft.store(false, Ordering::Relaxed); } });
                    }
                }
            }
            self.palette = None;
        }
    }

    /// Popup, sobald eine neue Version da ist. Installiert wird nur auf Klick, weil die App dabei neu startet.
    fn update_popup(&mut self, ctx: &egui::Context) {
        let (version, hinweis) = match &*sperre(&self.update) {
            UpdateInfo::Verfuegbar(m) if self.update_spaeter.as_deref() != Some(m.version.as_str()) => (m.version.clone(), m.hinweis.clone()),
            _ => return,
        };
        let (mut jetzt, mut spaeter) = (false, false);
        egui::Window::new(t("Update verfügbar")).collapsible(false).resizable(false).anchor(Align2::CENTER_CENTER, Vec2::ZERO).show(ctx, |ui| {
            ui.set_max_width(420.0);
            ui.label(t(&format!("Version {version} ist da (du hast {}).", update::VERSION)));
            if !hinweis.is_empty() { ui.label(theme::gedaempft(&hinweis)); }
            ui.add_space(6.0);
            ui.label(theme::klein(t("Die App startet dabei neu. Offene Terminals und Remote-Desktop werden getrennt.")));
            ui.add_space(8.0);
            ui.horizontal(|ui| {
                jetzt = theme::knopf(ui, "Jetzt installieren").clicked();
                spaeter = theme::knopf(ui, "Später").clicked();
            });
        });
        if spaeter { self.update_spaeter = Some(version); }
        if jetzt { self.update_installieren(ctx); }
    }

    fn update_installieren(&mut self, ctx: &egui::Context) {
        let manifest = match std::mem::take(&mut *sperre(&self.update)) {
            UpdateInfo::Verfuegbar(m) => m,
            anderes => { *sperre(&self.update) = anderes; return; }
        };
        *sperre(&self.update) = UpdateInfo::Laedt(manifest.version.clone());
        fehlerlog::notieren("info", &format!("Update {} wird geladen", manifest.version));
        let (upd, toasts) = (self.update.clone(), self.toasts.clone());
        hintergrund(ctx, move || {
            // bei Erfolg startet sich die neue Version selbst und diese hier beendet sich
            if let Err(e) = update::installieren(&manifest) {
                toasts.fehler(e);
                *sperre(&upd) = UpdateInfo::Verfuegbar(manifest);
            }
        });
    }
}

fn fenster_icon() -> egui::IconData {
    match image::load_from_memory(include_bytes!("../assets/icon.png")) {
        Ok(b) => { let b = b.into_rgba8(); egui::IconData { width: b.width(), height: b.height(), rgba: b.into_raw() } }
        Err(_) => egui::IconData::default(),
    }
}

/// Nur DirectX 12 über DirectComposition kann durch das Fenster sehen lassen; OpenGL bleibt als Ersatz.
fn glas_faehig() -> eframe::WgpuConfiguration {
    use eframe::{egui_wgpu::WgpuSetup, wgpu};
    let mut c = eframe::WgpuConfiguration::default();
    // nur Windows: anderswo sperrte diese Auswahl Metal (macOS) aus, die App startete nicht
    if let (true, WgpuSetup::CreateNew(neu)) = (cfg!(windows), &mut c.wgpu_setup) {
        neu.instance_descriptor.backends = wgpu::Backends::from_env().unwrap_or(wgpu::Backends::DX12 | wgpu::Backends::GL);
        neu.instance_descriptor.backend_options.dx12.presentation_system = wgpu::Dx12SwapchainKind::DxgiFromVisual;
    }
    c
}

fn main() -> eframe::Result {
    fehlerlog::starten();
    if std::env::args().nth(1).as_deref() == Some("logs") { fehlerlog::befehl_logs(); return Ok(()); }
    #[cfg(all(windows, not(debug_assertions)))]
    fehlerlog::befehl_anlegen();
    let optionen = eframe::NativeOptions {
        // Der Windows-Rahmen bleibt (Rand, Einrasten, Maximieren), seine Titelleiste blendet `fenster.rs` aus; die App zeichnet ihre eigene (`App::titelleiste`)
        viewport: egui::ViewportBuilder::default().with_title("Chico Signalbox").with_inner_size([1344.0, 821.0]).with_min_inner_size([884.0, 561.0]).with_icon(std::sync::Arc::new(fenster_icon())).with_transparent(true)
            // macOS: die App malt auch die Titelzeile, sonst schiene dort der Schreibtisch ungefiltert durch
            .with_title_shown(!cfg!(target_os = "macos")).with_titlebar_shown(!cfg!(target_os = "macos")).with_fullsize_content_view(cfg!(target_os = "macos")),
        wgpu_options: glas_faehig(),
        ..Default::default()
    };
    #[cfg(debug_assertions)]
    let optionen = eframe::NativeOptions { viewport: dev::fenster(optionen.viewport), ..optionen };
    // z. B. keine passende Grafikkarte: sonst ginge die App einfach nicht auf, ohne jede Spur
    eframe::run_native("Chico Signalbox", optionen, Box::new(|cc| Ok(Box::new(App::neu(cc))))).inspect_err(|e| fehlerlog::notieren("ABSTURZ", &format!("Fenster: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kategorien_klappen_unabhaengig_auf() {
        let mut offen: Vec<_> = gruppe_von(S_EINGANG).into_iter().collect();
        for g in &GRUPPEN[1..] { gruppe_umschalten(&mut offen, g); }
        assert_eq!(offen, GRUPPEN); // alle gleichzeitig offen
        gruppe_umschalten(&mut offen, GRUPPEN[0]);
        assert_eq!(offen, GRUPPEN[1..]);
        assert_eq!(gruppe_von(S_RDP), Some(GRUPPEN[3]));
        assert_eq!(gruppe_von(S_EINSTELLUNGEN), None);
    }

    #[test]
    fn jede_seite_hat_ihr_symbol() {
        // icons.rs entsteht aus web/icons.js in der Reihenfolge von SEITEN (schriften/icons_bauen.py)
        assert_eq!(icons::ICONS.len(), SEITEN.len());
        assert_eq!(icons::ICONS[S_EINSTELLUNGEN - 1].0, "einstellungen");
        assert_eq!(icons::ICONS[S_TERMINAL - 1].0, "terminal");
    }

    #[test]
    fn besondere_seiten_stehen_an_ihrer_nummer() {
        assert_eq!(SEITEN[S_EINGANG - 1].2, "/eingang");
        assert_eq!(SEITEN[S_RDP - 1].2, "/rdp");
        assert_eq!(SEITEN[S_TERMINAL - 1].2, "/terminal");
        assert_eq!(SEITEN[S_EINSTELLUNGEN - 1].2, "/einstellungen");
        let ohne = serde_json::json!({ "tokens": false, "zwischenablage": false });
        assert_eq!(sichtbare(&ohne).len(), SEITEN.len() - 2);
        assert_eq!(sichtbare(&serde_json::Value::Null).len(), SEITEN.len());
        assert_eq!(SEITEN[S_EINSTELLUNGEN - 4].2, "/besucher", "die Besucher stehen direkt vor den Einstellungen, wie in web/app.js");
        assert_eq!(SEITEN[S_EINSTELLUNGEN - 5].2, "/waechter");
        assert_eq!(SEITEN.len(), S_EINSTELLUNGEN, "die Einstellungen sind die letzte Seite (Zahnrad ganz rechts)");
        assert_eq!(SEITEN[1].2, "/projekte");
        assert_eq!(SEITEN[7].2, "/fristen");
    }

    /// Nur von Hand (`cargo test klemmbrett -- --ignored`), weil es die Zwischenablage von Windows anfasst (den alten Inhalt legt es zurück).
    /// Prüft, dass die App wirklich mit Windows kopiert und einfügt. Ohne das eframe-Feature „clipboard“ ging das nur innerhalb der App:
    /// Strg+V im Terminal brachte nichts, was aus einem anderen Programm kam, und „Link kopieren“ kam nie bei Windows an.
    #[test]
    #[ignore]
    fn klemmbrett_ist_das_von_windows() {
        use egui_winit::clipboard::Clipboard;
        use std::process::Command;
        let ps = |befehl: &str| String::from_utf8_lossy(&Command::new("powershell").args(["-NoProfile", "-Command", befehl]).output().unwrap().stdout).trim().to_string();
        let alt = ps("Get-Clipboard -Raw");
        // SAFETY: ohne Anzeige-Handle (nur für Wayland nötig, hier Windows)
        let mut kb = unsafe { Clipboard::new(None) };
        kb.set_text("kz-test-aus-der-app".into()); // App → Windows
        assert_eq!(ps("Get-Clipboard -Raw"), "kz-test-aus-der-app");
        ps("Set-Clipboard -Value 'kz-test-von-aussen'"); // Windows → App: das braucht Strg+V im Terminal
        assert_eq!(kb.get().as_deref(), Some("kz-test-von-aussen"));
        if !alt.is_empty() { ps(&format!("Set-Clipboard -Value '{}'", alt.replace('\'', "''"))); }
    }

    #[test]
    fn kuerzel_nur_wo_es_eines_gibt() {
        assert_eq!(kuerzel_text(1), " (Strg+1)");
        assert_eq!(kuerzel_text(10), " (Strg+0)");
        assert_eq!(kuerzel_text(11), "");
        assert_eq!(kuerzel_text(S_EINSTELLUNGEN), " (Strg+,)");
    }
}
