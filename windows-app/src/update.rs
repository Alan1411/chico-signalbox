// Selbst-Update der App. Der Server (server/app-update.js) liefert eine Beschreibung (latest.json) und die neue exe.
// Vertrauen braucht er nicht: die App prüft jede Datei gegen den eingebauten öffentlichen Schlüssel (update-schluessel.txt).
// Signiert ist "kommandozentrale-app <version> <sha256>", also kann niemand eine alte, gültig signierte Version als neue ausgeben.
use base64::{engine::general_purpose::STANDARD, Engine};
use ed25519_dalek::{Signature, VerifyingKey};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::PathBuf;
use std::time::Duration;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
const SCHLUESSEL: &str = include_str!(concat!(env!("OUT_DIR"), "/update-schluessel.txt")); // leer = keine Updates (siehe build.rs)
/// Immer zuerst der eigene Server. Öffentlicher Build: hat der nichts Neueres, noch die GitHub-Releases (nicht leer).
const QUELLE: &str = env!("KZ_UPDATE_QUELLE");
const MAX_BYTES: u64 = 200 * 1024 * 1024;
/// Windows und macOS haben eigene Beschreibungen, und die Signatur nennt die Plattform: keine Datei passt zur anderen.
const MAC: bool = cfg!(target_os = "macos");
const ART: &str = if MAC { "kommandozentrale-app-mac" } else { "kommandozentrale-app" };

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct Manifest {
    pub version: String,
    pub datei: String,
    pub sha256: String,
    pub signatur: String,
    pub groesse: u64,
    pub hinweis: String,
    /// Woher die exe kommt (setzt `pruefen`, steht nicht in latest.json)
    #[serde(skip)]
    pub url: String,
}

fn teile(v: &str) -> Vec<u64> {
    v.split('.').map(|t| t.trim().parse().unwrap_or(0)).collect()
}
pub fn ist_neuer(neu: &str, alt: &str) -> bool {
    teile(neu) > teile(alt)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Passt die Datei zur Beschreibung, und stammt die Beschreibung vom eingebauten Schlüssel?
pub fn pruefen_signatur(schluessel_b64: &str, art: &str, m: &Manifest, bytes: &[u8]) -> Result<(), String> {
    let schluessel: [u8; 32] = STANDARD.decode(schluessel_b64.trim()).map_err(|_| "Eingebauter Schlüssel ist kaputt")?
        .try_into().map_err(|_| "Eingebauter Schlüssel hat die falsche Länge")?;
    let schluessel = VerifyingKey::from_bytes(&schluessel).map_err(|_| "Eingebauter Schlüssel ist ungültig")?;
    let signatur = Signature::from_slice(&STANDARD.decode(m.signatur.trim()).map_err(|_| "Signatur nicht lesbar")?).map_err(|_| "Signatur hat die falsche Länge")?;
    let nachricht = format!("{art} {} {}", m.version, m.sha256);
    schluessel.verify_strict(nachricht.as_bytes(), &signatur).map_err(|_| "Die Signatur stimmt nicht: Update abgelehnt")?;
    if hex(&Sha256::digest(bytes)) != m.sha256.to_lowercase() {
        return Err("Die heruntergeladene Datei passt nicht zur Beschreibung: Update abgelehnt".into());
    }
    Ok(())
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(10)).timeout_read(Duration::from_secs(60)).build()
}

/// Gibt es eine neuere Version? (ohne Anmeldung, der Server verlangt dafür keine)
pub fn pruefen(basis: &str) -> Result<Option<Manifest>, String> {
    // Linux bekommt keine Selbst-Updates
    if !(cfg!(windows) || MAC) || SCHLUESSEL.trim().is_empty() || basis.is_empty() { return Ok(None); }
    let basis = basis.trim_end_matches('/');
    let server = nachsehen(&format!("{basis}/api/app/{}", if MAC { "neueste-mac" } else { "neueste" })).map(|m| m.map(|mut m| { m.url = format!("{basis}/api/app/datei/{}", m.datei); m }));
    if QUELLE.is_empty() || matches!(server, Ok(Some(_))) { return server; }
    match nachsehen(&format!("{QUELLE}/{}", if MAC { "latest-mac.json" } else { "latest.json" })) {
        Ok(Some(mut m)) => { m.url = format!("{QUELLE}/{}", m.datei); Ok(Some(m)) }
        _ => server, // GitHub ist nur der Ersatzweg
    }
}

fn nachsehen(url: &str) -> Result<Option<Manifest>, String> {
    match agent().get(url).call() {
        Ok(a) => {
            let m: Manifest = a.into_json().map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
            Ok(ist_neuer(&m.version, VERSION).then_some(m))
        }
        Err(ureq::Error::Status(404, _)) => Ok(None), // noch nichts veröffentlicht
        Err(e) => Err(format!("Update-Server nicht erreichbar: {e}")),
    }
}

fn exe_pfad() -> Result<PathBuf, String> {
    std::env::current_exe().map_err(|e| format!("Pfad der App unbekannt: {e}"))
}

/// Beim Start: die alte exe vom letzten Update löschen (sie konnte sich selbst nicht löschen, solange sie lief).
pub fn aufraeumen() {
    #[cfg(target_os = "macos")]
    if let Some(ablage) = buendel().ok().and_then(|b| b.parent().map(|p| p.join(ABLAGE))) {
        let _ = std::fs::remove_dir_all(ablage);
    }
    if let Ok(p) = exe_pfad() {
        let _ = std::fs::remove_file(p.with_extension("alt"));
    }
}

#[cfg(unix)]
const ABLAGE: &str = ".chico-signalbox-update";

/// Das .app-Bündel, aus dem die App läuft
#[cfg(target_os = "macos")]
fn buendel() -> Result<PathBuf, String> {
    let exe = exe_pfad()?;
    let b = exe.ancestors().find(|a| a.extension().is_some_and(|x| x == "app"));
    b.map(std::path::Path::to_path_buf).ok_or_else(|| "Zieh die App zuerst in den Programme-Ordner und starte sie von dort.".into())
}

/// macOS: das geprüfte Paket (tar.gz mit dem ganzen Bündel) neben der App auspacken und gegen sie tauschen.
#[cfg(unix)]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn einsetzen(paket: &[u8], buendel: &std::path::Path) -> Result<(), String> {
    let kein_recht = |e: std::io::Error| format!("Zieh die App zuerst in den Programme-Ordner und starte sie von dort. ({e})");
    let ablage = buendel.parent().ok_or("Pfad der App unbekannt")?.join(ABLAGE);
    let _ = std::fs::remove_dir_all(&ablage);
    std::fs::create_dir(&ablage).map_err(kein_recht)?;
    let archiv = ablage.join("paket.tar.gz");
    std::fs::write(&archiv, paket).map_err(kein_recht)?;
    let ok = std::process::Command::new("tar").arg("-xzf").arg(&archiv).arg("-C").arg(&ablage).status().is_ok_and(|s| s.success());
    let neu = ablage.join("Chico Signalbox.app");
    if !ok || !neu.join("Contents/MacOS/chico-signalbox").is_file() {
        return Err("Konnte die neue Version nicht auspacken".into());
    }
    let alt = ablage.join("alt.app");
    std::fs::rename(buendel, &alt).map_err(kein_recht)?;
    if let Err(e) = std::fs::rename(&neu, buendel) {
        let _ = std::fs::rename(&alt, buendel); // zurück, damit die App nicht fehlt
        return Err(format!("Konnte die neue Version nicht einsetzen: {e}"));
    }
    Ok(())
}

/// Neue Version laden, prüfen, an die Stelle der laufenden exe setzen und starten. Kehrt nur bei einem Fehler zurück.
/// Windows erlaubt es, eine laufende exe umzubenennen, aber nicht, sie zu überschreiben: daher alt/neu tauschen.
pub fn installieren(m: &Manifest) -> Result<(), String> {
    if !ist_neuer(&m.version, VERSION) {
        return Err("Das ist nicht neuer als die laufende Version".into());
    }
    let mut bytes = Vec::new();
    agent().get(&m.url).call().map_err(|e| format!("Download fehlgeschlagen: {e}"))?.into_reader().take(MAX_BYTES + 1).read_to_end(&mut bytes).map_err(|e| format!("Download abgebrochen: {e}"))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("Die Datei ist größer als erlaubt".into());
    }
    pruefen_signatur(SCHLUESSEL, ART, m, &bytes)?;

    #[cfg(target_os = "macos")]
    {
        let buendel = buendel()?;
        einsetzen(&bytes, &buendel)?;
        std::process::Command::new("open").arg("-n").arg(&buendel).spawn().map_err(|e| format!("Neue Version startet nicht: {e}"))?;
        crate::fehlerlog::notieren("info", "Ende: Neustart mit der neuen Version"); std::process::exit(0);
    }

    #[allow(unreachable_code)]
    let exe = exe_pfad()?;
    let (neu, alt) = (exe.with_extension("neu"), exe.with_extension("alt"));
    std::fs::write(&neu, &bytes).map_err(|e| format!("Konnte die neue Version nicht speichern: {e}"))?;
    let _ = std::fs::remove_file(&alt);
    std::fs::rename(&exe, &alt).map_err(|e| format!("Konnte die laufende App nicht beiseite legen: {e}"))?;
    if let Err(e) = std::fs::rename(&neu, &exe) {
        let _ = std::fs::rename(&alt, &exe); // zurück, damit die App nicht fehlt
        return Err(format!("Konnte die neue Version nicht einsetzen: {e}"));
    }
    std::process::Command::new(&exe).spawn().map_err(|e| format!("Neue Version startet nicht: {e}"))?;
    crate::fehlerlog::notieren("info", "Ende: Neustart mit der neuen Version"); std::process::exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;
    // Mit Node erzeugt: Schlüsselpaar, Inhalt "Testprogramm", signiert "kommandozentrale-app 1.2.3 <sha256>"
    const PUB: &str = "jG1L5jdvJXuN32djZNPb42LM0pzdMo9czdATXudK5LQ=";
    fn manifest() -> Manifest {
        Manifest {
            version: "1.2.3".into(),
            sha256: "91141e0faab584837feda6fe201e9b003bcd8d6d360a725cf266c0bf2c58ab57".into(),
            signatur: "wbWb6iBycAiVDXxnNnaZvj4pfWDez5NduSH4WHGv7H3gdHx8lW/K/u3uTLT42u5pdhrJHF2O28ij9cCTxxUqDg==".into(),
            ..Default::default()
        }
    }

    #[test]
    fn echte_signatur_und_datei_werden_angenommen() {
        assert_eq!(pruefen_signatur(PUB, ART_WIN, &manifest(), b"Testprogramm"), Ok(()));
    }
    #[test]
    fn veraenderte_datei_wird_abgelehnt() {
        assert!(pruefen_signatur(PUB, ART_WIN, &manifest(), b"Testprogramm!").unwrap_err().contains("passt nicht"));
    }
    #[test]
    fn andere_version_oder_hash_in_der_beschreibung_wird_abgelehnt() {
        let mut m = manifest();
        m.version = "9.9.9".into(); // gültige Signatur einer anderen Version zurückspielen
        assert!(pruefen_signatur(PUB, ART_WIN, &m, b"Testprogramm").unwrap_err().contains("Signatur"));
        let mut m = manifest();
        m.sha256 = "00".repeat(32);
        assert!(pruefen_signatur(PUB, ART_WIN, &m, b"Testprogramm").unwrap_err().contains("Signatur"));
    }
    #[test]
    fn fremder_schluessel_wird_abgelehnt() {
        let fremd = STANDARD.encode([7u8; 32]);
        assert!(pruefen_signatur(&fremd, ART_WIN, &manifest(), b"Testprogramm").is_err());
    }
    const ART_WIN: &str = "kommandozentrale-app";

    #[test]
    fn windows_signatur_gilt_nicht_fuer_den_mac() {
        assert!(pruefen_signatur(PUB, "kommandozentrale-app-mac", &manifest(), b"Testprogramm").is_err());
    }
    #[cfg(unix)]
    #[test]
    fn mac_paket_ersetzt_das_buendel() {
        let d = std::env::temp_dir().join(format!("kz-einsetzen-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let app = |w: &str, inhalt: &str| {
            let m = d.join(w).join("Chico Signalbox.app/Contents/MacOS");
            std::fs::create_dir_all(&m).unwrap();
            std::fs::write(m.join("chico-signalbox"), inhalt).unwrap();
            d.join(w).join("Chico Signalbox.app")
        };
        let (ziel, _) = (app("apps", "alt"), app("neu", "neu"));
        assert!(std::process::Command::new("tar").arg("-czf").arg(d.join("p.tgz")).arg("-C").arg(d.join("neu")).arg("Chico Signalbox.app").status().unwrap().success());
        assert!(einsetzen(b"kaputt", &ziel).is_err());
        assert_eq!(std::fs::read_to_string(ziel.join("Contents/MacOS/chico-signalbox")).unwrap(), "alt");
        einsetzen(&std::fs::read(d.join("p.tgz")).unwrap(), &ziel).unwrap();
        assert_eq!(std::fs::read_to_string(ziel.join("Contents/MacOS/chico-signalbox")).unwrap(), "neu");
        std::fs::remove_dir_all(&d).unwrap();
    }
    #[test]
    fn versionen_vergleichen() {
        assert!(ist_neuer("0.2.0", "0.1.9") && ist_neuer("1.0.0", "0.99.99") && ist_neuer("0.10.0", "0.9.0"));
        assert!(!ist_neuer("0.1.0", "0.1.0") && !ist_neuer("0.1.0", "0.2.0"));
    }
}
