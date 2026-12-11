// Nur in Debug-Builds (cargo run / cargo build ohne --release), nie in der ausgelieferten App.
// Damit lässt sich die Oberfläche prüfen, ohne Anmeldedaten einzutippen: KZ_APP_SERVER und KZ_APP_TOKEN ersetzen die
// gespeicherte Anmeldung, und KZ_APP_FOTO=<Vorsilbe> KZ_APP_SEITEN=1,2,p:<projekt-id> lässt die App die Seiten nacheinander
// öffnen, je ein Bild als <Vorsilbe>-<n>.png speichern und sich beenden.
use crate::app::Ziel;
use eframe::egui::{self, ViewportCommand};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

pub struct Foto {
    vorsilbe: String,
    seiten: Vec<String>,
    index: usize,
    bild: u32,
    gespeichert: Arc<AtomicBool>,
    angefordert: bool,
}

pub fn aus_env() -> Option<Foto> {
    let vorsilbe = std::env::var("KZ_APP_FOTO").ok()?;
    let seiten = std::env::var("KZ_APP_SEITEN").unwrap_or_else(|_| "1".into()).split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
    Some(Foto { vorsilbe, seiten, index: 0, bild: 0, gespeichert: Arc::new(AtomicBool::new(false)), angefordert: false })
}

impl Foto {
    /// Jedes Bild einmal aufrufen. Setzt bei Bedarf die Seite und löst das Foto aus; `geladen` = die Daten sind da.
    pub fn schritt(&mut self, ctx: &egui::Context, ziel: &mut Option<Ziel>, geladen: bool) {
        ctx.request_repaint();
        if !geladen { return; }
        if self.bild == 0 {
            let s = &self.seiten[self.index];
            *ziel = Some(match s.strip_prefix("p:") { Some(id) => Ziel::Projekt(id.to_string()), None => Ziel::Seite(s.parse().unwrap_or(1)) });
        }
        self.bild += 1;
        if self.bild == 180 && !self.angefordert {
            self.angefordert = true;
            protokoll(&format!("Foto {} angefordert", self.index + 1));
            let (pfad, fertig) = (format!("{}-{}.png", self.vorsilbe, self.index + 1), self.gespeichert.clone());
            ctx.send_viewport_cmd(ViewportCommand::Screenshot(egui::ScreenshotCallback::new(move |img| {
                let [b, h] = img.size;
                if let Err(e) = image::save_buffer(&pfad, img.as_raw(), b as u32, h as u32, image::ColorType::Rgba8) { eprintln!("Foto {pfad}: {e}"); }
                protokoll("Foto gespeichert");
                fertig.store(true, Ordering::Relaxed);
            })));
        }
        if self.gespeichert.swap(false, Ordering::Relaxed) {
            self.index += 1;
            self.bild = 0;
            self.angefordert = false;
            if self.index >= self.seiten.len() { protokoll("beendet (Fotos fertig)"); std::process::exit(0); }
        }
    }
}

/// Eine Zeile in %TEMP%\kz-app-dev.log (Zeit, Prozess, Version): zeigt, wer wann gestartet ist und was passiert
pub fn protokoll(text: &str) {
    use std::io::Write;
    let pfad = std::env::temp_dir().join("kz-app-dev.log");
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(pfad) {
        let _ = writeln!(f, "{} pid={} v{} {}", chrono::Local::now().format("%H:%M:%S%.3f"), std::process::id(), crate::update::VERSION, text);
    }
}
