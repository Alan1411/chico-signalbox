// macOS: Symbol oben in der Menüleiste mit einem normalen Mac-Menü (von Haus aus durchsichtig).
use crate::app::Ziel;
use crate::sprache::t;
use eframe::egui;
use std::sync::mpsc::Receiver;
use std::sync::Arc;
use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon, TrayIcon, TrayIconBuilder};

pub struct Menueleiste {
    _symbol: TrayIcon, // verschwindet, wenn es fallen gelassen wird
    gewaehlt: Receiver<String>,
}

/// Ein kleines Formsignal (Mast mit Scheibe) als Vorlage: macOS färbt es passend zur Menüleiste.
fn symbol() -> Option<Icon> {
    const G: u32 = 36;
    let mut px = Vec::with_capacity((G * G * 4) as usize);
    for y in 0..G {
        for x in 0..G {
            let (dx, dy) = (x as i32 - 18, y as i32 - 11);
            let scheibe = dx * dx + dy * dy <= 81 && !(dy.abs() <= 1 && dx.abs() <= 6);
            let mast = (16..20).contains(&x) && (20..34).contains(&y);
            px.extend_from_slice(&[0, 0, 0, if scheibe || mast { 255 } else { 0 }]);
        }
    }
    Icon::from_rgba(px, G, G).ok()
}

pub fn bauen(ctx: &egui::Context) -> Option<Menueleiste> {
    let menue = Menu::new();
    let eintrag = |id: &str, text: &str| MenuItem::with_id(id, t(text), true, None);
    menue.append(&eintrag("oeffnen", "Signalbox öffnen")).ok()?;
    menue.append(&PredefinedMenuItem::separator()).ok()?;
    for (i, name) in ["Übersicht", "Projekte", "Eingang"].into_iter().enumerate() {
        menue.append(&eintrag(&(i + 1).to_string(), name)).ok()?;
    }
    menue.append(&PredefinedMenuItem::separator()).ok()?;
    menue.append(&eintrag("beenden", "Beenden")).ok()?;

    let (tx, gewaehlt) = std::sync::mpsc::channel();
    let wecker = ctx.clone();
    MenuEvent::set_event_handler(Some(Arc::new(move |e: MenuEvent| {
        let _ = tx.send(e.id.0.clone());
        wecker.request_repaint();
    })));
    let symbol = TrayIconBuilder::new()
        .with_menu(Box::new(menue))
        .with_icon(symbol()?)
        .with_icon_as_template(true)
        .with_tooltip("Chico Signalbox")
        .build()
        .ok()?;
    Some(Menueleiste { _symbol: symbol, gewaehlt })
}

impl Menueleiste {
    /// Was im Menü angeklickt wurde: holt das Fenster nach vorn und sagt, wohin es gehen soll.
    pub fn abholen(&self, ctx: &egui::Context) -> Option<Ziel> {
        let mut ziel = None;
        while let Ok(id) = self.gewaehlt.try_recv() {
            if id == "beenden" {
                ctx.send_viewport_cmd(egui::ViewportCommand::Close);
                continue;
            }
            ctx.send_viewport_cmd(egui::ViewportCommand::Minimized(false));
            ctx.send_viewport_cmd(egui::ViewportCommand::Visible(true));
            ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
            ziel = id.parse().ok().map(Ziel::Seite).or(ziel);
        }
        ziel
    }
}
