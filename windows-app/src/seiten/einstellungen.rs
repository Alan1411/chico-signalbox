// Einstellungen (web/seiten/einstellungen.js): diese App, Zugang und Sicherungen (erst nach dem Entsperren), PC-Brücke,
// VPS-Claude, Farbschema, Token-Limits, Zwischenablage, Pfade. Noch nicht dabei: Preise pro Modell, KI-Farben, Sicherung herunter-/hochladen.
use super::txt;
use crate::app::{sperre, Kontext};
use crate::format::{datum, datum_zeit, zahl};
use crate::speicher::Design;
use crate::sprache::{t, SPRACHEN};
use crate::theme;
use crate::tresor;
use eframe::egui::{self, RichText, Ui};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

const KIS: [(&str, &str); 3] = [("claude", "Claude"), ("codex", "Codex"), ("antigravity", "Antigravity")];

#[derive(Default)]
pub struct Zustand {
    limits: Option<Vec<[String; 2]>>,
    zw_aktiv: Option<bool>,
    zw_max: Option<String>,
    zw_apps: Option<String>,
    pfade: Option<Vec<String>>,
    durchsicht_entwurf: Option<u8>,
    farben_entwurf: Option<[[u8; 3]; 2]>,
    look_farbe_entwurf: Option<[[u8; 3]; 2]>,
    durchsicht_server: u8,
    update_laeuft: Arc<AtomicBool>,
    // Sicherheit
    sicherheit: Arc<Mutex<Option<Value>>>,
    sicherheit_angefordert: bool,
    ntfy_entwurf: Option<String>,
    risiko_fragen: bool,
    // Remote-Desktop einrichten
    ssh_ziel: Option<String>,
    rdp_ergebnis: Arc<Mutex<Option<Result<String, String>>>>,
    rdp_laeuft: Arc<AtomicBool>,
    // Zugang
    zugang: Arc<Mutex<Option<Value>>>,
    zugang_angefordert: bool,
    neuer_schluessel: Arc<Mutex<Option<String>>>,
    schluessel_name: String,
    zweistufig: Option<String>,
    // Chat auf der Login-Seite
    chat: crate::gastchat::Verwaltung,
    // Sicherungen
    sicherungen: Arc<Mutex<Option<Value>>>,
    sicherungen_angefordert: bool,
    sichern_laeuft: Arc<AtomicBool>,
    // Designs einfügen: Bericht des Servers (Datei, Art, Text)
    design_bericht: Arc<Mutex<Vec<(String, String, String)>>>,
    design_laeuft: Arc<AtomicBool>,
}

fn patch(k: &Kontext, p: Value, text: &'static str) {
    let toasts = k.toasts.clone();
    k.aktion_dann("einstellungen.update", json!({ "patch": p }), move |_| toasts.zeige(t(text)));
}

/// Knopf „Designs einfügen“: Ordner wählen, alle .json darin an den Server schicken (er prüft und speichert), Bericht anzeigen
fn designs_einfuegen(ui: &mut Ui, k: &Kontext, z: &mut Zustand, aktuell: &str) {
    ui.horizontal_wrapped(|ui| {
        let laeuft = z.design_laeuft.load(Ordering::Relaxed);
        if ui.add_enabled(!laeuft, egui::Button::new(t("Designs einfügen"))).clicked() {
            if let Some(ordner) = rfd::FileDialog::new().set_title(t("Ordner mit Design-Dateien (.json) wählen")).pick_folder() {
                z.design_laeuft.store(true, Ordering::Relaxed);
                let (bericht, laeuft, toasts) = (z.design_bericht.clone(), z.design_laeuft.clone(), k.toasts.clone());
                k.aufruf(
                    move |api| Ok(crate::design_datei::importieren(api, &ordner)),
                    move |r| {
                        laeuft.store(false, Ordering::Relaxed);
                        match r {
                            Ok(b) => *bericht.lock().unwrap_or_else(|e| e.into_inner()) = b,
                            Err(e) => toasts.zeige(e),
                        }
                    },
                );
            }
        }
        let eigen = theme::looks().iter().skip(10).any(|l| l.id == aktuell);
        if eigen && theme::knopf(ui, "Dieses Design entfernen").clicked() {
            let id = aktuell.to_string();
            k.aufruf(
                move |api| { api.post("/api/designs/loeschen", &json!({ "id": id }))?; crate::design_datei::vom_server_laden(api) },
                |_| {},
            );
            patch(k, json!({ "look": "werkstatt" }), "Design entfernt");
        }
        ui.label(theme::klein(t("Die Dateien werden auf dem Server gespeichert und gelten dann auf allen Geräten.")));
    });
    let b = z.design_bericht.lock().unwrap_or_else(|e| e.into_inner());
    for (datei, art, text) in b.iter() {
        let was = match art.as_str() { "uebernommen" => "übernommen", "umbenannt" => "übernommen, umbenannt", _ => "übersprungen" };
        ui.label(theme::klein(format!("{datei}: {} – {text}", t(was))));
    }
}

fn fehler_logs(ui: &mut Ui, k: &Kontext) {
    theme::karte(ui, "Fehler-Logs", |_| {}, |ui| {
        ui.label(theme::klein(t("Die App schreibt immer mit, was passiert: geöffnete Seiten, Anfragen, Verbindung, Updates, Fehler und Abstürze, nie Inhalte. Der Knopf speichert alles als eine Datei in den Downloads: App, PC-Brücke und Server. Passwörter und Tokens werden entfernt, Dateinamen können vorkommen: kurz durchsehen, bevor du sie weitergibst.")));
        ui.add_space(4.0);
        if theme::knopf(ui, "Logs speichern").clicked() {
            let (api, toasts) = (k.api.clone(), k.toasts.clone());
            crate::app::hintergrund(&k.ctx, move || {
                let ziel = super::logs_ziel();
                match crate::fehlerlog::sammeln(&api, &ziel) {
                    Ok(()) => { toasts.zeige(t(&format!("Gespeichert: {}", ziel.display()))); crate::fehlerlog::zeigen(&ziel); }
                    Err(e) => toasts.fehler(e),
                }
            });
        }
    });
}

fn deinstallieren(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    theme::karte(ui, "Deinstallieren", |_| {}, |ui| {
        ui.label(theme::klein(t("Entfernt App, Einstellungen, Anmeldung und PC-Brücke von diesem Rechner. Deine Daten auf dem Server bleiben.")));
        ui.add_space(4.0);
        ui.horizontal(|ui| {
            if super::zweistufig(ui, &mut z.zweistufig, "deinstallieren", "Deinstallieren", "Wirklich deinstallieren") {
                let (api, toasts, ctx) = (k.api.clone(), k.toasts.clone(), k.ctx.clone());
                crate::app::hintergrund(&k.ctx, move || {
                    let _ = api.post("/api/logout", &json!({})); // diese Sitzung auf dem Server beenden
                    match crate::deinstallieren::starten() {
                        Ok(()) => ctx.send_viewport_cmd(egui::ViewportCommand::Close),
                        Err(e) => toasts.fehler(t(&e)),
                    }
                });
            }
        });
    });
}

pub fn zeige(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    if let Some(f) = k.d.fehler.get("einstellungen") { theme::fehlerbox(ui, f); }
    let e = k.d.einstellungen.clone();

    theme::karte(ui, "Diese App", |_| {}, |ui| {
        ui.label(t(&format!("Version {}", crate::update::VERSION)));
        ui.label(theme::klein(t(&format!("Server: {}", k.api.basis))));
        if cfg!(any(windows, target_os = "macos")) { ui.label(theme::klein(t("Die App prüft regelmäßig, ob es eine neuere Version gibt. Mit dem Knopf suchst du sofort und installierst sie."))); }
        ui.add_space(4.0);
        let laeuft = z.update_laeuft.load(Ordering::Relaxed);
        if cfg!(any(windows, target_os = "macos")) && ui.add_enabled(!laeuft, egui::Button::new(t(if laeuft { "Suche nach Updates …" } else { "Nach Update suchen und installieren" }))).clicked() {
            z.update_laeuft.store(true, Ordering::Relaxed);
            let (basis, toasts, l) = (k.api.basis.to_string(), k.toasts.clone(), z.update_laeuft.clone());
            crate::app::hintergrund(&k.ctx, move || {
                // installieren kehrt nur bei einem Fehler zurück: sonst startet die neue Version
                match crate::update::pruefen(&basis).and_then(|m| m.map(|m| crate::update::installieren(&m)).transpose()) {
                    Ok(_) => toasts.zeige(t("Du hast schon die neueste Version.")),
                    Err(e) => toasts.fehler(t(&e)),
                }
                l.store(false, Ordering::Relaxed);
            });
        }
        ui.add_space(4.0);
        if theme::knopf(ui, "Abmelden").clicked() { k.abgemeldet.store(true, Ordering::Relaxed); }
    });
    ui.add_space(10.0);
    fehler_logs(ui, k);
    ui.add_space(10.0);

    tresor::gate(ui, k, "Zugang", "Hier legst du API-Schlüssel an und meldest Geräte ab.", |ui, k| zugang(ui, k, z));
    ui.add_space(10.0);

    tresor::gate(ui, k, "Sicherheit", "Terminal, Remote-Desktop, Handy-Meldungen und die Windows-App ein- oder ausschalten.", |ui, k| sicherheit(ui, k, z));
    ui.add_space(10.0);

    tresor::gate(ui, k, "Chat auf der Login-Seite", "PIN setzen und Nachrichten verwalten.", |ui, k| crate::gastchat::verwaltung(ui, k, &mut z.chat));
    ui.add_space(10.0);

    if cfg!(windows) && !crate::bruecke::ist_lokal(&k.api.basis) {
        remotedesktop(ui, k, z);
        ui.add_space(10.0);
    }

    // PC-Brücke und VPS-Claude
    if let Some(b) = k.d.bruecke.as_ref().filter(|b| b.get("lokal").and_then(Value::as_bool) != Some(true)) {
        ui.columns(2, |sp| {
            theme::karte(&mut sp[0], "PC-Brücke", |_| {}, |ui| {
                let verbunden = b.get("verbunden").and_then(Value::as_bool) == Some(true);
                theme::abzeichen(ui, if verbunden { "verbunden" } else { "nicht verbunden" }, if verbunden { theme::p().ok } else { theme::p().text3 });
                ui.label(theme::klein(if verbunden { t(&format!("{} seit {}", txt(b, "name"), datum_zeit(&txt(b, "seit")))) } else { t(if cfg!(windows) { "Am PC start.bat starten (Desktop-Verknüpfung „Chico Signalbox“)." } else { "Auf diesem Rechner die PC-Brücke einrichten." }) }));
                ui.label(theme::klein(t(if cfg!(windows) { "Die Brücke liefert die Token-Zahlen, die Zwischenablage und Git vom PC." } else { "Die Brücke liefert die Token-Zahlen und Git von diesem Rechner." })));
                if theme::knopf(ui, "PC-Brücke einrichten").clicked() { crate::bruecke::NOCHMAL.store(true, std::sync::atomic::Ordering::Relaxed); }
            });
            theme::karte(&mut sp[1], "VPS-Claude", |_| {}, |ui| {
                let modus = e.get("vpsClaude").and_then(Value::as_str).unwrap_or("pcAus").to_string();
                ui.horizontal(|ui| {
                    for (id, name) in [("aus", "Aus"), ("pcAus", "Nur wenn der PC aus ist"), ("immer", "Immer")] {
                        if theme::wahl(ui, modus == id, name).clicked() && modus != id { patch(k, json!({ "vpsClaude": id }), "VPS-Claude umgestellt"); }
                    }
                });
                ui.label(theme::klein(t("Claude auf dem VPS arbeitet neue Eingangs-Punkte ab. Verbraucht dein Claude-Limit.")));
            });
        });
        ui.add_space(10.0);
    }

    ui.columns(2, |sp| {
        // Darstellung: Sprache, Farbschema, Signalfarbe, Durchsicht
        let design = Design::aus_einstellungen(&e);
        if design.durchsicht != z.durchsicht_server {
            z.durchsicht_server = design.durchsicht;
            z.durchsicht_entwurf = None;
            theme::durchsicht_vorschau_setzen(None);
        }
        theme::karte(&mut sp[0], "Darstellung", |_| {}, |ui| {
            ui.horizontal_wrapped(|ui| {
                ui.label(t("Sprache"));
                for (id, name) in SPRACHEN {
                    if theme::wahl_roh(ui, design.sprache == id, name).clicked() && design.sprache != id {
                        patch(k, json!({ "sprache": id }), "Sprache gespeichert");
                    }
                }
            });
            // Ganze Designs (wie in der Web-App). Farbschema, Schrift, Signalfarbe und eigene Farben gehören nur zur Abfahrtstafel.
            ui.add_space(8.0);
            ui.label(theme::klein(t("Designs")));
            ui.horizontal_wrapped(|ui| {
                for l in theme::looks() {
                    if theme::look_kachel(ui, l, design.look == l.id).clicked() && design.look != l.id {
                        patch(k, json!({ "look": l.id }), "Design gewechselt");
                    }
                }
            });
            ui.add_space(6.0);
            designs_einfuegen(ui, k, z, &design.look);
            ui.add_space(6.0);
            // Navigation (oben, links, rechts, unten) und Schneefall gelten für jedes Design
            ui.horizontal_wrapped(|ui| {
                ui.label(t("Navigation"));
                for (id, name) in [("oben", "Oben"), ("links", "Links"), ("rechts", "Rechts"), ("unten", "Unten")] {
                    if theme::wahl(ui, design.navigation == id, name).clicked() && design.navigation != id {
                        patch(k, json!({ "navigation": id }), name);
                    }
                }
            });
            ui.add_space(4.0);
            ui.horizontal_wrapped(|ui| {
                ui.label(t("Schneefall"));
                if design.look == "winter" {
                    ui.label(theme::klein(t("Beim Design Winter schneit es immer.")));
                } else {
                    for (an, name) in [(false, "Aus"), (true, "An")] {
                        if theme::wahl(ui, design.schnee == an, name).clicked() && design.schnee != an {
                            patch(k, json!({ "schnee": an }), "Schneefall");
                        }
                    }
                }
            });
            ui.add_space(6.0);
            let tafel = design.look == "tafel";
            if !tafel {
                // Eigene Signal- und Schriftfarbe je Design (Einstellung lookFarben, wie in der Web-App): Original, Vorschlag oder frei gewählt
                let hex = |c: egui::Color32| format!("#{:02x}{:02x}{:02x}", c.r(), c.g(), c.b());
                let roh = |c: egui::Color32| [c.r(), c.g(), c.b()];
                let (_, l) = theme::look_nach_id(&design.look);
                let speichern = |k: &Kontext, akzent: &str, schrift: &str| {
                    patch(k, json!({ "lookFarben": { (design.look.clone()): { "akzent": akzent, "schrift": schrift } } }), "Darstellung gespeichert");
                };
                let mut frei = z.look_farbe_entwurf.unwrap_or_else(|| [
                    theme::hex_farbe(&design.look_akzent).unwrap_or_else(|| roh(l.pal.accent)),
                    theme::hex_farbe(&design.look_schrift).unwrap_or_else(|| roh(l.pal.text)),
                ]);
                let vorher = frei;
                for (zeile, name, liste, jetzt) in [(0, "Signalfarbe", &theme::AKZENTE, &design.look_akzent), (1, "Schriftfarbe", &theme::SCHRIFTFARBEN, &design.look_schrift)] {
                    ui.add_space(4.0);
                    ui.horizontal_wrapped(|ui| {
                        ui.label(t(name));
                        let neu = |w: String| if zeile == 0 { (w, design.look_schrift.clone()) } else { (design.look_akzent.clone(), w) };
                        let mut wahl = None;
                        if theme::wahl(ui, jetzt.is_empty(), "Original").clicked() && !jetzt.is_empty() { wahl = Some(neu(String::new())); }
                        for (_, text, farbe) in liste.iter() {
                            let w = hex(*farbe);
                            if theme::wahl_punkt(ui, *jetzt == w, *farbe, text).clicked() && *jetzt != w { wahl = Some(neu(w)); }
                        }
                        ui.color_edit_button_srgb(&mut frei[zeile]);
                        if let Some((a, s)) = wahl {
                            z.look_farbe_entwurf = None;
                            speichern(k, &a, &s);
                        }
                    });
                }
                if frei != vorher { z.look_farbe_entwurf = Some(frei); }
                if let Some(f) = z.look_farbe_entwurf {
                    ui.horizontal(|ui| {
                        if theme::knopf_klein(ui, "Übernehmen").clicked() {
                            z.look_farbe_entwurf = None;
                            let farbe = |i: usize, alt: &str, basis: egui::Color32| if alt.is_empty() && f[i] == roh(basis) { String::new() } else { hex(egui::Color32::from_rgb(f[i][0], f[i][1], f[i][2])) };
                            speichern(k, &farbe(0, &design.look_akzent, l.pal.accent), &farbe(1, &design.look_schrift, l.pal.text));
                        }
                    });
                }
            }
            if tafel {
                ui.add_space(4.0);
                ui.horizontal_wrapped(|ui| {
                    ui.label(t("Farbschema"));
                    for (id, name) in theme::SCHEMEN {
                        if theme::wahl(ui, design.theme == id, name).clicked() && design.theme != id {
                            patch(k, json!({ "theme": id }), name);
                        }
                    }
                });
                ui.add_space(4.0);
                ui.horizontal_wrapped(|ui| {
                    ui.label(t("Schriftart"));
                    for (id, name) in theme::SCHRIFTEN {
                        if theme::wahl(ui, design.schrift == id, name).clicked() && design.schrift != id {
                            patch(k, json!({ "schrift": id }), name);
                        }
                    }
                });
                ui.add_space(4.0);
                ui.horizontal_wrapped(|ui| {
                    ui.label(t("Signalfarbe"));
                    for (id, name, farbe) in theme::AKZENTE {
                        if theme::wahl_punkt(ui, design.akzent == id, farbe, name).clicked() && design.akzent != id {
                            patch(k, json!({ "akzent": id }), name);
                        }
                    }
                });
            }
            ui.add_space(4.0);
            ui.horizontal(|ui| {
                ui.label(t("Durchsicht"));
                let mut d = z.durchsicht_entwurf.unwrap_or(design.durchsicht);
                let r = ui.add(egui::Slider::new(&mut d, 0..=70).step_by(5.0).suffix(" %"));
                if r.dragged() {
                    z.durchsicht_entwurf = Some(d);
                    theme::durchsicht_vorschau_setzen(Some(d));
                } else if r.drag_stopped() || r.changed() {
                    if d != design.durchsicht {
                        z.durchsicht_entwurf = Some(d);
                        theme::durchsicht_vorschau_setzen(Some(d));
                        patch(k, json!({ "durchsicht": d }), "Darstellung gespeichert");
                    } else {
                        z.durchsicht_entwurf = None;
                        theme::durchsicht_vorschau_setzen(None);
                    }
                }
            });
            // Eigene Farben: erst „Übernehmen“ speichert
            if !tafel { return; }
            ui.add_space(4.0);
            let hex = |c: [u8; 3]| format!("#{:02x}{:02x}{:02x}", c[0], c[1], c[2]);
            let jetzt = |c: egui::Color32| [c.r(), c.g(), c.b()];
            let mut farben = z.farben_entwurf.unwrap_or_else(|| [
                theme::hex_farbe(&design.schriftfarbe).unwrap_or_else(|| jetzt(theme::p().text)),
                theme::hex_farbe(&design.grundfarbe).unwrap_or_else(|| jetzt(theme::p().bg.to_opaque())),
            ]);
            let vorher = farben;
            ui.horizontal_wrapped(|ui| {
                ui.label(t("Schriftfarbe"));
                ui.color_edit_button_srgb(&mut farben[0]);
                ui.label(t("Hintergrundfarbe"));
                ui.color_edit_button_srgb(&mut farben[1]);
            });
            if farben != vorher { z.farben_entwurf = Some(farben); }
            ui.horizontal_wrapped(|ui| {
                if z.farben_entwurf.is_some() && theme::knopf_klein(ui, "Übernehmen").clicked() {
                    z.farben_entwurf = None;
                    // nur die Farbe setzen, die angefasst wurde oder schon eigen war
                    let wert = |i: usize, alt: &str, basis: egui::Color32| if alt.is_empty() && farben[i] == jetzt(basis) { String::new() } else { hex(farben[i]) };
                    let fest = theme::palette_fuer(&design.theme, &design.akzent);
                    patch(k, json!({ "schriftfarbe": wert(0, &design.schriftfarbe, fest.text), "grundfarbe": wert(1, &design.grundfarbe, fest.bg) }), "Darstellung gespeichert");
                }
                if (!design.schriftfarbe.is_empty() || !design.grundfarbe.is_empty()) && theme::knopf_klein(ui, "Standardfarben").clicked() {
                    z.farben_entwurf = None;
                    patch(k, json!({ "schriftfarbe": "", "grundfarbe": "" }), "Darstellung gespeichert");
                }
            });
        });
        // Zwischenablage
        let zw = e.get("zwischenablage").cloned().unwrap_or_default();
        let mut aktiv = z.zw_aktiv.take().unwrap_or_else(|| zw.get("aktiv").and_then(Value::as_bool).unwrap_or(true));
        let mut max = z.zw_max.take().unwrap_or_else(|| zw.get("max").and_then(Value::as_f64).map(|m| m.to_string()).unwrap_or_else(|| "1000".into()));
        let mut gespeichert = false;
        let mut apps = z.zw_apps.take().unwrap_or_else(|| zw.get("ausgeschlosseneApps").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join("\n")).unwrap_or_default());
        theme::karte(&mut sp[1], "Zwischenablage", |_| {}, |ui| {
            ui.checkbox(&mut aktiv, t("Wächter aktiv (speichert, was du kopierst)"));
            ui.label(theme::klein(t("Höchstens so viele Einträge (gepinnte zählen nicht)")));
            ui.add(egui::TextEdit::singleline(&mut max).desired_width(120.0));
            ui.label(theme::klein(t("Ausgeschlossene Apps (Programmname, einer pro Zeile)")));
            ui.add(egui::TextEdit::multiline(&mut apps).desired_rows(4).desired_width(f32::INFINITY).font(egui::TextStyle::Monospace));
            if theme::primaer(ui, "Speichern").clicked() {
                let liste: Vec<&str> = apps.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
                patch(k, json!({ "zwischenablage": { "aktiv": aktiv, "max": max.trim().parse::<u32>().unwrap_or(1000).max(10), "ausgeschlosseneApps": liste } }), "Zwischenablage gespeichert");
                gespeichert = true;
            }
        });
        if !gespeichert { z.zw_aktiv = Some(aktiv); z.zw_max = Some(max); z.zw_apps = Some(apps); }
    });
    ui.add_space(10.0);

    // Token-Limits
    let lim = e.get("limits").cloned().unwrap_or_default();
    let mut limits = z.limits.take().unwrap_or_else(|| KIS.iter().map(|(id, _)| ["tag", "woche"].map(|a| lim.get(*id).and_then(|l| l.get(a)).and_then(Value::as_f64).map(|n| zahl(n)).unwrap_or_default())).collect());
    let mut limits_gespeichert = false;
    theme::karte(ui, "Token-Limits", |_| {}, |ui| {
        ui.label(theme::klein(t("Warnung ab 80 % (gelb) und 100 % (rot). Leer = kein Limit. Woche = Montag bis heute.")));
        egui::Grid::new("limits").spacing([16.0, 6.0]).show(ui, |ui| {
            ui.label(""); ui.label(theme::klein(t("Tageslimit"))); ui.label(theme::klein(t("Wochenlimit"))); ui.end_row();
            for (i, (id, name)) in KIS.iter().enumerate() {
                ui.horizontal(|ui| { theme::wer_punkt(ui, id); ui.label(*name); });
                for a in 0..2 { ui.add(egui::TextEdit::singleline(&mut limits[i][a]).hint_text(t("kein Limit")).desired_width(150.0)); }
                ui.end_row();
            }
        });
        if theme::primaer(ui, "Speichern").clicked() {
            let zahl_oder_null = |s: &str| s.replace('.', "").trim().parse::<f64>().ok().filter(|n| *n > 0.0);
            let mut o = serde_json::Map::new();
            for (i, (id, _)) in KIS.iter().enumerate() { o.insert(id.to_string(), json!({ "tag": zahl_oder_null(&limits[i][0]), "woche": zahl_oder_null(&limits[i][1]) })); }
            patch(k, json!({ "limits": Value::Object(o) }), "Limits gespeichert");
            limits_gespeichert = true;
        }
    });
    if !limits_gespeichert { z.limits = Some(limits); }
    ui.add_space(10.0);

    // Pfade
    let p = e.get("pfade").cloned().unwrap_or_default();
    let mut pfade = z.pfade.take().unwrap_or_else(|| vec![
        p.get("projektordner").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join("\n")).unwrap_or_default(),
        txt(&p, "obsidianVault"), txt(&p, "claudeLogs"), txt(&p, "codexLogs"), txt(&p, "agyLogs"),
    ]);
    let mut pfade_gespeichert = false;
    theme::karte(ui, "Pfade", |_| {}, |ui| {
        for (i, (name, hilfe)) in [("Projektordner (einer pro Zeile)", ""), ("Obsidian-Vault", ""), ("Claude-Code-Logs", "Ordner mit den .jsonl-Dateien (~/.claude/projects)"), ("Codex-Logs", "~/.codex/sessions"), ("Antigravity-Daten", "~/.gemini/antigravity-cli")].into_iter().enumerate() {
            ui.label(theme::klein(if hilfe.is_empty() { t(name) } else { format!("{}  ·  {}", t(name), t(hilfe)) }));
            if i == 0 { ui.add(egui::TextEdit::multiline(&mut pfade[i]).desired_rows(2).desired_width(f32::INFINITY).font(egui::TextStyle::Monospace)); }
            else { ui.add(egui::TextEdit::singleline(&mut pfade[i]).desired_width(f32::INFINITY).font(egui::TextStyle::Monospace)); }
        }
        if theme::primaer(ui, "Speichern").clicked() {
            let ordner: Vec<&str> = pfade[0].lines().map(str::trim).filter(|l| !l.is_empty()).collect();
            patch(k, json!({ "pfade": { "projektordner": ordner, "obsidianVault": pfade[1], "claudeLogs": pfade[2], "codexLogs": pfade[3], "agyLogs": pfade[4] } }), "Pfade gespeichert – Token-Daten werden neu eingelesen");
            pfade_gespeichert = true;
        }
    });
    if !pfade_gespeichert { z.pfade = Some(pfade); }
    ui.add_space(10.0);

    tresor::gate(ui, k, "Sicherungen", "Sicherungen enthalten alle deine Daten und lassen sich zurückspielen.", |ui, k| sicherungen(ui, k, z));
    ui.add_space(10.0);
    deinstallieren(ui, k, z);
}

fn zugang(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    let laden = |k: &Kontext, slot: Arc<Mutex<Option<Value>>>| k.aufruf(|a| a.get("/api/zugang"), move |j| *sperre(&slot) = Some(j));
    if !z.zugang_angefordert { z.zugang_angefordert = true; laden(k, z.zugang.clone()); }
    let Some(d) = sperre(&z.zugang).clone() else { ui.label(theme::klein(t("Lade …"))); return };
    if d.get("lokal").and_then(Value::as_bool) == Some(true) { return; }
    let ich = txt(&d, "ich");
    let schluessel = sperre(&z.neuer_schluessel).clone();
    theme::karte(ui, "Zugang", |_| {}, |ui| {
        ui.horizontal_wrapped(|ui| {
            ui.add(egui::TextEdit::singleline(&mut z.schluessel_name).hint_text(t("Name für den Schlüssel, z. B. PC-Brücke")).desired_width(260.0));
            if theme::primaer(ui, "API-Schlüssel erzeugen").clicked() && !z.schluessel_name.trim().is_empty() {
                let (slot, neu, zugang_slot) = (z.neuer_schluessel.clone(), json!({ "name": z.schluessel_name.trim() }), z.zugang.clone());
                let api = k.api.clone();
                k.aufruf(move |a| a.post("/api/zugang/schluessel", &neu), move |j| {
                    *sperre(&slot) = Some(txt(&j, "schluessel"));
                    if let Ok(d) = api.get("/api/zugang") { *sperre(&zugang_slot) = Some(d); }
                });
                z.schluessel_name.clear();
            }
            if super::zweistufig(ui, &mut z.zweistufig, "alle", "Überall abmelden", "Alle anderen Geräte abmelden") {
                let (api, zugang_slot) = (k.api.clone(), z.zugang.clone());
                k.aufruf(move |a| a.post("/api/zugang/alle-abmelden", &json!({})), move |_| { if let Ok(d) = api.get("/api/zugang") { *sperre(&zugang_slot) = Some(d); } });
            }
        });
        if let Some(s) = schluessel {
            ui.add_space(6.0);
            theme::hinweisbox(ui, "Neuer Schlüssel. Er wird nur jetzt angezeigt: gleich in die .env am PC eintragen (KZ_SCHLUESSEL=…).");
            ui.horizontal(|ui| {
                ui.label(RichText::new(&s).family(theme::mono()));
                if theme::knopf_klein(ui, "Kopieren").clicked() { ui.ctx().copy_text(s.clone()); }
                if theme::knopf_klein(ui, "Ausblenden").clicked() { *sperre(&z.neuer_schluessel) = None; }
            });
        }
        ui.add_space(6.0);
        egui::Grid::new("sitzungen").striped(true).spacing([18.0, 6.0]).show(ui, |ui| {
            for h in ["Name", "Art", "Zuletzt benutzt", "Läuft ab", ""] { ui.label(theme::klein(t(h))); }
            ui.end_row();
            for x in d.get("sitzungen").and_then(Value::as_array).into_iter().flatten() {
                let id = txt(x, "id");
                ui.horizontal(|ui| {
                    ui.label(txt(x, "name"));
                    if id == ich { theme::abzeichen(ui, "dieses Gerät", theme::p().ok); }
                    if x.get("dauerhaft").and_then(Value::as_bool) == Some(true) { theme::abzeichen(ui, "dauerhaft entsperrt", theme::p().warn); }
                });
                ui.label(match txt(x, "art").as_str() { "browser" => t("Browser"), "app" => t("App"), "schluessel" => t("API-Schlüssel"), a => a.to_string() });
                ui.label(datum_zeit(&txt(x, "zuletzt")));
                ui.label(if txt(x, "ablauf").is_empty() { t("nie") } else { datum(&txt(x, "ablauf")) });
                let (text, sicher) = if txt(x, "art") == "schluessel" { ("Widerrufen", "Wirklich widerrufen") } else { ("Abmelden", "Wirklich abmelden") };
                if super::zweistufig(ui, &mut z.zweistufig, &id, text, sicher) {
                    let (api, zugang_slot, body) = (k.api.clone(), z.zugang.clone(), json!({ "id": id }));
                    k.aufruf(move |a| a.post("/api/zugang/widerrufen", &body), move |_| { if let Ok(d) = api.get("/api/zugang") { *sperre(&zugang_slot) = Some(d); } });
                }
                ui.end_row();
            }
        });
    });
}

fn sicherheit(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    if !z.sicherheit_angefordert {
        z.sicherheit_angefordert = true;
        let slot = z.sicherheit.clone();
        k.aufruf(|a| a.get("/api/sicherheit"), move |j| *sperre(&slot) = Some(j));
    }
    let Some(s) = sperre(&z.sicherheit).clone() else {
        ui.label(theme::klein(t("Lade …")));
        if theme::knopf_klein(ui, "Neu laden").clicked() { z.sicherheit_angefordert = false; }
        return;
    };
    let setze = |k: &Kontext, slot: Arc<Mutex<Option<Value>>>, patch: Value| {
        let toasts = k.toasts.clone();
        k.aufruf(move |a| a.post("/api/sicherheit", &patch), move |j| { *sperre(&slot) = Some(j); toasts.zeige(t("Gespeichert")); });
    };
    let an = |name: &str| s.get(name).and_then(Value::as_bool) == Some(true);
    theme::karte(ui, "Sicherheit", |_| {}, |ui| {
        let mut fern = an("fern") || z.risiko_fragen;
        if ui.checkbox(&mut fern, t("Terminal und Remote-Desktop (auf eigenes Risiko)")).changed() {
            if fern { z.risiko_fragen = true; } else { z.risiko_fragen = false; setze(k, z.sicherheit.clone(), json!({ "fern": false })); }
        }
        if z.risiko_fragen {
            theme::hinweisbox(ui, "Auf eigenes Risiko: Wer in dein Konto kommt, kann damit Befehle auf deinem Server ausführen und deinen PC fernsteuern. Wirklich einschalten?");
            ui.horizontal(|ui| {
                if theme::primaer(ui, "Ja, auf eigenes Risiko").clicked() { z.risiko_fragen = false; setze(k, z.sicherheit.clone(), json!({ "fern": true })); }
                if theme::knopf(ui, "Abbrechen").clicked() { z.risiko_fragen = false; }
            });
        }
        ui.label(theme::klein(t("Gibt es nur mit eigener Domain auf einem Linux-Server.")));
        for (name, text) in [("hello", "Hello Claude und Chats"), ("dauerhaft", "Windows-App dauerhaft entsperrt")] {
            let mut wert = an(name);
            if ui.checkbox(&mut wert, t(text)).changed() { setze(k, z.sicherheit.clone(), json!({ name: wert })); }
        }
        ui.add_space(4.0);
        ui.horizontal_wrapped(|ui| {
            ui.label(t("Windows-App muss sich neu anmelden nach"));
            let stunden = s.get("appStunden").and_then(Value::as_u64).unwrap_or(24);
            for (h, name) in [(0, "nie"), (1, "1 Stunde"), (8, "8 Stunden"), (24, "1 Tag"), (168, "7 Tage")] {
                if theme::wahl(ui, stunden == h, name).clicked() && stunden != h { setze(k, z.sicherheit.clone(), json!({ "appStunden": h })); }
            }
        });
        ui.add_space(8.0);
        ui.label(t("Meldungen aufs Handy (ntfy-Adresse)"));
        let gespeichert = txt(&s, "ntfy");
        let mut kanal = z.ntfy_entwurf.clone().unwrap_or_else(|| gespeichert.clone());
        if ui.add(egui::TextEdit::singleline(&mut kanal).hint_text("https://ntfy.sh/dein-geheimer-kanal").desired_width(420.0)).changed() { z.ntfy_entwurf = Some(kanal.clone()); }
        ui.label(theme::klein(t("Installiere die App „ntfy“ am Handy und abonniere denselben Kanal. Wer den Namen kennt, kann mitlesen, deshalb einen langen Zufallsnamen nehmen.")));
        ui.horizontal_wrapped(|ui| {
            if theme::primaer(ui, "Speichern").clicked() { setze(k, z.sicherheit.clone(), json!({ "ntfy": kanal.trim() })); z.ntfy_entwurf = None; }
            if theme::knopf(ui, "Test schicken").clicked() && !gespeichert.is_empty() {
                let toasts = k.toasts.clone();
                k.aufruf(|a| a.post("/api/sicherheit/ntfy-test", &json!({})), move |_| toasts.zeige(t("Testmeldung geschickt")));
            }
        });
    });
}

const PFAD_SKRIPT: &str = "sudo bash ~/chico-signalbox/scripts/vps-rdp-einrichten.sh";

fn befehlszeile(ui: &mut Ui, befehl: &str) {
    ui.add(egui::Label::new(RichText::new(befehl).family(theme::mono())).wrap());
    if theme::knopf_klein(ui, "Kopieren").clicked() { ui.ctx().copy_text(befehl.to_string()); }
}

fn remotedesktop(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    theme::karte(ui, "Remote-Desktop einrichten", |_| {}, |ui| {
        ui.label(theme::klein(t("Vorher unter Sicherheit einschalten. Auf eigenes Risiko.")));
        ui.add_space(6.0);
        ui.label(RichText::new(t("Mein PC")).family(theme::fett()));
        let host = k.api.basis.split("://").nth(1).unwrap_or("").split(['/', ':']).next().unwrap_or("").to_string();
        let mut ziel = z.ssh_ziel.clone().unwrap_or_else(|| format!("benutzer@{host}"));
        ui.label(theme::klein(t("SSH-Anmeldung auf deinem Server (benutzer@server)")));
        if ui.add(egui::TextEdit::singleline(&mut ziel).desired_width(320.0)).changed() { z.ssh_ziel = Some(ziel.clone()); }
        let laeuft = z.rdp_laeuft.load(Ordering::Relaxed);
        if ui.add_enabled(!laeuft, egui::Button::new(t(if laeuft { "Richte ein …" } else { "Mein PC einrichten" }))).clicked() {
            z.rdp_laeuft.store(true, Ordering::Relaxed);
            *sperre(&z.rdp_ergebnis) = None;
            let (slot, l) = (z.rdp_ergebnis.clone(), z.rdp_laeuft.clone());
            let ziel = ziel.trim().to_string();
            crate::app::hintergrund(&k.ctx, move || {
                *sperre(&slot) = Some(crate::bruecke::rdp_einrichten(&crate::bruecke::basisordner(), &ziel));
                l.store(false, Ordering::Relaxed);
            });
        }
        ui.label(theme::klein(t("Schaltet den Remotedesktop an diesem PC ein (Windows fragt nach Administratorrechten) und verbindet die PC-Brücke mit dem Server.")));
        match sperre(&z.rdp_ergebnis).clone() {
            Some(Ok(schluessel)) => {
                theme::hinweisbox(ui, "PC ist vorbereitet. Führe jetzt noch diesen Befehl einmal auf dem Server aus:");
                befehlszeile(ui, &format!("{PFAD_SKRIPT} '{schluessel}'"));
            }
            Some(Err(e)) => theme::fehlerbox(ui, &e),
            None => {}
        }
        ui.add_space(10.0);
        ui.label(RichText::new(t("Server-Desktop")).family(theme::fett()));
        ui.label(theme::klein(t("Diesen Befehl auf dem Server ausführen. Er installiert eine Desktop-Oberfläche, die nur über die Chico Signalbox erreichbar ist.")));
        befehlszeile(ui, &format!("{PFAD_SKRIPT} --desktop"));
    });
}

fn sicherungen(ui: &mut Ui, k: &mut Kontext, z: &mut Zustand) {
    let laden = |k: &Kontext, slot: Arc<Mutex<Option<Value>>>| k.aufruf(|a| a.get("/api/sicherungen"), move |j| *sperre(&slot) = Some(j));
    if !z.sicherungen_angefordert { z.sicherungen_angefordert = true; laden(k, z.sicherungen.clone()); }
    let Some(d) = sperre(&z.sicherungen).clone() else { ui.label(theme::klein(t("Lade …"))); return };
    theme::karte(ui, "Daten sichern", |_| {}, |ui| {
        ui.horizontal(|ui| {
            let laeuft = z.sichern_laeuft.load(Ordering::Relaxed);
            if ui.add_enabled(!laeuft, egui::Button::new(RichText::new(t("Daten sichern (zip)")).family(theme::fett()).color(theme::p().on_accent)).fill(theme::p().accent)).clicked() {
                z.sichern_laeuft.store(true, Ordering::Relaxed);
                let (api, slot, toasts, l) = (k.api.clone(), z.sicherungen.clone(), k.toasts.clone(), z.sichern_laeuft.clone());
                let l2 = l.clone();
                k.aufruf(move |a| a.post("/api/sichern", &json!({})), move |j| {
                    toasts.zeige(t(&format!("Gesichert: {}", txt(&j, "name"))));
                    if let Ok(d) = api.get("/api/sicherungen") { *sperre(&slot) = Some(d); }
                    l.store(false, Ordering::Relaxed);
                });
                let _ = l2; // wird bei einem Fehler nie zurückgesetzt: unten per Zeitablauf nicht nötig, die Seite erzeugt die Kopie beim nächsten Öffnen neu
            }
            ui.label(theme::klein(txt(&d, "ordner")));
        });
        ui.add_space(6.0);
        let liste = d.get("liste").and_then(Value::as_array).cloned().unwrap_or_default();
        if liste.is_empty() { theme::leer(ui, "Noch keine Sicherung. Zusätzlich legt die App vor jedem Schreiben automatisch eine Kopie an."); return; }
        egui::Grid::new("sicherungen_liste").striped(true).spacing([18.0, 6.0]).show(ui, |ui| {
            for h in ["Datei", "Zeit", "Größe", ""] { ui.label(theme::klein(t(h))); }
            ui.end_row();
            for x in &liste {
                let name = txt(x, "name");
                ui.label(RichText::new(&name).family(theme::mono()).size(12.0));
                ui.label(datum_zeit(&txt(x, "zeit")));
                ui.label(format!("{} KB", zahl(x.get("groesse").and_then(Value::as_f64).unwrap_or(0.0) / 1024.0)));
                if super::zweistufig(ui, &mut z.zweistufig, &name, "Wiederherstellen", "Wirklich wiederherstellen (aktueller Stand wird vorher gesichert)") {
                    let (api, slot, toasts, body) = (k.api.clone(), z.sicherungen.clone(), k.toasts.clone(), json!({ "name": name }));
                    k.aufruf(move |a| a.post("/api/wiederherstellen", &body), move |j| {
                        toasts.zeige(t(&format!("Wiederhergestellt. Vorheriger Stand: {}", txt(&j, "vorher"))));
                        if let Ok(d) = api.get("/api/sicherungen") { *sperre(&slot) = Some(d); }
                    });
                }
                ui.end_row();
            }
        });
    });
}
