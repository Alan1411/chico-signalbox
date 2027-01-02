// Gemeinsames Gerüst für alle Seiten: geteilte Daten, Hintergrund-Aufträge, Meldungen (Toasts), Navigation.
// Regel: Die Oberfläche blockiert nie. Alles, was den Server fragt, läuft über `hintergrund` in einem eigenen Thread
// und meldet sich danach über die geteilten Daten (und request_repaint) zurück.
use crate::api::{Api, Fehler};
use crate::modell::Daten;
use crate::tresor::{self, Tresor};
use eframe::egui;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

pub type Geteilt = Arc<Mutex<Daten>>;

pub fn sperre<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner()) // ein abgestürzter Thread soll nicht die ganze App lahmlegen
}

#[derive(Clone)]
pub struct Toast {
    pub text: String,
    pub fehler: bool,
    pub seit: Instant,
}
#[derive(Clone, Default)]
pub struct Toasts(pub Arc<Mutex<Vec<Toast>>>);
impl Toasts {
    pub fn zeige(&self, text: impl Into<String>) {
        sperre(&self.0).push(Toast { text: text.into(), fehler: false, seit: Instant::now() });
    }
    #[track_caller]
    pub fn fehler(&self, text: impl Into<String>) {
        let text = text.into();
        crate::fehlerlog::notieren("FEHLER", &text);
        sperre(&self.0).push(Toast { text, fehler: true, seit: Instant::now() });
    }
}

/// Wohin ein Klick navigieren soll (Seite 1 bis 13, optional ein Projekt)
#[derive(Clone, Debug, PartialEq)]
pub enum Ziel {
    Seite(usize),
    Projekt(String),
}

/// Was jede Seite pro Bild bekommt.
pub struct Kontext<'a> {
    pub d: &'a Daten,
    pub api: Api,
    pub ctx: egui::Context,
    pub geteilt: Geteilt,
    pub toasts: Toasts,
    pub tresor: Arc<Tresor>,
    pub abgemeldet: Arc<AtomicBool>,
    pub tokens_laedt: Arc<AtomicBool>,
    pub gate: &'a mut tresor::Eingabe,
    pub ziel: &'a mut Option<Ziel>,
    /// Navigation, die ein Hintergrund-Thread anfordert (z. B. nach „Projekt angelegt“); die App holt sie im nächsten Bild ab
    pub navi: Arc<Mutex<Option<Ziel>>>,
}

pub fn hintergrund(ctx: &egui::Context, f: impl FnOnce() + Send + 'static) {
    let ctx = ctx.clone();
    std::thread::spawn(move || {
        f();
        ctx.request_repaint();
    });
}

/// Antwort eines Servers auswerten: Anmeldung weg, Sperre zugefallen oder ein Text für den Nutzer.
pub fn behandeln(e: Fehler, toasts: &Toasts, tresor: &Tresor, abgemeldet: &AtomicBool) {
    match e {
        Fehler::NichtAngemeldet => abgemeldet.store(true, Ordering::Relaxed),
        Fehler::Gesperrt => {
            tresor.entsperrt.store(false, Ordering::Relaxed);
            toasts.fehler(crate::sprache::t("Wieder gesperrt. Bitte noch einmal entsperren."));
        }
        Fehler::Text(t) => toasts.fehler(t),
    }
}

impl Kontext<'_> {
    pub fn gehe(&mut self, z: Ziel) {
        *self.ziel = Some(z);
    }
    pub fn toast(&self, text: impl Into<String>) {
        self.toasts.zeige(text);
    }

    /// Beliebigen Server-Aufruf im Hintergrund; `fertig` bekommt das Ergebnis (im Hintergrund-Thread).
    pub fn aufruf<T: Send + 'static>(&self, f: impl FnOnce(&Api) -> Result<T, Fehler> + Send + 'static, fertig: impl FnOnce(T) + Send + 'static) {
        let (api, toasts, tresor, abgemeldet) = (self.api.clone(), self.toasts.clone(), self.tresor.clone(), self.abgemeldet.clone());
        hintergrund(&self.ctx, move || match f(&api) {
            Ok(v) => fertig(v),
            Err(e) => behandeln(e, &toasts, &tresor, &abgemeldet),
        });
    }

    /// Änderung am Datenbestand (wie die Web-App). Danach wird die betroffene Datei und der Verlauf neu geladen.
    pub fn aktion(&self, typ: &'static str, daten: Value) {
        self.aktion_dann(typ, daten, |_| {});
    }
    pub fn aktion_dann(&self, typ: &'static str, daten: Value, danach: impl FnOnce(Value) + Send + 'static) {
        let (api, geteilt) = (self.api.clone(), self.geteilt.clone());
        let ctx = self.ctx.clone();
        self.aufruf(
            move |a| a.aktion(typ, daten),
            move |ergebnis| {
                lade_datei(&api, &geteilt, datei_von(typ));
                if typ != "einstellungen.update" {
                    lade_datei(&api, &geteilt, "verlauf");
                }
                danach(ergebnis);
                ctx.request_repaint();
            },
        );
    }

    /// Token-Verbrauch vom Server holen (einmal; Live-Ereignis „tokens“ lädt neu)
    pub fn tokens_anfordern(&self) {
        if self.d.tokens.is_some() || self.tokens_laedt.swap(true, Ordering::Relaxed) {
            return;
        }
        tokens_laden(&self.api, &self.geteilt, &self.tokens_laedt, &self.ctx);
    }
}

fn datei_von(typ: &str) -> &'static str {
    match typ.split('.').next().unwrap_or("") {
        "bewerbung" => "bewerbungen",
        "frist" => "fristen",
        "chat" => "chats",
        "projekt" | "aufgabe" => "projekte",
        "eingang" => "eingang",
        "ablage" => "ablage",
        "zwischenablage" => "zwischenablage",
        "einstellungen" => "einstellungen",
        "meldung" => "meldungen",
        _ => "verlauf",
    }
}

pub const DATEIEN: [&str; 10] = ["projekte", "eingang", "ablage", "zwischenablage", "verlauf", "einstellungen", "meldungen", "bewerbungen", "fristen", "chats"];

pub fn lade_datei(api: &Api, geteilt: &Geteilt, name: &str) {
    if let Ok(j) = api.get(&format!("/api/daten/{name}")) {
        sperre(geteilt).uebernehmen(name, &j);
    }
}

pub fn lade_alles(api: &Api, geteilt: &Geteilt) -> Result<(), Fehler> {
    let alles = api.get("/api/alles")?;
    let bruecke = api.get("/api/bruecke").ok();
    let mut d = sperre(geteilt);
    for n in DATEIEN {
        if let Some(r) = alles.get(n) {
            d.uebernehmen(n, r);
        }
    }
    d.bruecke = bruecke;
    if let Some(k) = alles.get("konfig") {
        crate::theme::benutzer_setzen(k.get("name").and_then(Value::as_str).unwrap_or(""));
        d.module = k.get("module").cloned().unwrap_or_default();
    }
    d.geladen = true;
    Ok(())
}

pub fn tokens_laden(api: &Api, geteilt: &Geteilt, laedt: &Arc<AtomicBool>, ctx: &egui::Context) {
    let (api, geteilt, laedt, ctx) = (api.clone(), geteilt.clone(), laedt.clone(), ctx.clone());
    hintergrund(&ctx.clone(), move || {
        let t = api.get("/api/tokens").unwrap_or_else(|e| json!({ "fehler": crate::sprache::t(&format!("Tokens nicht ladbar: {e}")), "zeilen": [], "quellen": {} }));
        sperre(&geteilt).tokens = Some(t);
        laedt.store(false, Ordering::Relaxed);
    });
}
