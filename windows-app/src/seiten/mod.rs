// Die Seiten der App. Jede Seite hat eine Funktion `zeige(ui, k, zustand)`; was sie sich merken muss (Eingaben, Filter),
// steht in ihrem `Zustand`. Die Daten bekommt sie über den Kontext (nur lesen), Änderungen laufen über `k.aktion(…)`.
pub mod anmeldedaten;
pub mod bewerbungen;
pub mod chats;
pub mod dateien;
pub mod converter;
pub mod eingang;
pub mod einstellungen;
pub mod fristen;
pub mod laeufe;
pub mod projekte;
pub mod rdp;
pub mod server;
pub mod statistik;
pub mod terminal;
pub mod tokens;
pub mod uebersicht;
pub mod waechter;
pub mod besucher;
pub mod zwischenablage;

use crate::app::Kontext;
use crate::sprache::t;
use crate::theme;
use eframe::egui::{self, Ui};

#[derive(Default)]
pub struct Zustand {
    pub uebersicht_eingabe: eingang::Eingabe,
    pub eingang: eingang::Zustand,
    pub projekte: projekte::Zustand,
    pub zwischenablage: zwischenablage::Zustand,
    pub einstellungen: einstellungen::Zustand,
    pub anmeldedaten: anmeldedaten::Zustand,
    pub laeufe: laeufe::Zustand,
    pub bewerbungen: bewerbungen::Zustand,
    pub fristen: fristen::Zustand,
    pub tokens: tokens::Zustand,
    pub statistik: statistik::Zustand,
    pub dateien: dateien::Zustand,
    pub terminal: terminal::Zustand,
    pub rdp: rdp::Zustand,
    pub chats: chats::Zustand,
    pub waechter: waechter::Zustand,
    pub besucher: besucher::Zustand,
    pub server: server::Zustand,
    pub converter: converter::Zustand,
}

/// Seite 1 bis 16; `projekt` ist gesetzt, wenn ein Projekt geöffnet ist.
pub fn zeige(nr: usize, projekt: Option<&str>, ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    match (nr, projekt) {
        (1, _) => uebersicht::zeige(ui, k, &mut z.uebersicht_eingabe),
        (2, Some(id)) => projekte::detail(ui, k, &mut z.projekte, id),
        (2, None) => projekte::liste(ui, k, &mut z.projekte),
        (3, _) => eingang::zeige(ui, k, &mut z.eingang),
        (4, _) => laeufe::zeige(ui, k, &mut z.laeufe),
        (5, _) => tokens::zeige(ui, k, &mut z.tokens),
        (6, _) => statistik::zeige(ui, k, &mut z.statistik),
        (7, _) => bewerbungen::zeige(ui, k, &mut z.bewerbungen),
        (8, _) => fristen::zeige(ui, k, &mut z.fristen),
        (9, _) => dateien::zeige(ui, k, &mut z.dateien),
        (10, _) => zwischenablage::zeige(ui, k, &mut z.zwischenablage),
        (11, _) => anmeldedaten::zeige(ui, k, &mut z.anmeldedaten),
        (12, _) => rdp::zeige(ui, k, &mut z.rdp),
        (13, _) => terminal::zeige(ui, k, &mut z.terminal),
        (14, _) => chats::zeige(ui, k, &mut z.chats),
        (15, _) => waechter::zeige(ui, k, &mut z.waechter),
        (16, _) => besucher::zeige(ui, k, &mut z.besucher),
        (17, _) => server::zeige(ui, k, &mut z.server),
        (18, _) => converter::zeige(ui, k, &mut z.converter),
        (19, _) => einstellungen::zeige(ui, k, &mut z.einstellungen),
        (n, _) => noch_nicht(ui, n),
    }
}

/// Seiten, die es in der App noch nicht gibt: ehrlich sagen und die Web-Version anbieten.
fn noch_nicht(ui: &mut Ui, nr: usize) {
    let (name, _, pfad) = crate::SEITEN[nr - 1];
    theme::karte(ui, name, |_| {}, |ui| {
        ui.label(t("Diese Seite gibt es in der Windows-App noch nicht."));
        ui.label(theme::klein(t("Sie kommt mit einem der nächsten Updates. Bis dahin geht sie in der Web-Version.")));
        ui.add_space(8.0);
        if theme::knopf(ui, "In der Web-Version öffnen").clicked() {
            im_browser(&format!("{}/#{}", crate::speicher::server_lesen().trim_end_matches('/'), pfad));
        }
    });
}

fn oeffnen(url: &str) {
    let (programm, erste): (&str, &[&str]) = if cfg!(windows) { ("rundll32", &["url.dll,FileProtocolHandler"]) } else if cfg!(target_os = "macos") { ("open", &[]) } else { ("xdg-open", &[]) };
    let _ = std::process::Command::new(programm).args(erste).arg(url).spawn();
}

/// Wohin die gesammelten Fehler-Logs kommen: freier Name in den Downloads
pub fn logs_ziel() -> std::path::PathBuf {
    eingang::freier_pfad(dateien::downloads(), &format!("signalbox-logs-{}.txt", chrono::Local::now().format("%Y-%m-%d")))
}
/// Selbst geschriebene Textdatei im Standardprogramm öffnen (nie etwas, das von außen kommt)
pub fn datei_zeigen(datei: &std::path::Path) { oeffnen(&datei.display().to_string()); }

/// Adresse im Standard-Browser öffnen (nur Adressen, die die App selbst baut)
pub fn im_browser(url: &str) {
    if url.starts_with("https://") || url.starts_with("http://") {
        oeffnen(url);
    }
}

/// mailto:-Adresse im Standard-Mailprogramm öffnen (nur Adressen, die die App selbst baut)
pub fn mail_oeffnen(url: &str) {
    if url.starts_with("mailto:") {
        oeffnen(url);
    }
}

/// Auswahlliste für Textwerte (Anzeige übersetzt). `optionen` = (Wert, Anzeige). Gibt true zurück, wenn sich der Wert geändert hat.
pub fn auswahl(ui: &mut Ui, id: &str, wert: &mut String, optionen: &[(&str, &str)]) -> bool {
    let vorher = wert.clone();
    let text = optionen.iter().find(|(v, _)| *v == wert.as_str()).map(|(_, a)| t(a)).unwrap_or_else(|| "–".into());
    egui::ComboBox::from_id_salt(id).selected_text(text).show_ui(ui, |ui| {
        for (v, a) in optionen {
            ui.selectable_value(wert, v.to_string(), t(a));
        }
    });
    *wert != vorher
}

/// Auswahlliste ohne Übersetzung (für Nutzernamen wie Projekte, Ordner, Reiter, Tags).
pub fn auswahl_roh(ui: &mut Ui, id: &str, wert: &mut String, optionen: &[(&str, &str)]) -> bool {
    let vorher = wert.clone();
    let text = optionen.iter().find(|(v, _)| *v == wert.as_str()).map(|(_, a)| *a).unwrap_or("–");
    egui::ComboBox::from_id_salt(id).selected_text(text).show_ui(ui, |ui| {
        for (v, a) in optionen {
            ui.selectable_value(wert, v.to_string(), *a);
        }
    });
    *wert != vorher
}

pub const STATUS: [(&str, &str); 5] = [("idee", "Idee"), ("läuft", "Läuft"), ("pausiert", "Pausiert"), ("wartet", "Wartet"), ("fertig", "Fertig")];
pub const PRIO: [(&str, &str); 3] = [("hoch", "Hoch"), ("mittel", "Mittel"), ("niedrig", "Niedrig")];

/// Löschen o. ä. in zwei Schritten (egui hat kein confirm()): erst „text“, dann „sicher“ oder „Nein“. true = bestätigt.
pub fn zweistufig(ui: &mut Ui, offen: &mut Option<String>, id: &str, text: &str, sicher: &str) -> bool {
    if offen.as_deref() == Some(id) {
        let mut bestaetigt = false;
        if ui.add(egui::Button::new(egui::RichText::new(t(sicher)).size(12.0).color(theme::p().danger)).stroke(egui::Stroke::new(1.0, theme::p().danger))).clicked() {
            bestaetigt = true;
            *offen = None;
        }
        if theme::knopf_klein(ui, "Nein").clicked() { *offen = None; }
        bestaetigt
    } else {
        if theme::knopf_klein(ui, text).clicked() { *offen = Some(id.to_string()); }
        false
    }
}

/// Text aus einem JSON-Wert (leer, wenn es das Feld nicht gibt)
pub fn txt(v: &serde_json::Value, feld: &str) -> String {
    match v.get(feld) {
        Some(serde_json::Value::String(s)) => s.clone(),
        Some(serde_json::Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

pub fn beschriftet(ui: &mut Ui, text: &str, feld: impl FnOnce(&mut Ui)) {
    ui.label(theme::klein(text));
    feld(ui);
}
