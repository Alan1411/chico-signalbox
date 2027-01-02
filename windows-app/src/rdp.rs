// Remote-Desktop: Tunnel zum Server (/api/rdp/tunnel, Guacamole-Protokoll über WebSocket), Bildschirm, Maus, Tastatur,
// Zwischenablage (nur Text) und die Anmeldung beim Desktop. Der Server baut die Verbindung zu guacd selbst auf (server/rdp.js).
use crate::api::Api;
use crate::guacamole::{anweisung, keysym_taste, keysym_zeichen, lesen, Schirm};
use crate::terminal::Zust;
use crate::theme;
use base64::{engine::general_purpose::STANDARD, Engine};
use eframe::egui::{self, Color32, ColorImage, CursorIcon, Event, EventFilter, Pos2, Rect, Sense, TextureHandle, TextureOptions, Ui, Vec2};
use std::net::TcpStream;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tungstenite::client::IntoClientRequest;
use tungstenite::{Message, WebSocket};

type Ws = WebSocket<tungstenite::stream::MaybeTlsStream<TcpStream>>;

fn sperre<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn adresse(basis: &str, ziel: &str, breite: u32, hoehe: u32, dpi: u32) -> String {
    let b = basis.trim_end_matches('/');
    let b = if let Some(r) = b.strip_prefix("https://") { format!("wss://{r}") } else if let Some(r) = b.strip_prefix("http://") { format!("ws://{r}") } else { b.to_string() };
    format!("{b}/api/rdp/tunnel?ziel={ziel}&breite={breite}&hoehe={hoehe}&dpi={dpi}")
}

fn zeitlimit(ws: &mut Ws, d: Duration) {
    use tungstenite::stream::MaybeTlsStream;
    match ws.get_mut() {
        MaybeTlsStream::Plain(s) => { let _ = s.set_read_timeout(Some(d)); }
        MaybeTlsStream::Rustls(s) => { let _ = s.sock.set_read_timeout(Some(d)); }
        _ => {}
    }
}

fn verbinden(api: &Api, ziel: &str, b: u32, h: u32, dpi: u32) -> Result<Ws, String> {
    crate::fehlerlog::zeile("info", "http", "WebSocket /api/rdp/tunnel");
    let mut anfrage = adresse(&api.basis, ziel, b, h, dpi).into_client_request().map_err(|e| e.to_string())?;
    let kopf = anfrage.headers_mut();
    if let Some(t) = api.token() { kopf.insert("Authorization", format!("Bearer {t}").parse().map_err(|_| "Token ungültig".to_string())?); }
    kopf.insert("Origin", api.basis.trim_end_matches('/').parse().map_err(|_| "Adresse ungültig".to_string())?);
    kopf.insert("Sec-WebSocket-Protocol", "guacamole".parse().map_err(|_| "Protokoll ungültig".to_string())?);
    let (mut ws, _) = tungstenite::connect(anfrage).map_err(|e| match e {
        tungstenite::Error::Http(r) if r.status() == 403 => crate::sprache::t("Der Server lehnt den Remote-Desktop ab (nicht entsperrt)."),
        tungstenite::Error::Http(r) if r.status() == 401 => crate::sprache::t("Nicht angemeldet."),
        tungstenite::Error::Http(r) if r.status() == 503 => crate::sprache::t("Zu viele Remote-Desktop-Verbindungen offen."),
        e => crate::sprache::t(&format!("Verbindung zum Remote-Desktop fehlgeschlagen: {e}")),
    })?;
    zeitlimit(&mut ws, Duration::from_millis(30));
    Ok(ws)
}

pub struct Sitzung {
    pub name: String,
    pub schirm: Arc<Mutex<Schirm>>,
    pub zustand: Arc<Mutex<(Zust, String)>>,
    tx: Sender<String>,
    textur: Option<TextureHandle>,
    cursor_textur: Option<(u64, TextureHandle)>,
    mods: (bool, bool, bool),
    maus: (i32, i32, u8),
    gesendete_groesse: (u32, u32),
    neue_groesse: Option<(Instant, (u32, u32))>,
    strom: u32,
    pub fokus_holen: bool,
    pub login: Option<Vec<(String, String)>>,
}

impl Sitzung {
    pub fn starten(api: &Api, ctx: &egui::Context, ziel: &str, name: &str, groesse: (u32, u32)) -> Self {
        let (b, h) = (groesse.0.clamp(320, 3840), groesse.1.clamp(240, 2160));
        let schirm = Arc::new(Mutex::new(Schirm::default()));
        let zustand = Arc::new(Mutex::new((Zust::Verbindet, String::new())));
        let (tx, rx) = channel::<String>();
        let (s, z, api, ctx, ziel) = (schirm.clone(), zustand.clone(), api.clone(), ctx.clone(), ziel.to_string());
        std::thread::spawn(move || {
            match verbinden(&api, &ziel, b, h, 96) {
                Ok(ws) => { sperre(&z).0 = Zust::Offen; ctx.request_repaint(); lauf(ws, rx, &s, &ctx); }
                Err(e) => sperre(&z).1 = e,
            }
            let mut g = sperre(&z);
            g.0 = Zust::Getrennt;
            if g.1.is_empty() { g.1 = sperre(&s).fehler.clone().unwrap_or_else(|| crate::sprache::t("Verbindung beendet")); }
            ctx.request_repaint();
        });
        Sitzung { name: name.into(), schirm, zustand, tx, textur: None, cursor_textur: None, mods: (false, false, false), maus: (0, 0, 0), gesendete_groesse: (b, h), neue_groesse: None, strom: 0, fokus_holen: true, login: None }
    }

    fn sende(&self, teile: &[&str]) {
        let _ = self.tx.send(anweisung(teile));
    }
    fn taste(&self, keysym: u32, gedrueckt: bool) {
        self.sende(&["key", &keysym.to_string(), if gedrueckt { "1" } else { "0" }]);
    }
    fn anschlag(&self, keysym: u32) {
        self.taste(keysym, true);
        self.taste(keysym, false);
    }
    /// Text als Strom an den Desktop (Zwischenablage oder Anmeldefeld)
    fn text_senden(&mut self, kopf: &[&str], text: &str) {
        self.strom += 1;
        let id = self.strom.to_string();
        let mut k: Vec<&str> = vec![kopf[0], &id];
        k.extend_from_slice(&kopf[1..]);
        self.sende(&k);
        self.sende(&["blob", &id, &STANDARD.encode(text.as_bytes())]);
        self.sende(&["end", &id]);
    }
    pub fn zwischenablage_senden(&mut self, text: &str) {
        self.text_senden(&["clipboard", "text/plain"], text);
    }
    pub fn anmelden(&mut self, felder: &[(String, String)]) {
        for (name, wert) in felder { self.text_senden(&["argv", "text/plain", name], wert); }
    }
    pub fn strg_alt_entf(&self) {
        let tasten = [0xffe3, 0xffe9, 0xffff];
        for t in tasten { self.taste(t, true); }
        for t in tasten.iter().rev() { self.taste(*t, false); }
    }
}

fn lauf(mut ws: Ws, rx: Receiver<String>, schirm: &Mutex<Schirm>, ctx: &egui::Context) {
    let mut puffer = String::new();
    let mut ping = Instant::now();
    loop {
        while let Ok(m) = rx.try_recv() { if ws.send(Message::text(m)).is_err() { return; } }
        if ping.elapsed() > Duration::from_secs(5) {
            ping = Instant::now();
            if ws.send(Message::text(anweisung(&["", "ping", &ping.elapsed().as_millis().to_string()]))).is_err() { return; }
        }
        match ws.read() {
            Ok(Message::Text(t)) => {
                puffer.push_str(t.as_str());
                match lesen(&mut puffer) {
                    Ok(anweisungen) => {
                        let mut antworten = Vec::new();
                        { let mut s = sperre(schirm); for a in &anweisungen { antworten.extend(s.verarbeiten(a)); } }
                        for a in antworten { if ws.send(Message::text(a)).is_err() { return; } }
                        ctx.request_repaint();
                        if sperre(schirm).getrennt { return; }
                    }
                    Err(e) => { sperre(schirm).fehler = Some(crate::sprache::t(&format!("Ungültige Antwort vom Remote-Desktop: {e}"))); return; }
                }
            }
            Ok(Message::Close(_)) => return,
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(_) => return,
        }
    }
}

/// Zeichnet den Desktop in den verfügbaren Platz (abzüglich `unten`) und leitet Maus und Tastatur weiter.
pub fn anzeigen(ui: &mut Ui, s: &mut Sitzung, unten: f32) {
    let pal = theme::p();
    let flaeche = Vec2::new(ui.available_width(), (ui.available_height() - unten).max(200.0));
    let (rect, antwort) = ui.allocate_exact_size(flaeche, Sense::click_and_drag());
    let pt = ui.painter_at(rect);
    pt.rect_filled(rect, 0.0, Color32::BLACK);

    // Texturen aktualisieren
    let (breite, hoehe, cursor) = {
        let mut sch = sperre(&s.schirm);
        if sch.geaendert {
            if let Some(d) = sch.desktop().filter(|d| d.b > 0 && d.h > 0) {
                let bild = ColorImage::from_rgba_unmultiplied([d.b, d.h], &d.rgba);
                match &mut s.textur { Some(t) => t.set(bild, TextureOptions::LINEAR), None => s.textur = Some(ui.ctx().load_texture("rdp", bild, TextureOptions::LINEAR)) }
            }
            sch.geaendert = false;
        }
        if let Some(c) = sch.cursor.as_ref().filter(|c| c.b > 0 && c.h > 0) {
            if s.cursor_textur.as_ref().map(|t| t.0) != Some(sch.cursor_version) {
                let bild = ColorImage::from_rgba_unmultiplied([c.b, c.h], &c.rgba);
                s.cursor_textur = Some((sch.cursor_version, ui.ctx().load_texture("rdp-cursor", bild, TextureOptions::NEAREST)));
            }
        }
        let (b, h) = sch.desktop().map(|d| (d.b, d.h)).unwrap_or((0, 0));
        (b, h, sch.cursor.as_ref().map(|c| c.hot))
    };
    let Some(textur) = s.textur.clone().filter(|_| breite > 0 && hoehe > 0) else {
        pt.text(rect.center(), egui::Align2::CENTER_CENTER, crate::sprache::t("Warte auf den Desktop …"), egui::FontId::new(14.0, egui::FontFamily::Proportional), pal.text2);
        return;
    };
    let faktor = (rect.width() / breite as f32).min(rect.height() / hoehe as f32).min(1.0);
    let bild_groesse = Vec2::new(breite as f32 * faktor, hoehe as f32 * faktor);
    let bild_rect = Rect::from_min_size(Pos2::new(rect.center().x - bild_groesse.x / 2.0, rect.top()), bild_groesse);
    pt.image(textur.id(), bild_rect, Rect::from_min_max(Pos2::ZERO, Pos2::new(1.0, 1.0)), Color32::WHITE);

    // Größe des Desktops an das Fenster anpassen (erst, wenn sie sich 0,4 s nicht mehr ändert)
    let ppp = ui.ctx().pixels_per_point();
    let wunsch = ((rect.width() * 1.0).round().clamp(320.0, 3840.0) as u32 & !1, (rect.height() * 1.0).round().clamp(240.0, 2160.0) as u32 & !1);
    let _ = ppp;
    if (wunsch.0 as i64 - s.gesendete_groesse.0 as i64).abs() > 24 || (wunsch.1 as i64 - s.gesendete_groesse.1 as i64).abs() > 24 {
        match s.neue_groesse { Some((_, g)) if g == wunsch => {} _ => s.neue_groesse = Some((Instant::now(), wunsch)) }
    } else { s.neue_groesse = None; }
    if let Some((seit, g)) = s.neue_groesse {
        if seit.elapsed() > Duration::from_millis(400) { s.sende(&["size", &g.0.to_string(), &g.1.to_string()]); s.gesendete_groesse = g; s.neue_groesse = None; }
        else { ui.ctx().request_repaint_after(Duration::from_millis(450)); }
    }

    if s.fokus_holen { antwort.request_focus(); s.fokus_holen = false; }
    if antwort.clicked() || antwort.drag_started() { antwort.request_focus(); }
    let fokus = antwort.has_focus();
    if fokus { ui.memory_mut(|m| m.set_focus_lock_filter(antwort.id, EventFilter { tab: true, horizontal_arrows: true, vertical_arrows: true, escape: true })); }

    // Maus
    let zeiger = ui.input(|i| i.pointer.hover_pos().or(i.pointer.interact_pos()));
    let drin = zeiger.filter(|p| bild_rect.contains(*p));
    if let Some(p) = drin.or(if antwort.dragged() { zeiger } else { None }) {
        let x = (((p.x - bild_rect.left()) / faktor).round() as i32).clamp(0, breite as i32 - 1);
        let y = (((p.y - bild_rect.top()) / faktor).round() as i32).clamp(0, hoehe as i32 - 1);
        let maske = ui.input(|i| (i.pointer.primary_down() as u8) | ((i.pointer.middle_down() as u8) << 1) | ((i.pointer.secondary_down() as u8) << 2));
        if (x, y, maske) != s.maus {
            s.maus = (x, y, maske);
            s.sende(&["mouse", &x.to_string(), &y.to_string(), &maske.to_string()]);
        }
        if drin.is_some() {
            let rad = ui.input(|i| i.smooth_scroll_delta.y);
            if rad.abs() >= 20.0 {
                for _ in 0..((rad.abs() / 40.0).ceil() as usize).min(6) {
                    let wheel = if rad > 0.0 { 8 } else { 16 };
                    s.sende(&["mouse", &x.to_string(), &y.to_string(), &(maske | wheel).to_string()]);
                    s.sende(&["mouse", &x.to_string(), &y.to_string(), &maske.to_string()]);
                }
            }
            ui.output_mut(|o| o.cursor_icon = CursorIcon::None);
            // Desktop-Cursor selbst zeichnen
            if let (Some((_, t)), Some(hot)) = (&s.cursor_textur, cursor) {
                let g = t.size_vec2() * faktor;
                let pos = Pos2::new(p.x - hot.0 as f32 * faktor, p.y - hot.1 as f32 * faktor);
                pt.image(t.id(), Rect::from_min_size(pos, g), Rect::from_min_max(Pos2::ZERO, Pos2::new(1.0, 1.0)), Color32::WHITE);
            }
        }
    }

    // Tastatur
    if fokus {
        let m = ui.input(|i| (i.modifiers.shift, i.modifiers.ctrl, i.modifiers.alt));
        if m != s.mods {
            for (neu, alt, sym) in [(m.0, s.mods.0, 0xffe1), (m.1, s.mods.1, 0xffe3), (m.2, s.mods.2, 0xffe9)] { if neu != alt { s.taste(sym, neu); } }
            s.mods = m;
        }
        let ereignisse = ui.input(|i| i.events.clone());
        for e in ereignisse {
            match e {
                Event::Text(t) => for c in t.chars().filter(|c| !c.is_control()) { s.anschlag(keysym_zeichen(c)); },
                Event::Copy => s.anschlag(0x63),
                Event::Cut => s.anschlag(0x78),
                Event::Paste(t) => { s.zwischenablage_senden(&t); s.anschlag(0x76); }
                Event::Key { key, pressed, modifiers, .. } => {
                    if let Some(sym) = keysym_taste(key) { s.taste(sym, pressed); }
                    else if (modifiers.ctrl || modifiers.alt) && pressed {
                        let n = key.name();
                        if n.len() == 1 && n.as_bytes()[0].is_ascii_alphanumeric() { s.anschlag(n.to_ascii_lowercase().chars().next().map(keysym_zeichen).unwrap_or(0)); }
                    }
                }
                _ => {}
            }
        }
    } else if s.mods != (false, false, false) {
        for (an, sym) in [(s.mods.0, 0xffe1), (s.mods.1, 0xffe3), (s.mods.2, 0xffe9)] { if an { s.taste(sym, false); } }
        s.mods = (false, false, false);
    }
    pt.rect_stroke(rect, 0.0, egui::Stroke::new(1.0, if fokus { pal.accent } else { pal.border }), egui::epaint::StrokeKind::Inside);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tunnel_adresse() {
        assert_eq!(adresse("https://kz.example.com/", "pc", 1280, 720, 96), "wss://kz.example.com/api/rdp/tunnel?ziel=pc&breite=1280&hoehe=720&dpi=96");
        assert_eq!(adresse("http://127.0.0.1:4399", "vps", 800, 600, 96), "ws://127.0.0.1:4399/api/rdp/tunnel?ziel=vps&breite=800&hoehe=600&dpi=96");
    }
}
