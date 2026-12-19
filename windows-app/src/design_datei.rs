// Design-Dateien (designs/<id>.json) in einen `Look` umwandeln. Dieselben Regeln wie web/design-modell.js (designPruefen):
// nur Daten, strenge Grenzen, unbekannte Felder werden ignoriert, aus der Datei kommt nie ein Pfad oder Code.
// Doppelte Ids und Namen ordnet der Server beim Import ein (server/designs.js); die App prüft trotzdem selbst, was sie lädt.
use crate::theme::{pal, Effekt, Look, Titelschrift};
use serde_json::Value;

pub const MAX_BYTES: usize = 16 * 1024;
pub const MAX_DATEIEN: usize = 50;
const FARBEN: [&str; 13] = ["bg", "bg2", "card", "card2", "hover", "border", "border2", "text", "text2", "text3", "accent", "accent2", "onAccent"];
const SPRACHEN: [&str; 3] = ["de", "en", "pl"];

fn hex(v: &Value) -> Option<u32> {
    let s = v.as_str()?.strip_prefix('#')?;
    if s.len() != 6 || !s.bytes().all(|b| b.is_ascii_hexdigit()) { return None; }
    u32::from_str_radix(s, 16).ok()
}

fn id_gueltig(id: &str) -> bool {
    let n = id.len();
    (2..=32).contains(&n) && id != "tafel"
        && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !id.starts_with('-')
}

fn anzeige_text(v: Option<&Value>, max: usize) -> Result<Vec<(&'static str, String)>, String> {
    let mut aus = Vec::new();
    let Some(o) = v.and_then(Value::as_object) else { return Ok(aus) };
    for sp in SPRACHEN {
        let Some(t) = o.get(sp) else { continue };
        let s = t.as_str().map(|s| s.split_whitespace().collect::<Vec<_>>().join(" ")).unwrap_or_default();
        if s.is_empty() || s.chars().count() > max || s.chars().any(|c| c.is_control() || "<>\"`\\".contains(c)) {
            return Err(format!("{sp}: leer, zu lang oder mit unerlaubten Zeichen"));
        }
        aus.push((sp, s));
    }
    Ok(aus)
}

fn zahl(o: &Value, k: &str, lo: f64, hi: f64, std: f64) -> Result<f64, String> {
    match o.get(k) {
        None | Some(Value::Null) => Ok(std),
        Some(v) => match v.as_f64() { Some(x) if x >= lo && x <= hi => Ok(x), _ => Err(format!("{k}: Zahl von {lo} bis {hi} erwartet")) },
    }
}
fn schalter(o: &Value, k: &str) -> Result<bool, String> {
    match o.get(k) { None | Some(Value::Null) => Ok(false), Some(Value::Bool(b)) => Ok(*b), _ => Err(format!("{k}: true oder false erwartet")) }
}
fn leak(s: String) -> &'static str { Box::leak(s.into_boxed_str()) }

/// Eine vollständige Design-Datei (so liefert sie der Server) prüfen und als Look aufbauen.
/// Der Look hält seine Texte für die Laufzeit (Designs bleiben, solange die App läuft; es sind wenige und kleine).
pub fn aus_json(roh: &Value) -> Result<Look, String> {
    if !roh.is_object() { return Err("Die Datei ist kein Design".into()); }
    if roh.get("format").and_then(Value::as_i64) != Some(1) { return Err("format: 1 erwartet".into()); }
    let id = roh.get("id").and_then(Value::as_str).unwrap_or("");
    if !id_gueltig(id) { return Err("id: nur a–z, 0–9 und Bindestrich, 2 bis 32 Zeichen".into()); }
    let namen = anzeige_text(roh.get("name"), 40).map_err(|e| format!("name.{e}"))?;
    if namen.is_empty() { return Err("name: mindestens ein Text in de, en oder pl".into()); }
    let stich = anzeige_text(roh.get("stichwort"), 60).map_err(|e| format!("stichwort.{e}"))?;
    let hell = schalter(roh, "hell")?;
    let f = roh.get("farben").filter(|f| f.is_object()).ok_or("farben: Objekt mit Farben erwartet")?;
    let mut w = [0u32; 13];
    for (i, k) in FARBEN.iter().enumerate() {
        w[i] = hex(f.get(*k).ok_or_else(|| format!("farben.{k}: fehlt"))?).ok_or_else(|| format!("farben.{k}: Farbe im Format #rrggbb erwartet"))?;
    }
    let leer = Value::Object(Default::default());
    let t = roh.get("titel").filter(|t| t.is_object()).unwrap_or(&leer);
    // Schriften: dieselben Ids wie SCHRIFT_LISTE in web/design-modell.js
    let erlaubt = || crate::theme::DESIGN_SCHRIFTEN.iter().map(|s| s.0).collect::<Vec<_>>().join(", ");
    let wahl = |o: &Value, k: &str, feld: &str| -> Result<&'static str, String> {
        let roh = o.get(k).and_then(Value::as_str).unwrap_or("geist");
        crate::theme::design_schrift(roh).ok_or_else(|| format!("{feld}: erlaubt sind {}", erlaubt()))
    };
    let schrift = Titelschrift { id: wahl(t, "schrift", "titel.schrift")?, kursiv: schalter(t, "kursiv")? };
    let text_schrift = wahl(roh, "schrift", "schrift")?;
    let groesse = zahl(t, "groesse", 18.0, 44.0, 28.0)?;
    let app = zahl(t, "groesseApp", 16.0, 40.0, (groesse - 2.0).clamp(16.0, 40.0))?;
    let e = roh.get("ecken").filter(|e| e.is_object()).unwrap_or(&leer);
    let klein = zahl(e, "klein", 0.0, 16.0, 4.0)? as u8;
    let normal = zahl(e, "normal", 0.0, 16.0, 6.0)? as u8;
    let pillen = schalter(roh, "pillen")?;
    let x = roh.get("effekt").filter(|x| x.is_object()).unwrap_or(&leer);
    let effekt = match x.get("art").and_then(Value::as_str).unwrap_or("keiner") {
        "keiner" => Effekt::Keiner, "koernung" => Effekt::Koernung, "glut" => Effekt::Glut, "sterne" => Effekt::Sterne,
        "raster" => Effekt::Raster, "winter" => Effekt::Winter, "fusion" => Effekt::Fusion,
        _ => return Err("effekt.art: erlaubt sind keiner, koernung, glut, sterne, raster, winter, fusion".into()),
    };
    let glas = zahl(x, "glas", 0.0, 70.0, 0.0)? as u8;
    let schnee = schalter(x, "schnee")?;
    let de = |l: &[(&'static str, String)]| l.iter().find(|(s, _)| *s == "de").or(l.first()).map(|(_, t)| t.clone()).unwrap_or_default();
    let texte: Vec<(&'static str, &'static str, &'static str)> = SPRACHEN.iter().filter_map(|sp| {
        let n = namen.iter().find(|(s, _)| s == sp)?;
        let s = stich.iter().find(|(s, _)| s == sp).map(|(_, t)| t.clone()).unwrap_or_default();
        Some((*sp, leak(n.1.clone()), leak(s)))
    }).collect();
    Ok(Look {
        id: leak(id.to_string()), name: leak(de(&namen)), vorbild: leak(de(&stich)), hell,
        pal: pal(w[0], w[1], w[2], w[3], w[4], w[5], w[6], w[7], w[8], w[9], w[10], w[11], w[12], hell),
        titel: schrift, schrift: text_schrift, titel_groesse: app as f32, grossbuchstaben: schalter(t, "grossbuchstaben")?,
        rund: if pillen { 14 } else { klein }, rund_karte: normal, effekt, glas, schnee,
        texte: Box::leak(texte.into_boxed_slice()),
    })
}

/// Eigene Designs vom Server holen und in die Liste einsetzen. Gibt zurück, was nicht lesbar war.
pub fn vom_server_laden(api: &crate::api::Api) -> Result<Vec<String>, crate::api::Fehler> {
    let v = api.get("/api/designs")?;
    let liste = v.get("eigene").and_then(Value::as_array).cloned().unwrap_or_default();
    Ok(crate::theme::eigene_setzen(&liste))
}

/// Alle *.json im gewählten Ordner (nicht rekursiv, keine Verknüpfungen) an den Server schicken; er prüft, ordnet doppelte Namen und Ids ein
/// und speichert. Zu große Dateien gehen gar nicht erst raus. Gibt den Bericht des Servers zurück: (Datei, Art, Text).
pub fn importieren(api: &crate::api::Api, ordner: &std::path::Path) -> Result<Vec<(String, String, String)>, String> {
    let mut namen: Vec<std::path::PathBuf> = std::fs::read_dir(ordner).map_err(|e| format!("Ordner nicht lesbar: {e}"))?
        .filter_map(Result::ok)
        .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
        .map(|e| e.path())
        .filter(|p| p.extension().and_then(|x| x.to_str()).is_some_and(|x| x.eq_ignore_ascii_case("json")))
        .collect();
    namen.sort();
    if namen.is_empty() { return Err("Im Ordner liegt keine .json-Datei".into()); }
    let mut dateien = Vec::new();
    for p in namen.iter().take(MAX_DATEIEN + 5) {
        let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("Datei").chars().take(80).collect::<String>();
        let gross = std::fs::metadata(p).map(|m| m.len() as usize > MAX_BYTES).unwrap_or(true);
        if gross { dateien.push(serde_json::json!({ "name": name, "zuGross": true })); continue; }
        match std::fs::read_to_string(p) {
            Ok(text) => dateien.push(serde_json::json!({ "name": name, "text": text })),
            Err(_) => dateien.push(serde_json::json!({ "name": name, "text": "" })),
        }
    }
    let antwort = api.post("/api/designs/import", &serde_json::json!({ "dateien": dateien })).map_err(|e| format!("{e:?}"))?;
    if let Some(liste) = antwort.get("eigene").and_then(Value::as_array) { crate::theme::eigene_setzen(liste); }
    let f = |b: &Value, k: &str| b.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    Ok(antwort.get("bericht").and_then(Value::as_array).map(|l| l.iter().map(|b| (f(b, "datei"), f(b, "art"), f(b, "text"))).collect()).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn gut() -> Value {
        json!({ "format": 1, "id": "mein-design", "name": { "de": "Mein Design", "en": "My design" }, "stichwort": { "de": "Test" },
            "farben": { "bg": "#101010", "bg2": "#101010", "card": "#181818", "card2": "#202020", "hover": "#282828", "border": "#303030", "border2": "#404040",
                "text": "#eeeeee", "text2": "#cccccc", "text3": "#999999", "accent": "#ff0066", "accent2": "#ff4488", "onAccent": "#ffffff" } })
    }

    #[test]
    fn eingebaute_designs_sind_gueltig() {
        let ids: Vec<_> = crate::theme::looks().iter().map(|l| l.id).collect();
        assert!(ids.len() >= 10, "{ids:?}");
        assert!(ids.contains(&"glut") && ids.contains(&"werkstatt") && ids.contains(&"tafel"));
    }

    #[test]
    fn gueltiges_design_wird_gelesen() {
        let l = aus_json(&gut()).unwrap();
        assert_eq!(l.id, "mein-design");
        assert_eq!(l.titel_groesse, 26.0); // ohne groesseApp: groesse (28) − 2
        assert_eq!(l.name_in("en"), "My design");
        assert_eq!(l.name_in("pl"), "Mein Design"); // fehlt die Sprache: Deutsch
        assert_eq!((l.schrift, l.titel.id), ("geist", "geist")); // ohne Angabe: Geist
    }

    #[test]
    fn schriften_wie_im_web() {
        let mut a = gut();
        a["schrift"] = json!("lora");
        a["titel"] = json!({ "schrift": "playfair", "kursiv": true });
        let l = aus_json(&a).unwrap();
        assert_eq!((l.schrift, l.titel.id, l.titel.kursiv), ("lora", "playfair", true));
        // Die Liste muss zu SCHRIFT_LISTE in web/design-modell.js passen
        let web = include_str!("../../web/design-modell.js");
        for (id, ..) in crate::theme::DESIGN_SCHRIFTEN { assert!(web.contains(&format!("['{id}', ")), "{id} fehlt in design-modell.js"); }
        let gruppen = ["Ohne Serifen", "Mit Serifen", "Auffällig", "Handschrift", "Schreibmaschine"];
        let im_web: usize = gruppen.iter().map(|g| web.matches(&format!("', '{g}', ")).count()).sum();
        assert_eq!(im_web, crate::theme::DESIGN_SCHRIFTEN.len());
    }

    #[test]
    fn kaputte_dateien_werden_abgelehnt() {
        let mut faelle: Vec<(Value, &str)> = vec![(json!(null), "kein Design"), (json!([]), "kein Design"), (json!("x"), "kein Design")];
        let mut mit = |f: &dyn Fn(&mut Value), teil: &'static str| { let mut a = gut(); f(&mut a); faelle.push((a, teil)); };
        mit(&|a| a["format"] = json!(2), "format");
        mit(&|a| a["id"] = json!("Gross"), "id");
        mit(&|a| a["id"] = json!("../x"), "id");
        mit(&|a| a["id"] = json!("tafel"), "id");
        mit(&|a| a["name"] = json!({ "de": "<b>x</b>" }), "name");
        mit(&|a| a["name"] = json!({ "xx": "Nur Klingonisch" }), "name");
        mit(&|a| a["farben"]["bg"] = json!("red"), "farben.bg");
        mit(&|a| a["farben"]["bg"] = json!("url(http://x)"), "farben.bg");
        mit(&|a| a["farben"]["bg"] = json!("#fff"), "farben.bg");
        mit(&|a| { a["farben"].as_object_mut().unwrap().remove("card"); }, "farben.card");
        mit(&|a| a["effekt"] = json!({ "art": "laser" }), "effekt.art");
        mit(&|a| a["effekt"] = json!({ "glas": 99 }), "glas");
        mit(&|a| a["titel"] = json!({ "schrift": "comic-sans" }), "titel.schrift");
        mit(&|a| a["titel"] = json!({ "groesse": "30" }), "groesse");
        mit(&|a| a["schrift"] = json!("comic-sans"), "schrift");
        mit(&|a| a["pillen"] = json!("ja"), "pillen");
        for (roh, teil) in faelle {
            let e = aus_json(&roh).err().unwrap_or_else(|| panic!("sollte scheitern: {roh}"));
            assert!(e.contains(teil), "{e} enthält nicht {teil}");
        }
    }
}
