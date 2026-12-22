// Was die App auf dem PC behält: die Server-Adresse und das Anmelde-Token.
// Das Token (ein langes Geheimnis) liegt nie im Klartext auf der Platte, sondern mit der Windows-Datenschutz-API (DPAPI)
// verschlüsselt: nur dieses Windows-Konto kann es wieder lesen. Ordner: %APPDATA%\ChicoSignalbox
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;

fn ordner() -> PathBuf {
    let basis = std::env::var("APPDATA").unwrap_or_else(|_| format!("{}/.config", std::env::var("HOME").unwrap_or_else(|_| ".".into())));
    let p = PathBuf::from(basis).join("ChicoSignalbox");
    let _ = std::fs::create_dir_all(&p);
    p
}

#[cfg(windows)]
fn dpapi(daten: &[u8], verschluesseln: bool) -> Option<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPT_INTEGER_BLOB};
    unsafe {
        let ein = CRYPT_INTEGER_BLOB { cbData: daten.len() as u32, pbData: daten.as_ptr() as *mut u8 };
        let mut aus = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        let ok = if verschluesseln {
            CryptProtectData(&ein, std::ptr::null(), std::ptr::null(), std::ptr::null(), std::ptr::null(), 0, &mut aus)
        } else {
            CryptUnprotectData(&ein, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), 0, &mut aus)
        };
        if ok == 0 || aus.pbData.is_null() {
            return None;
        }
        let v = std::slice::from_raw_parts(aus.pbData, aus.cbData as usize).to_vec();
        LocalFree(aus.pbData as _);
        Some(v)
    }
}
#[cfg(not(windows))]
fn dpapi(daten: &[u8], _verschluesseln: bool) -> Option<Vec<u8>> {
    Some(daten.to_vec()) // Linux/macOS: unverschlüsselt, geschützt nur durch die Dateirechte (token_speichern)
}

pub fn server_lesen() -> String {
    std::fs::read_to_string(ordner().join("server.txt")).ok().map(|s| s.trim().to_string()).unwrap_or_default() // leer: der Anmeldebildschirm fragt danach
}
pub fn server_speichern(adresse: &str) {
    let _ = std::fs::write(ordner().join("server.txt"), adresse.trim());
}
pub fn token_lesen() -> Option<String> {
    let roh = std::fs::read(ordner().join("sitzung.bin")).ok()?;
    String::from_utf8(dpapi(&roh, false)?).ok()
}
pub fn token_speichern(token: &str) {
    if let Some(v) = dpapi(token.as_bytes(), true) {
        let datei = ordner().join("sitzung.bin");
        let _ = std::fs::write(&datei, v);
        #[cfg(unix)]
        let _ = std::fs::set_permissions(&datei, std::os::unix::fs::PermissionsExt::from_mode(0o600));
    }
}
pub fn token_loeschen() {
    let _ = std::fs::remove_file(ordner().join("sitzung.bin"));
}
/// Name unter den Nachfrage-Mails der Bewerbungen: nur auf diesem PC, nicht im Code und nicht auf dem Server
pub fn absender_lesen() -> String {
    std::fs::read_to_string(ordner().join("absender.txt")).map(|s| s.trim().to_string()).unwrap_or_default()
}
pub fn absender_speichern(name: &str) {
    let _ = std::fs::write(ordner().join("absender.txt"), name.trim());
}

/// Das Brücken-Fenster (bruecke.rs) kommt nur einmal; „Nicht mehr fragen“ und „Fertig“ merken sich das hier
pub fn bruecke_gefragt() -> bool {
    ordner().join("bruecke.txt").exists()
}
pub fn bruecke_gefragt_merken() {
    let _ = std::fs::write(ordner().join("bruecke.txt"), "1");
}

/// Gemerkte Darstellungseinstellungen (für den Anmeldebildschirm, bevor Server-Daten geladen sind)
#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
#[serde(default)]
pub struct Design {
    pub theme: String,
    pub akzent: String,
    pub durchsicht: u8,
    pub sprache: String,
    pub schrift: String,
    /// Eigene Farben als #rrggbb, leer = die des Farbschemas
    pub schriftfarbe: String,
    pub grundfarbe: String,
    /// Ganzes Design (theme::LOOKS), „tafel“ = Farbschema, Signalfarbe und Schrift wie oben
    pub look: String,
    /// Navigation: oben (Gleisleiste), links/rechts (Seitenleiste mit Kategorien), unten
    pub navigation: String,
    /// Schneefall über allem (beim Design Winter immer)
    pub schnee: bool,
    /// Eigene Signal- und Schriftfarbe des gewählten Designs (aus `lookFarben`, nicht bei der Abfahrtstafel), #rrggbb oder leer
    pub look_akzent: String,
    pub look_schrift: String,
}

impl Default for Design {
    fn default() -> Self {
        Self { theme: "dunkel".into(), akzent: "orange".into(), durchsicht: 0, sprache: "en".into(), schrift: "tafel".into(), schriftfarbe: String::new(), grundfarbe: String::new(), look: "werkstatt".into(), navigation: "links".into(), schnee: false, look_akzent: String::new(), look_schrift: String::new() }
    }
}

impl Design {
    pub fn bereinigt(mut self) -> Self {
        if !matches!(self.theme.as_str(), "dunkel" | "schwarz" | "hell" | "weiss") { self.theme = "dunkel".into(); }
        if !matches!(self.akzent.as_str(), "orange" | "blau" | "gruen" | "violett" | "pink") { self.akzent = "orange".into(); }
        self.durchsicht = self.durchsicht.min(70);
        if !matches!(self.sprache.as_str(), "de" | "en" | "pl") { self.sprache = "en".into(); }
        if !matches!(self.schrift.as_str(), "tafel" | "system" | "verdana" | "serif" | "mono") { self.schrift = "tafel".into(); }
        let id_ok = (2..=32).contains(&self.look.len()) && self.look.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        // eigene Designs kommen erst nach der Anmeldung vom Server: eine gültig geformte Id bleibt stehen (unbekannt = Werkstatt)
        if !id_ok { self.look = "werkstatt".into(); }
        if !matches!(self.navigation.as_str(), "oben" | "links" | "rechts" | "unten") { self.navigation = "links".into(); }
        if self.look == "tafel" { self.look_akzent.clear(); self.look_schrift.clear(); }
        for farbe in [&mut self.schriftfarbe, &mut self.grundfarbe, &mut self.look_akzent, &mut self.look_schrift] {
            if crate::theme::hex_farbe(farbe).is_none() { farbe.clear(); }
        }
        self
    }

    pub fn aus_einstellungen(e: &Value) -> Self {
        let s = |k: &str| e.get(k).and_then(Value::as_str).unwrap_or("").to_string();
        let lf = |k: &str| e.pointer(&format!("/lookFarben/{}/{k}", s("look"))).and_then(Value::as_str).unwrap_or("").to_string();
        Self {
            look_akzent: lf("akzent"),
            look_schrift: lf("schrift"),
            theme: s("theme"),
            akzent: s("akzent"),
            durchsicht: e.get("durchsicht").and_then(Value::as_f64).unwrap_or(0.0).round().clamp(0.0, 70.0) as u8,
            sprache: s("sprache"),
            schrift: s("schrift"),
            schriftfarbe: s("schriftfarbe"),
            grundfarbe: s("grundfarbe"),
            look: s("look"),
            navigation: s("navigation"),
            schnee: e.get("schnee").and_then(Value::as_bool).unwrap_or(false),
        }
        .bereinigt()
    }
}

pub fn design_lesen() -> Design {
    std::fs::read_to_string(ordner().join("design.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<Design>(&s).ok())
        .map(Design::bereinigt)
        .unwrap_or_default()
}

pub fn design_speichern(d: &Design) {
    if let Ok(s) = serde_json::to_string(&d.clone().bereinigt()) {
        let _ = std::fs::write(ordner().join("design.json"), s);
    }
}

#[cfg(test)]
mod tests {
    #[test]
    #[cfg(windows)]
    fn dpapi_rundweg() {
        let v = super::dpapi(b"geheimes-token", true).unwrap();
        assert_ne!(v, b"geheimes-token");
        assert_eq!(super::dpapi(&v, false).unwrap(), b"geheimes-token");
        let mut kaputt = v.clone();
        let letztes = kaputt.len() - 1; // die Prüfsumme am Ende: ein verändertes Byte darin muss auffallen
        kaputt[letztes] ^= 1;
        assert!(super::dpapi(&kaputt, false).is_none());
    }
}
