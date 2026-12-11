// Das Guacamole-Protokoll, so weit der Remote-Desktop (RDP über guacd) es braucht: Anweisungen lesen und schreiben,
// ein Bildschirm aus Ebenen (Layer 0 ist der Desktop, andere sind Zwischenspeicher) mit img/copy/rect+cfill, Cursor, Ströme.
// Der Server (server/rdp.js) erledigt den Verbindungsaufbau mit guacd selbst; hier beginnt es nach dem Tunnel-Signal.
// Eine Anweisung ist `<länge>.<wert>,<länge>.<wert>;` – die Länge zählt Zeichen (nicht Bytes).
use base64::{engine::general_purpose::STANDARD, Engine};
use std::collections::HashMap;

pub fn anweisung(teile: &[&str]) -> String {
    let mut s = teile.iter().map(|t| format!("{}.{}", t.chars().count(), t)).collect::<Vec<_>>().join(",");
    s.push(';');
    s
}

/// Liest vollständige Anweisungen aus dem Puffer und lässt den Rest (unvollständiges Ende) stehen.
pub fn lesen(puffer: &mut String) -> Result<Vec<Vec<String>>, String> {
    let mut aus = Vec::new();
    let zeichen: Vec<(usize, char)> = puffer.char_indices().collect();
    let (mut i, mut verbraucht) = (0usize, 0usize);
    'anweisung: loop {
        let mut teile: Vec<String> = Vec::new();
        loop {
            // Länge bis zum Punkt
            let mut n = 0usize;
            let mut ziffern = 0;
            while let Some((_, c)) = zeichen.get(i) {
                if let Some(d) = c.to_digit(10) { n = n.checked_mul(10).and_then(|n| n.checked_add(d as usize)).ok_or("Länge zu groß")?; ziffern += 1; i += 1; } else { break; }
            }
            let Some((_, punkt)) = zeichen.get(i) else { break 'anweisung };
            if *punkt != '.' || ziffern == 0 { return Err(format!("Ungültige Anweisung bei Zeichen {i}")); }
            i += 1;
            if i + n >= zeichen.len() { break 'anweisung; } // Wert und Trennzeichen noch nicht ganz da
            teile.push(zeichen[i..i + n].iter().map(|(_, c)| *c).collect());
            i += n;
            match zeichen[i].1 {
                ',' => i += 1,
                ';' => { i += 1; break; }
                c => return Err(format!("Trennzeichen erwartet, gefunden: {c:?}")),
            }
        }
        verbraucht = i;
        aus.push(teile);
        if i >= zeichen.len() { break; }
    }
    let byte = zeichen.get(verbraucht).map(|(b, _)| *b).unwrap_or(puffer.len());
    puffer.drain(..byte);
    Ok(aus)
}

pub struct Ebene {
    pub b: usize,
    pub h: usize,
    pub rgba: Vec<u8>,
    pfad: Option<(i32, i32, i32, i32)>,
}
impl Ebene {
    fn neu(b: usize, h: usize) -> Self {
        Ebene { b, h, rgba: vec![0; b * h * 4], pfad: None }
    }
    fn groesse_setzen(&mut self, b: usize, h: usize) {
        let mut neu = vec![0u8; b * h * 4];
        for y in 0..self.h.min(h) { let n = self.b.min(b) * 4; neu[y * b * 4..y * b * 4 + n].copy_from_slice(&self.rgba[y * self.b * 4..y * self.b * 4 + n]); }
        self.b = b; self.h = h; self.rgba = neu;
    }
}

fn mischen(ziel: &mut [u8], quelle: [u8; 4], maske: i32) {
    // 0xC = SRC (ersetzen), 0xE = OVER (Quelle über das Ziel legen); alles andere behandeln wir wie OVER
    if maske == 0xC || quelle[3] == 255 { ziel.copy_from_slice(&quelle); return; }
    if quelle[3] == 0 { return; }
    let a = quelle[3] as u32;
    let za = ziel[3] as u32;
    let aus_a = a + za * (255 - a) / 255;
    for k in 0..3 {
        let q = quelle[k] as u32 * a;
        let z = ziel[k] as u32 * za * (255 - a) / 255;
        ziel[k] = if aus_a == 0 { 0 } else { ((q + z) / aus_a.max(1)).min(255) as u8 };
    }
    ziel[3] = aus_a.min(255) as u8;
}

struct Strom {
    layer: i32,
    maske: i32,
    x: i32,
    y: i32,
    mime: String,
    daten: Vec<u8>,
    ist_bild: bool,
}

pub struct Cursor {
    pub hot: (i32, i32),
    pub b: usize,
    pub h: usize,
    pub rgba: Vec<u8>,
}

#[derive(Default)]
pub struct Schirm {
    pub ebenen: HashMap<i32, Ebene>,
    pub cursor: Option<Cursor>,
    pub cursor_version: u64,
    pub geaendert: bool,
    /// Text, den der Desktop in die Zwischenablage gelegt hat (die App kopiert ihn lokal)
    pub zwischenablage_ein: Option<String>,
    /// Der Desktop verlangt Anmeldedaten (username, password, domain)
    pub erforderlich: Option<Vec<String>>,
    pub fehler: Option<String>,
    pub getrennt: bool,
    strome: HashMap<i64, Strom>,
}

impl Schirm {
    pub fn desktop(&self) -> Option<&Ebene> {
        self.ebenen.get(&0)
    }

    /// Eine Anweisung vom Server verarbeiten. Gibt Anweisungen zurück, die an den Server zu schicken sind (sync, ack).
    pub fn verarbeiten(&mut self, a: &[String]) -> Vec<String> {
        let mut antwort = Vec::new();
        let zahl = |i: usize| a.get(i).and_then(|s| s.parse::<i64>().ok()).unwrap_or(0) as i32;
        let Some(op) = a.first().map(String::as_str) else { return antwort };
        match op {
            "sync" => antwort.push(anweisung(&["sync", a.get(1).map(String::as_str).unwrap_or("0")])),
            "size" => {
                let (l, b, h) = (zahl(1), zahl(2).max(0) as usize, zahl(3).max(0) as usize);
                let (b, h) = (b.min(8192), h.min(8192));
                match self.ebenen.get_mut(&l) { Some(e) => e.groesse_setzen(b, h), None => { self.ebenen.insert(l, Ebene::neu(b, h)); } }
                self.geaendert = true;
            }
            "dispose" => { if zahl(1) != 0 { self.ebenen.remove(&zahl(1)); } }
            "rect" => if let Some(e) = self.ebenen.get_mut(&zahl(1)) {
                let neu = (zahl(2), zahl(3), zahl(4), zahl(5));
                e.pfad = Some(match e.pfad { None => neu, Some((x, y, b, h)) => { let (x0, y0) = (x.min(neu.0), y.min(neu.1)); (x0, y0, (x + b).max(neu.0 + neu.2) - x0, (y + h).max(neu.1 + neu.3) - y0) } });
            },
            "cfill" => {
                let (maske, l) = (zahl(1), zahl(2));
                let farbe = [zahl(3).clamp(0, 255) as u8, zahl(4).clamp(0, 255) as u8, zahl(5).clamp(0, 255) as u8, zahl(6).clamp(0, 255) as u8];
                if let Some(e) = self.ebenen.get_mut(&l) {
                    if let Some((x, y, b, h)) = e.pfad.take() { fuellen(e, x, y, b, h, farbe, maske); }
                    self.geaendert = true;
                }
            }
            "clip" | "reset" | "push" | "pop" | "identity" | "transform" | "move" | "shade" | "distort" | "lfill" | "lstroke" | "cstroke" | "start" | "close" | "line" | "arc" | "curve" => {
                if let Some(e) = a.get(1).and_then(|s| s.parse::<i32>().ok()).and_then(|l| self.ebenen.get_mut(&l)) { if op == "clip" || op == "reset" { e.pfad = None; } }
            }
            "copy" => {
                let (qs, qx, qy, b, h, maske, zs, zx, zy) = (zahl(1), zahl(2), zahl(3), zahl(4).max(0) as usize, zahl(5).max(0) as usize, zahl(6), zahl(7), zahl(8), zahl(9));
                let stueck: Option<Vec<u8>> = self.ebenen.get(&qs).map(|q| {
                    let mut v = vec![0u8; b * h * 4];
                    for y in 0..h { for x in 0..b {
                        let (sx, sy) = (qx + x as i32, qy + y as i32);
                        if sx >= 0 && sy >= 0 && (sx as usize) < q.b && (sy as usize) < q.h { let o = (sy as usize * q.b + sx as usize) * 4; v[(y * b + x) * 4..(y * b + x) * 4 + 4].copy_from_slice(&q.rgba[o..o + 4]); }
                    } }
                    v
                });
                if let (Some(v), Some(z)) = (stueck, self.ebenen.get_mut(&zs)) { zeichnen(z, zx, zy, b, h, &v, maske); self.geaendert = true; }
            }
            "img" => {
                self.strome.insert(zahl(1) as i64, Strom { layer: zahl(3), maske: zahl(2), x: zahl(5), y: zahl(6), mime: a.get(4).cloned().unwrap_or_default(), daten: Vec::new(), ist_bild: true });
                antwort.push(anweisung(&["ack", &zahl(1).to_string(), "OK", "0"]));
            }
            "blob" => {
                let id = zahl(1) as i64;
                if let Some(s) = self.strome.get_mut(&id) {
                    if let Ok(d) = STANDARD.decode(a.get(2).map(String::as_str).unwrap_or("")) { if s.daten.len() + d.len() <= 64 * 1024 * 1024 { s.daten.extend(d); } }
                    antwort.push(anweisung(&["ack", &id.to_string(), "OK", "0"]));
                }
            }
            "end" => {
                if let Some(s) = self.strome.remove(&(zahl(1) as i64)) {
                    if s.ist_bild { self.bild_zeichnen(&s); }
                    else if s.mime.starts_with("text/plain") {
                        let t = String::from_utf8_lossy(&s.daten).to_string();
                        if t.chars().count() <= 100_000 { self.zwischenablage_ein = Some(t); }
                    }
                }
            }
            "clipboard" => {
                self.strome.insert(zahl(1) as i64, Strom { layer: 0, maske: 0, x: 0, y: 0, mime: a.get(2).cloned().unwrap_or_default(), daten: Vec::new(), ist_bild: false });
                antwort.push(anweisung(&["ack", &zahl(1).to_string(), "OK", "0"]));
            }
            "cursor" => {
                let (hx, hy, qs, qx, qy, b, h) = (zahl(1), zahl(2), zahl(3), zahl(4), zahl(5), zahl(6).max(0) as usize, zahl(7).max(0) as usize);
                if let Some(q) = self.ebenen.get(&qs) {
                    let mut v = vec![0u8; b * h * 4];
                    for y in 0..h { for x in 0..b {
                        let (sx, sy) = (qx + x as i32, qy + y as i32);
                        if sx >= 0 && sy >= 0 && (sx as usize) < q.b && (sy as usize) < q.h { let o = (sy as usize * q.b + sx as usize) * 4; v[(y * b + x) * 4..(y * b + x) * 4 + 4].copy_from_slice(&q.rgba[o..o + 4]); }
                    } }
                    self.cursor = Some(Cursor { hot: (hx, hy), b, h, rgba: v });
                    self.cursor_version += 1;
                }
            }
            "required" => self.erforderlich = Some(a[1..].to_vec()),
            "error" => { self.fehler = Some(a.get(1).cloned().unwrap_or_else(|| "Fehler im Remote-Desktop".into())); self.getrennt = true; }
            "disconnect" => self.getrennt = true,
            _ => {} // name, mouse, argv, ack, nop … brauchen wir nicht
        }
        antwort
    }

    fn bild_zeichnen(&mut self, s: &Strom) {
        let Ok(bild) = image::load_from_memory(&s.daten) else { return };
        let bild = bild.into_rgba8();
        let (b, h) = (bild.width() as usize, bild.height() as usize);
        if let Some(e) = self.ebenen.get_mut(&s.layer) { zeichnen(e, s.x, s.y, b, h, bild.as_raw(), s.maske); self.geaendert = true; }
    }
}

/// `rgba` (b × h) an Stelle (x, y) in die Ebene legen
fn zeichnen(e: &mut Ebene, x: i32, y: i32, b: usize, h: usize, rgba: &[u8], maske: i32) {
    for zy in 0..h {
        let ey = y + zy as i32;
        if ey < 0 || ey as usize >= e.h { continue; }
        for zx in 0..b {
            let ex = x + zx as i32;
            if ex < 0 || ex as usize >= e.b { continue; }
            let o = (ey as usize * e.b + ex as usize) * 4;
            let q = (zy * b + zx) * 4;
            mischen(&mut e.rgba[o..o + 4], [rgba[q], rgba[q + 1], rgba[q + 2], rgba[q + 3]], maske);
        }
    }
}

fn fuellen(e: &mut Ebene, x: i32, y: i32, b: i32, h: i32, farbe: [u8; 4], maske: i32) {
    for ey in y.max(0)..(y + h).min(e.h as i32) {
        for ex in x.max(0)..(x + b).min(e.b as i32) {
            let o = (ey as usize * e.b + ex as usize) * 4;
            mischen(&mut e.rgba[o..o + 4], farbe, maske);
        }
    }
}

// ---------- Tastatur: X11-Keysyms ----------
pub fn keysym_zeichen(c: char) -> u32 {
    let n = c as u32;
    if n < 0x100 { n } else { 0x0100_0000 + n }
}

pub fn keysym_taste(k: eframe::egui::Key) -> Option<u32> {
    use eframe::egui::Key::*;
    Some(match k {
        Backspace => 0xff08, Tab => 0xff09, Enter => 0xff0d, Escape => 0xff1b, Delete => 0xffff, Insert => 0xff63,
        Home => 0xff50, ArrowLeft => 0xff51, ArrowUp => 0xff52, ArrowRight => 0xff53, ArrowDown => 0xff54, PageUp => 0xff55, PageDown => 0xff56, End => 0xff57,
        F1 => 0xffbe, F2 => 0xffbf, F3 => 0xffc0, F4 => 0xffc1, F5 => 0xffc2, F6 => 0xffc3, F7 => 0xffc4, F8 => 0xffc5, F9 => 0xffc6, F10 => 0xffc7, F11 => 0xffc8, F12 => 0xffc9,
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schreiben_und_lesen_mit_umlauten() {
        let s = anweisung(&["clipboard", "Grüße, ß;"]);
        assert_eq!(s, "9.clipboard,9.Grüße, ß;;");
        let mut p = s.clone();
        let a = lesen(&mut p).unwrap();
        assert_eq!(a, vec![vec!["clipboard".to_string(), "Grüße, ß;".to_string()]]);
        assert!(p.is_empty());
    }
    #[test]
    fn mehrere_und_unvollstaendige_anweisungen() {
        let mut p = "4.sync,3.123;4.size,1.0,3.640,3.4".to_string();
        let a = lesen(&mut p).unwrap();
        assert_eq!(a.len(), 1);
        assert_eq!(a[0], vec!["sync", "123"]);
        assert_eq!(p, "4.size,1.0,3.640,3.4"); // Rest bleibt stehen
        p.push_str("80;");
        let b = lesen(&mut p).unwrap();
        assert_eq!(b[0], vec!["size", "0", "640", "480"]);
        assert!(p.is_empty());
    }
    #[test]
    fn kaputte_anweisung_wird_erkannt() {
        assert!(lesen(&mut "x.abc;".to_string()).is_err());
        assert!(lesen(&mut "3.abcX".to_string()).is_err());
    }
    fn a(t: &[&str]) -> Vec<String> { t.iter().map(|s| s.to_string()).collect() }

    #[test]
    fn fuellen_kopieren_und_sync() {
        let mut s = Schirm::default();
        s.verarbeiten(&a(&["size", "0", "4", "4"]));
        s.verarbeiten(&a(&["rect", "0", "1", "1", "2", "2"]));
        s.verarbeiten(&a(&["cfill", "12", "0", "10", "20", "30", "255"]));
        let d = s.desktop().unwrap();
        let px = |x: usize, y: usize| d.rgba[(y * 4 + x) * 4..(y * 4 + x) * 4 + 4].to_vec();
        assert_eq!(px(1, 1), vec![10, 20, 30, 255]);
        assert_eq!(px(2, 2), vec![10, 20, 30, 255]);
        assert_eq!(px(0, 0), vec![0, 0, 0, 0]);
        // Zwischenspeicher (Ebene -1), dorthin und zurück kopieren
        s.verarbeiten(&a(&["size", "-1", "2", "2"]));
        s.verarbeiten(&a(&["copy", "0", "1", "1", "2", "2", "12", "-1", "0", "0"]));
        s.verarbeiten(&a(&["copy", "-1", "0", "0", "2", "2", "12", "0", "0", "0"]));
        let d = s.desktop().unwrap();
        assert_eq!(d.rgba[0..4], [10, 20, 30, 255]);
        let antwort = s.verarbeiten(&a(&["sync", "999"]));
        assert_eq!(antwort, vec!["4.sync,3.999;".to_string()]);
    }
    #[test]
    fn halbtransparent_ueber_legen() {
        let mut s = Schirm::default();
        s.verarbeiten(&a(&["size", "0", "1", "1"]));
        s.verarbeiten(&a(&["rect", "0", "0", "0", "1", "1"]));
        s.verarbeiten(&a(&["cfill", "12", "0", "0", "0", "255", "255"])); // blau
        s.verarbeiten(&a(&["rect", "0", "0", "0", "1", "1"]));
        s.verarbeiten(&a(&["cfill", "14", "0", "255", "0", "0", "128"])); // halbes Rot darüber (OVER)
        let p = &s.desktop().unwrap().rgba;
        assert_eq!(p[3], 255);
        assert!(p[0] > 100 && p[0] < 160 && p[2] > 100 && p[2] < 160, "Mischfarbe erwartet, war {:?}", &p[0..4]);
    }
    #[test]
    fn bild_aus_png_wird_gezeichnet() {
        let mut png = Vec::new();
        let rot = image::RgbaImage::from_pixel(2, 2, image::Rgba([200, 0, 0, 255]));
        image::DynamicImage::ImageRgba8(rot).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).unwrap();
        let mut s = Schirm::default();
        s.verarbeiten(&a(&["size", "0", "4", "4"]));
        assert_eq!(s.verarbeiten(&a(&["img", "7", "12", "0", "image/png", "1", "1"])), vec!["3.ack,1.7,2.OK,1.0;".to_string()]);
        s.verarbeiten(&a(&["blob", "7", &STANDARD.encode(&png)]));
        s.verarbeiten(&a(&["end", "7"]));
        let d = s.desktop().unwrap();
        assert_eq!(d.rgba[(1 * 4 + 1) * 4..(1 * 4 + 1) * 4 + 4], [200, 0, 0, 255]);
        assert_eq!(d.rgba[0..4], [0, 0, 0, 0]);
    }
    #[test]
    fn zwischenablage_anmeldung_und_fehler() {
        let mut s = Schirm::default();
        s.verarbeiten(&a(&["clipboard", "3", "text/plain"]));
        s.verarbeiten(&a(&["blob", "3", &STANDARD.encode("Hallo Welt".as_bytes())]));
        s.verarbeiten(&a(&["end", "3"]));
        assert_eq!(s.zwischenablage_ein.as_deref(), Some("Hallo Welt"));
        s.verarbeiten(&a(&["required", "username", "password"]));
        assert_eq!(s.erforderlich, Some(vec!["username".to_string(), "password".to_string()]));
        s.verarbeiten(&a(&["error", "Nicht erreichbar", "516"]));
        assert!(s.getrennt && s.fehler.as_deref() == Some("Nicht erreichbar"));
    }
    #[test]
    fn keysyms() {
        assert_eq!(keysym_zeichen('a'), 0x61);
        assert_eq!(keysym_zeichen('ä'), 0xe4);
        assert_eq!(keysym_zeichen('€'), 0x0100_20ac);
        assert_eq!(keysym_taste(eframe::egui::Key::Enter), Some(0xff0d));
    }
}
