// Nur in Debug-Builds (cargo run / cargo build ohne --release), nie in der ausgelieferten App.
// Damit lässt sich die Oberfläche prüfen, ohne Anmeldedaten einzutippen: KZ_APP_SERVER und KZ_APP_TOKEN ersetzen die
// gespeicherte Anmeldung, und KZ_APP_FOTO=<Vorsilbe> KZ_APP_SEITEN=1,2,p:<projekt-id> lässt die App die Seiten nacheinander
// öffnen, je ein Bild als <Vorsilbe>-<n>.png speichern und sich beenden. Mit KZ_APP_FILM=<Sekunden> zeigt sie jede Seite so lange
// und speichert jedes Bild als <Vorsilbe>-<Millisekunden>.png (für Videos aus echten Aufnahmen).
use crate::app::Ziel;
use eframe::egui::{self, ViewportCommand};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

/// KZ_APP_ORT=x,y[,breite,höhe]: Testfenster dort öffnen (z. B. zweiter Monitor), ohne den Fokus zu nehmen
pub fn fenster(v: egui::ViewportBuilder) -> egui::ViewportBuilder {
    let ort: Vec<f32> = std::env::var("KZ_APP_ORT").unwrap_or_default().split(',').filter_map(|s| s.trim().parse().ok()).collect();
    match ort[..] {
        [x, y] => v.with_position([x, y]).with_active(false),
        [x, y, b, h] => v.with_position([x, y]).with_inner_size([b, h]).with_active(false),
        _ => v,
    }
}

pub struct Foto {
    vorsilbe: String,
    seiten: Vec<String>,
    index: usize,
    bild: u32,
    gespeichert: Arc<AtomicBool>,
    angefordert: bool,
    film: Option<(f64, std::time::Instant)>,
}

pub fn aus_env() -> Option<Foto> {
    let vorsilbe = std::env::var("KZ_APP_FOTO").ok()?;
    let seiten = std::env::var("KZ_APP_SEITEN").unwrap_or_else(|_| "1".into()).split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
    Some(Foto { vorsilbe, seiten, index: 0, bild: 0, gespeichert: Arc::new(AtomicBool::new(false)), angefordert: false,
        film: std::env::var("KZ_APP_FILM").ok().and_then(|s| s.parse().ok()).map(|s| (s, std::time::Instant::now())) })
}

impl Foto {
    /// Jedes Bild einmal aufrufen. Setzt bei Bedarf die Seite und löst das Foto aus; `geladen` = die Daten sind da.
    pub fn schritt(&mut self, ctx: &egui::Context, ziel: &mut Option<Ziel>, geladen: bool) {
        ctx.request_repaint();
        if !geladen { return; }
        if let Some((dauer, start)) = &mut self.film {
            if self.bild == 0 { *start = std::time::Instant::now(); }
            let t = start.elapsed().as_secs_f64();
            let nr = ((t / *dauer) as usize).min(self.seiten.len());
            if nr >= self.seiten.len() || (self.bild > 0 && nr != self.index) || self.bild == 0 {
                if nr >= self.seiten.len() { std::thread::sleep(std::time::Duration::from_secs(3)); std::process::exit(0); }
                self.index = nr;
                let s = &self.seiten[nr];
                *ziel = Some(match s.strip_prefix("p:") { Some(id) => Ziel::Projekt(id.to_string()), None => Ziel::Seite(s.parse().unwrap_or(1)) });
            }
            self.bild += 1;
            let pfad = format!("{}-{:07}.png", self.vorsilbe, (t * 1000.0) as u64);
            ctx.send_viewport_cmd(ViewportCommand::Screenshot(egui::ScreenshotCallback::new(move |img| {
                std::thread::spawn(move || { let [b, h] = img.size; let _ = image::save_buffer(&pfad, img.as_raw(), b as u32, h as u32, image::ColorType::Rgba8); });
            })));
            return;
        }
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
