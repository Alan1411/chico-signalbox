// Das Server-Terminal: WebSocket zum Server (/api/terminal/ws), Terminal-Emulation mit vt100, Darstellung und Tastatur in egui.
// Protokoll (server/terminal.js): Server → App: binäre Frames = Ausgabe der Shell, Text {"t":"ende","grund":…};
// App → Server: {"t":"e","d":"…"} Eingabe (höchstens 4000 Zeichen), {"t":"g","c":Spalten,"z":Zeilen} Größe, {"t":"p"} alle 25 s.
use crate::api::Api;
use crate::theme;
use crate::tresor::Tresor;
use eframe::egui::{self, Align2, Color32, Event, EventFilter, FontId, Key, Pos2, Rect, Sense, Stroke, Ui, Vec2};
use std::net::TcpStream;
use std::num::NonZeroU16;
use std::sync::atomic::Ordering;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tungstenite::client::IntoClientRequest;
use tungstenite::{Message, WebSocket};

#[derive(Clone, Copy, PartialEq)]
pub enum Zust {
    Verbindet,
    Offen,
    Getrennt,
}

pub enum Aus {
    Eingabe(String),
    Groesse(u16, u16),
}

pub struct Verbindung {
    pub parser: Arc<Mutex<vt100::Parser>>,
    pub zustand: Arc<Mutex<(Zust, String)>>,
    tx: Sender<Aus>,
    groesse: (u16, u16),
    auswahl: Option<((u16, u16), (u16, u16))>,
    pub fokus_holen: bool,
}

fn nz(n: u16) -> NonZeroU16 {
    NonZeroU16::new(n.max(1)).unwrap_or(NonZeroU16::MIN)
}
fn sperre<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Adresse des Terminal-WebSockets zur Server-Adresse (https → wss, http → ws)
pub fn ws_adresse(basis: &str, spalten: u16, zeilen: u16) -> String {
    let b = basis.trim_end_matches('/');
    let b = if let Some(r) = b.strip_prefix("https://") { format!("wss://{r}") } else if let Some(r) = b.strip_prefix("http://") { format!("ws://{r}") } else { b.to_string() };
    format!("{b}/api/terminal/ws?c={spalten}&z={zeilen}")
}

fn lese_zeitlimit(ws: &mut WebSocket<tungstenite::stream::MaybeTlsStream<TcpStream>>, d: Duration) {
    use tungstenite::stream::MaybeTlsStream;
    match ws.get_mut() {
        MaybeTlsStream::Plain(s) => { let _ = s.set_read_timeout(Some(d)); }
        MaybeTlsStream::Rustls(s) => { let _ = s.sock.set_read_timeout(Some(d)); }
        _ => {}
    }
}

fn verbinden(api: &Api, spalten: u16, zeilen: u16) -> Result<WebSocket<tungstenite::stream::MaybeTlsStream<TcpStream>>, String> {
    crate::fehlerlog::zeile("info", "http", "WebSocket /api/terminal/ws");
    let mut anfrage = ws_adresse(&api.basis, spalten, zeilen).into_client_request().map_err(|e| e.to_string())?;
    let kopf = anfrage.headers_mut();
    if let Some(t) = api.token() { kopf.insert("Authorization", format!("Bearer {t}").parse().map_err(|_| "Token ungültig".to_string())?); }
    kopf.insert("Origin", api.basis.trim_end_matches('/').parse().map_err(|_| "Adresse ungültig".to_string())?);
    let (mut ws, _) = tungstenite::connect(anfrage).map_err(|e| match e {
        tungstenite::Error::Http(r) if r.status() == 403 => crate::sprache::t("Der Server lehnt das Terminal ab (nicht entsperrt oder ausgeschaltet)."),
        tungstenite::Error::Http(r) if r.status() == 401 => crate::sprache::t("Nicht angemeldet."),
        e => crate::sprache::t(&format!("Verbindung zum Terminal fehlgeschlagen: {e}")),
    })?;
    lese_zeitlimit(&mut ws, Duration::from_millis(30));
    Ok(ws)
}

impl Verbindung {
    pub fn starten(api: &Api, ctx: &egui::Context, tresor: Arc<Tresor>) -> Self {
        let (spalten, zeilen) = (100u16, 30u16);
        let parser = Arc::new(Mutex::new(vt100::Parser::new(nz(zeilen), nz(spalten), 5000)));
        let zustand = Arc::new(Mutex::new((Zust::Verbindet, String::new())));
        let (tx, rx) = channel();
        let (p, z, api, ctx) = (parser.clone(), zustand.clone(), api.clone(), ctx.clone());
        std::thread::spawn(move || {
            let ende = |grund: &str| { let mut z = sperre(&z); z.0 = Zust::Getrennt; if z.1.is_empty() { z.1 = grund.to_string(); } };
            match verbinden(&api, spalten, zeilen) {
                Ok(ws) => { sperre(&z).0 = Zust::Offen; ctx.request_repaint(); sitzung(ws, rx, &p, &z, &tresor, &ctx); ende(&crate::sprache::t("Verbindung geschlossen")); }
                Err(e) => ende(&e),
            }
            ctx.request_repaint();
        });
        Verbindung { parser, zustand, tx, groesse: (spalten, zeilen), auswahl: None, fokus_holen: true }
    }

    /// Text an die Shell (in Stücken von höchstens 4000 Zeichen)
    pub fn senden(&self, text: &str) {
        let zeichen: Vec<char> = text.chars().collect();
        for stueck in zeichen.chunks(4000) { let _ = self.tx.send(Aus::Eingabe(stueck.iter().collect())); }
    }
}

fn sitzung(mut ws: WebSocket<tungstenite::stream::MaybeTlsStream<TcpStream>>, rx: Receiver<Aus>, parser: &Mutex<vt100::Parser>, zustand: &Mutex<(Zust, String)>, tresor: &Tresor, ctx: &egui::Context) {
    let mut letzter_ping = Instant::now();
    loop {
        while let Ok(m) = rx.try_recv() {
            let text = match m {
                Aus::Eingabe(t) => serde_json::json!({ "t": "e", "d": t }),
                Aus::Groesse(c, z) => serde_json::json!({ "t": "g", "c": c, "z": z }),
            };
            if ws.send(Message::text(text.to_string())).is_err() { return; }
        }
        if letzter_ping.elapsed() > Duration::from_secs(25) {
            letzter_ping = Instant::now();
            if ws.send(Message::text("{\"t\":\"p\"}")).is_err() { return; }
        }
        match ws.read() {
            Ok(Message::Binary(b)) => { sperre(parser).process(&b); ctx.request_repaint(); }
            Ok(Message::Text(t)) => {
                if let Ok(j) = serde_json::from_str::<serde_json::Value>(t.as_str()) {
                    if j.get("t").and_then(|v| v.as_str()) == Some("ende") {
                        let grund = j.get("grund").and_then(|v| v.as_str()).unwrap_or("Beendet").to_string();
                        if ["gesperrt", "Inaktivität", "Abgemeldet", "widerrufen"].iter().any(|w| grund.contains(w)) { tresor.entsperrt.store(false, Ordering::Relaxed); }
                        sperre(zustand).1 = grund;
                        ctx.request_repaint();
                    }
                }
            }
            Ok(Message::Close(_)) => return,
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(_) => return,
        }
    }
}

// ---------- Farben ----------
fn xterm(i: u8) -> Color32 {
    const BASIS: [u32; 16] = [0x1d2021, 0xf2556f, 0x4cc38a, 0xffb224, 0x5ea8ff, 0xc79bf0, 0x4fd1b0, 0xc9ced3, 0x5c636b, 0xff7088, 0x6ee0a6, 0xffc851, 0x82bfff, 0xd9b8f5, 0x74e5c9, 0xffffff];
    let rgb = |h: u32| Color32::from_rgb((h >> 16) as u8, (h >> 8) as u8, h as u8);
    match i {
        0..=15 => rgb(BASIS[i as usize]),
        16..=231 => { let n = i - 16; let s = |v: u8| if v == 0 { 0 } else { 55 + v * 40 }; Color32::from_rgb(s(n / 36), s(n / 6 % 6), s(n % 6)) }
        _ => { let g = 8 + (i - 232) * 10; Color32::from_rgb(g, g, g) }
    }
}
fn farbe(c: vt100::Color, standard: Color32) -> Color32 {
    match c { vt100::Color::Default => standard, vt100::Color::Idx(i) => xterm(i), vt100::Color::Rgb(r, g, b) => Color32::from_rgb(r, g, b) }
}

// ---------- Tastatur ----------
/// Die Bytes, die eine Taste an die Shell schickt (None = nichts)
pub fn taste_zu_text(key: Key, m: egui::Modifiers, app_cursor: bool) -> Option<String> {
    let pfeil = |c: char| -> String {
        let mod_n = 1 + (m.shift as u8) + 2 * (m.alt as u8) + 4 * (m.ctrl as u8);
        if mod_n > 1 { format!("\x1b[1;{mod_n}{c}") } else if app_cursor { format!("\x1bO{c}") } else { format!("\x1b[{c}") }
    };
    Some(match key {
        Key::Enter => "\r".into(),
        Key::Backspace => if m.ctrl { "\x08".into() } else { "\x7f".into() },
        Key::Tab => if m.shift { "\x1b[Z".into() } else { "\t".into() },
        Key::Escape => "\x1b".into(),
        Key::ArrowUp => pfeil('A'), Key::ArrowDown => pfeil('B'), Key::ArrowRight => pfeil('C'), Key::ArrowLeft => pfeil('D'),
        Key::Home => "\x1b[H".into(), Key::End => "\x1b[F".into(),
        Key::PageUp => "\x1b[5~".into(), Key::PageDown => "\x1b[6~".into(),
        Key::Delete => "\x1b[3~".into(), Key::Insert => "\x1b[2~".into(),
        Key::F1 => "\x1bOP".into(), Key::F2 => "\x1bOQ".into(), Key::F3 => "\x1bOR".into(), Key::F4 => "\x1bOS".into(),
        Key::F5 => "\x1b[15~".into(), Key::F6 => "\x1b[17~".into(), Key::F7 => "\x1b[18~".into(), Key::F8 => "\x1b[19~".into(),
        Key::F9 => "\x1b[20~".into(), Key::F10 => "\x1b[21~".into(), Key::F11 => "\x1b[23~".into(), Key::F12 => "\x1b[24~".into(),
        Key::Space if m.ctrl => "\0".into(),
        k if m.ctrl && !m.shift => {
            let n = k.name();
            let c = n.chars().next().filter(|_| n.len() == 1 && n.as_bytes()[0].is_ascii_uppercase())?;
            ((c as u8 - b'A' + 1) as char).to_string()
        }
        _ => return None,
    })
}

/// Zeichnet das Terminal in den verfügbaren Platz (abzüglich `unten` Pixel) und verarbeitet Tastatur, Maus und Größe.
pub fn anzeigen(ui: &mut Ui, v: &mut Verbindung, unten: f32) {
    let pal = theme::p();
    let schrift = FontId::new(14.0, theme::mono());
    let g = ui.painter().layout_no_wrap("M".into(), schrift.clone(), Color32::WHITE);
    let (zb, zh) = (g.size().x, (g.size().y + 1.0).ceil());
    let flaeche = Vec2::new(ui.available_width(), (ui.available_height() - unten).max(160.0));
    let (rect, antwort) = ui.allocate_exact_size(flaeche, Sense::click_and_drag());
    let innen = rect.shrink2(Vec2::new(8.0, 6.0));
    let (spalten, zeilen) = (((innen.width() / zb).floor() as u16).max(20), ((innen.height() / zh).floor() as u16).max(5));
    if (spalten, zeilen) != v.groesse {
        v.groesse = (spalten, zeilen);
        sperre(&v.parser).set_size(nz(zeilen), nz(spalten));
        let _ = v.tx.send(Aus::Groesse(spalten, zeilen));
    }
    if v.fokus_holen { antwort.request_focus(); v.fokus_holen = false; }
    if antwort.clicked() || antwort.drag_started() { antwort.request_focus(); }
    let fokus = antwort.has_focus();
    if fokus {
        ui.memory_mut(|m| m.set_focus_lock_filter(antwort.id, EventFilter { tab: true, horizontal_arrows: true, vertical_arrows: true, escape: true }));
    }

    let zelle_bei = |p: Pos2| -> (u16, u16) {
        (((p.y - innen.top()) / zh).floor().clamp(0.0, zeilen as f32 - 1.0) as u16, ((p.x - innen.left()) / zb).floor().clamp(0.0, spalten as f32 - 1.0) as u16)
    };
    if antwort.drag_started() { if let Some(p) = antwort.interact_pointer_pos() { let c = zelle_bei(p); v.auswahl = Some((c, c)); } }
    else if antwort.dragged() { if let (Some(p), Some(a)) = (antwort.interact_pointer_pos(), v.auswahl.as_mut()) { a.1 = zelle_bei(p); } }
    else if antwort.clicked() { v.auswahl = None; }
    if antwort.drag_stopped() {
        if let Some((a, b)) = v.auswahl {
            let (von, bis) = if a <= b { (a, b) } else { (b, a) };
            let text = sperre(&v.parser).screen().contents_between(von.0, von.1, bis.0, bis.1.saturating_add(1));
            if !text.trim().is_empty() { ui.ctx().copy_text(text); }
        }
    }
    if antwort.hovered() {
        let rad = ui.input(|i| i.smooth_scroll_delta.y);
        if rad.abs() > 0.5 {
            let mut p = sperre(&v.parser);
            let neu = (p.screen().scrollback() as f32 + rad / zh).round().max(0.0) as usize;
            p.screen_mut().set_scrollback(neu);
        }
    }

    // Tastatur (nur mit Fokus)
    if fokus {
        let app_cursor = sperre(&v.parser).screen().application_cursor();
        let bracketed = sperre(&v.parser).screen().bracketed_paste();
        let ereignisse = ui.input(|i| i.events.clone());
        for e in ereignisse {
            match e {
                Event::Text(t) => { v.senden(&t); sperre(&v.parser).screen_mut().set_scrollback(0); }
                Event::Copy => {
                    // Windows-Terminal-Art: mit Markierung kopieren, sonst Strg+C an die Shell (Abbrechen)
                    let text = v.auswahl.map(|(a, b)| if a <= b { (a, b) } else { (b, a) }).map(|(von, bis)| sperre(&v.parser).screen().contents_between(von.0, von.1, bis.0, bis.1.saturating_add(1))).unwrap_or_default();
                    if text.trim().is_empty() { v.senden("\x03"); } else { ui.ctx().copy_text(text); }
                }
                Event::Cut => v.senden("\x18"),
                Event::Paste(t) => { v.senden(&if bracketed { format!("\x1b[200~{t}\x1b[201~") } else { t }); }
                Event::Key { key, pressed: true, modifiers, .. } => {
                    if modifiers.ctrl && modifiers.shift && key == Key::C {
                        if let Some((a, b)) = v.auswahl { let (von, bis) = if a <= b { (a, b) } else { (b, a) }; let t = sperre(&v.parser).screen().contents_between(von.0, von.1, bis.0, bis.1.saturating_add(1)); ui.ctx().copy_text(t); }
                    } else if let Some(t) = taste_zu_text(key, modifiers, app_cursor) {
                        if modifiers.alt && !t.starts_with('\x1b') { v.senden(&format!("\x1b{t}")); } else { v.senden(&t); }
                        sperre(&v.parser).screen_mut().set_scrollback(0);
                    }
                }
                _ => {}
            }
        }
    }

    // Zeichnen
    let pt = ui.painter_at(rect);
    pt.rect_filled(rect, 3.0, pal.bg2);
    pt.rect_stroke(rect, 3.0, Stroke::new(1.0, if fokus { pal.accent } else { pal.border }), egui::epaint::StrokeKind::Inside);
    let parser = sperre(&v.parser);
    let schirm = parser.screen();
    let (cur_z, cur_s) = schirm.cursor_position();
    let cursor_sichtbar = !schirm.hide_cursor() && schirm.scrollback() == 0;
    let blinkt = (ui.input(|i| i.time) * 2.0) as i64 % 2 == 0 || !fokus;
    let auswahl = v.auswahl.map(|(a, b)| if a <= b { (a, b) } else { (b, a) });
    for r in 0..zeilen {
        let y = innen.top() + r as f32 * zh;
        let mut lauf = String::new();
        let mut lauf_start = 0u16;
        let mut lauf_stil: Option<(Color32, bool, bool)> = None;
        let zeile_fertig = |lauf: &mut String, start: u16, stil: Option<(Color32, bool, bool)>, pt: &egui::Painter| {
            if let (false, Some((f, fett, unter))) = (lauf.trim().is_empty(), stil) {
                let x = innen.left() + start as f32 * zb;
                let schrift = FontId::new(14.0, if fett { theme::mono_fett() } else { theme::mono() });
                let rect = pt.text(Pos2::new(x, y), Align2::LEFT_TOP, lauf.as_str(), schrift, f);
                if unter { pt.line_segment([Pos2::new(x, rect.bottom() - 1.0), Pos2::new(rect.right(), rect.bottom() - 1.0)], Stroke::new(1.0, f)); }
            }
            lauf.clear();
        };
        for c in 0..spalten {
            let Some(zelle) = schirm.cell(r, c) else { continue };
            if zelle.is_wide_continuation() { continue; }
            let (mut fg, mut bg) = (farbe(zelle.fgcolor(), pal.text), farbe(zelle.bgcolor(), Color32::TRANSPARENT));
            if zelle.inverse() { std::mem::swap(&mut fg, &mut bg); if bg == Color32::TRANSPARENT { bg = pal.text; } if fg == Color32::TRANSPARENT { fg = pal.bg2; } }
            if zelle.dim() { fg = fg.gamma_multiply(0.6); }
            let ist_cursor = cursor_sichtbar && r == cur_z && c == cur_s;
            let markiert = auswahl.is_some_and(|(a, b)| (r, c) >= a && (r, c) <= b);
            let x = innen.left() + c as f32 * zb;
            let breite = if zelle.is_wide() { zb * 2.0 } else { zb };
            if ist_cursor && blinkt { pt.rect_filled(Rect::from_min_size(Pos2::new(x, y), Vec2::new(breite, zh)), 0.0, pal.accent); fg = pal.on_accent; }
            else if markiert { pt.rect_filled(Rect::from_min_size(Pos2::new(x, y), Vec2::new(breite, zh)), 0.0, pal.accent.gamma_multiply(0.45)); }
            else if bg != Color32::TRANSPARENT { pt.rect_filled(Rect::from_min_size(Pos2::new(x, y), Vec2::new(breite, zh)), 0.0, bg); }
            let text = if zelle.has_contents() { zelle.contents() } else { " " };
            let stil = (fg, zelle.bold(), zelle.underline());
            if lauf_stil != Some(stil) { zeile_fertig(&mut lauf, lauf_start, lauf_stil, &pt); lauf_start = c; lauf_stil = Some(stil); }
            if zelle.is_wide() { zeile_fertig(&mut lauf, lauf_start, lauf_stil, &pt); lauf_start = c + 2; lauf.push_str(text); zeile_fertig(&mut lauf, c, lauf_stil, &pt); lauf_start = c + 2; continue; }
            lauf.push_str(text);
        }
        zeile_fertig(&mut lauf, lauf_start, lauf_stil, &pt);
    }
    if cursor_sichtbar && fokus { ui.ctx().request_repaint_after(Duration::from_millis(500)); }
}

#[cfg(test)]
mod tests {
    use super::*;
    use egui::Modifiers;

    #[test]
    fn adresse_aus_server() {
        assert_eq!(ws_adresse("https://kz.example.com/", 100, 30), "wss://kz.example.com/api/terminal/ws?c=100&z=30");
        assert_eq!(ws_adresse("http://127.0.0.1:4399", 80, 24), "ws://127.0.0.1:4399/api/terminal/ws?c=80&z=24");
    }
    #[test]
    fn tasten() {
        let n = Modifiers::NONE;
        assert_eq!(taste_zu_text(Key::Enter, n, false).as_deref(), Some("\r"));
        assert_eq!(taste_zu_text(Key::ArrowUp, n, false).as_deref(), Some("\x1b[A"));
        assert_eq!(taste_zu_text(Key::ArrowUp, n, true).as_deref(), Some("\x1bOA"));
        assert_eq!(taste_zu_text(Key::ArrowLeft, Modifiers::CTRL, false).as_deref(), Some("\x1b[1;5D"));
        assert_eq!(taste_zu_text(Key::C, Modifiers::CTRL, false).as_deref(), Some("\x03"));
        assert_eq!(taste_zu_text(Key::D, Modifiers::CTRL, false).as_deref(), Some("\x04"));
        assert_eq!(taste_zu_text(Key::Tab, Modifiers::SHIFT, false).as_deref(), Some("\x1b[Z"));
        assert_eq!(taste_zu_text(Key::A, n, false), None); // normale Buchstaben kommen als Text
    }
    #[test]
    fn farbtabelle() {
        assert_eq!(xterm(16), Color32::from_rgb(0, 0, 0));
        assert_eq!(xterm(231), Color32::from_rgb(255, 255, 255));
        assert_eq!(xterm(232), Color32::from_rgb(8, 8, 8));
    }
    #[test]
    fn emulation_zeigt_text_und_farben() {
        let mut p = vt100::Parser::new(nz(5), nz(20), 100);
        p.process(b"Hallo \x1b[31mRot\x1b[0m\r\nZeile2");
        assert!(p.screen().contents().starts_with("Hallo Rot"));
        let rot = p.screen().cell(0, 6).unwrap();
        assert_eq!(rot.fgcolor(), vt100::Color::Idx(1));
        assert_eq!(p.screen().cell(1, 0).unwrap().contents(), "Z");
    }
    /// Prüft nur, dass die TLS-Einrichtung (Crypto-Anbieter) für wss:// funktioniert: der Server antwortet ohne Anmeldung mit 401.
    /// Braucht Internet, darum nur mit `cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn tls_handshake_gegen_den_server() {
        let api = Api::neu("https://kz.example.com", None);
        match verbinden(&api, 80, 24) {
            Err(e) => assert!(e.contains("Nicht angemeldet") || e.contains("lehnt"), "unerwartet: {e}"),
            Ok(_) => panic!("ohne Anmeldung darf das Terminal nicht aufgehen"),
        }
    }
}
