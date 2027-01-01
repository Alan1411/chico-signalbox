// Das Aussehen: die Abfahrtstafel der Web-App (web/theme.css) in egui. Anthrazit, ein einziges Signal-Orange für Aktives,
// Bernstein für Warnungen und die Tafeluhr, eckige Zellen, Haarlinien, gerasterte LED-Balken. Keine Farben außerhalb dieser Datei.
use crate::sprache::t;
use eframe::egui::{
    self, epaint::StrokeKind, Align2, Color32, CornerRadius, FontData, FontDefinitions, FontFamily, FontId, Margin, Rect, Response, RichText, Sense, Stroke, Theme, ThemePreference, Ui, Vec2,
};
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Arc, RwLock};

#[derive(Clone, Copy, PartialEq)]
pub struct Palette {
    pub bg: Color32,
    pub bg2: Color32,
    pub card: Color32,
    pub card2: Color32,
    pub hover: Color32,
    pub border: Color32,
    pub border2: Color32,
    pub text: Color32,
    pub text2: Color32,
    pub text3: Color32,
    pub accent: Color32,
    pub accent2: Color32,
    pub on_accent: Color32,
    pub ok: Color32,
    pub warn: Color32,
    pub danger: Color32,
}
const fn rgb(h: u32) -> Color32 {
    Color32::from_rgb((h >> 16) as u8, (h >> 8) as u8, h as u8)
}
pub const SCHEMEN: [(&str, &str); 4] = [("dunkel", "Dunkel"), ("schwarz", "Schwarz"), ("hell", "Hell"), ("weiss", "Weiß")];
/// Vorschläge für die Schriftfarbe eines Designs (wie SCHRIFTFARBEN in web/seiten/einstellungen.js)
pub const SCHRIFTFARBEN: [(&str, &str, Color32); 5] = [
    ("weiss", "Weiß", rgb(0xffffff)),
    ("creme", "Creme", rgb(0xf5ead8)),
    ("eis", "Eis", rgb(0xd8ecff)),
    ("mint", "Mint", rgb(0xc9f5df)),
    ("rosa", "Rosa", rgb(0xffd6e4)),
];

pub const AKZENTE: [(&str, &str, Color32); 5] = [
    ("orange", "Orange", rgb(0xff4a1c)),
    ("blau", "Blau", rgb(0x3d8bff)),
    ("gruen", "Grün", rgb(0x22b56b)),
    ("violett", "Violett", rgb(0x9a6bff)),
    ("pink", "Pink", rgb(0xf0468f)),
];

const DUNKEL: Palette = Palette {
    bg: rgb(0x131517), bg2: rgb(0x0d0f10), card: rgb(0x181b1e), card2: rgb(0x1f2327), hover: rgb(0x272c31),
    border: rgb(0x2a2f34), border2: rgb(0x3b4248), text: rgb(0xe7e9eb), text2: rgb(0xa4aab0), text3: rgb(0x868d94),
    accent: rgb(0xff4a1c), accent2: rgb(0xff6a3d), on_accent: rgb(0x170a05), ok: rgb(0x4cc38a), warn: rgb(0xffb224), danger: rgb(0xf2556f),
};
const SCHWARZ: Palette = Palette {
    bg: rgb(0x000000), bg2: rgb(0x000000), card: rgb(0x0a0a0a), card2: rgb(0x131313), hover: rgb(0x1e1e1e),
    border: rgb(0x222222), border2: rgb(0x363636), text: rgb(0xffffff), ..DUNKEL
};
const HELL: Palette = Palette {
    bg: rgb(0xe9ebee), bg2: rgb(0xdcdfe3), card: rgb(0xf6f7f8), card2: rgb(0xeceef0), hover: rgb(0xe0e3e6),
    border: rgb(0xcfd3d8), border2: rgb(0xb4bac1), text: rgb(0x15181b), text2: rgb(0x444b53), text3: rgb(0x5d656e),
    accent: rgb(0xc93a10), accent2: rgb(0xa92f0c), on_accent: rgb(0xffffff), ok: rgb(0x1a7f52), warn: rgb(0x8f5500), danger: rgb(0xbf2748),
};
const WEISS: Palette = Palette {
    bg: rgb(0xffffff), bg2: rgb(0xf5f5f5), card: rgb(0xffffff), card2: rgb(0xf2f2f2), hover: rgb(0xe8e8e8),
    border: rgb(0xdddddd), border2: rgb(0xbbbbbb), text: rgb(0x000000), text2: rgb(0x333333), text3: rgb(0x5c5c5c), ..HELL
};

// ---------- Designs (Einstellungen → Darstellung → Designs, Feld `look`) ----------
// Dieselben Farben wie in web/theme.css. Jedes Design bringt Palette, Titelschrift, Ecken und oft einen bewegten Hintergrund (effekte.rs) mit;
// Farbschema, Signalfarbe, Schriftart und eigene Farben gelten nur für die „Abfahrtstafel“.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Effekt { Keiner, Koernung, Glut, Sterne, Raster, Winter, Fusion }
/// Titelschrift eines Designs: Id aus DESIGN_SCHRIFTEN; kursiv gibt es echt nur bei Georgia (sonst gilt die normale)
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Titelschrift { pub id: &'static str, pub kursiv: bool }

#[derive(Clone, Copy)]
pub struct Look {
    pub id: &'static str,
    pub name: &'static str,
    pub vorbild: &'static str,
    pub hell: bool,
    pub pal: Palette,
    pub titel: Titelschrift,
    /// Schrift für den Fließtext (Id aus DESIGN_SCHRIFTEN)
    pub schrift: &'static str,
    pub titel_groesse: f32,
    pub grossbuchstaben: bool,
    /// Ecken: Knöpfe und Felder, Karten
    pub rund: u8,
    pub rund_karte: u8,
    pub effekt: Effekt,
    /// so viel Prozent lassen Leisten und Karten vom bewegten Hintergrund durch
    pub glas: u8,
    /// Schnee fällt immer (sonst nur mit der Einstellung `schnee`)
    pub schnee: bool,
    /// (Sprache, Name, Stichwort) aus der Design-Datei; leer bei der Tafel
    pub texte: &'static [(&'static str, &'static str, &'static str)],
}

pub const fn pal(bg: u32, bg2: u32, card: u32, card2: u32, hover: u32, border: u32, border2: u32, text: u32, text2: u32, text3: u32, accent: u32, accent2: u32, on_accent: u32, hell: bool) -> Palette {
    let basis = if hell { HELL } else { DUNKEL };
    Palette {
        bg: rgb(bg), bg2: rgb(bg2), card: rgb(card), card2: rgb(card2), hover: rgb(hover), border: rgb(border), border2: rgb(border2),
        text: rgb(text), text2: rgb(text2), text3: rgb(text3), accent: rgb(accent), accent2: rgb(accent2), on_accent: rgb(on_accent), ..basis
    }
}

/// Die Abfahrtstafel ist das Original und bleibt im Code. Alle anderen Designs stehen als Dateien in designs/ (zur Bauzeit eingebettet)
/// und als eigene auf dem Server (data/designs/, Knopf „Designs einfügen“), siehe design_datei.rs.
const TAFEL: Look = Look { id: "tafel", name: "Abfahrtstafel", vorbild: "Das Original", hell: false, pal: DUNKEL, titel: Titelschrift { id: "unbounded", kursiv: false }, schrift: "geist", titel_groesse: 22.0, grossbuchstaben: false, rund: 3, rund_karte: 4, effekt: Effekt::Keiner, glas: 0, schnee: false, texte: &[] };

const EINGEBAUTE: [&str; 9] = [
    include_str!("../../designs/werkstatt.json"), include_str!("../../designs/sog.json"), include_str!("../../designs/glut.json"),
    include_str!("../../designs/nachtzug.json"), include_str!("../../designs/studio.json"), include_str!("../../designs/galerie.json"),
    include_str!("../../designs/papier.json"), include_str!("../../designs/winter.json"), include_str!("../../designs/fusion.json"),
];

/// Alle Designs: Tafel, eingebaute, danach die eigenen vom Server
static ALLE: RwLock<Vec<&'static Look>> = RwLock::new(Vec::new());
/// Gesetzt, wenn eigene Designs geladen wurden: main richtet das gewählte Design dann neu ein
pub static NEU_EINRICHTEN: AtomicBool = AtomicBool::new(false);
static EINGEBAUT_ANZAHL: AtomicU8 = AtomicU8::new(0);

fn alle_laden() -> Vec<&'static Look> {
    let mut v: Vec<&'static Look> = vec![Box::leak(Box::new(TAFEL))];
    for roh in EINGEBAUTE {
        match serde_json::from_str::<serde_json::Value>(roh).map_err(|e| e.to_string()).and_then(|j| crate::design_datei::aus_json(&j)) {
            Ok(l) => v.push(Box::leak(Box::new(l))),
            Err(e) => eprintln!("Eingebautes Design kaputt: {e}"),
        }
    }
    EINGEBAUT_ANZAHL.store(v.len() as u8, Ordering::Relaxed);
    v
}

/// Alle Designs in Reihenfolge der Kacheln
pub fn looks() -> Vec<&'static Look> {
    {
        let r = ALLE.read().unwrap_or_else(|e| e.into_inner());
        if !r.is_empty() { return r.clone(); }
    }
    let mut w = ALLE.write().unwrap_or_else(|e| e.into_inner());
    if w.is_empty() { *w = alle_laden(); }
    w.clone()
}

/// Eigene Designs vom Server übernehmen (ersetzt die bisherigen eigenen; eingebaute und doppelte Ids bleiben unberührt). Gibt zurück, was nicht lesbar war.
pub fn eigene_setzen(liste: &[serde_json::Value]) -> Vec<String> {
    let mut fehler = Vec::new();
    let basis = looks();
    let n = usize::from(EINGEBAUT_ANZAHL.load(Ordering::Relaxed)).min(basis.len());
    let mut neu: Vec<&'static Look> = basis[..n].to_vec();
    for j in liste.iter().take(crate::design_datei::MAX_DATEIEN * 2) {
        match crate::design_datei::aus_json(j) {
            Ok(l) if neu.iter().any(|x| x.id == l.id) => fehler.push(format!("{}: Id doppelt, übersprungen", l.id)),
            Ok(l) => {
                // gleiche Id wie ein früher geladenes eigenes Design: das vorhandene weiterbenutzen (kein neues Leck)
                let vorher = basis[n..].iter().find(|x| x.id == l.id && x.name == l.name && x.pal == l.pal && x.effekt == l.effekt);
                neu.push(vorher.copied().unwrap_or_else(|| Box::leak(Box::new(l))));
            }
            Err(e) => fehler.push(e),
        }
    }
    *ALLE.write().unwrap_or_else(|e| e.into_inner()) = neu;
    NEU_EINRICHTEN.store(true, Ordering::Relaxed);
    fehler
}

impl Look {
    /// Name in der Sprache `sp` (fehlt sie: Deutsch, sonst der erste vorhandene)
    pub fn name_in(&self, sp: &str) -> &'static str {
        self.texte.iter().find(|t| t.0 == sp).or_else(|| self.texte.iter().find(|t| t.0 == "de")).or(self.texte.first()).map_or(self.name, |t| t.1)
    }
    pub fn vorbild_in(&self, sp: &str) -> &'static str {
        self.texte.iter().find(|t| t.0 == sp).filter(|t| !t.2.is_empty()).or_else(|| self.texte.iter().find(|t| t.0 == "de")).or(self.texte.first()).map_or(self.vorbild, |t| t.2)
    }
    /// Für die Anzeige: Designs aus Dateien in der Sprache der App, die Tafel über die Übersetzungstabelle
    pub fn anzeige_name(&self) -> String {
        if self.texte.is_empty() { t(self.name) } else { self.name_in(crate::sprache::aktuell()).to_string() }
    }
    pub fn anzeige_vorbild(&self) -> String {
        if self.texte.is_empty() { t(self.vorbild) } else { self.vorbild_in(crate::sprache::aktuell()).to_string() }
    }
}

static LOOK_NR: AtomicU8 = AtomicU8::new(0);

pub fn look_nach_id(id: &str) -> (usize, &'static Look) {
    let alle = looks();
    let nr = alle.iter().position(|l| l.id == id).or_else(|| alle.iter().position(|l| l.id == "werkstatt")).unwrap_or(0);
    (nr, alle[nr])
}
/// Das gerade gewählte Design
pub fn look() -> &'static Look {
    let alle = looks();
    alle[usize::from(LOOK_NR.load(Ordering::Relaxed)).min(alle.len() - 1)]
}
/// Ecken des gewählten Designs: kleine Bausteine (Gleisschilder, Auswahl) und Karten
/// Seit den Signallampen (01.01.2027) in allen Designs gleich rund wie im Web (web/lampen.css): Pillen und weiche Karten.
pub fn r_klein() -> CornerRadius { CornerRadius::same(R_PILLE) }
pub fn r_karte() -> CornerRadius { CornerRadius::same(R_FELD) }
const R_PILLE: u8 = 17; // egui begrenzt auf die halbe Höhe
const R_FELD: u8 = 24;

/// Seitentitel oben auf der Tafel in der Schrift des Designs
pub fn seitentitel(text: String) -> RichText {
    let l = look();
    RichText::new(if l.grossbuchstaben { text.to_uppercase() } else { text }).family(anzeige()).size(l.titel_groesse).color(p().text)
}

static IST_HELL: AtomicBool = AtomicBool::new(false);
static AKTUELL: RwLock<Palette> = RwLock::new(DUNKEL);
static DURCHSICHT_VORSCHAU: AtomicU8 = AtomicU8::new(255);
static DURCHSICHT: AtomicU8 = AtomicU8::new(0);

pub fn durchsicht_merken(wert: u8) {
    DURCHSICHT.store(wert.min(70), Ordering::Relaxed);
}

/// `b` zu `anteil` über `a`
pub fn misch(a: Color32, b: Color32, anteil: f32) -> Color32 {
    let m = |x: u8, y: u8| (f32::from(x) + (f32::from(y) - f32::from(x)) * anteil).round() as u8;
    Color32::from_rgb(m(a.r(), b.r()), m(a.g(), b.g()), m(a.b(), b.b()))
}
/// Lampe, die aus ist
pub fn lampe_aus() -> Color32 { p().text.gamma_multiply(0.2) }
/// Bernstein der Stundenlampen
pub fn bernstein() -> Color32 { if IST_HELL.load(Ordering::Relaxed) { rgb(0xb06a00) } else { rgb(0xffb224) } }

/// Glas: Hintergründe werden durchsichtig (Flächen weniger als der Grund), Schrift und Fenster-Popups bleiben deckend.
fn glas(mut pal: Palette, durchsicht: u8) -> Palette {
    let d = f32::from(durchsicht.min(70)) / 100.0;
    pal.bg = pal.bg.gamma_multiply(1.0 - d);
    // wie im Web (`--deck`): Leisten und Karten decken zu (100 − Durchsicht) %
    pal.bg2 = pal.bg2.gamma_multiply(1.0 - d);
    pal.card = pal.card.gamma_multiply(1.0 - d);
    pal.card2 = pal.card2.gamma_multiply(1.0 - d * 0.7);
    pal
}

/// Eigene Schrift- und Grundfarbe aus den Einstellungen (leer = Farbschema)
static EIGENE: RwLock<(Option<[u8; 3]>, Option<[u8; 3]>)> = RwLock::new((None, None));
/// Eigene Signal- und Schriftfarbe des gewählten Designs (nicht Abfahrtstafel), Einstellung `lookFarben`
static LOOK_EIGENE: RwLock<(Option<[u8; 3]>, Option<[u8; 3]>)> = RwLock::new((None, None));
/// Um so viel (Bogenmaß) dreht der Shader-Hintergrund seinen Farbton, damit er zur eigenen Signalfarbe passt
static FARBDREHUNG: RwLock<f32> = RwLock::new(0.0);

pub fn look_farben_merken(akzent: &str, schrift: &str) {
    *LOOK_EIGENE.write().unwrap_or_else(|e| e.into_inner()) = (hex_farbe(akzent), hex_farbe(schrift));
}

pub fn farbdrehung() -> f32 {
    *FARBDREHUNG.read().unwrap_or_else(|e| e.into_inner())
}

/// Farbton (HSL) in Grad, wie `farbton` in web/design.js
pub fn farbton(c: Color32) -> f32 {
    let [r, g, b] = [c.r(), c.g(), c.b()].map(|x| f32::from(x) / 255.0);
    let max = r.max(g).max(b);
    let d = max - r.min(g).min(b);
    if d == 0.0 { return 0.0; }
    let h = if max == r { ((g - b) / d).rem_euclid(6.0) } else if max == g { (b - r) / d + 2.0 } else { (r - g) / d + 4.0 };
    (h * 60.0).rem_euclid(360.0)
}

/// Signalfarbe eines Designs ersetzen: Nebenton etwas heller (dunkel) oder dunkler (hell), Schrift darauf schwarz oder weiß
fn mit_akzent(mut pal: Palette, [r, g, b]: [u8; 3], hell: bool) -> Palette {
    let c = Color32::from_rgb(r, g, b);
    pal.accent = c;
    pal.accent2 = c.lerp_to_gamma(if hell { Color32::BLACK } else { Color32::WHITE }, 0.2);
    let licht = 0.299 * f32::from(r) + 0.587 * f32::from(g) + 0.114 * f32::from(b);
    pal.on_accent = if licht > 140.0 { Color32::BLACK } else { Color32::WHITE };
    pal
}

pub fn hex_farbe(s: &str) -> Option<[u8; 3]> {
    let z = s.strip_prefix('#')?;
    if z.len() != 6 || !z.bytes().all(|b| b.is_ascii_hexdigit()) { return None; }
    let n = u32::from_str_radix(z, 16).ok()?;
    Some([(n >> 16) as u8, (n >> 8) as u8, n as u8])
}

pub fn eigene_farben_merken(schrift: &str, grund: &str) {
    *EIGENE.write().unwrap_or_else(|e| e.into_inner()) = (hex_farbe(schrift), hex_farbe(grund));
}

/// Nebentöne aus der gewählten Farbe ableiten: Flächen etwas heller oder dunkler, Nebenschrift Richtung Grund.
fn eigene(mut pal: Palette, schrift: Option<[u8; 3]>, grund: Option<[u8; 3]>) -> Palette {
    if let Some([r, g, b]) = grund {
        let c = Color32::from_rgb(r, g, b);
        let gegen = if u32::from(r) * 3 + u32::from(g) * 6 + u32::from(b) > 1280 { Color32::BLACK } else { Color32::WHITE };
        pal.bg = c;
        pal.bg2 = c.lerp_to_gamma(gegen, 0.03);
        pal.card = c.lerp_to_gamma(gegen, 0.06);
        pal.card2 = c.lerp_to_gamma(gegen, 0.10);
    }
    if let Some([r, g, b]) = schrift {
        let c = Color32::from_rgb(r, g, b);
        pal.text = c;
        pal.text2 = c.lerp_to_gamma(pal.bg, 0.2);
        pal.text3 = c.lerp_to_gamma(pal.bg, 0.4);
    }
    pal
}

pub fn ist_hell(theme: &str) -> bool {
    matches!(theme, "hell" | "weiss")
}

pub fn palette_fuer(theme: &str, akzent: &str) -> Palette {
    let hell = ist_hell(theme);
    let mut pal = match theme {
        "schwarz" => SCHWARZ,
        "hell" => HELL,
        "weiss" => WEISS,
        _ => DUNKEL,
    };
    let (a, a2, auf) = match (akzent, hell) {
        ("blau", false) => (rgb(0x4c9dff), rgb(0x77b4ff), rgb(0x04101f)),
        ("gruen", false) => (rgb(0x34d17f), rgb(0x62dd9c), rgb(0x03150b)),
        ("violett", false) => (rgb(0xa98bff), rgb(0xbda6ff), rgb(0x120a24)),
        ("pink", false) => (rgb(0xff5fa2), rgb(0xff85b8), rgb(0x220712)),
        ("blau", true) => (rgb(0x1c5ecc), rgb(0x154aa3), rgb(0xffffff)),
        ("gruen", true) => (rgb(0x12774a), rgb(0x0d5e3a), rgb(0xffffff)),
        ("violett", true) => (rgb(0x6a3fd0), rgb(0x5430ad), rgb(0xffffff)),
        ("pink", true) => (rgb(0xbd1d66), rgb(0x981651), rgb(0xffffff)),
        (_, false) => (rgb(0xff4a1c), rgb(0xff6a3d), rgb(0x170a05)),
        (_, true) => (rgb(0xc93a10), rgb(0xa92f0c), rgb(0xffffff)),
    };
    pal.accent = a;
    pal.accent2 = a2;
    pal.on_accent = auf;
    pal
}

pub fn p() -> Palette {
    *AKTUELL.read().unwrap_or_else(|e| e.into_inner())
}

pub fn durchsicht_vorschau_setzen(wert: Option<u8>) {
    DURCHSICHT_VORSCHAU.store(wert.map(|w| w.min(70)).unwrap_or(255), Ordering::Relaxed);
}

pub fn durchsicht_vorschau() -> Option<u8> {
    let w = DURCHSICHT_VORSCHAU.load(Ordering::Relaxed);
    (w <= 70).then_some(w)
}

// ---------- Farben für KIs, Status, Prioritäten (wie --ki-*, --st-*, --prio-*) ----------
pub fn ki_farbe(wer: &str) -> Color32 {
    let hell = IST_HELL.load(Ordering::Relaxed);
    match (wer, hell) {
        ("claude", false) => rgb(0xe9865f), ("claude", true) => rgb(0xc4552b),
        ("codex", false) => rgb(0x4fd1b0), ("codex", true) => rgb(0x0b7f64),
        ("antigravity", false) => rgb(0x5ea8ff), ("antigravity", true) => rgb(0x2766c4),
        ("ich", false) => rgb(0xc79bf0), ("ich", true) => rgb(0x8040b8),
        ("rtk", false) => rgb(0xd6c35c), ("rtk", true) => rgb(0x7f7000),
        _ => p().text3,
    }
}
/// Eigener Name aus der config.json des Servers (kommt mit /api/alles). 'ich' ist nur der interne Schlüssel für „der Mensch“.
static BENUTZER: std::sync::RwLock<String> = std::sync::RwLock::new(String::new());
pub fn benutzer_setzen(name: &str) {
    if let Ok(mut n) = BENUTZER.write() { *n = name.to_string(); }
}

pub fn ki_name(wer: &str) -> String {
    match wer {
        "claude" => "Claude".into(), "codex" => "Codex".into(), "antigravity" => "Antigravity".into(), "ich" => BENUTZER.read().map(|n| n.clone()).ok().filter(|n| !n.is_empty()).unwrap_or_else(|| "Ich".into()), "" => "–".into(),
        x => x.to_string(),
    }
}
pub fn status_farbe(s: &str) -> Color32 {
    let hell = IST_HELL.load(Ordering::Relaxed);
    match (s, hell) {
        ("läuft", false) => rgb(0x4cc38a), ("läuft", true) => rgb(0x1a7f52),
        ("pausiert", false) => rgb(0xffb224), ("pausiert", true) => rgb(0x8f5500),
        ("wartet", false) => rgb(0xa591f2), ("wartet", true) => rgb(0x6c52d6),
        ("fertig", false) => rgb(0x5cb0e6), ("fertig", true) => rgb(0x1f6fa8),
        (_, false) => rgb(0x8a9198), (_, true) => rgb(0x5d656e),
    }
}
pub fn status_name(s: &str) -> &str {
    match s { "idee" => "Idee", "läuft" => "Läuft", "pausiert" => "Pausiert", "wartet" => "Wartet", "fertig" => "Fertig", x => x }
}
pub fn prio_farbe(s: &str) -> Color32 {
    match s { "hoch" => if IST_HELL.load(Ordering::Relaxed) { rgb(0xbf2748) } else { rgb(0xf2556f) }, "niedrig" => p().text3, _ => p().text2 }
}
pub fn prio_name(s: &str) -> &str {
    match s { "hoch" => "Hoch", "mittel" => "Mittel", "niedrig" => "Niedrig", x => x }
}

// ---------- Schriften ----------
pub fn fett() -> FontFamily { FontFamily::Name("Fett".into()) }
pub fn anzeige() -> FontFamily { FontFamily::Name("Anzeige".into()) } // Unbounded: nur Seitentitel und Wortmarke
pub fn punkt() -> FontFamily { FontFamily::Name("Punkt".into()) } // Doto: Punktmatrix für Uhr, Gleisnummer, große Zahlen
pub fn mono() -> FontFamily { FontFamily::Monospace }
pub fn mono_fett() -> FontFamily { FontFamily::Name("MonoFett".into()) }
/// Titelschrift eines Designs (für die Vorschau-Kacheln in den Einstellungen)
pub fn titel_familie(t: Titelschrift) -> FontFamily {
    FontFamily::Name(format!("Titel-{}{}", t.id, if t.kursiv && t.id == "georgia" { "-kursiv" } else { "" }).into())
}

pub const SCHRIFTEN: [(&str, &str); 5] = [("tafel", "Tafel"), ("system", "System"), ("verdana", "Verdana"), ("serif", "Serifen"), ("mono", "Schreibmaschine")];

/// Schriften der Design-Dateien, dieselben Ids wie SCHRIFT_LISTE in web/design-modell.js: (Id, normal, fett, Titel).
/// Die Werte sind Schlüssel in SCHRIFT_DATEIEN; Georgia kommt aus Windows. Die TTFs erzeugt windows-app/schriften/umwandeln.py.
pub const DESIGN_SCHRIFTEN: [(&str, &str, &str, &str); 16] = [
    ("geist", "Geist", "GeistFett", "GeistFett"), ("inter", "Inter", "InterFett", "InterFett"), ("manrope", "Manrope", "ManropeFett", "ManropeFett"),
    ("dm-sans", "DMSans", "DMSansFett", "DMSansFett"), ("outfit", "Outfit", "OutfitFett", "OutfitFett"), ("space-grotesk", "SpaceGrotesk", "SpaceGroteskFett", "SpaceGroteskFett"),
    ("georgia", "Georgia", "GeorgiaFett", "Georgia"), ("playfair", "Playfair", "PlayfairFett", "PlayfairFett"), ("lora", "Lora", "LoraFett", "LoraFett"),
    ("fraunces", "Fraunces", "FrauncesFett", "FrauncesFett"), ("unbounded", "Unbounded", "Unbounded", "Unbounded"), ("syne", "Syne", "SyneFett", "SyneFett"),
    ("bebas", "BebasNeue", "BebasNeue", "BebasNeue"), ("caveat", "Caveat", "CaveatFett", "CaveatFett"),
    ("geist-mono", "GeistMono", "GeistMonoFett", "GeistMonoFett"), ("jetbrains-mono", "JetBrainsMono", "JetBrainsMonoFett", "JetBrainsMonoFett"),
];
const SCHRIFT_DATEIEN: [(&str, &[u8]); 29] = [
    ("Geist", include_bytes!("../assets/Geist-Regular.ttf")), ("GeistFett", include_bytes!("../assets/Geist-SemiBold.ttf")),
    ("GeistMono", include_bytes!("../assets/GeistMono-Regular.ttf")), ("GeistMonoFett", include_bytes!("../assets/GeistMono-SemiBold.ttf")),
    ("Unbounded", include_bytes!("../assets/Unbounded-Bold.ttf")), ("Doto", include_bytes!("../assets/Doto-Bold.ttf")),
    ("Inter", include_bytes!("../assets/Inter-Regular.ttf")), ("InterFett", include_bytes!("../assets/Inter-Fett.ttf")),
    ("Manrope", include_bytes!("../assets/Manrope-Regular.ttf")), ("ManropeFett", include_bytes!("../assets/Manrope-Fett.ttf")),
    ("DMSans", include_bytes!("../assets/DMSans-Regular.ttf")), ("DMSansFett", include_bytes!("../assets/DMSans-Fett.ttf")),
    ("Outfit", include_bytes!("../assets/Outfit-Regular.ttf")), ("OutfitFett", include_bytes!("../assets/Outfit-Fett.ttf")),
    ("SpaceGrotesk", include_bytes!("../assets/SpaceGrotesk-Regular.ttf")), ("SpaceGroteskFett", include_bytes!("../assets/SpaceGrotesk-Fett.ttf")),
    ("Playfair", include_bytes!("../assets/Playfair-Regular.ttf")), ("PlayfairFett", include_bytes!("../assets/Playfair-Fett.ttf")),
    ("Lora", include_bytes!("../assets/Lora-Regular.ttf")), ("LoraFett", include_bytes!("../assets/Lora-Fett.ttf")),
    ("Fraunces", include_bytes!("../assets/Fraunces-Regular.ttf")), ("FrauncesFett", include_bytes!("../assets/Fraunces-Fett.ttf")),
    ("Syne", include_bytes!("../assets/Syne-Regular.ttf")), ("SyneFett", include_bytes!("../assets/Syne-Fett.ttf")),
    ("BebasNeue", include_bytes!("../assets/BebasNeue-Regular.ttf")),
    ("Caveat", include_bytes!("../assets/Caveat-Regular.ttf")), ("CaveatFett", include_bytes!("../assets/Caveat-Fett.ttf")),
    ("JetBrainsMono", include_bytes!("../assets/JetBrainsMono-Regular.ttf")), ("JetBrainsMonoFett", include_bytes!("../assets/JetBrainsMono-Fett.ttf")),
];
/// Id einer Design-Schrift als 'static, None wenn unbekannt (für design_datei.rs)
pub fn design_schrift(id: &str) -> Option<&'static str> { DESIGN_SCHRIFTEN.iter().find(|s| s.0 == id).map(|s| s.0) }

fn schriften(wahl: &str, titel: Titelschrift, text: &str) -> FontDefinitions {
    let mut f = FontDefinitions::default(); // die eingebauten bleiben als Auffang für Zeichen, die unsere Schriften nicht haben (Pfeile, Symbole)
    for (name, bytes) in SCHRIFT_DATEIEN {
        f.font_data.insert(name.into(), Arc::new(FontData::from_static(bytes)));
    }
    let mut auffang_prop = f.families.get(&FontFamily::Proportional).cloned().unwrap_or_default();
    let mut auffang_mono = f.families.get(&FontFamily::Monospace).cloned().unwrap_or_default();
    // ★ → ✓ ● ▸ fehlen unseren Schriften und den meisten eingebauten (am Mac standen leere Kästchen da).
    // Ganz hinten anhängen: die eingebaute Hack und die Symbolschrift des Systems, andere Zeichen bleiben wie sie sind.
    auffang_prop.push("Hack".into());
    let symbole = [
        ("Symbole", "/System/Library/Fonts/Apple Symbols.ttf"),
        ("Haken", "/System/Library/Fonts/Menlo.ttc"),
        ("DejaVu", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        ("SegoeSymbole", r"C:\Windows\Fonts\seguisym.ttf"),
    ];
    for (name, pfad) in symbole {
        let Ok(bytes) = std::fs::read(pfad) else { continue };
        f.font_data.insert(name.into(), Arc::new(FontData::from_owned(bytes)));
        auffang_prop.push(name.into());
        auffang_mono.push(name.into());
    }
    // Unsere eingebetteten TTFs enthalten nur Latin; für polnische Sonderzeichen (ą ć ę ł ń ś ź ż) zuerst Windows-Schriften nutzen
    let mut lade_win = |schluessel: &str, datei: &str| -> Option<String> {
        let bytes = std::fs::read(format!(r"C:\Windows\Fonts\{datei}")).ok()?;
        f.font_data.insert(schluessel.into(), Arc::new(FontData::from_owned(bytes)));
        Some(schluessel.to_string())
    };
    let win_prop = lade_win("WinUI", "segoeui.ttf");
    let win_fett = lade_win("WinUIFett", "seguisb.ttf").or_else(|| win_prop.clone());
    let win_mono = lade_win("WinMono", "consola.ttf");
    let win_mono_fett = lade_win("WinMonoFett", "consolab.ttf").or_else(|| win_mono.clone());
    if let Some(s) = &win_prop { auffang_prop.insert(0, s.clone()); }
    if let Some(s) = &win_mono { auffang_mono.insert(0, s.clone()); }

    let mit_auffang = |vorn: &[&str], extra: Option<&str>, basis: &[String]| -> Vec<String> {
        vorn.iter().map(|s| s.to_string()).chain(extra.into_iter().map(str::to_string)).chain(basis.iter().cloned()).collect()
    };
    f.families.insert(FontFamily::Proportional, mit_auffang(&["Geist"], None, &auffang_prop));
    f.families.insert(FontFamily::Monospace, mit_auffang(&["GeistMono"], None, &auffang_mono));
    f.families.insert(fett(), mit_auffang(&["GeistFett"], win_fett.as_deref(), &auffang_prop));
    // Georgia gibt es nur aus Windows; fehlt sie, fallen Titel und Text auf Geist zurück
    lade_win("Georgia", "georgia.ttf");
    lade_win("GeorgiaFett", "georgiab.ttf");
    lade_win("GeorgiaKursiv", "georgiai.ttf");
    // Gewählte Schrift (Einstellungen → Darstellung, nur Abfahrtstafel); weiter unten vor die Standardschrift gesetzt
    let eigene = match wahl {
        "system" => win_prop.clone().zip(win_fett.clone()),
        "verdana" => lade_win("Verdana", "verdana.ttf").zip(lade_win("VerdanaFett", "verdanab.ttf")),
        "serif" => lade_win("Georgia", "georgia.ttf").zip(lade_win("GeorgiaFett", "georgiab.ttf")),
        "mono" => Some(("GeistMono".to_string(), "GeistMonoFett".to_string())),
        _ => None,
    };
    let da = |f: &FontDefinitions, k: &str| f.font_data.contains_key(k);
    // Eine Titelfamilie je Design-Schrift (plus Georgia kursiv), dahinter Geist fett und der Auffang
    let titel_arten = DESIGN_SCHRIFTEN.iter().map(|s| (Titelschrift { id: s.0, kursiv: false }, vec![s.3]))
        .chain([(Titelschrift { id: "georgia", kursiv: true }, vec!["GeorgiaKursiv", "Georgia"])]).collect::<Vec<_>>();
    for (art, vorn) in titel_arten {
        let vorn: Vec<&str> = vorn.into_iter().filter(|k| da(&f, k)).chain(["GeistFett"]).collect();
        f.families.insert(titel_familie(art), mit_auffang(&vorn, win_fett.as_deref(), &auffang_prop));
    }
    let anzeige_liste = f.families[&titel_familie(titel)].clone();
    f.families.insert(anzeige(), anzeige_liste);
    f.families.insert(mono_fett(), mit_auffang(&["GeistMonoFett"], win_mono_fett.as_deref(), &auffang_mono));
    f.families.insert(punkt(), mit_auffang(&["Doto", "GeistMono"], None, &auffang_mono));
    if let Some((normal, dick)) = eigene {
        for (familie, name) in [(FontFamily::Proportional, &normal), (fett(), &dick), (anzeige(), &dick)] {
            f.families.entry(familie).or_default().insert(0, name.clone());
        }
    }
    // Fließtext-Schrift des Designs (Feld `schrift` der Design-Datei) vor Geist setzen
    if let Some(&(_, normal, dick, _)) = DESIGN_SCHRIFTEN.iter().find(|s| s.0 == text && s.0 != "geist") {
        for (familie, name) in [(FontFamily::Proportional, normal), (fett(), dick)] {
            if da(&f, name) { f.families.entry(familie).or_default().insert(0, name.to_string()); }
        }
    }
    // Pfeile und andere Zeichen, die weder Geist noch die eingebauten Schriften haben (→ ← ✓): Segoe UI Symbol gibt es auf jedem Windows
    if let Ok(bytes) = std::fs::read(r"C:\Windows\Fonts\seguisym.ttf") {
        f.font_data.insert("Symbole".into(), Arc::new(FontData::from_owned(bytes)));
        for liste in f.families.values_mut() {
            liste.push("Symbole".into());
        }
    }
    f
}

/// Schriften setzen. Ein anderes Design als die Abfahrtstafel nimmt seine eigene Text- und Titelschrift (die Einstellung „Schriftart“ gilt nur für die Tafel).
pub fn schriften_einrichten(ctx: &egui::Context, wahl: &str, look_id: &str) {
    let (_, l) = look_nach_id(look_id);
    ctx.set_fonts(schriften(if l.id == "tafel" { wahl } else { "tafel" }, l.titel, l.schrift));
}

fn visuals(pal: Palette, dunkel: bool) -> egui::Visuals {
    let mut v = if dunkel { egui::Visuals::dark() } else { egui::Visuals::light() };
    let r = r_klein();
    v.panel_fill = pal.bg;
    v.window_fill = pal.card;
    v.window_stroke = Stroke::new(1.0, pal.border2);
    v.window_corner_radius = r_karte();
    v.menu_corner_radius = CornerRadius::same(12);
    v.extreme_bg_color = pal.card2; // Eingabefelder
    v.faint_bg_color = pal.card;
    v.code_bg_color = pal.bg2;
    v.override_text_color = None;
    v.hyperlink_color = pal.accent2;
    v.warn_fg_color = pal.warn;
    v.error_fg_color = pal.danger;
    v.selection.bg_fill = pal.accent.gamma_multiply(0.45);
    v.selection.stroke = Stroke::new(1.0, pal.accent2);
    v.window_shadow = egui::Shadow::NONE;
    v.popup_shadow = egui::Shadow::NONE;
    let w = &mut v.widgets;
    w.noninteractive.bg_fill = pal.card;
    w.noninteractive.weak_bg_fill = pal.card;
    w.noninteractive.bg_stroke = Stroke::NONE; // keine Striche: Flächen und Abstand trennen
    w.noninteractive.fg_stroke = Stroke::new(1.0, pal.text2);
    w.inactive.bg_fill = pal.card2;
    w.inactive.weak_bg_fill = pal.card2;
    w.inactive.bg_stroke = Stroke::NONE;
    w.inactive.fg_stroke = Stroke::new(1.0, pal.text);
    w.hovered.bg_fill = pal.hover;
    w.hovered.weak_bg_fill = pal.hover;
    w.hovered.bg_stroke = Stroke::NONE;
    w.hovered.fg_stroke = Stroke::new(1.0, pal.text);
    w.active.bg_fill = pal.hover;
    w.active.weak_bg_fill = pal.hover;
    w.active.bg_stroke = Stroke::new(1.0, pal.accent);
    w.active.fg_stroke = Stroke::new(1.0, pal.text);
    w.open.bg_fill = pal.hover;
    w.open.weak_bg_fill = pal.hover;
    for x in [&mut w.noninteractive, &mut w.inactive, &mut w.hovered, &mut w.active, &mut w.open] {
        x.corner_radius = r;
        x.expansion = 0.0;
    }
    v
}

/// Einmal beim Start und wieder, wenn Design, Farbschema oder Signalfarbe wechseln.
pub fn einrichten(ctx: &egui::Context, look_id: &str, theme: &str, akzent: &str) {
    let (nr, l) = look_nach_id(look_id);
    let tafel = l.id == "tafel";
    let hell = if tafel { ist_hell(theme) } else { l.hell };
    let (schrift, grund) = *EIGENE.read().unwrap_or_else(|e| e.into_inner());
    let (l_akzent, l_schrift) = *LOOK_EIGENE.read().unwrap_or_else(|e| e.into_inner());
    let fest = if tafel {
        eigene(palette_fuer(theme, akzent), schrift, grund)
    } else {
        let pal = eigene(l.pal, l_schrift, None);
        match l_akzent { Some(a) => mit_akzent(pal, a, hell), None => pal }
    };
    // Felder ohne Rand heben sich nur über die Fläche ab: 6 % Schriftfarbe über dem Grund (wie --feld im Web)
    let fest = Palette { card: misch(fest.bg, fest.text, 0.06), card2: misch(fest.bg, fest.text, 0.11), ..fest };
    let drehung = if tafel { 0.0 } else { l_akzent.map_or(0.0, |_| (farbton(fest.accent) - farbton(l.pal.accent)).to_radians()) };
    *FARBDREHUNG.write().unwrap_or_else(|e| e.into_inner()) = drehung;
    let bewegt = l.effekt != Effekt::Keiner && l.effekt != Effekt::Koernung;
    // wie im Web: es gilt die größere Durchsicht von Design und Einstellung
    let mut pal = glas(fest, if bewegt { DURCHSICHT.load(Ordering::Relaxed).max(l.glas) } else { DURCHSICHT.load(Ordering::Relaxed) });
    if bewegt {
        // Der bewegte Hintergrund liegt unter allem: die Tafel ist frei, Leisten und Karten lassen ihn ein Stück durch
        pal.bg = Color32::TRANSPARENT;
    }
    LOOK_NR.store(nr as u8, Ordering::Relaxed);
    IST_HELL.store(hell, Ordering::Relaxed);
    *AKTUELL.write().unwrap_or_else(|e| e.into_inner()) = pal;
    let mut v = visuals(pal, !hell);
    v.window_fill = fest.card; // Popups und Menüs deckend, sonst liest man sie nicht
    ctx.set_visuals_of(if hell { Theme::Light } else { Theme::Dark }, v);
    ctx.set_theme(if hell { ThemePreference::Light } else { ThemePreference::Dark });
    ctx.all_styles_mut(|s| {
        s.spacing.item_spacing = Vec2::new(8.0, 6.0);
        s.spacing.button_padding = Vec2::new(10.0, 5.0);
        s.spacing.interact_size.y = 28.0;
        s.spacing.window_margin = Margin::same(14);
        s.text_styles.insert(egui::TextStyle::Body, FontId::new(14.0, FontFamily::Proportional));
        s.text_styles.insert(egui::TextStyle::Button, FontId::new(14.0, FontFamily::Proportional));
        s.text_styles.insert(egui::TextStyle::Small, FontId::new(12.0, FontFamily::Proportional));
        s.text_styles.insert(egui::TextStyle::Monospace, FontId::new(13.0, FontFamily::Monospace));
        s.text_styles.insert(egui::TextStyle::Heading, FontId::new(15.0, fett()));
    });
}

// ---------- Textbausteine ----------
pub fn klein(t: impl Into<String>) -> RichText { RichText::new(t).size(12.0).color(p().text3) }
pub fn gedaempft(t: impl Into<String>) -> RichText { RichText::new(t).color(p().text2) }
pub fn fetter(t: impl Into<String>) -> RichText { RichText::new(t).family(fett()).color(p().text) }
pub fn zahl_text(t: impl Into<String>, groesse: f32) -> RichText { RichText::new(t).family(mono()).size(groesse).color(p().text) }
pub fn tafel_ziffern(t: impl Into<String>, groesse: f32) -> RichText { RichText::new(t).family(fett()).size(groesse * 0.86).color(p().accent) }

// ---------- Bausteine ----------
/// Karte mit Kopfzeile (Titel links, optional etwas rechts) und Haarlinien-Rahmen. Titel wird übersetzt.
pub fn karte<R>(ui: &mut Ui, titel: &str, rechts: impl FnOnce(&mut Ui), inhalt: impl FnOnce(&mut Ui) -> R) -> R {
    karte_roh(ui, &t(titel), rechts, inhalt)
}
/// Innenabstand der Karten
pub const KARTE_RAND: Margin = Margin { left: 20, right: 20, top: 16, bottom: 16 };
/// Karte mit unübersetztem Titel (für Nutzereingaben wie Projektnamen).
pub fn karte_roh<R>(ui: &mut Ui, titel: &str, rechts: impl FnOnce(&mut Ui), inhalt: impl FnOnce(&mut Ui) -> R) -> R {
    let pal = p();
    egui::Frame::new().fill(pal.card).corner_radius(r_karte()).inner_margin(KARTE_RAND).show(ui, |ui| {
        ui.set_width(ui.available_width());
        ui.horizontal(|ui| {
            let t = if look().grossbuchstaben { titel.to_uppercase() } else { titel.to_string() };
            ui.label(RichText::new(t).family(fett()).size(16.5).color(pal.text));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), rechts);
        });
        ui.add_space(6.0);
        inhalt(ui)
    }).inner
}

/// Vorschau-Kachel eines Designs (Einstellungen → Darstellung → Designs): Grund, Titel in seiner Schrift, Fläche, Signal, angedeuteter Effekt.
pub fn look_kachel(ui: &mut Ui, l: &Look, aktiv: bool) -> Response {
    let pal = p();
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(132.0, 112.0), Sense::click());
    let pt = ui.painter();
    let rand = if aktiv { pal.accent } else if antwort.hovered() { pal.text3 } else { pal.border2 };
    pt.rect_filled(rect, r_karte(), pal.card2);
    pt.rect_stroke(rect, r_karte(), Stroke::new(if aktiv { 2.0 } else { 1.0 }, rand), StrokeKind::Inside);
    let v = l.pal;
    let bild = Rect::from_min_size(rect.min + Vec2::splat(6.0), Vec2::new(rect.width() - 12.0, 62.0));
    let ecke = CornerRadius::same(l.rund_karte.min(6));
    pt.rect_filled(bild, ecke, v.bg);
    let innen = pt.with_clip_rect(bild.shrink(1.0));
    match l.effekt {
        Effekt::Glut => {
            innen.circle_filled(bild.right_top() + Vec2::new(-14.0, 10.0), 26.0, v.accent.gamma_multiply(0.55));
            innen.circle_filled(bild.left_bottom() + Vec2::new(14.0, -6.0), 22.0, rgb(0x6b1404).gamma_multiply(0.7));
        }
        Effekt::Sterne => {
            for (x, y) in [(0.2, 0.3), (0.7, 0.2), (0.45, 0.55), (0.85, 0.6), (0.6, 0.85), (0.3, 0.8)] {
                innen.rect_filled(Rect::from_min_size(bild.min + Vec2::new(bild.width() * x, bild.height() * y), Vec2::splat(1.5)), 0.0, Color32::WHITE);
            }
        }
        Effekt::Raster => {
            for j in 0..(bild.height() / 4.0) as i32 {
                for i in 0..(bild.width() / 4.0) as i32 {
                    if (i + j) % 2 == 0 && (i as f32) > (bild.width() / 4.0) * 0.45 - j as f32 * 0.6 {
                        innen.rect_filled(Rect::from_min_size(bild.min + Vec2::new(i as f32 * 4.0, j as f32 * 4.0), Vec2::splat(4.0)), 0.0, rgb(0x2a2640));
                    }
                }
            }
        }
        Effekt::Winter => {
            for k in 0..3 {
                let y = bild.top() + bild.height() * (0.3 + k as f32 * 0.1);
                innen.line_segment([pos(bild.left(), y + 8.0), pos(bild.right(), y - 6.0)], Stroke::new(6.0 - k as f32, rgb(0x28d2a0).lerp_to_gamma(rgb(0x6eaaff), k as f32 / 2.0).gamma_multiply(0.3)));
            }
            for (x, y) in [(0.15, 0.25), (0.6, 0.15), (0.8, 0.45), (0.35, 0.6), (0.9, 0.8), (0.5, 0.85)] {
                innen.circle_filled(bild.min + Vec2::new(bild.width() * x, bild.height() * y), 1.3, Color32::WHITE);
            }
        }
        Effekt::Fusion => {
            innen.circle_filled(bild.right_top() + Vec2::new(-12.0, 8.0), 28.0, v.accent.gamma_multiply(0.5));
            innen.circle_filled(bild.left_bottom() + Vec2::new(10.0, -4.0), 26.0, rgb(0x5032aa).gamma_multiply(0.6));
            for (x, y) in [(0.25, 0.2), (0.7, 0.35), (0.5, 0.7)] {
                innen.rect_filled(Rect::from_min_size(bild.min + Vec2::new(bild.width() * x, bild.height() * y), Vec2::splat(1.5)), 0.0, Color32::WHITE);
            }
        }
        _ => {}
    }
    pt.rect_stroke(bild, ecke, Stroke::new(1.0, v.text.gamma_multiply(0.14)), StrokeKind::Inside);
    pt.text(bild.min + Vec2::new(8.0, 6.0), Align2::LEFT_TOP, if l.grossbuchstaben { "AA" } else { "Aa" }, FontId::new(20.0, titel_familie(l.titel)), v.text);
    pt.rect_filled(Rect::from_min_size(bild.right_top() + Vec2::new(-34.0, 8.0), Vec2::new(26.0, 11.0)), CornerRadius::same(l.rund.min(6)), v.accent);
    let flaeche = Rect::from_min_max(bild.left_bottom() + Vec2::new(8.0, -24.0), bild.right_bottom() + Vec2::new(-8.0, -8.0));
    pt.rect_filled(flaeche, CornerRadius::same(l.rund_karte.min(3)), v.card2);
    for (i, anteil) in [0.85, 0.55].into_iter().enumerate() {
        let y = flaeche.top() + 5.0 + i as f32 * 5.0;
        pt.line_segment([pos(flaeche.left() + 5.0, y), pos(flaeche.left() + 5.0 + (flaeche.width() - 10.0) * anteil, y)], Stroke::new(2.0, v.text.gamma_multiply(0.45)));
    }
    if matches!(l.effekt, Effekt::Raster | Effekt::Fusion) { eckmarken(pt, flaeche, if l.effekt == Effekt::Fusion { v.accent } else { v.text3 }); }
    pt.text(rect.left_top() + Vec2::new(8.0, 74.0), Align2::LEFT_TOP, l.anzeige_name(), FontId::new(13.0, fett()), pal.text);
    let vorbild = l.anzeige_vorbild();
    pt.text(rect.left_top() + Vec2::new(8.0, 92.0), Align2::LEFT_TOP, vorbild, FontId::new(11.0, FontFamily::Proportional), pal.text3);
    antwort
}
fn pos(x: f32, y: f32) -> egui::Pos2 { egui::pos2(x, y) }

/// Eckmarken wie ein Zeichenrahmen (Design „Studio“, Vorbild unicorn.studio)
pub fn eckmarken(pt: &egui::Painter, r: Rect, farbe: Color32) {
    let s = Stroke::new(1.0, farbe);
    let l = 10.0;
    for (ecke, dx, dy) in [(r.left_top(), 1.0, 1.0), (r.right_top(), -1.0, 1.0), (r.left_bottom(), 1.0, -1.0), (r.right_bottom(), -1.0, -1.0)] {
        pt.line_segment([ecke, ecke + Vec2::new(l * dx, 0.0)], s);
        pt.line_segment([ecke, ecke + Vec2::new(0.0, l * dy)], s);
    }
}

pub fn linie(ui: &mut Ui) {
    ui.allocate_exact_size(Vec2::new(ui.available_width(), 1.0), Sense::hover());
}

pub fn leer(ui: &mut Ui, text: &str) {
    ui.add_space(8.0);
    ui.label(klein(t(text)));
    ui.add_space(8.0);
}

pub fn fehlerbox(ui: &mut Ui, text: &str) {
    meldungsbox(ui, &t(text), p().danger);
}
pub fn hinweisbox(ui: &mut Ui, text: &str) {
    meldungsbox(ui, &t(text), p().warn);
}
fn meldungsbox(ui: &mut Ui, text: &str, f: Color32) {
    egui::Frame::new().fill(f.gamma_multiply(0.12)).corner_radius(r_klein()).inner_margin(Margin::symmetric(16, 8)).show(ui, |ui| {
        ui.set_width(ui.available_width());
        ui.label(RichText::new(text).color(p().text));
    });
}

/// Hauptaktion: das einzige gefüllte Signal.
pub fn primaer(ui: &mut Ui, text: &str) -> Response {
    ui.add(egui::Button::new(RichText::new(t(text)).family(fett()).color(p().on_accent)).fill(p().accent).stroke(Stroke::NONE))
}
pub fn knopf(ui: &mut Ui, text: &str) -> Response {
    ui.add(egui::Button::new(t(text)))
}
pub fn knopf_klein(ui: &mut Ui, text: &str) -> Response {
    knopf_klein_roh(ui, &t(text))
}
pub fn knopf_klein_roh(ui: &mut Ui, text: &str) -> Response {
    ui.add(egui::Button::new(RichText::new(text).size(12.0)).min_size(Vec2::new(0.0, 22.0)))
}
/// Auswahlknopf in einer Gruppe (aktiv = Signal).
pub fn wahl(ui: &mut Ui, aktiv: bool, text: &str) -> Response {
    wahl_roh(ui, aktiv, &t(text))
}
pub fn wahl_roh(ui: &mut Ui, aktiv: bool, text: &str) -> Response {
    if aktiv {
        ui.add(egui::Button::new(RichText::new(text).family(fett()).color(p().on_accent)).fill(p().accent).stroke(Stroke::NONE))
    } else {
        ui.add(egui::Button::new(text))
    }
}
/// Auswahlknopf mit kleinem Farbpunkt links (für die Signalfarben-Wahl).
pub fn wahl_punkt(ui: &mut Ui, aktiv: bool, farbe: Color32, text: &str) -> Response {
    let text = t(text);
    let pal = p();
    let fg = if aktiv { pal.on_accent } else { pal.text };
    let font = FontId::new(14.0, if aktiv { fett() } else { FontFamily::Proportional });
    let galley = ui.painter().layout_no_wrap(text, font, fg);
    let pad = ui.spacing().button_padding;
    let breite = pad.x * 2.0 + 16.0 + galley.size().x;
    let hoehe = ui.spacing().interact_size.y.max(galley.size().y + pad.y * 2.0);
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(breite, hoehe), Sense::click());
    let pt = ui.painter();
    pt.rect_filled(rect, r_klein(), if aktiv { pal.accent } else if antwort.hovered() { pal.hover } else { pal.card2 });
    let punkt_mitte = egui::pos2(rect.left() + pad.x + 5.0, rect.center().y);
    pt.circle_filled(punkt_mitte, 5.0, farbe);
    if aktiv {
        pt.circle_stroke(punkt_mitte, 5.0, Stroke::new(1.0, pal.on_accent));
    }
    pt.galley(egui::pos2(rect.left() + pad.x + 16.0, rect.center().y - galley.size().y / 2.0), galley, fg);
    antwort
}

/// Kleines Etikett mit farbigem Punkt (Status, Priorität, Art).
pub fn abzeichen(ui: &mut Ui, text: &str, farbe: Color32) {
    let text = t(text);
    let galley = ui.painter().layout_no_wrap(text, FontId::new(12.0, FontFamily::Proportional), farbe);
    let (rect, _) = ui.allocate_exact_size(Vec2::new(galley.size().x + 22.0, 20.0), Sense::hover());
    let pt = ui.painter();
    pt.rect_filled(rect, r_klein(), farbe.gamma_multiply(0.14));
    pt.circle_filled(egui::pos2(rect.left() + 9.0, rect.center().y), 3.0, farbe);
    pt.galley(egui::pos2(rect.left() + 16.0, rect.center().y - galley.size().y / 2.0), galley, farbe);
}

pub fn wer_punkt(ui: &mut Ui, wer: &str) {
    let (rect, _) = ui.allocate_exact_size(Vec2::new(10.0, 14.0), Sense::hover());
    ui.painter().circle_filled(rect.center(), 4.0, ki_farbe(wer));
}

static WECHSEL: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
/// Zeitpunkt des letzten Seitenwechsels (main.rs): ab da wachsen Säulen und Balken neu herauf
pub fn wechsel_merken(zeit: f64) { WECHSEL.store(zeit.to_bits(), Ordering::Relaxed); }
/// Wie weit Säulen und Balken seit dem Seitenwechsel gewachsen sind (0 bis 1, mit `ueber` ein Stück darüber und zurück wie im Web).
/// `verz` in Sekunden staffelt die Säulen nacheinander.
pub fn wachstum(ui: &Ui, verz: f32, ueber: bool) -> f32 {
    let jetzt = ui.input(|i| i.time);
    let a = (((jetzt - f64::from_bits(WECHSEL.load(Ordering::Relaxed))) as f32 - verz) / 0.9).clamp(0.0, 1.0);
    if a < 1.0 { ui.ctx().request_repaint(); }
    if ueber {
        let (c1, c3) = (1.4_f32, 2.4_f32); // easeOutBack
        1.0 + c3 * (a - 1.0).powi(3) + c1 * (a - 1.0).powi(2)
    } else {
        1.0 - (1.0 - a).powi(4)
    }
}

/// Fortschritt als runder Balken, wächst beim Seitenwechsel herein
pub fn led_balken(ui: &mut Ui, anteil: f64, breite: f32, farbe: Color32) {
    let (rect, _) = ui.allocate_exact_size(Vec2::new(breite, 10.0), Sense::hover());
    let bahn = rect.shrink2(Vec2::new(0.0, 1.0));
    let an = (anteil.clamp(0.0, 100.0) / 100.0) as f32 * wachstum(ui, 0.1, false);
    let pt = ui.painter();
    pt.rect_filled(bahn, r_klein(), lampe_aus());
    if an > 0.0 { pt.rect_filled(Rect::from_min_size(bahn.min, Vec2::new((bahn.width() * an).max(bahn.height()), bahn.height())), r_klein(), farbe); }
}

/// Fortschritt als zehn runde Lampen, jede steht für 10 Prozent; die angefangene leuchtet halb
pub fn zehn_lampen(ui: &mut Ui, anteil: f64, d: f32, farbe: Color32) {
    let abstand = d * 0.28;
    let (rect, _) = ui.allocate_exact_size(Vec2::new(d * 10.0 + abstand * 9.0, d), Sense::hover());
    let an = anteil.clamp(0.0, 100.0) as f32 / 10.0 * wachstum(ui, 0.1, false);
    for i in 0..10 {
        let mitte = egui::pos2(rect.left() + d / 2.0 + i as f32 * (d + abstand), rect.center().y);
        ui.painter().circle_filled(mitte, d / 2.0, lampe_aus());
        let teil = (an - i as f32).clamp(0.0, 1.0);
        if teil > 0.0 { ui.painter().circle_filled(mitte, d / 2.0, farbe.gamma_multiply(teil)); }
    }
}

/// Gleisschild der Navigationsleiste: Symbol der Seite, Name daneben. Aktiv = Signalfarbe.
pub fn gleisschild(ui: &mut Ui, seite: usize, name: &str, aktiv: bool, zahl: usize) -> Response {
    let pal = p();
    let fg = if aktiv { pal.on_accent } else { pal.text2 };
    let name_font = FontId::new(13.0, if aktiv { fett() } else { FontFamily::Proportional });
    let name = if name.is_empty() { String::new() } else { t(name) };
    let g_name = ui.painter().layout_no_wrap(name, name_font, fg);
    let breite = 12.0 + 16.0 + if g_name.size().x > 0.0 { 8.0 + g_name.size().x } else { 0.0 } + if zahl > 0 { 26.0 } else { 0.0 } + 12.0;
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(breite, 34.0), Sense::click());
    let pt = ui.painter();
    if antwort.hovered() && !aktiv {
        pt.rect_filled(rect, r_klein(), pal.hover);
    }
    aktiv_fuellen(ui, antwort.id, rect, aktiv);
    let y = rect.center().y;
    symbol(pt, Rect::from_center_size(egui::pos2(rect.left() + 20.0, y), Vec2::splat(16.0)), seite, fg);
    pt.galley(egui::pos2(rect.left() + 36.0, y - g_name.size().y / 2.0), g_name.clone(), fg);
    if zahl > 0 {
        let z = egui::pos2(rect.right() - 16.0, y);
        pt.circle_filled(z, 9.0, if aktiv { pal.on_accent } else { pal.accent });
        pt.text(z, Align2::CENTER_CENTER, zahl.min(99).to_string(), FontId::new(11.0, mono()), if aktiv { pal.accent } else { pal.on_accent });
    }
    antwort
}

/// Das aktive Gleis füllt sich in Signalfarbe von links (wie im Web), ein verlassenes leert sich wieder
fn aktiv_fuellen(ui: &Ui, id: egui::Id, rect: Rect, aktiv: bool) {
    let a = ui.ctx().animate_bool_with_time(id.with("an"), aktiv, 0.45);
    if a <= 0.0 { return; }
    let weich = 1.0 - (1.0 - a).powi(3);
    let pal = p();
    let farbe = if look().id == "fusion" { pal.accent.lerp_to_gamma(rgb(0xff98a2), 0.25) } else { pal.accent };
    ui.painter().rect_filled(Rect::from_min_size(rect.min, Vec2::new(rect.width() * weich, rect.height())), r_klein(), farbe);
}

#[cfg(windows)]
pub fn bewegung_reduziert() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{SPI_GETCLIENTAREAANIMATION, SystemParametersInfoW};
    let mut animation = 1_i32;
    // SPI_GETCLIENTAREAANIMATION schreibt einen Win32-BOOL an den übergebenen Zeiger.
    unsafe {
        SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, (&mut animation as *mut i32).cast(), 0) != 0 && animation == 0
    }
}

#[cfg(not(windows))]
pub fn bewegung_reduziert() -> bool { false }

const SEITENLEISTEN_ZEILE: f32 = 32.0;

/// Aufklappbare Kategorie in der Seitenleiste.
pub fn leisten_gruppe(ui: &mut Ui, text: &str, aktiv: bool, offen: bool, zahl: usize) -> Response {
    let pal = p();
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(ui.available_width(), SEITENLEISTEN_ZEILE), Sense::click());
    let pt = ui.painter();
    if antwort.hovered() {
        pt.rect_filled(rect, r_klein(), pal.hover);
    } else if aktiv || offen {
        pt.rect_filled(rect, r_klein(), pal.card2);
    }
    if antwort.has_focus() {
        pt.rect_stroke(rect, r_klein(), Stroke::new(1.0, pal.accent), StrokeKind::Inside);
    }
    let fg = if aktiv || offen { pal.text } else { pal.text2 };
    let mitte = egui::pos2(rect.left() + 17.0, rect.center().y);
    let winkel = if offen {
        [Vec2::new(-4.0, -2.0), Vec2::new(0.0, 2.0), Vec2::new(4.0, -2.0)]
    } else {
        [Vec2::new(-2.0, -4.0), Vec2::new(2.0, 0.0), Vec2::new(-2.0, 4.0)]
    };
    pt.add(egui::Shape::line(winkel.map(|punkt| mitte + punkt).to_vec(), Stroke::new(1.3, fg)));
    let name = t(text);
    let schrift = if aktiv || offen { fett() } else { FontFamily::Proportional };
    pt.text(egui::pos2(rect.left() + 33.0, mitte.y), Align2::LEFT_CENTER, &name, FontId::new(13.5, schrift), fg);
    if aktiv {
        let abstand = if zahl > 0 { 35.0 } else { 15.0 };
        pt.circle_filled(egui::pos2(rect.right() - abstand, mitte.y), 3.5, pal.accent);
    }
    if zahl > 0 { leisten_zahl(pt, rect, zahl, false); }
    antwort.widget_info(|| {
        let label = if aktiv { format!("{name} · {}", t("Aktuelle Kategorie")) } else { name.clone() };
        egui::WidgetInfo::labeled(egui::Role::Button, ui.is_enabled(), label)
    });
    antwort
}

/// Lucide-Symbol (aus web/icons.js, siehe `icons.rs`) in ein Quadrat zeichnen; `seite` ist die Nummer aus `SEITEN`
pub fn symbol(pt: &egui::Painter, quadrat: Rect, seite: usize, farbe: Color32) {
    let Some((_, zuege)) = crate::icons::ICONS.get(seite.wrapping_sub(1)) else { return };
    let m = quadrat.width() / 24.0;
    let strich = Stroke::new((1.6 * m * 1.25).max(1.1), farbe);
    for zug in zuege.iter() {
        let punkte: Vec<egui::Pos2> = zug.iter().map(|[x, y]| quadrat.min + Vec2::new(x * m, y * m)).collect();
        pt.add(egui::Shape::line(punkte, strich));
    }
}

/// Eintrag der Seitenleiste mit Name und Zähler.
pub fn leisten_eintrag(ui: &mut Ui, seite: usize, name: &str, aktiv: bool, zahl: usize, nach_rechts: bool) -> Response {
    let pal = p();
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(ui.available_width(), SEITENLEISTEN_ZEILE), Sense::click());
    let schub = ui.ctx().animate_bool_with_time(antwort.id.with("schub"), antwort.hovered() && !aktiv, 0.2) * 3.0 * if nach_rechts { -1.0 } else { 1.0 };
    if antwort.hovered() && !aktiv { ui.painter().rect_filled(rect, r_klein(), pal.hover); }
    aktiv_fuellen(ui, antwort.id, rect, aktiv);
    let pt = ui.painter();
    let fg = if aktiv { pal.on_accent } else { pal.text2 };
    let y = rect.center().y;
    symbol(pt, Rect::from_center_size(egui::pos2(rect.left() + 20.0 + schub, y), Vec2::splat(16.0)), seite, fg);
    // Name bis zum Zähler, zu lange mit „…“ gekürzt
    let frei = rect.width() - 36.0 - 10.0 - if zahl > 0 { 24.0 } else { 0.0 } - 4.0;
    let job = egui::text::LayoutJob { wrap: egui::text::TextWrapping::truncate_at_width(frei.max(20.0)), ..egui::text::LayoutJob::simple_singleline(t(name), FontId::new(13.5, if aktiv { fett() } else { FontFamily::Proportional }), fg) };
    let g = ui.fonts_mut(|f| f.layout_job(job));
    let pt = ui.painter();
    pt.galley(egui::pos2(rect.left() + 36.0 + schub, y - g.size().y / 2.0), g, fg);
    if zahl > 0 { leisten_zahl(pt, rect, zahl, aktiv); }
    antwort
}

/// Scrollleiste der Seitenleiste: schmale Pille im Außenrand, nur wenn nicht alles passt.
/// Beim Ziehen kommt die neue Scrollposition für das nächste Bild zurück.
pub fn rollpille<R>(ui: &mut Ui, bereich: egui::scroll_area::ScrollAreaOutput<R>, rechts: bool) -> Option<f32> {
    let sicht = bereich.inner_rect;
    let (inhalt, hoehe) = (bereich.content_size.y, sicht.height());
    if inhalt <= hoehe + 1.0 { return None; }
    let stand = bereich.state.clamped_offset().y;
    let bahn = hoehe - 8.0;
    let pille = (bahn * hoehe / inhalt).max(36.0);
    let weg = (inhalt - hoehe) / (bahn - pille).max(1.0); // Inhalt je Punkt Pille
    let x = if rechts { sicht.right() + 4.0 } else { sicht.left() - 4.0 };
    let rect = Rect::from_center_size(egui::pos2(x, sicht.top() + 4.0 + stand / weg + pille / 2.0), Vec2::new(4.0, pille));
    let antwort = ui.interact(rect.expand2(Vec2::new(3.0, 0.0)), bereich.id.with("pille"), Sense::drag());
    let pal = p();
    let farbe = if antwort.dragged() { pal.accent } else { pal.text.gamma_multiply(if antwort.hovered() { 0.45 } else { 0.22 }) };
    // Die Pille liegt im Innenrand der Leiste, also außerhalb des Zeichenbereichs des Inhalts
    ui.painter().with_clip_rect(rect.expand(2.0)).rect_filled(rect, 2.0, farbe);
    antwort.dragged().then(|| (stand + antwort.drag_delta().y * weg).clamp(0.0, inhalt - hoehe))
}

fn leisten_zahl(pt: &egui::Painter, rect: Rect, zahl: usize, aktiv: bool) {
    let pal = p();
    let z = egui::pos2(rect.right() - 19.0, rect.center().y);
    pt.circle_filled(z, 9.0, if aktiv { pal.on_accent } else { pal.accent });
    pt.text(z, Align2::CENTER_CENTER, zahl.min(99).to_string(), FontId::new(11.0, mono()), if aktiv { pal.accent } else { pal.on_accent });
}

/// Welcher Fensterknopf in der Titelleiste (Minimieren, Maximieren oder Wiederherstellen, Schließen)
#[derive(Clone, Copy, PartialEq)]
pub enum Fensterknopf {
    Minimieren,
    Maximieren { maximiert: bool },
    Schliessen,
}

/// Fensterknopf der eigenen Titelleiste: 46 × 40 Pixel wie bei Windows, das Zeichen selbst gezeichnet (keine Schrift nötig).
/// Beim Schließen wird der Hintergrund rot, sonst nur heller.
pub fn fensterknopf(ui: &mut Ui, art: Fensterknopf, hoehe: f32) -> Response {
    let pal = p();
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(46.0, hoehe), Sense::click());
    let rot = art == Fensterknopf::Schliessen;
    let farbe = if antwort.hovered() && rot { Color32::WHITE } else if antwort.hovered() { pal.text } else { pal.text2 };
    let pt = ui.painter();
    if antwort.hovered() {
        pt.rect_filled(rect, 0.0, if rot { Color32::from_rgb(196, 43, 28) } else { pal.hover });
    }
    let m = rect.center();
    let strich = Stroke::new(1.2, farbe);
    match art {
        Fensterknopf::Minimieren => { pt.line_segment([m + Vec2::new(-5.0, 0.5), m + Vec2::new(5.0, 0.5)], strich); }
        Fensterknopf::Maximieren { maximiert: false } => { pt.rect_stroke(Rect::from_center_size(m, Vec2::splat(10.0)), 0.0, strich, StrokeKind::Inside); }
        Fensterknopf::Maximieren { maximiert: true } => {
            // zwei Kästchen hintereinander: das hintere nur als Winkel oben rechts
            pt.rect_stroke(Rect::from_min_size(m + Vec2::new(-5.0, -2.0), Vec2::splat(8.0)), 0.0, strich, StrokeKind::Inside);
            pt.line_segment([m + Vec2::new(-2.0, -5.0), m + Vec2::new(5.0, -5.0)], strich);
            pt.line_segment([m + Vec2::new(5.0, -5.0), m + Vec2::new(5.0, 2.0)], strich);
        }
        Fensterknopf::Schliessen => {
            pt.line_segment([m + Vec2::new(-5.0, -5.0), m + Vec2::new(5.0, 5.0)], strich);
            pt.line_segment([m + Vec2::new(-5.0, 5.0), m + Vec2::new(5.0, -5.0)], strich);
        }
    }
    antwort
}

/// Zahnrad der Einstellungen (ganz rechts in der Gleisleiste): selbst gezeichnet, ohne Nummer und Namen; orange, wenn die Seite offen ist.
pub fn zahnrad(ui: &mut Ui, aktiv: bool) -> Response {
    let pal = p();
    let farbe = if aktiv { pal.on_accent } else { pal.text2 };
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(40.0, 34.0), Sense::click());
    if antwort.hovered() && !aktiv { ui.painter().rect_filled(rect, r_klein(), pal.hover); }
    aktiv_fuellen(ui, antwort.id, rect, aktiv);
    let pt = ui.painter();
    let mitte = rect.center();
    pt.circle_stroke(mitte, 5.5, Stroke::new(1.8, farbe));
    pt.circle_filled(mitte, 1.8, farbe);
    for i in 0..8 {
        let (s, c) = (i as f32 * std::f32::consts::TAU / 8.0).sin_cos();
        let richtung = Vec2::new(c, s);
        pt.line_segment([mitte + richtung * 6.5, mitte + richtung * 9.5], Stroke::new(2.6, farbe));
    }
    antwort
}

/// Zelle der Zugzielzeile unten: LED-Punkt oder Symbol + Text.
pub fn fuss_zelle(ui: &mut Ui, led: Option<Color32>, text: &str, klickbar: bool) -> Response {
    let pal = p();
    let farbe = if klickbar { pal.warn } else { pal.text2 };
    let g = ui.painter().layout_no_wrap(t(text), FontId::new(12.0, FontFamily::Proportional), farbe);
    let extra = if led.is_some() { 16.0 } else { 0.0 };
    let (rect, antwort) = ui.allocate_exact_size(Vec2::new(g.size().x + extra + 20.0, 26.0), if klickbar { Sense::click() } else { Sense::hover() });
    let pt = ui.painter();
    if klickbar && antwort.hovered() {
        pt.rect_filled(rect, 0.0, pal.hover);
    }
    let mut x = rect.left() + 10.0;
    if let Some(l) = led {
        pt.circle_filled(egui::pos2(x + 3.0, rect.center().y), 3.5, l);
        x += 14.0;
    }
    pt.galley(egui::pos2(x, rect.center().y - g.size().y / 2.0), g, farbe);
    antwort
}

#[cfg(test)]
mod farben_tests {
    use super::*;
    #[test]
    fn eigene_farben_nur_wenn_gueltig() {
        assert_eq!(hex_farbe("#ff8000"), Some([255, 128, 0]));
        assert_eq!(hex_farbe("ff8000"), None);
        assert_eq!(hex_farbe("#ff80zz"), None);
        let pal = eigene(palette_fuer("dunkel", "orange"), Some([0, 255, 0]), None);
        assert_eq!((pal.text, pal.bg), (Color32::from_rgb(0, 255, 0), DUNKEL.bg));
    }
}

#[cfg(test)]
mod schrift_tests {
    use super::*;

    /// Alle Sonderzeichen der Oberfläche müssen in jeder Schriftfamilie ankommen, sonst stehen dort leere Kästchen
    #[test]
    fn sonderzeichen_sind_in_jeder_schrift_da() {
        let ctx = egui::Context::default();
        let faelle = SCHRIFTEN.iter().map(|(w, _)| (*w, "tafel")).chain(looks().into_iter().map(|l| ("tafel", l.id)));
        for (wahl, look_id) in faelle {
            schriften_einrichten(&ctx, wahl, look_id);
            ctx.run_ui(Default::default(), |_| {}).textures_delta.clear();
            let titel = DESIGN_SCHRIFTEN.iter().map(|s| titel_familie(Titelschrift { id: s.0, kursiv: false }))
                .chain([titel_familie(Titelschrift { id: "georgia", kursiv: true })]).collect::<Vec<_>>();
            for familie in [FontFamily::Proportional, FontFamily::Monospace, fett(), anzeige(), punkt(), mono_fett()].into_iter().chain(titel) {
                let id = egui::FontId::new(13.0, familie.clone());
                let fehlen: String = "★←↑→↓▸●✓•…–„“€".chars().filter(|c| !ctx.fonts_mut(|f| f.has_glyph(&id, *c))).collect();
                assert!(fehlen.is_empty(), "{wahl}/{look_id}/{familie:?} fehlen: {fehlen}");
            }
        }
    }
}
