// Converter: Bilder wandelt die App selbst um, PDF, Audio, Video und Office der eigene Server (server/converter.js).
// Kein fremder Dienst. Alles Fertige landet in den Downloads. Wie web/seiten/converter.js und web/converter-pdf.js.
use crate::app::{sperre, Kontext};
use crate::sprache::t;
use crate::theme;
use base64::Engine;
use eframe::egui::Ui;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

#[derive(Clone, Copy, PartialEq, Debug)]
enum Art { Pdf, Video, Ton, Office, Bild }

fn art_von(datei: &Path) -> Art {
    let e = datei.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    match e.as_str() {
        "pdf" => Art::Pdf,
        "mp4" | "mov" | "mkv" | "webm" | "avi" | "m4v" | "mpg" | "mpeg" | "ts" | "wmv" | "3gp" => Art::Video,
        "mp3" | "wav" | "m4a" | "aac" | "ogg" | "opus" | "flac" | "wma" | "aif" | "aiff" | "amr" => Art::Ton,
        "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "odt" | "ods" | "odp" | "rtf" | "txt" | "csv" => Art::Office,
        _ => Art::Bild,
    }
}

fn ziele(art: Art) -> &'static [(&'static str, &'static str)] {
    match art {
        Art::Pdf => &[("png", "PNG (jede Seite ein Bild)"), ("txt", "Text")],
        Art::Video => &[("mp4", "MP4"), ("mp3", "MP3 (nur Ton)"), ("webm", "WebM"), ("gif", "GIF (höchstens 30 Sekunden)"), ("wav", "WAV (nur Ton)")],
        Art::Ton => &[("mp3", "MP3"), ("wav", "WAV"), ("m4a", "M4A"), ("ogg", "OGG"), ("opus", "Opus"), ("flac", "FLAC")],
        Art::Office => &[("pdf", "PDF")],
        Art::Bild => &[("pdf", "PDF (alle Bilder in einer Datei)"), ("png", "PNG"), ("jpg", "JPG"), ("webp", "WebP")],
    }
}

#[derive(Default)]
pub struct Zustand {
    dateien: Vec<PathBuf>,
    ziel: String,
    laeuft: Arc<AtomicBool>,
    meldung: Arc<Mutex<Option<(bool, String)>>>,
    gewaehlt: Arc<Mutex<Option<Vec<PathBuf>>>>,
}

/// Freier Name in den Downloads: nichts Vorhandenes überschreiben.
fn frei(stamm: &str, endung: &str) -> PathBuf {
    let ordner = super::dateien::downloads();
    let mut p = ordner.join(format!("{stamm}.{endung}"));
    let mut n = 2;
    while p.exists() {
        p = ordner.join(format!("{stamm} ({n}).{endung}"));
        n += 1;
    }
    p
}

fn schreiben(ziel: &Path, daten: &[u8]) -> Result<(), String> {
    std::fs::write(ziel, daten).map_err(|e| format!("Datei nicht anlegbar: {e}"))
}

fn bild(datei: &Path) -> Result<image::DynamicImage, String> {
    image::open(datei).map_err(|_| format!("Dieses Bildformat kann die App nicht lesen: {}", datei.display()))
}

/// Auf Weiß gelegt, weil JPG keine Durchsicht kennt.
fn jpeg(b: &image::DynamicImage) -> Result<Vec<u8>, String> {
    let rgba = b.to_rgba8();
    let rgb = image::RgbImage::from_fn(rgba.width(), rgba.height(), |x, y| {
        let [r, g, bl, a] = rgba.get_pixel(x, y).0;
        let auf_weiss = |f: u8| ((f as u32 * a as u32 + 255 * (255 - a as u32)) / 255) as u8;
        image::Rgb([auf_weiss(r), auf_weiss(g), auf_weiss(bl)])
    });
    let mut aus = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut aus, 92).encode_image(&rgb).map_err(|e| format!("Umwandeln fehlgeschlagen: {e}"))?;
    Ok(aus)
}

/// Aus JPEG-Bildern eine PDF bauen (je Bild eine A4-Seite, hoch oder quer passend). JPEG kommt unverändert hinein.
fn bilder_zu_pdf(bilder: &[(Vec<u8>, u32, u32)]) -> Vec<u8> {
    let mut aus: Vec<u8> = b"%PDF-1.4\n".to_vec();
    let mut stellen: Vec<usize> = Vec::new();
    let mut objekt = |aus: &mut Vec<u8>, kopf: String, strom: Option<&[u8]>| {
        stellen.push(aus.len());
        aus.extend(format!("{} 0 obj\n{kopf}", stellen.len()).into_bytes());
        if let Some(s) = strom {
            aus.extend_from_slice(b"\nstream\n");
            aus.extend_from_slice(s);
            aus.extend_from_slice(b"\nendstream");
        }
        aus.extend_from_slice(b"\nendobj\n");
    };
    let kinder: Vec<String> = (0..bilder.len()).map(|i| format!("{} 0 R", 3 + i * 3)).collect();
    objekt(&mut aus, "<< /Type /Catalog /Pages 2 0 R >>".into(), None);
    objekt(&mut aus, format!("<< /Type /Pages /Count {} /Kids [{}] >>", bilder.len(), kinder.join(" ")), None);
    for (i, (daten, b, h)) in bilder.iter().enumerate() {
        let seite = 3 + i * 3;
        let (sb, sh) = if b > h { (842.0, 595.0) } else { (595.0, 842.0) };
        let (b_f, h_f) = (*b as f64, *h as f64);
        let f = f64::min(sb / b_f, sh / h_f);
        let inhalt = format!("q {:.2} 0 0 {:.2} {:.2} {:.2} cm /B Do Q", b_f * f, h_f * f, (sb - b_f * f) / 2.0, (sh - h_f * f) / 2.0);
        objekt(&mut aus, format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {sb} {sh}] /Resources << /XObject << /B {} 0 R >> >> /Contents {} 0 R >>", seite + 2, seite + 1), None);
        objekt(&mut aus, format!("<< /Length {} >>", inhalt.len()), Some(inhalt.as_bytes()));
        objekt(&mut aus, format!("<< /Type /XObject /Subtype /Image /Width {b} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>", daten.len()), Some(daten));
    }
    let (xref, n) = (aus.len(), stellen.len() + 1);
    aus.extend(format!("xref\n0 {n}\n0000000000 65535 f \n").into_bytes());
    for s in &stellen {
        aus.extend(format!("{s:010} 00000 n \n").into_bytes());
    }
    aus.extend(format!("trailer\n<< /Size {n} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n").into_bytes());
    aus
}

fn umwandeln(api: &crate::api::Api, dateien: &[PathBuf], art: Art, ziel: &str) -> Result<(), String> {
    let stamm = |p: &Path| p.file_stem().and_then(|s| s.to_str()).unwrap_or("datei").to_string();
    if art == Art::Bild && ziel == "pdf" {
        let mut bilder = Vec::new();
        for d in dateien {
            let b = bild(d)?;
            bilder.push((jpeg(&b)?, b.width(), b.height()));
        }
        return schreiben(&frei(&stamm(&dateien[0]), "pdf"), &bilder_zu_pdf(&bilder));
    }
    for d in dateien {
        match art {
            Art::Bild => {
                let b = bild(d)?;
                let aus = frei(&stamm(d), ziel);
                if ziel == "jpg" {
                    schreiben(&aus, &jpeg(&b)?)?;
                } else {
                    image::DynamicImage::ImageRgba8(b.to_rgba8()).save(&aus).map_err(|e| format!("Umwandeln fehlgeschlagen: {e}"))?;
                }
            }
            Art::Pdf => {
                let r = api.umwandeln_json(&format!("/api/converter/pdf?als={ziel}"), d).map_err(|e| e.to_string())?;
                if ziel == "txt" {
                    schreiben(&frei(&stamm(d), "txt"), r.get("text").and_then(|v| v.as_str()).unwrap_or("").as_bytes())?;
                }
                for (i, s) in r.get("seiten").and_then(|v| v.as_array()).into_iter().flatten().enumerate() {
                    let png = base64::engine::general_purpose::STANDARD.decode(s.as_str().unwrap_or("")).map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
                    schreiben(&frei(&format!("{}-{}", stamm(d), i + 1), "png"), &png)?;
                }
            }
            _ => {
                let name = d.file_name().and_then(|n| n.to_str()).unwrap_or("datei");
                let pfad = format!("/api/converter/datei?als={ziel}&name={}", super::dateien::kodieren(name));
                api.umwandeln_datei(&pfad, d, &frei(&stamm(d), ziel)).map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(())
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    let abgelegt: Vec<PathBuf> = ui.ctx().input(|i| i.raw.dropped_files.iter().map(|f| f.path().to_path_buf()).filter(|p| p.is_file()).collect());
    let neu = if abgelegt.is_empty() { sperre(&z.gewaehlt).take().unwrap_or_default() } else { abgelegt };
    if !neu.is_empty() {
        z.dateien = neu;
        *sperre(&z.meldung) = None;
    }
    let laeuft = z.laeuft.load(Ordering::Relaxed);
    theme::karte(ui, "Umwandeln", |_| {}, |ui| {
        ui.label(theme::klein(t("Dateien hierher ziehen oder auswählen. Bilder bleiben auf diesem Gerät. Alles andere geht zum Umwandeln an deinen Server und wird dort nicht gespeichert.")));
        ui.add_space(8.0);
        if theme::knopf(ui, "Dateien wählen").clicked() && !laeuft {
            let (ziel, ctx) = (z.gewaehlt.clone(), k.ctx.clone());
            std::thread::spawn(move || {
                *sperre(&ziel) = rfd::FileDialog::new().pick_files();
                ctx.request_repaint();
            });
        }
        if z.dateien.is_empty() { return; }
        ui.add_space(8.0);
        for d in &z.dateien {
            ui.label(d.file_name().and_then(|n| n.to_str()).unwrap_or(""));
        }
        let art = art_von(&z.dateien[0]);
        if z.dateien.iter().any(|d| art_von(d) != art) {
            ui.label(theme::klein(t("Bitte nur Dateien einer Sorte auf einmal wählen.")));
            return;
        }
        let liste = ziele(art);
        if !liste.iter().any(|(w, _)| *w == z.ziel) { z.ziel = liste[0].0.to_string(); }
        ui.add_space(8.0);
        ui.horizontal_wrapped(|ui| {
            for (wert, name) in liste {
                if theme::wahl(ui, z.ziel == *wert, name).clicked() { z.ziel = wert.to_string(); }
            }
        });
        ui.add_space(8.0);
        if laeuft {
            ui.label(t("Wandelt um …"));
        } else if theme::knopf(ui, "Umwandeln").clicked() {
            z.laeuft.store(true, Ordering::Relaxed);
            *sperre(&z.meldung) = None;
            let (api, ctx, dateien, wahl) = (k.api.clone(), k.ctx.clone(), z.dateien.clone(), z.ziel.clone());
            let (laeuft, meldung) = (z.laeuft.clone(), z.meldung.clone());
            std::thread::spawn(move || {
                let r = umwandeln(&api, &dateien, art, &wahl);
                *sperre(&meldung) = Some(match r { Ok(()) => (true, "Fertig, liegt in den Downloads".into()), Err(e) => (false, e) });
                laeuft.store(false, Ordering::Relaxed);
                ctx.request_repaint();
            });
        }
    });
    if let Some((gut, text)) = sperre(&z.meldung).as_ref() {
        if *gut { ui.label(t(text)); } else { theme::fehlerbox(ui, text); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn art_nach_endung() {
        for (name, art) in [("a.PDF", Art::Pdf), ("a.mov", Art::Video), ("a.mp3", Art::Ton), ("a.docx", Art::Office), ("a.png", Art::Bild)] {
            assert_eq!(art_von(Path::new(name)), art);
        }
    }

    #[test]
    fn pdf_aus_bildern_hat_seiten_und_richtige_stellen() {
        let j = jpeg(&image::DynamicImage::new_rgb8(4, 2)).unwrap();
        let pdf = bilder_zu_pdf(&[(j.clone(), 4, 2), (j, 4, 2)]);
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.contains("/Count 2") && text.contains("/MediaBox [0 0 842 595]"));
        let marke = b"startxref\n";
        let i = pdf.windows(marke.len()).rposition(|w| w == marke).unwrap() + marke.len();
        let xref: usize = std::str::from_utf8(&pdf[i..]).unwrap().split('\n').next().unwrap().parse().unwrap();
        assert!(pdf[xref..].starts_with(b"xref"));
    }
}
